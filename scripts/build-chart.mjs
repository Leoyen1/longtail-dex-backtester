// Combined equity chart: one self-contained HTML page plotting the MA crossover
// and Donchian breakout net-equity curves plus the buy-and-hold benchmark for
// the historical window, from the JSON reports in data/.
//
// The benchmark (buy-and-hold) curve is not stored in the report JSONs — only
// its metrics are. It is recomputed here by re-running the engine's own
// benchmark simulation (simulatePool with {benchmark:true}) over the same
// cached bars the backtests used, then combined with the same summation the
// engine uses. The result is sanity-checked against the stored benchmark
// metrics (start capital + net profit) and fails loudly on any mismatch
// instead of emitting a wrong chart.
//
// Usage:
//   node scripts/build-chart.mjs [--from 2026-12-04] [--to 2026-12-09]
// Requires data/report-*-<from>-<to>.json and data/universe-<from>-<to>.json
// (run npm run build-universe, then both backtests first). OHLCV is read
// from the cache; no network is needed when the cache is warm. Writes
// docs/equity-chart.html. No API key is ever read or written by this script.
import '../src/env.mjs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { simulatePool } from '../src/engine.mjs';
import { loadBars } from '../src/data.mjs';
import { validateStrategy } from '../src/strategy.mjs';
import { DATA_DIR } from '../src/config.mjs';

export const FROM = '2026-12-04';
export const TO = '2026-12-09';

const DAY = 86400;

// Sum per-pool equity curves point by point (same rule as the engine).
export function combineCurves(items) {
  return items[0].equityCurve.map((p, i) => ({
    timestamp: p.timestamp,
    equity: items.reduce((a, r) => a + r.equityCurve[i].equity, 0),
  }));
}

// The recomputed benchmark curve must end exactly at start capital +
// stored benchmark net profit, with the same timestamps as the strategy
// curves. Anything else means the bars or the strategy changed under us.
export function assertBenchmarkCurve(curve, strategyCurve, benchmarkNet) {
  if (curve.length !== strategyCurve.length) {
    throw new Error(`Benchmark curve length ${curve.length} != strategy ${strategyCurve.length}`);
  }
  for (let i = 0; i < curve.length; i++) {
    if (curve[i].timestamp !== strategyCurve[i].timestamp) {
      throw new Error(`Benchmark curve timestamp mismatch at index ${i}`);
    }
  }
  const start = strategyCurve[0].equity;
  const expectedEnd = start + benchmarkNet;
  const actualEnd = curve[curve.length - 1].equity;
  if (Math.abs(actualEnd - expectedEnd) > 0.01) {
    throw new Error(`Benchmark curve ends at $${actualEnd.toFixed(2)}, expected $${expectedEnd.toFixed(2)} (start $${start.toFixed(2)} + net $${benchmarkNet.toFixed(2)})`);
  }
  return start;
}

const escape = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const fmt$ = (v) => `$${v.toFixed(2)}`;
const fmtSigned$ = (v) => (v < 0 ? `−$${Math.abs(v).toFixed(2)}` : `$${v.toFixed(2)}`);
const fmtPct = (v) => `${(v * 100).toFixed(2)}%`;

// Pure HTML builder: takes ready-made series and metadata, returns the page.
// series: [{label, color, points: [{timestamp, equity}], net, trades, winRate, sharpe, maxDD}]
export function buildChartHtml({ series, meta }) {
  const all = series.flatMap((s) => s.points.map((p) => p.equity));
  const low = Math.min(...all);
  const high = Math.max(...all);
  const span = high - low || 1;
  const pad = span * 0.05;
  const yMin = low - pad;
  const yMax = high + pad;
  const W = 1000;
  const H = 420;
  const L = 70;
  const R = 980;
  const T = 30;
  const B = 370;
  const n = series[0].points.length;
  const x = (i) => L + (i / Math.max(1, n - 1)) * (R - L);
  const y = (v) => B - ((v - yMin) / (yMax - yMin)) * (B - T);
  const fromSec = series[0].points[0].timestamp;
  const dayTicks = [];
  for (let d = 0; d <= 5; d++) {
    const ts = fromSec + d * DAY;
    const i = series[0].points.findIndex((p) => p.timestamp === ts);
    if (i >= 0) dayTicks.push({ i, label: `Dec ${4 + d}` });
  }
  const grid = [];
  for (let g = 0; g <= 4; g++) {
    const v = yMin + ((yMax - yMin) * g) / 4;
    grid.push(
      `<line x1="${L}" y1="${y(v).toFixed(1)}" x2="${R}" y2="${y(v).toFixed(1)}" stroke="#2a3b52" stroke-width="1"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" fill="#9fb2c8" font-size="12" text-anchor="end">${fmt$(v)}</text>`,
    );
  }
  const lines = series
    .map(
      (s) =>
        `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" points="${s.points
          .map((p, i) => `${x(i).toFixed(1)},${y(p.equity).toFixed(1)}`)
          .join(' ')}"/>`,
    )
    .join('');
  const legend = series
    .map(
      (s, i) =>
        `<g transform="translate(${L},${B + 30 + i * 22})"><rect x="0" y="-11" width="14" height="14" fill="${s.color}"/><text x="20" y="0" fill="#e6eef8" font-size="14">${escape(s.label)} — end ${fmt$(s.points[s.points.length - 1].equity)} (net ${fmtSigned$(s.net)})</text></g>`,
    )
    .join('');
  const ticks = dayTicks
    .map(
      (t) =>
        `<text x="${x(t.i).toFixed(1)}" y="${B + 18}" fill="#9fb2c8" font-size="12" text-anchor="middle">${t.label}</text>`,
    )
    .join('');
  const rows = series
    .map(
      (s) =>
        `<tr><td>${escape(s.label)}</td><td>${s.trades}</td><td>${fmtSigned$(s.net)}</td><td>${fmtPct(s.winRate)}</td><td>${s.sharpe === null ? 'n/a' : s.sharpe.toFixed(2)}</td><td>${s.maxDD === null ? 'n/a' : s.maxDD.toFixed(2) + '%'}</td></tr>`,
    )
    .join('');
  const dead = (meta.deadPoolList || [])
    .map(
      (d) =>
        `<li>${escape(d.symbol ? `${d.symbol} ` : '')}${escape(String(d.pool).slice(0, 8))}: ${escape(d.reason)}; evidence: ${escape(String(d.statusEvidence || '').slice(0, 200))}</li>`,
    )
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>LongTail DEX Backtester — Net equity ${escape(meta.from)} to ${escape(meta.to)}</title><style>body{background:#101c2a;color:#e6eef8;font:16px system-ui;margin:40px;max-width:1100px}h1{font-size:26px}p,li{line-height:1.6}svg{width:100%;border:1px solid #577}table{border-collapse:collapse;margin:16px 0}td,th{border:1px solid #577;padding:6px 12px;text-align:right}td:first-child,th:first-child{text-align:left}.warn{color:#ffcf7d}.small{color:#9fb2c8;font-size:14px}</style><h1>LongTail DEX Backtester — Net equity</h1><p>Combined net portfolio equity (USD), chronological UTC hourly bars, ${escape(meta.from)} to ${escape(meta.to)} (end exclusive). ${escape(meta.pools)} pools, ${escape(meta.filledBarsTotal)} filled bars (idle hours at last close, zero volume). Market data provided by CoinGecko API.</p><svg viewBox="0 0 ${W} 500" role="img" aria-label="Net equity curves: MA crossover, Donchian breakout, buy and hold">${grid.join('')}${lines}${ticks}${legend}<text x="${R}" y="20" fill="#9fb2c8" font-size="12" text-anchor="end">Min ${fmt$(low)} / Max ${fmt$(high)}</text></svg><table><tr><th>Series</th><th>Trades</th><th>Net profit</th><th>Win rate</th><th>Sharpe</th><th>Max drawdown</th></tr>${rows}</table><p><strong>In-sample results do not establish future profit.</strong></p><p class="warn">${escape(meta.warning || '')}</p><p>Dead pools excluded, with evidence:</p><ul>${dead || '<li>(none)</li>'}</ul><p class="small">${escape(meta.limitations || '')}</p><p class="small">${escape(meta.costModel || '')}</p><p class="small">Standalone file — no build step, no external resources. Generated from the JSON reports in data/ (MA crossover v2, Donchian breakout v2) and the buy-and-hold benchmark recomputed with the engine's own simulation over the same cached bars.</p></html>`;
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const from = arg('--from', FROM);
  const to = arg('--to', TO);
  const files = (await readdir(DATA_DIR)).filter(
    (f) => f.startsWith('report-') && f.endsWith(`-${from}-${to}.json`),
  );
  const maFile = files.find((f) => f.includes('ma-crossover'));
  const donFile = files.find((f) => f.includes('donchian-breakout'));
  if (!maFile || !donFile) {
    throw new Error(
      `Missing report JSONs for ${from}..${to} in ${DATA_DIR} (found: ${files.join(', ') || 'none'}). Run npm run build-universe, then both backtests first.`,
    );
  }
  const ma = JSON.parse(await readFile(`${DATA_DIR}/${maFile}`, 'utf8'));
  const don = JSON.parse(await readFile(`${DATA_DIR}/${donFile}`, 'utf8'));
  const universe = JSON.parse(await readFile(`${DATA_DIR}/universe-${from}-${to}.json`, 'utf8'));
  if (!universe.pools?.length) throw new Error(`No pools in ${DATA_DIR}/universe-${from}-${to}.json`);
  // Recompute the buy-and-hold curve with the engine's own benchmark
  // simulation over the same cached bars the backtests used.
  const strategyRaw = await readFile('strategies/ma-crossover-v2.json', 'utf8');
  const s = validateStrategy(JSON.parse(strategyRaw));
  const fromSec = Date.parse(from) / 1000;
  const toSec = Date.parse(to) / 1000;
  const benchRuns = [];
  for (const p of universe.pools) {
    const bars = await loadBars(p.address, s.timeframe, fromSec, toSec);
    benchRuns.push(simulatePool(bars, s, p.address, { benchmark: true }));
  }
  const benchmarkCurve = combineCurves(benchRuns);
  assertBenchmarkCurve(benchmarkCurve, ma.equityCurve, ma.benchmark.netProfit);
  const series = [
    {
      label: 'MA crossover v2',
      color: '#65dbad',
      points: ma.equityCurve,
      net: ma.summary.netProfit,
      trades: ma.summary.tradeCount,
      winRate: ma.summary.winRate,
      sharpe: ma.summary.sharpe,
      maxDD: ma.summary.maxDrawdownPct,
    },
    {
      label: 'Donchian breakout v2',
      color: '#6aa9ff',
      points: don.equityCurve,
      net: don.summary.netProfit,
      trades: don.summary.tradeCount,
      winRate: don.summary.winRate,
      sharpe: don.summary.sharpe,
      maxDD: don.summary.maxDrawdownPct,
    },
    {
      label: 'Buy & hold',
      color: '#e0a458',
      points: benchmarkCurve,
      net: ma.benchmark.netProfit,
      trades: ma.benchmark.tradeCount,
      winRate: ma.benchmark.winRate,
      sharpe: ma.benchmark.sharpe,
      maxDD: ma.benchmark.maxDrawdownPct,
    },
  ];
  const html = buildChartHtml({
    series,
    meta: {
      from,
      to,
      pools: ma.meta.universeSize,
      filledBarsTotal: ma.meta.filledBarsTotal,
      deadPoolList: ma.meta.deadPoolList,
      limitations: universe.meta?.limitations || '',
      costModel: ma.meta.costModel,
      warning: ma.meta.warning,
    },
  });
  await mkdir('docs', { recursive: true });
  await writeFile('docs/equity-chart.html', html);
  console.log(`Wrote docs/equity-chart.html (${series.length} series, ${ma.equityCurve.length} bars each)`);
  for (const x of series) {
    console.log(
      `  ${x.label}: end ${fmt$(x.points[x.points.length - 1].equity)} net ${fmtSigned$(x.net)} trades ${x.trades}`,
    );
  }
}

const invoked = process.argv[1] ? process.argv[1].replaceAll('\\', '/').split('/').pop() : '';
const isMain = invoked === 'build-chart.mjs';
if (isMain) main().catch((e) => {
  console.error(`[build-chart] ${e.message}`);
  process.exit(1);
});
