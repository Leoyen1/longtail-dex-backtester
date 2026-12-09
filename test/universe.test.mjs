// Unit tests for the universe builder: the relaxed start-liquidity date rule,
// pool selection, end-window status classification, and the OHLCV cache key.
// No network is used here; the live build is exercised by scripts/build-universe.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildUniverse, liquidityDateOk } from '../src/universe.mjs';
import {
  dexMatches,
  selectPool,
  classifyStatus,
  ohlcvCacheKey,
} from '../scripts/build-universe.mjs';

const FROM = '2026-12-04';
const TO = '2026-12-09';
const fromUnix = Date.parse(FROM) / 1000;
const toUnix = Date.parse(TO) / 1000;

/** Hourly bars [ts, open, high, low, close, volume] from `start`, `count` bars. */
function bars(start, count, closeFn) {
  return Array.from({ length: count }, (_, i) => {
    const close = closeFn(i);
    return [start + i * 3600, close, close * 1.01, close * 0.99, close, 100];
  });
}

test('liquidityDateOk accepts the window-start date and the 2 days before it', () => {
  assert.equal(liquidityDateOk('2026-12-04', '2026-12-04'), true);
  assert.equal(liquidityDateOk('2026-12-03', '2026-12-04'), true);
  assert.equal(liquidityDateOk('2026-12-02', '2026-12-04'), true);
  assert.equal(liquidityDateOk('2026-12-01', '2026-12-04'), false);
  assert.equal(liquidityDateOk('2026-12-05', '2026-12-04'), false);
  assert.equal(liquidityDateOk('not-a-date', '2026-12-04'), false);
});

test('buildUniverse keeps a pool whose start liquidity was observed the day before the window', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'longtail-universe-'));
  const prior = process.env.UNIVERSE_FILE;
  process.env.UNIVERSE_FILE = join(dir, 'manifest.json');
  const universeFile = join('data', 'universe-2026-01-06-2026-01-11.json');
  const base = {
    address: 'pool-ok',
    liquidityUsdAtStart: 20000,
    liquidityObservedAt: '2026-01-05',
    statusAtEnd: 'dead',
    statusObservedAt: '2026-01-11',
    statusEvidence: 'synthetic test evidence',
  };
  const manifest = {
    network: 'solana',
    observedAt: '2026-01-05T11:30:00Z',
    source: {
      kind: 'historical-snapshot',
      url: 'https://example.test/archive',
      description: 'Synthetic test only',
    },
    pools: [
      base,
      { ...base, address: 'pool-stale', liquidityObservedAt: '2026-01-01' },
      { ...base, address: 'pool-future', liquidityObservedAt: '2026-01-07' },
      { ...base, address: 'pool-dust', liquidityUsdAtStart: 0 },
    ],
  };
  try {
    await writeFile(process.env.UNIVERSE_FILE, JSON.stringify(manifest));
    const u = await buildUniverse(
      { from: '2026-01-06', to: '2026-01-11' },
      { minBars: 1, minLiquidityUsdAtStart: 10000 },
    );
    assert.equal(u.pools.length, 1);
    assert.equal(u.pools[0].address, 'pool-ok');
    assert.equal(u.pools[0].statusAtEnd, 'dead');
    assert.equal(u.excluded.length, 3);
    assert.match(u.excluded.find((e) => e.pool === 'pool-stale').reason, /within 2 days/);
  } finally {
    if (prior === undefined) delete process.env.UNIVERSE_FILE;
    else process.env.UNIVERSE_FILE = prior;
    await rm(dir, { recursive: true });
    await rm(universeFile, { force: true });
  }
});

test('dexMatches maps snapshot DEX families to GeckoTerminal dex ids', () => {
  assert.equal(dexMatches('raydium', 'raydium-clmm'), true);
  assert.equal(dexMatches('raydium', 'raydium'), true);
  assert.equal(dexMatches('raydium', 'orca'), false);
  assert.equal(dexMatches('meteora', 'meteora-dlmm'), true);
  assert.equal(dexMatches('meteora', 'meteora-damm-v2'), true);
  assert.equal(dexMatches('pumpswap', 'pumpswap'), true);
  assert.equal(dexMatches('pumpfun', 'pump-fun'), true);
  assert.equal(dexMatches('orca', 'orca'), true);
  assert.equal(dexMatches(null, 'raydium'), false);
});

test('selectPool prefers the snapshot DEX, then highest reserve; null reserve sorts last', () => {
  const pool = (address, dex, reserve) => ({
    attributes: { address, reserve_in_usd: reserve, pool_created_at: '2026-12-03T00:00:00Z' },
    relationships: { dex: { data: { id: dex } } },
  });
  const pools = [
    pool('a', 'orca', 900000),
    pool('b', 'raydium-clmm', 1000),
    pool('c', 'raydium', null),
  ];
  assert.equal(selectPool(pools, 'raydium').address, 'b');
  assert.equal(selectPool(pools, 'raydium').selection, 'dex-match (raydium)');
  assert.equal(selectPool(pools, 'meteora').address, 'a');
  assert.match(selectPool(pools, 'meteora').selection, /fallback/);
  assert.equal(selectPool([], 'raydium'), null);
  assert.equal(selectPool([pool('c', 'raydium', null)], 'raydium').reserveUsd, null);
});

test('classifyStatus: alive, dead and unknown from bars + reserve', () => {
  const alive = bars(fromUnix, 120, () => 1.0);
  assert.equal(classifyStatus({ bars: alive, reserveUsd: 50000, from: fromUnix, to: toUnix }).status, 'alive');

  // Died mid-window: bars stop after 48h and the price collapsed to 1%.
  const collapsed = bars(fromUnix, 48, (i) => (i < 47 ? 1.0 : 0.01));
  assert.equal(classifyStatus({ bars: collapsed, reserveUsd: 50000, from: fromUnix, to: toUnix }).status, 'dead');

  // Stopped trading, no collapse, but the reserve is drained.
  const stopped = bars(fromUnix, 48, () => 0.9);
  assert.equal(classifyStatus({ bars: stopped, reserveUsd: 50, from: fromUnix, to: toUnix }).status, 'dead');

  // No bars at all and a drained reserve.
  assert.equal(classifyStatus({ bars: [], reserveUsd: 0, from: fromUnix, to: toUnix }).status, 'dead');

  // No bars but a substantial reserve: dormant, not provably dead.
  assert.equal(classifyStatus({ bars: [], reserveUsd: 5000, from: fromUnix, to: toUnix }).status, 'unknown');

  // Bars stop mid-window, price held, reserve substantial: inconclusive.
  assert.equal(classifyStatus({ bars: stopped, reserveUsd: 20000, from: fromUnix, to: toUnix }).status, 'unknown');
});

test('ohlcvCacheKey matches the key loadBars() computes', () => {
  const expected = createHash('sha256')
    .update(
      JSON.stringify({
        pool: 'pool-x',
        timeframe: 'hour',
        from: fromUnix,
        to: toUnix,
        token: 'base',
        currency: 'usd',
      }),
    )
    .digest('hex');
  assert.equal(ohlcvCacheKey('pool-x', 'hour', fromUnix, toUnix), expected);
});
