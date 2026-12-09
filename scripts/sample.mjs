import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {simulatePool} from '../src/engine.mjs';
import {validateStrategy} from '../src/strategy.mjs';
import {computeMetrics} from '../src/metrics.mjs';
import {renderReport,renderHtml} from '../src/report.mjs';
import {limitations} from '../src/universe.mjs';
const fixture=JSON.parse(await readFile(new URL('../test/fixtures/sample-ohlcv.json',import.meta.url)));
await mkdir('data',{recursive:true});
for(const name of ['ma-crossover','donchian-breakout']) {
 const strategy=validateStrategy(JSON.parse(await readFile(new URL(`../strategies/${name}.json`,import.meta.url))));
 const run=simulatePool(fixture.bars,strategy,fixture.pool),hold=simulatePool(fixture.bars,strategy,fixture.pool,{benchmark:true});
 const result={summary:computeMetrics(run.trades,run.equityCurve),benchmark:computeMetrics(hold.trades,hold.equityCurve),trades:run.trades,equityCurve:run.equityCurve,meta:{mode:'sample-diagnostic-only',from:new Date(Math.min(...fixture.bars.map(b=>b[0]))*1000).toISOString(),to:new Date((Math.max(...fixture.bars.map(b=>b[0]))+3600)*1000).toISOString(),strategy,universeSize:1,deadPoolCount:0,unknownStatusCount:1,excluded:[],attribution:'Market data provided by CoinGecko API',source:fixture.source,costModel:'Fixed entry-notional fees and slippage per side; initial cash $2,007 per pool; liquidation at last open',warning:'SAMPLE DIAGNOSTIC ONLY: selected current pool; survivorship-biased. Not a historical-universe performance result. No profit claim.',universe:{limitations}}};
 await writeFile(`data/sample-${name}.json`,JSON.stringify(result,null,2));await writeFile(`data/sample-${name}.html`,renderHtml(result));console.log(renderReport(result));
}
