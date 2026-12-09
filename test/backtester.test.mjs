import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateStrategy,signal} from '../src/strategy.mjs';
import {validateBars} from '../src/data.mjs';
import {simulatePool,tradeRecord,runBacktest} from '../src/engine.mjs';
import {computeMetrics} from '../src/metrics.mjs';
import {buildUniverse} from '../src/universe.mjs';
import {parseMintAccount} from '../src/solana.mjs';
import {renderReport,renderHtml} from '../src/report.mjs';
const strategy=JSON.parse(await readFile(new URL('../strategies/ma-crossover.json',import.meta.url)));
const sample=JSON.parse(await readFile(new URL('fixtures/sample-ohlcv.json',import.meta.url)));
const tiny={...structuredClone(strategy),rules:{...strategy.rules,fastPeriod:1,slowPeriod:2}};
const bars=[3,2,4,5,1,2,4].map((c,i)=>[i*3600,c,c,c,c,100]);
test('mandatory strategy numbers, costs, stops and leverage fail closed',()=>{
 assert.equal(validateStrategy(strategy),strategy);
 for(const edit of [s=>delete s.costs.slippageBps,s=>s.position.leverage=2,s=>s.rules.stopLossPct=0.1,s=>s.universe.includeDeadPools=false,s=>s.rules.fastPeriod=0]) {const s=structuredClone(strategy);edit(s);assert.throws(()=>validateStrategy(s));}
});
test('bar validation sorts without mutating and rejects duplicates and invalid ranges',()=>{
 assert.deepEqual(validateBars([...bars].reverse()),bars);
 assert.throws(()=>validateBars([bars[0],bars[0]]));assert.throws(()=>validateBars([[0,2,1,1,2,0]]));
});
test('SMA signal only uses closed prefix and next-open execution',()=>{
 assert.equal(signal(bars,2,tiny.rules),'buy');
 const run=simulatePool(bars,tiny);
 assert.equal(run.trades[0].entryBar,bars[3][0]);assert.equal(run.trades[0].entryPrice,bars[3][1]);
 assert.equal(run.trades[0].exitBar,bars[5][0]);
 const changed=structuredClone(bars);changed[6]=[21600,200,200,200,200,100];
 assert.deepEqual(simulatePool(changed,tiny).trades[0],run.trades[0]);
});
test('Donchian uses preceding highs and lows, excluding signal bar',()=>{
 assert.equal(signal(bars,2,{indicator:'donchian',period:2}),'buy');
 assert.equal(signal(bars,4,{indicator:'donchian',period:2}),'sell');
});
test('round trip reconciles both fees and both slippage legs',()=>{
 const t=tradeRecord({timestamp:0,price:10},{timestamp:1,price:11,reason:'test'},strategy,'pool');
 assert.equal(t.pnlGross,100);assert.equal(t.fee,5);assert.equal(t.slippage,2);assert.equal(t.pnlNet,93);assert.equal(t.breakeven,7);
 const run=simulatePool(bars,tiny);assert.ok(Math.abs(run.equityCurve.at(-1).equity-run.capital-run.trades.reduce((n,t)=>n+t.pnlNet,0))<1e-8);
});
test('metrics: hand computed return, drawdown, profit factor, net and sample Sharpe',()=>{
 const trades=[{pnlGross:12,fee:1,slippage:1,pnlNet:10,favourableMove:12,breakeven:2},{pnlGross:-3,fee:1,slippage:1,pnlNet:-5,favourableMove:0,breakeven:2}];
 const m=computeMetrics(trades,[100,110,105],{barSeconds:86400});
 assert.equal(m.netProfit,5);assert.ok(Math.abs(m.totalReturnPct-5)<1e-10);assert.equal(m.winRate,0.5);assert.equal(m.profitFactor,2);assert.ok(Math.abs(m.maxDrawdownPct-100*5/110)<1e-10);
 const a=.1,b=105/110-1,mean=(a+b)/2,sd=Math.sqrt(((a-mean)**2+(b-mean)**2));assert.ok(Math.abs(m.sharpe-mean/sd*Math.sqrt(365))<1e-10);
 assert.equal(m.avgWin,10);assert.equal(m.avgLoss,-5);assert.equal(m.avgFavourableMove,6);assert.equal(m.breakevenMove,2);
 assert.equal(computeMetrics([],[100,100]).sharpe,null);assert.equal(computeMetrics([],[100]).profitFactor,null);
});
test('real API fixture runs both strategies and buy-and-hold with full reconciliation',async()=>{
 assert.ok(sample.bars.length>=200);assert.ok(sample.source.startsWith('https://'));assert.match(sample.label,/NOT/);
 for(const file of ['ma-crossover','donchian-breakout']) {
 const s=validateStrategy(JSON.parse(await readFile(new URL(`../strategies/${file}.json`,import.meta.url))));
 for(const benchmark of [false,true]) {const run=simulatePool(sample.bars,s,sample.pool,{benchmark});const m=computeMetrics(run.trades,run.equityCurve);assert.ok(Math.abs(m.grossProfit-m.totalFees-m.totalSlippage-m.netProfit)<1e-8);assert.ok(Math.abs(run.equityCurve.at(-1).equity-run.capital-m.netProfit)<1e-8);}
 }
});
test('historical membership rejects current snapshots, retains dead and records exclusions',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'longtail-')),prior=process.env.UNIVERSE_FILE;process.env.UNIVERSE_FILE=join(dir,'manifest.json');
 const p={address:'test-pool',liquidityUsdAtStart:20000,liquidityObservedAt:'2025-01-01',statusAtEnd:'dead',statusObservedAt:'2025-01-02',statusEvidence:'synthetic test evidence'};
 const manifest={network:'solana',observedAt:'2025-01-01',source:{kind:'historical-snapshot',url:'https://example.test/archive',description:'Synthetic test only'},pools:[p,{...p,address:'low',liquidityUsdAtStart:0}]};
 try {await writeFile(process.env.UNIVERSE_FILE,JSON.stringify(manifest));const u=await buildUniverse({from:'2025-01-01',to:'2025-01-02'},strategy.universe);assert.equal(u.pools[0].statusAtEnd,'dead');assert.equal(u.excluded.length,1);
 manifest.observedAt='2026-01-01';await writeFile(process.env.UNIVERSE_FILE,JSON.stringify(manifest));await assert.rejects(()=>buildUniverse({from:'2025-01-01',to:'2025-01-02'},strategy.universe),/historical snapshot/);
 }finally{if(prior===undefined)delete process.env.UNIVERSE_FILE;else process.env.UNIVERSE_FILE=prior;await rm(dir,{recursive:true});}
});
test('mint parsing distinguishes missing, unsupported, unparsed and current authority',()=>{
 assert.equal(parseMintAccount(null).status,'missing');assert.equal(parseMintAccount({owner:'bad'}).status,'unsupported-owner');
 const owner='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';assert.equal(parseMintAccount({owner}).status,'unparsed');assert.equal(parseMintAccount({owner,data:{parsed:{type:'mint',info:{mintAuthority:null,freezeAuthority:'a',decimals:6}}}}).freezeAuthority,'a');
});
test('reports include costs, limitations, attribution and escape HTML',()=>{
 const summary=computeMetrics([],[100,100]),r={summary,benchmark:summary,equityCurve:[{equity:100}],meta:{strategy,from:'2025-01-01',to:'2025-01-02',costModel:'fixed',universeSize:1,deadPoolCount:0,unknownStatusCount:0,excluded:[],attribution:'Market data provided by CoinGecko API',warning:'<script>',universe:{limitations:'limited'}}};
 assert.match(renderReport(r),/Slippage 10 bps per side/);assert.match(renderHtml(r),/&lt;script&gt;/);assert.match(renderHtml(r),/CoinGecko API/);
});
