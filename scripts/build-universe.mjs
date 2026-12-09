// Universe builder: turn a dated historical pool list into the manifest that
// src/universe.mjs validates, then cache the OHLCV the backtest needs.
//
// Source of the historical list: LongTail Scout's hourly top-30 snapshot,
// pinned to a git commit (a dated, public, auditable list — NOT today's
// listings). The snapshot gives token mints + the DEX of each token's best
// pair + the token's aggregate DEX liquidity at snapshot time. Pool addresses
// are resolved from GeckoTerminal's token-pools endpoint (which still lists
// dead pools), and end-window status is classified from the pool's own hourly
// OHLCV + current reserve.
//
// Window: 2026-12-04 → 2026-12-09 (5 days, 120 hourly bars). The earliest
// Scout snapshot is 2026-12-03, so this is the longest hourly window the
// snapshot can anchor (minBars is 100 in the v2 strategies).
//
// No API key is required to run this: OHLCV comes from CoinGecko Pro when
// COINGECKO_API_KEY is set, otherwise from the public GeckoTerminal API
// (same CoinGecko onchain data). Pool resolution always uses GeckoTerminal
// (the Pro onchain API has no token-pools endpoint).
//
// Usage:
//   node scripts/build-universe.mjs [--from 2026-12-04] [--to 2026-12-09]
//   [--snapshot-url <raw-github-url>] [--strategy strategies/ma-crossover-v2.json]
// Re-runs are safe: cached OHLCV is reused, the manifest is rebuilt.
//
// What this script does NOT do: it never invents a pool, never substitutes
// today's listings for the historical list, and never assigns a fictitious
// price to a dead pool. Tokens that cannot be resolved, pools whose OHLCV
// cannot be fetched, and pools below the start-liquidity gate are all
// recorded with reasons (manifest.resolutionExclusions + the universe file's
// excluded[]), never silently dropped.
import '../src/env.mjs';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fetchJson, sleep } from '../src/http.mjs';
import { validateBars, fillEmptyIntervals } from '../src/data.mjs';
import { buildUniverse } from '../src/universe.mjs';
import { COINGECKO_PRO_BASE, CG_KEY, DATA_DIR } from '../src/config.mjs';

export const FROM = process.env.UNIVERSE_FROM || '2026-12-04';
export const TO = process.env.UNIVERSE_TO || '2026-12-09';
export const TIMEFRAME = 'hour';
export const SNAPSHOT_COMMIT = '1224cf5';
export const SNAPSHOT_URL =
  process.env.SNAPSHOT_URL ||
  `https://raw.githubusercontent.com/Leoyen1/longtail-scout/${SNAPSHOT_COMMIT}/docs/data/latest.json`;
export const SNAPSHOT_BLOB_URL = `https://github.com/Leoyen1/longtail-scout/blob/${SNAPSHOT_COMMIT}/docs/data/latest.json`;
export const GT_BASE = 'https://api.geckoterminal.com/api/v2';
// GeckoTerminal public limit is 30 calls/min, shared per-IP with other tools
// on this machine (LongTail Scout's hourly runs). A 429 means "wait a full
// minute", not "retry immediately": fetchJson's quick retries only make it
// worse, so GeckoTerminal calls go through this 429-aware fetch instead.
export const CALL_DELAY_MS = 5000;

async function gtFetchJson(url, opts = {}) {
  let last = new Error(`GeckoTerminal kept returning 429: ${url}`);
  for (let attempt = 0; attempt < 4; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      if (res.status === 429) {
        console.log(`  429 from GeckoTerminal, waiting 65s (attempt ${attempt + 1}/4)`);
        await sleep(65000);
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${url} ${(await res.text()).slice(0, 200)}`);
      }
      return await res.json();
    } catch (e) {
      last = e;
      if (e.name === 'AbortError' || /HTTP 5\d\d/.test(e.message)) {
        await sleep(5000 * (attempt + 1));
        continue;
      }
      throw e;
    } finally {
      clearTimeout(t);
    }
  }
  throw last;
}

const fromUnix = () => Date.parse(FROM) / 1000;
const toUnix = () => Date.parse(TO) / 1000;
const iso = (unixSeconds) => new Date(unixSeconds * 1000).toISOString();

// --- Pure helpers (unit-tested in test/universe.test.mjs) ---

/** Does a GeckoTerminal dex id belong to the DEX family the snapshot recorded? */
export function dexMatches(snapshotDex, poolDexId) {
  const d = (snapshotDex || '').toLowerCase();
  const p = (poolDexId || '').toLowerCase();
  if (!d || !p) return false;
  if (d === 'raydium') return p.startsWith('raydium');
  if (d === 'meteora') return p.startsWith('meteora');
  if (d === 'orca') return p.startsWith('orca');
  if (d === 'pumpswap') return p === 'pumpswap';
  if (d === 'pumpfun' || d === 'pump-fun') return p === 'pump-fun';
  return p === d;
}

/**
 * Pick the pool for a token from GeckoTerminal's token-pools list.
 * Prefer a pool on the snapshot's DEX (highest reserve among matches);
 * otherwise take the highest-reserve pool overall. Reserve may be null
 * (pump.fun bonding curves report none) — null sorts last.
 * Returns null when the token has no pools at all.
 */
export function selectPool(pools, snapshotDex) {
  const list = (pools || []).filter((p) => p?.attributes?.address);
  if (!list.length) return null;
  const reserve = (p) => {
    // Null means "not reported" (pump.fun bonding curves) — sort below any
    // reported value, including 0. Note Number(null) is 0, so check null first.
    const raw = p.attributes.reserve_in_usd;
    if (raw == null) return -1;
    const r = Number(raw);
    return Number.isFinite(r) ? r : -1;
  };
  const matched = list.filter((p) => dexMatches(snapshotDex, p.relationships?.dex?.data?.id));
  const pick = (matched.length ? matched : list).slice().sort((a, b) => reserve(b) - reserve(a))[0];
  const rawReserve = pick.attributes.reserve_in_usd;
  return {
    address: pick.attributes.address,
    dex: pick.relationships?.dex?.data?.id || null,
    reserveUsd:
      rawReserve == null ? null : Number.isFinite(Number(rawReserve)) ? Number(rawReserve) : null,
    createdAt: pick.attributes.pool_created_at || null,
    selection: matched.length ? `dex-match (${snapshotDex})` : 'highest-reserve fallback (no dex match)',
  };
}

/**
 * Classify a pool's end-window status from its hourly OHLCV inside the
 * window plus its current reserve (observed on the `to` date).
 * This is a documented heuristic, not ground truth: a pool is `dead` only on
 * positive evidence (no trades in the final 24h AND a price collapse or a
 * sub-$100 reserve); anything inconclusive is `unknown`, never `alive`.
 */
export function classifyStatus({ bars, reserveUsd, from, to }) {
  const fromS = from ?? fromUnix();
  const toS = to ?? toUnix();
  const finalDayStart = toS - 86400;
  // Judge traded bars only: volume-0 filled bars carry no new price
  // information, and using them for "last trade" would call a dead pool
  // alive. `traded` is the real series; filled bars are invisible here.
  const traded = bars.filter((b) => b[5] > 0);
  const filledCount = bars.length - traded.length;
  const last = traded.length ? traded.at(-1) : null;
  const first = traded.length ? traded[0] : null;
  const lastClose = last ? last[4] : null;
  const firstClose = first ? first[4] : null;
  const noBarsFinal24h = !last || last[0] < finalDayStart;
  const collapsed =
    firstClose != null && lastClose != null && firstClose > 0 && lastClose <= 0.02 * firstClose;
  const reserveDead = reserveUsd != null && Number.isFinite(reserveUsd) && reserveUsd < 100;
  const reserveAlive = reserveUsd != null && Number.isFinite(reserveUsd) && reserveUsd >= 100;
  const reserveStr = reserveUsd == null ? 'unreported' : `$${reserveUsd}`;
  const barsStr =
    traded.length === 0
      ? 'no traded OHLCV bars in window'
      : `bars ${iso(first[0])}..${iso(last[0])}, first close $${firstClose}, last close $${lastClose}` +
        (filledCount ? ` (${traded.length} traded + ${filledCount} filled bars)` : '');
  if (traded.length === 0) {
    if (reserveDead)
      return { status: 'dead', reason: `${barsStr}; current reserve ${reserveStr} (< $100)` };
    return { status: 'unknown', reason: `${barsStr}; current reserve ${reserveStr}` };
  }
  if (noBarsFinal24h && collapsed)
    return {
      status: 'dead',
      reason: `${barsStr}; no trades in final 24h and last close is ${((lastClose / firstClose) * 100).toFixed(2)}% of first close`,
    };
  if (noBarsFinal24h && reserveDead)
    return {
      status: 'dead',
      reason: `${barsStr}; no trades in final 24h and current reserve ${reserveStr} (< $100)`,
    };
  if (!noBarsFinal24h && reserveAlive && !collapsed)
    return {
      status: 'alive',
      reason: `${barsStr}; traded through final 24h, current reserve ${reserveStr}`,
    };
  return {
    status: 'unknown',
    reason: `${barsStr}; current reserve ${reserveStr}; does not meet dead/alive rules`,
  };
}

/** Cache-file key, byte-identical to src/data.mjs loadBars(). */
export function ohlcvCacheKey(pool, timeframe, from, to) {
  return createHash('sha256')
    .update(JSON.stringify({ pool, timeframe, from, to, token: 'base', currency: 'usd' }))
    .digest('hex');
}

// --- Network I/O ---

async function fetchSnapshot(url) {
  const json = await fetchJson(url);
  if (!json?.generated_at || !Array.isArray(json.tokens)) {
    throw new Error(`Snapshot at ${url} is not a Scout latest.json (missing generated_at/tokens)`);
  }
  return json;
}

async function resolvePool(mint) {
  const json = await gtFetchJson(
    `${GT_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}/pools`,
  );
  return json?.data || [];
}

async function fetchPoolOhlcv(pool, fromS, toS) {
  const qs = `aggregate=1&before_timestamp=${toS}&limit=1000&currency=usd&token=base&include_empty_intervals=true`;
  let url;
  let headers = {};
  if (CG_KEY) {
    url = `${COINGECKO_PRO_BASE}/onchain/networks/solana/pools/${pool}/ohlcv/${TIMEFRAME}?${qs}`;
    headers = { 'x-cg-pro-api-key': CG_KEY };
  } else {
    url = `${GT_BASE}/networks/solana/pools/${pool}/ohlcv/${TIMEFRAME}?${qs}`;
  }
  const json = CG_KEY ? await fetchJson(url, { headers }) : await gtFetchJson(url);
  const rows = json?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(rows)) throw new Error(`No ohlcv_list for pool ${pool}`);
  return rows
    .slice()
    .sort((a, b) => a[0] - b[0])
    .filter((b) => b[0] >= fromS && b[0] + 3600 <= toS);
}

// --- Main build ---

async function main() {
  const args = process.argv.slice(2);
  const getArg = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const from = getArg('--from') || FROM;
  const to = getArg('--to') || TO;
  const snapshotUrl = getArg('--snapshot-url') || SNAPSHOT_URL;
  const strategyPath = getArg('--strategy') || 'strategies/ma-crossover-v2.json';
  if (from !== FROM || to !== TO) {
    console.log(
      `Note: custom window ${from}..${to} requested, but this script's snapshot, ` +
        `status rules and cache keys are built for ${FROM}..${TO}. ` +
        `Verify the snapshot still anchors the window before trusting the output.`,
    );
  }
  const fromS = Date.parse(from) / 1000;
  const toS = Date.parse(to) / 1000;
  if (!Number.isFinite(fromS) || !Number.isFinite(toS) || toS <= fromS) {
    throw new Error(`Invalid window ${from}..${to}`);
  }
  const strategy = JSON.parse(await readFile(strategyPath, 'utf8'));
  const rules = strategy.universe;
  await mkdir(DATA_DIR, { recursive: true });

  console.log(`Fetching snapshot ${snapshotUrl}`);
  const snapshot = await fetchSnapshot(snapshotUrl);
  console.log(`Snapshot generated_at=${snapshot.generated_at}, tokens=${snapshot.tokens.length}`);

  const manifestPools = [];
  const resolutionExclusions = [];
  const ohlcvByPool = new Map();

  for (const token of snapshot.tokens) {
    const label = `#${token.rank} ${token.symbol || '?'}`;
    try {
      if (!token.mint) {
        resolutionExclusions.push({
          token: token.symbol || null,
          mint: null,
          reason: 'No token mint in snapshot (unresolvable)',
        });
        console.log(`${label}: excluded — no mint in snapshot`);
        continue;
      }
      const pools = await resolvePool(token.mint);
      await sleep(CALL_DELAY_MS);
      const pick = selectPool(pools, token.dex);
      if (!pick) {
        resolutionExclusions.push({
          token: token.symbol || null,
          mint: token.mint,
          reason: 'No pools returned for mint (pair no longer listed)',
        });
        console.log(`${label}: excluded — no pools for mint`);
        continue;
      }
      // OHLCV: reuse the cache when a previous run already fetched it.
      const cachePath = `${DATA_DIR}/ohlcv-${ohlcvCacheKey(pick.address, TIMEFRAME, fromS, toS)}.json`;
      let bars;
      try {
        bars = validateBars(JSON.parse(await readFile(cachePath, 'utf8')));
        console.log(`${label}: pool ${pick.address.slice(0, 8)}… OHLCV from cache (${bars.length} bars)`);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        const rows = await fetchPoolOhlcv(pick.address, fromS, toS);
        await sleep(CALL_DELAY_MS);
        bars = validateBars(rows);
        await writeFile(cachePath, JSON.stringify(bars));
        console.log(`${label}: pool ${pick.address.slice(0, 8)}… fetched ${bars.length} hourly bars`);
      }
      // Fill residual interior gaps (stale cache rows predate the fill rule;
      // fresh API rows already carry volume-0 filled bars). Counts below are
      // taken from this filled sequence so the manifest matches what the
      // backtest actually runs on. ohlcvComplete is the liquidity-gate
      // waiver credential: a full traded series proves the pool existed
      // and traded through the window even when start liquidity is unknown.
      const filled = fillEmptyIntervals(bars, fromS, toS, 3600);
      const ohlcvBars = filled.bars.filter((b) => b[5] > 0).length;
      const ohlcvFilledBars = filled.filledCount;
      const firstTraded = filled.bars.find((b) => b[5] > 0);
      const lastTraded = [...filled.bars].reverse().find((b) => b[5] > 0);
      const ohlcvComplete =
        ohlcvBars >= rules.minBars &&
        firstTraded?.[0] === fromS &&
        lastTraded?.[0] + 3600 === toS;
      const { status, reason } = classifyStatus({ bars: filled.bars, reserveUsd: pick.reserveUsd, from: fromS, to: toS });
      const evidence =
        `${reason}. OHLCV: ${CG_KEY ? 'CoinGecko Pro onchain' : 'GeckoTerminal public'} ` +
        `/networks/solana/pools/${pick.address}/ohlcv/hour, window ${from}..${to}; ` +
        `reserve observed ${to} via token-pools.`;
      manifestPools.push({
        address: pick.address,
        baseMint: token.mint,
        liquidityUsdAtStart:
          Number.isFinite(Number(token.liquidity_usd)) && token.liquidity_usd !== null
            ? Number(token.liquidity_usd)
            : null,
        liquidityObservedAt: snapshot.generated_at.slice(0, 10),
        liquidityNote:
          'Token aggregate DEX liquidity from the Scout snapshot (dominated by the best pair); not a single-pool reserve observation. Historical per-pool reserve is not exposed by any available API.',
        statusAtEnd: status,
        statusObservedAt: to,
        statusEvidence: evidence,
        snapshotRank: token.rank,
        snapshotSymbol: token.symbol,
        snapshotDex: token.dex,
        poolDex: pick.dex,
        poolCreatedAt: pick.createdAt,
        poolSelection: pick.selection,
        ohlcvBars,
        ohlcvFilledBars,
        ohlcvComplete,
      });
      console.log(`${label}: pool ${pick.address.slice(0, 8)}… status=${status} (${reason.slice(0, 80)})`);
      ohlcvByPool.set(pick.address, bars);
    } catch (e) {
      resolutionExclusions.push({
        token: token.symbol || null,
        mint: token.mint || null,
        reason: `Build failed for token: ${e.message}`,
      });
      console.log(`${label}: excluded — ${e.message}`);
    }
  }

  const manifest = {
    network: 'solana',
    observedAt: snapshot.generated_at,
    source: {
      kind: 'historical-snapshot',
      url: SNAPSHOT_BLOB_URL,
      description:
        'LongTail Scout hourly top-30 snapshot at pinned commit 1224cf5 (2026-12-03). ' +
        'A dated historical token list, not a current listing. Pool addresses were ' +
        'resolved from GeckoTerminal token-pools (which still lists dead pools); ' +
        'start liquidity is the snapshot token aggregate DEX liquidity. ' +
        `Raw snapshot fetched from ${snapshotUrl}.`,
    },
    uncoveredSegments: [
      'Only the Scout 2026-12-03 top-30 segment is covered; every other Solana pool/date is excluded.',
      'Pools created after the 2026-12-03 snapshot are excluded: the universe is defined by the snapshot, not by later listings.',
      'Tokens whose pool address could not be resolved are in resolutionExclusions, not in pools[].',
      'Historical per-pool reserve is not exposed by CoinGecko onchain, GeckoTerminal or DexScreener; start liquidity is the token aggregate DEX liquidity from the snapshot.',
      'Idle mid-window hours are filled at last close, zero volume (include_empty_intervals=true plus a local fill safety net); pools with fewer than minBars traded bars, or whose traded series does not cover the whole window, are excluded with reasons (see the universe file). Leading/trailing gaps are never filled; that exclusion can itself bias results.',
    ],
    pools: manifestPools,
    resolutionExclusions,
    builder: {
      script: 'scripts/build-universe.mjs',
      from,
      to,
      timeframe: TIMEFRAME,
      snapshotCommit: SNAPSHOT_COMMIT,
      ohlcvSource: CG_KEY ? 'CoinGecko Pro onchain' : 'GeckoTerminal public (no key)',
      emptyIntervals: 'include_empty_intervals=true (API) + local fill safety net in loadBars',
      builtAt: new Date().toISOString(),
    },
  };
  const manifestPath = `${DATA_DIR}/historical-pools.json`;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Wrote ${manifestPath}: ${manifestPools.length} pools, ${resolutionExclusions.length} resolution exclusions`);

  const universe = await buildUniverse({ from, to }, rules);
  const dead = universe.pools.filter((p) => p.statusAtEnd === 'dead').length;
  const unknown = universe.pools.filter((p) => p.statusAtEnd === 'unknown').length;
  console.log(
    `Universe ${from}..${to}: included=${universe.pools.length} (dead=${dead}, unknown=${unknown}), ` +
      `excluded=${universe.excluded.length}`,
  );
  for (const e of universe.excluded) console.log(`  excluded ${e.pool || '(no address)'}: ${e.reason}`);
  console.log(
    `Manifest: data/historical-pools.json. Universe: data/universe-${from}-${to}.json. ` +
      `Next: npm run backtest -- --strategy ${strategyPath} --from ${from} --to ${to}`,
  );
}

import { pathToFileURL } from 'node:url';

// Only run when executed directly (importing this module from tests must not
// start the network build).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`[build-universe] ${e.message}`);
    process.exit(1);
  });
}
