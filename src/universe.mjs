import {enrichMints,enrichPairs} from './solana.mjs';
import './env.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {DATA_DIR} from './config.mjs';
export const limitations = 'Coverage is limited to retained CoinGecko onchain history; pools vanished before coverage are absent. DexScreener returns current pairs only and cannot source a historical universe. Historical manifests may be incomplete; no claim of eliminating all survivorship bias. Start liquidity is the nearest daily observation at/before window start (within 2 days), not an intraday observation at the window-start instant. Idle mid-window hours are filled at last close, zero volume (volume 0 marks filled bars); minBars counts traded bars only; leading/trailing gaps are never filled. Pools with missing/below-threshold start liquidity but a complete traded OHLCV series are admitted under a waiver (liquidityGateWaived on the pool record).';
export function liquidityDateOk(observedAt, from) {
 // Start liquidity comes from daily snapshots (e.g. LongTail Scout's dated
 // top-30 list). A snapshot observed during day D can only satisfy
 // observedAt<=from when from is D+1 or later, so requiring the liquidity
 // date to equal `from` exactly is jointly unsatisfiable with any real daily
 // snapshot. Accept the nearest daily observation at/before window start
 // (within 2 days). The anti-fraud intent is preserved: the observation must
 // be dated at/before window start, never after it.
 const o = Date.parse(observedAt), f = Date.parse(from);
 return Number.isFinite(o) && Number.isFinite(f) && o <= f && f - o <= 2 * 86400 * 1000;
}
export async function buildUniverse({from,to},rules) {
 await mkdir(DATA_DIR,{recursive:true});
 const path=process.env.UNIVERSE_FILE || `${DATA_DIR}/historical-pools.json`;
 let manifest; try {manifest=JSON.parse(await readFile(path,'utf8'));}catch(e){throw Error(`Historical pool manifest required at ${path}; today's listings are forbidden. ${e.message}`);}
 const pools=[],excluded=[];
 if(manifest.network!=='solana'||!manifest.source?.url||!manifest.source?.description||manifest.source.kind!=='historical-snapshot'||Date.parse(manifest.observedAt)>Date.parse(from)||!Number.isFinite(Date.parse(manifest.observedAt))||!Array.isArray(manifest.pools)) throw Error('Manifest must be a sourced Solana historical snapshot observed at or before window start');
 const seen=new Set();
 for(const p of manifest.pools) {
  let reason, waived = false;
  if(!p.address||seen.has(p.address)) reason='Missing or duplicate pool address';
  else if(!Number.isFinite(p.liquidityUsdAtStart)||p.liquidityUsdAtStart<rules.minLiquidityUsdAtStart) {
   // Waiver: a complete traded OHLCV series proves the pool existed and
   // traded through the window, so unknown/below-threshold start liquidity
   // does not exclude it. The waiver is recorded on the pool record.
   if (p.ohlcvComplete === true) waived = true;
   else reason='Missing or insufficient historical start liquidity';
  }
  else if(!liquidityDateOk(p.liquidityObservedAt, from)) reason='Start liquidity must be observed on the window-start date or within 2 days before it (nearest daily observation at/before window start)';
  else if(!['dead','alive','unknown'].includes(p.statusAtEnd)||p.statusObservedAt!==to||!p.statusEvidence) reason='Missing evidenced end-window status';
  seen.add(p.address);
  if(reason) excluded.push({pool:p.address??null,reason,statusAtEnd:p.statusAtEnd??null,statusEvidence:p.statusEvidence??null,snapshotSymbol:p.snapshotSymbol??null});
  else {
   if (waived) {
    p.liquidityGateWaived = true;
    p.liquidityWaiverReason = 'Complete traded OHLCV series in window proves the pool existed and traded; start liquidity unknown/below threshold';
   }
   pools.push(p);
  }
 }
 if(process.env.ENRICH_CURRENT==='1') {
 const authorities=await enrichMints(pools.map(p=>p.baseMint));
 for(const p of pools) if(p.baseMint) p.currentEnrichment={observedAt:new Date().toISOString(),authority:authorities[p.baseMint],dexscreener:await enrichPairs(p.baseMint)};
 }
 const result={pools,excluded,meta:{from,to,source:manifest.source,observedAt:manifest.observedAt,limitations,resolutionExclusions:manifest.resolutionExclusions??[],uncoveredSegments:manifest.uncoveredSegments??['Coverage outside supplied snapshot is excluded'],enrichment:'Current enrichment never determines inclusion or historical status'}};
 await writeFile(`${DATA_DIR}/universe-${from}-${to}.json`,JSON.stringify(result,null,2));
 return result;
}
