export function renderReport(r) {
 const c=r.meta.strategy.costs;
 const filledTotal=r.meta.filledBarsTotal??0;
 const fills=r.meta.filledBarsByPool??[];
 const filledPools=fills.filter(p=>p.filledBars>0).length;
 const deadList=r.meta.deadPoolList??[];
 const label=(p)=>p.symbol?`${p.symbol} (${String(p.address).slice(0,8)})`:String(p.address).slice(0,8);
 return [`LongTail DEX Backtester | ${r.meta.from} to ${r.meta.to} (UTC, end exclusive)`,r.meta.attribution,
 `Taker ${(c.takerFeeRate*100).toFixed(3)}% per side | Slippage ${c.slippageBps} bps per side | ${r.meta.costModel}`,
 `Pools ${r.meta.universeSize}; dead ${r.meta.deadPoolCount}; unknown ${r.meta.unknownStatusCount}; excluded ${r.meta.excluded.length}; filled bars ${filledTotal} across ${filledPools} pools (idle hours at last close, zero volume)`,
 'Metric                       Strategy           Buy & hold',
 ...Object.keys(r.summary).map(k=>`${k.padEnd(28)} ${String(r.summary[k]===null?'undefined':r.summary[k].toFixed(4)).padEnd(18)} ${r.benchmark[k]===null?'undefined':r.benchmark[k].toFixed(4)}`),
 'Filled bars by pool:',
 ...(fills.length?fills.map(p=>`  ${label(p)}: ${p.filledBars} filled / ${p.filledBars+p.tradedBars} total bars`):['  (none)']),
 'Dead pools excluded, with evidence:',
 ...(deadList.length?deadList.map(d=>`  ${d.symbol?`${d.symbol} `:''}${String(d.pool).slice(0,8)}: ${d.reason}; evidence: ${String(d.statusEvidence||'').slice(0,200)}`):['  (none)']),
 r.meta.warning, r.summary.tradeCount && r.summary.breakevenMove>r.summary.avgFavourableMove?'Economics fail at any leverage under these fixed cost assumptions: breakeven exceeds average favourable move.':'In-sample observations do not establish future profit.',r.meta.universe.limitations,'In-sample only. Idle hours are filled at last close, zero volume (no fabricated prices); pools with no traded bars are excluded and listed above; this can still bias measured returns.'].join('\n');
}
export function renderHtml(r) {
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const values=r.equityCurve.map(p=>p.equity),low=Math.min(...values),span=Math.max(...values)-low||1;
 const points=values.map((v,i)=>`${20+i/Math.max(1,values.length-1)*960},${260-(v-low)/span*230}`).join(' ');
 return `<!doctype html><html lang="en"><meta charset="utf-8"><title>LongTail backtest</title><style>body{background:#101c2a;color:#e6eef8;font:16px system-ui;margin:40px}pre{white-space:pre-wrap;line-height:1.6}svg{width:100%;max-width:1100px;border:1px solid #577}</style><h1>LongTail DEX Backtester</h1><p>Net portfolio equity (USD), chronological UTC bars. Market data provided by CoinGecko API.</p><svg viewBox="0 0 1000 300" role="img" aria-label="Net equity curve"><polyline fill="none" stroke="#65dbad" stroke-width="2" points="${points}"/><text x="20" y="290" fill="white">Min $${low.toFixed(2)} / Max $${Math.max(...values).toFixed(2)}</text></svg><pre>${escape(renderReport(r))}</pre></html>`;
}
