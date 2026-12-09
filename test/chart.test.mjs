// Unit tests for the combined equity chart builder (scripts/build-chart.mjs).
// Pure functions only — no network, no data/ reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChartHtml, combineCurves, assertBenchmarkCurve } from '../scripts/build-chart.mjs';

const pts = (start, values) => values.map((equity, i) => ({ timestamp: start + i * 3600, equity }));
const series = [
  { label: 'MA crossover v2', color: '#65dbad', points: pts(1000, [100, 101, 99]), net: -1, trades: 2, winRate: 0.5, sharpe: -0.5, maxDD: 1 },
  { label: 'Donchian breakout v2', color: '#6aa9ff', points: pts(1000, [100, 102, 103]), net: 3, trades: 1, winRate: 1, sharpe: 2, maxDD: 0.5 },
  { label: 'Buy & hold', color: '#e0a458', points: pts(1000, [100, 98, 97]), net: -3, trades: 1, winRate: 0, sharpe: -1, maxDD: 3 },
];
const meta = {
  from: '2026-12-04',
  to: '2026-12-09',
  pools: 8,
  filledBarsTotal: 14,
  deadPoolList: [{ symbol: 'FINE', pool: 'BW5aaT5Mxx', reason: 'Missing start liquidity', statusEvidence: 'reserve $0' }],
  limitations: 'Coverage is limited.',
  costModel: 'Fixed fees.',
  warning: 'In-sample results do not establish future profit.',
};

test('buildChartHtml plots all three series with legend, table and disclaimers', () => {
  const html = buildChartHtml({ series, meta });
  for (const s of series) {
    // Labels are HTML-escaped in the output ('Buy & hold' -> 'Buy &amp; hold').
    const escapedLabel = s.label.replaceAll('&', '&amp;');
    assert.ok(html.includes(escapedLabel), `missing ${s.label}`);
  }
  assert.equal((html.match(/<polyline/g) || []).length, 3, 'three polylines');
  assert.ok(html.includes('In-sample results do not establish future profit.'));
  assert.ok(html.includes('Market data provided by CoinGecko API.'));
  assert.ok(html.includes('Coverage is limited.'));
  assert.ok(html.includes('FINE'));
  assert.ok(html.includes('2026-12-04 to 2026-12-09'));
  // No external resources: no script tags, no http(s) links, no img.
  assert.ok(!html.includes('<script'), 'no scripts');
  assert.ok(!html.includes('http://') && !html.includes('https://'), 'no external URLs');
  assert.ok(!html.includes('<img'), 'no images');
});

test('buildChartHtml escapes injected text', () => {
  const evil = buildChartHtml({
    series: [{ ...series[0], label: '<script>alert(1)</script>' }],
    meta: { ...meta, limitations: '<b>bold</b>' },
  });
  assert.ok(!evil.includes('<script>alert(1)</script>'));
  assert.ok(evil.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(evil.includes('&lt;b&gt;bold&lt;/b&gt;'));
});

test('combineCurves sums per-pool curves point by point', () => {
  const out = combineCurves([
    { equityCurve: pts(1000, [10, 11, 12]) },
    { equityCurve: pts(1000, [20, 21, 22]) },
  ]);
  assert.deepEqual(out.map((p) => p.equity), [30, 32, 34]);
  assert.deepEqual(out.map((p) => p.timestamp), [1000, 4600, 8200]);
});

test('assertBenchmarkCurve accepts an exact recomputation and rejects drift', () => {
  const strategy = pts(1000, [100, 101, 102]);
  const good = pts(1000, [100, 99, 98]);
  assert.equal(assertBenchmarkCurve(good, strategy, -2), 100);
  const wrongEnd = pts(1000, [100, 99, 97]);
  assert.throws(() => assertBenchmarkCurve(wrongEnd, strategy, -2), /ends at/);
  const wrongLen = pts(1000, [100, 99]);
  assert.throws(() => assertBenchmarkCurve(wrongLen, strategy, -2), /length/);
});
