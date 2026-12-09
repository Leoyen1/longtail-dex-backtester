import './env.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validateStrategy,signal} from './strategy.mjs';
import {buildUniverse} from './universe.mjs';
import {loadBars,validateBars,seconds} from './data.mjs';
import {computeMetrics} from './metrics.mjs';
import {renderReport,renderHtml} from './report.mjs';
import {DATA_DIR} from './config.mjs';
export function roundTripFee(n,r){return n*r*2;}
export function slippageCost(n,b){return n*b/10000;}
export function breakevenMove(n,r,b=0){return roundTripFee(n,r)+slippageCost(n,b);}
export function tradeRecord(entry,exit,s,pool) {
 const n=s.position.notionalUsd, quantity=n/entry.price,pnlGross=quantity*(exit.price-entry.price);
 // Fixed-notional cost model: both fee legs and both slippage legs charged on entry notional.
 const fee=roundTripFee(n,s.costs.takerFeeRate),slippage=2*slippageCost(n,s.costs.slippageBps);
 return {pool,entryBar:entry.timestamp,exitBar:exit.timestamp,entryPrice:entry.price,exitPrice:exit.price,size:quantity,notionalUsd:n,fee,slippage,pnlGross,pnlNet:pnlGross-fee-slippage,favourableMove:Math.max(0,pnlGross),breakeven:breakevenMove(n,s.costs.takerFeeRate,2*s.costs.slippageBps),reason:exit.reason};
}
export function simulatePool(rows,s,pool='pool',{benchmark=false}={}) {
 const bars=validateBars(rows);
 if(bars.length<2) throw Error('At least two bars required');
 const n=s.position.notionalUsd,reserve=breakevenMove(n,s.costs.takerFeeRate,2*s.costs.slippageBps),capital=2*n+reserve;
 let entry=null,realized=0; const trades=[],equityCurve=[{timestamp:bars[0][0],equity:capital}];
 // Last observed bar's open is a scheduled liquidation, known before the run. Last close never fills.
 for(let i=0;i<bars.length;i++) {
  const b=bars[i],decision=i?signal(bars,i-1,s.rules):null;
  if(entry&&(i===bars.length-1||(!benchmark&&decision==='sell'))) {
   const t=tradeRecord(entry,{timestamp:b[0],price:b[1],reason:i===bars.length-1?'scheduled-window-exit':'signal'},s,pool);trades.push(t);realized+=t.pnlNet;entry=null;
  } else if(!entry&&i<bars.length-1&&(benchmark?i===0:decision==='buy')&&capital+realized>=n+reserve) entry={timestamp:b[0],price:b[1]};
  const mark=entry?n*(b[4]/entry.price-1)-reserve:0;
  equityCurve.push({timestamp:b[0]+seconds[s.timeframe],equity:capital+realized+mark});
 }
 return {trades,equityCurve,capital};
}
export async function runBacktest(args) {
 const raw=typeof args.strategy==='string'?await readFile(args.strategy,'utf8'):JSON.stringify(args.strategy),s=validateStrategy(JSON.parse(raw));
 const from=Date.parse(args.from)/1000,to=Date.parse(args.to)/1000,step=seconds[s.timeframe];
 if(!Number.isFinite(from)||!Number.isFinite(to)) throw Error('Valid UTC dates required');
 if(new Date(from*1000).toISOString().slice(0,10)!==args.from || new Date(to*1000).toISOString().slice(0,10)!==args.to || !/^\d{4}-\d{2}-\d{2}$/.test(args.from)||!/^\d{4}-\d{2}-\d{2}$/.test(args.to)||!Number.isFinite(from)||!Number.isFinite(to)||to<=from) throw Error('Valid increasing UTC dates required');
 const universe=await buildUniverse(args,s.universe),runs=[],bench=[];
 for(const p of universe.pools) {
  // Network/auth failures abort; they must not silently shrink the universe.
  const bars=await loadBars(p.address,s.timeframe,from,to); // filled (interior gaps only)
  const filledCount=bars.filter(b=>b[5]===0).length;
  const tradedCount=bars.length-filledCount;
  let reason=tradedCount<s.universe.minBars?'Insufficient OHLCV history (traded bars)':bars[0]?.[0]!==from||bars.at(-1)?.[0]+step!==to?'Incomplete window; no assumed liquidation for dead or missing pools':bars.some((b,i)=>i&&b[0]-bars[i-1][0]!==step)?'Non-contiguous series after fill (bug)':null;
  if(reason){universe.excluded.push({pool:p.address,reason,statusAtEnd:p.statusAtEnd??null,statusEvidence:p.statusEvidence??null,snapshotSymbol:p.snapshotSymbol??null});continue;}
  runs.push({...simulatePool(bars,s,p.address),pool:{...p,filledBars:filledCount,tradedBars:tradedCount}});bench.push(simulatePool(bars,s,p.address,{benchmark:true}));
 }
 universe.pools=runs.map(r=>r.pool);
 // Dead pools that were excluded, listed with evidence instead of hidden;
 // and the per-pool filled-bar counts the report prints.
 const deadPoolList=universe.excluded.filter(e=>e.statusAtEnd==='dead').map(e=>({pool:e.pool,symbol:e.snapshotSymbol??null,reason:e.reason,statusEvidence:e.statusEvidence??null}));
 const filledBarsTotal=runs.reduce((a,r)=>a+(r.pool.filledBars||0),0);
 const filledBarsByPool=runs.map(r=>({address:r.pool.address,symbol:r.pool.snapshotSymbol??null,filledBars:r.pool.filledBars||0,tradedBars:r.pool.tradedBars||0}));
 await writeFile(`${DATA_DIR}/universe-${args.from}-${args.to}.json`,JSON.stringify(universe,null,2));
 if(!runs.length) throw Error('No eligible historical pools; see universe exclusion log. No performance result generated.');
 const combine=(items)=>items[0].equityCurve.map((p,i)=>({timestamp:p.timestamp,equity:items.reduce((a,r)=>a+r.equityCurve[i].equity,0)}));
 const trades=runs.flatMap(r=>r.trades),equityCurve=combine(runs),summary=computeMetrics(trades,equityCurve,{barSeconds:step});
 const benchmark=computeMetrics(bench.flatMap(r=>r.trades),combine(bench),{barSeconds:step});
 const result={summary,trades,equityCurve,benchmark,meta:{from:args.from,to:args.to,strategy:s,strategyHash:createHash('sha256').update(raw).digest('hex'),universeSize:runs.length,deadPoolCount:universe.pools.filter(p=>p.statusAtEnd==='dead').length,unknownStatusCount:universe.pools.filter(p=>p.statusAtEnd==='unknown').length,universe:universe.meta,excluded:universe.excluded,deadPoolList,filledBarsTotal,filledBarsByPool,attribution:'Market data provided by CoinGecko API',costModel:'Fixed entry-notional fees and slippage on each side; exit at final bar open; equal independent pool sleeves; no compounding',warning:summary.tradeCount===0?'No trades; economics unassessed':summary.breakevenMove>summary.avgFavourableMove?'Economics fail at any leverage under these fixed cost assumptions: breakeven exceeds average favourable move.':'In-sample results do not establish future profit.'}};
 await mkdir(DATA_DIR,{recursive:true});const hash=result.meta.strategyHash.slice(0,12),path=`${DATA_DIR}/report-${s.name}-v${s.version}-${hash}-${args.from}-${args.to}`;
 await writeFile(`${path}.json`,JSON.stringify(result,null,2));await writeFile(`${path}.html`,renderHtml(result));console.log(renderReport(result));return result;
}
