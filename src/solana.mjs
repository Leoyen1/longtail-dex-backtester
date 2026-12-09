import './env.mjs';
import {postJson,fetchJson} from './http.mjs';
import {SOLANA_RPC_URL,DEXSCREENER_BASE} from './config.mjs';
export function parseMintAccount(account) {
 if(!account) return {status:'missing'};
 if(!['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'].includes(account.owner)) return {status:'unsupported-owner'};
 const info=account.data?.parsed?.info;
 if(account.data?.parsed?.type!=='mint'||!info) return {status:'unparsed'};
 return {status:'observed-current',mintAuthority:info.mintAuthority??null,freezeAuthority:info.freezeAuthority??null,decimals:info.decimals,token2022:account.owner.startsWith('Tokenz'),note:'Current authority state; not historical safety or a safety guarantee'};
}
export async function enrichMints(mints) {
 const out={};const unique=[...new Set(mints.filter(Boolean))];
 for(let i=0;i<unique.length;i+=100) {
 const batch=unique.slice(i,i+100);
 try {
 const data=await postJson(SOLANA_RPC_URL,{jsonrpc:'2.0',id:1,method:'getMultipleAccounts',params:[batch,{encoding:'jsonParsed',commitment:'finalized'}]});
 if(data.error||data.result?.value?.length!==batch.length) throw Error('RPC unavailable');
 batch.forEach((mint,j)=>{out[mint]={...parseMintAccount(data.result.value[j]),slot:data.result.context.slot};});
 }catch {batch.forEach(mint=>{out[mint]={status:'unavailable'};});}
 }
 return out;
}
export async function enrichPairs(mint) {
 try {const data=await fetchJson(`${DEXSCREENER_BASE}/latest/dex/tokens/${encodeURIComponent(mint)}`);return {status:'observed-current',pairs:(data.pairs??[]).filter(p=>p.chainId==='solana').map(p=>({address:p.pairAddress,liquidity:p.liquidity,volume:p.volume,createdAt:p.pairCreatedAt})),note:'Current-only enrichment, never historical membership or liquidity'};}catch{return {status:'unavailable'};}
}
