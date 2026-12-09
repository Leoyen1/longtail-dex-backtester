export function validateStrategy(s) {
 const positive=(v)=>Number.isFinite(v)&&v>0;
 const integer=(v)=>Number.isInteger(v)&&v>0;
 if(!s || !s.name || !integer(s.version) || !s.description || !['minute','hour','day'].includes(s.timeframe)) throw Error('Strategy identity, version and timeframe are required');
 if(s.universe?.includeDeadPools!==true || !integer(s.universe.minBars) || !Number.isFinite(s.universe.minLiquidityUsdAtStart) || s.universe.minLiquidityUsdAtStart<0) throw Error('Explicit historical universe rules required');
 if(!positive(s.position?.notionalUsd) || s.position.leverage!==1) throw Error('Only explicit 1x fixed-notional long positions supported');
 if(!Number.isFinite(s.costs?.takerFeeRate)||s.costs.takerFeeRate<0||s.costs.takerFeeRate>=1||!Number.isFinite(s.costs.slippageBps)||s.costs.slippageBps<0||s.costs.slippageBps>=10000) throw Error('Explicit valid costs required');
 const r=s.rules;
 if(!r?.entry || !r.exit || r.stopLossPct!==null || r.takeProfitPct!==null) throw Error('Entry/exit rules and explicit null stops/targets required; stops unsupported');
 if(r.indicator==='sma') {if(r.entry!=='fast SMA crosses above slow SMA on a closed bar'||r.exit!=='fast SMA crosses below slow SMA on a closed bar') throw Error('SMA rule text must match supported execution');if(!integer(r.fastPeriod)||!integer(r.slowPeriod)||r.fastPeriod>=r.slowPeriod) throw Error('Invalid SMA periods');}
 else if(r.indicator==='donchian') {if(r.entry!=='closed close exceeds highest high of preceding 20 bars'||r.exit!=='closed close falls below lowest low of preceding 20 bars'||r.period!==20) throw Error('Donchian v1 supports the explicit 20-bar rule only');if(!integer(r.period)) throw Error('Invalid Donchian period');}
 else throw Error('Unsupported indicator');
 return s;
}
export function signal(bars,i,r) {
 if(r.indicator==='donchian') {
  if(i<r.period) return null;
  const prior=bars.slice(i-r.period,i);
  return bars[i][4]>Math.max(...prior.map(b=>b[2]))?'buy':bars[i][4]<Math.min(...prior.map(b=>b[3]))?'sell':null;
 }
 if(i<r.slowPeriod) return null;
 const mean=(end,n)=>bars.slice(end-n+1,end+1).reduce((a,b)=>a+b[4],0)/n;
 const old=mean(i-1,r.fastPeriod)-mean(i-1,r.slowPeriod), now=mean(i,r.fastPeriod)-mean(i,r.slowPeriod);
 return old<=0&&now>0?'buy':old>=0&&now<0?'sell':null;
}
