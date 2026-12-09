import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
test('CLI end-to-end uses cached OHLCV offline and preserves dead-pool membership; missing/dead data exclusion audited',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'longtail-e2e-'));
 try {
 const fixture=JSON.parse(await readFile(new URL('fixtures/sample-ohlcv.json',import.meta.url)));
 const sorted=[...fixture.bars].sort((a,b)=>a[0]-b[0]);
 // Actual observed API rows cropped to complete UTC days, synthetic manifest solely for integration testing.
 const from=Math.ceil(sorted[0][0]/86400)*86400,to=Math.floor((sorted.at(-1)[0]+3600)/86400)*86400;
 const fromDate=new Date(from*1000).toISOString().slice(0,10),toDate=new Date(to*1000).toISOString().slice(0,10);
 const rows=sorted.filter(b=>b[0]>=from&&b[0]+3600<=to);
 const pool=fixture.pool;
 for(const address of [pool,'missing-test-pool']) {
 const key=createHash('sha256').update(JSON.stringify({pool:address,timeframe:'hour',from,to,token:'base',currency:'usd'})).digest('hex');
 await writeFile(join(dir,`ohlcv-${key}.json`),JSON.stringify(address===pool?rows:[]));
 }
 const manifest={network:'solana',observedAt:fromDate,source:{kind:'historical-snapshot',url:'https://example.test/synthetic-test-manifest',description:'NOT a real historical membership source: integration test only'},pools:[pool,'missing-test-pool'].map(address=>({address,liquidityUsdAtStart:20000,liquidityObservedAt:fromDate,statusAtEnd:'dead',statusObservedAt:toDate,statusEvidence:'Synthetic TEST ONLY status'}))};
 const manifestFile=join(dir,'manifest.json');await writeFile(manifestFile,JSON.stringify(manifest));
 const env={...process.env,DATA_DIR:dir,UNIVERSE_FILE:manifestFile,COINGECKO_API_KEY:'',ENRICH_CURRENT:'0'};
 for(const strategy of ['ma-crossover','donchian-breakout']) {
 const output=join(dir,`${strategy}.json`),args=['src/cli.mjs','--strategy',`strategies/${strategy}.json`,'--from',fromDate,'--to',toDate,'--out',output];
 const first=await exec(process.execPath,args,{env});assert.match(first.stdout,/Market data provided by CoinGecko API/);
 const result=JSON.parse(await readFile(output));assert.equal(result.meta.deadPoolCount,1);assert.equal(result.meta.universeSize,1);assert.equal(result.meta.excluded.length,1);assert.match(result.meta.excluded[0].reason,/Insufficient/);
 assert.ok(Array.isArray(result.meta.deadPoolList));
 assert.equal(typeof result.meta.filledBarsTotal,'number');
 assert.ok(Math.abs(result.summary.netProfit-result.summary.grossProfit+result.summary.totalFees+result.summary.totalSlippage)<1e-8);
 const second=await exec(process.execPath,args,{env});assert.equal(first.stdout,second.stdout);
 }
 env.UNIVERSE_FILE=join(dir,'absent.json');await assert.rejects(exec(process.execPath,['src/cli.mjs','--strategy','strategies/ma-crossover.json','--from',fromDate,'--to',toDate],{env}),/Historical pool manifest required/);
 } finally {await rm(dir,{recursive:true});}
});
