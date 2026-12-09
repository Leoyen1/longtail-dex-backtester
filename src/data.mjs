import './env.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DATA_DIR } from './config.mjs';
import { poolOhlcv } from './coingecko.mjs';
export const seconds = {minute:60,hour:3600,day:86400};
export function validateBars(rows) {
 if (!Array.isArray(rows)) throw Error('OHLCV rows must be an array');
 const bars = rows.map(r => {
  if (!Array.isArray(r) || r.length !== 6 || !r.every(Number.isFinite) || r[0] < 0 || r.slice(1,5).some(v=>v<=0) || r[5]<0 || r[2]<Math.max(r[1],r[3],r[4]) || r[3]>Math.min(r[1],r[2],r[4])) throw Error('Invalid OHLCV bar');
  return [...r];
 }).sort((a,b)=>a[0]-b[0]);
 if (bars.some((b,i)=>i && b[0]===bars[i-1][0])) throw Error('Duplicate OHLCV timestamp');
 return bars;
}
export async function loadBars(pool,timeframe,from,to) {
 const key=createHash('sha256').update(JSON.stringify({pool,timeframe,from,to,token:'base',currency:'usd'})).digest('hex');
 await mkdir(DATA_DIR,{recursive:true}); const path=`${DATA_DIR}/ohlcv-${key}.json`;
 try { return validateBars(JSON.parse(await readFile(path,'utf8'))); } catch(e) {if(e.code!=='ENOENT') throw e;}
 let before=to, rows=[];
 while(before>from) {
  const result=await poolOhlcv(pool,timeframe,{beforeTimestamp:before,limit:1000,aggregate:1});
  const page=validateBars(result?.data?.attributes?.ohlcv_list);
  if(!page.length) break;
  rows.push(...page.filter(b=>b[0]>=from && b[0]+seconds[timeframe]<=to));
  if(page[0][0]>=before) throw Error('OHLCV pagination did not advance');
  before=page[0][0];
 }
 rows=validateBars([...new Map(rows.map(b=>[b[0],b])).values()]);
 await writeFile(path,JSON.stringify(rows)); return rows;
}
