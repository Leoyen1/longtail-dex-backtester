import '../src/env.mjs';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
const key=process.env.COINGECKO_API_KEY;
const base=key?'https://pro-api.coingecko.com/api/v3':'https://api.geckoterminal.com/api/v2';
const pool='58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const path=`/onchain/networks/solana/pools/${pool}/ohlcv/hour`;
const url=base+(key?path:path.replace('/onchain',''))+'?aggregate=1&limit=300&currency=usd&token=base&include_empty_intervals=false';
const response=await fetch(url,{headers:key?{'x-cg-pro-api-key':key}:{},signal:AbortSignal.timeout(30000)});
if(!response.ok) {console.log('OHLCV HTTP status:',response.status);process.exitCode=1;} else {
const data=await response.json();const bars=data?.data?.attributes?.ohlcv_list?.filter(b=>b[0]+3600<=Math.floor(Date.now()/1000));
if(!bars?.length) throw Error('No bars returned');
await mkdir('test/fixtures',{recursive:true});await mkdir('data',{recursive:true});
const fixture={label:'Real API sample; selected current pool, NOT a historical universe or unbiased demo',source:url,pool,network:'solana',fetchedAt:new Date().toISOString(),bars};
await writeFile('test/fixtures/sample-ohlcv.json',JSON.stringify(fixture,null,2));await writeFile('data/first-fetch.json',JSON.stringify(fixture,null,2));
const from=Math.min(...bars.map(b=>b[0])),to=Math.max(...bars.map(b=>b[0]))+3600;
const hash=createHash('sha256').update(JSON.stringify({pool,timeframe:'hour',from,to,token:'base',currency:'usd'})).digest('hex');
await writeFile('data/ohlcv-'+hash+'.json',JSON.stringify([...bars].sort((a,b)=>a[0]-b[0])));console.log(`Saved ${bars.length} real bars; credential not logged`);
}

