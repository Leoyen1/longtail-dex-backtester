// Every metric uses net, marked-to-market portfolio equity; risk-free rate = 0.
export function computeMetrics(trades,equityCurve,{barSeconds=3600}={}) {
 const sum=(key)=>trades.reduce((a,t)=>a+t[key],0), wins=trades.filter(t=>t.pnlNet>0),losses=trades.filter(t=>t.pnlNet<0);
 const avg=(a,key)=>a.length?a.reduce((n,t)=>n+t[key],0)/a.length:0;
 const values=equityCurve.map(p=>typeof p==='number'?p:p.equity);
 if(!values.length||values.some(v=>!Number.isFinite(v))) throw Error('Finite nonempty equity curve required');
 let peak=values[0],dd=0; for(const v of values){peak=Math.max(peak,v);dd=Math.max(dd,peak>0?(peak-v)/peak:0);}
 // Simple bar returns r_t=E_t/E_(t-1)-1; sample standard deviation, sqrt(365*86400/barSeconds).
 const returns=values.slice(1).map((v,i)=>values[i]>0?v/values[i]-1:0),mean=returns.length?returns.reduce((a,b)=>a+b,0)/returns.length:0;
 const variance=returns.length>1?returns.reduce((a,b)=>a+(b-mean)**2,0)/(returns.length-1):0;
 const winTotal=wins.reduce((a,t)=>a+t.pnlNet,0),lossTotal=-losses.reduce((a,t)=>a+t.pnlNet,0);
 return {tradeCount:trades.length,winRate:trades.length?wins.length/trades.length:0,
 // Profit factor=sum(net wins)/abs(sum(net losses)); undefined ratios represented by null.
 profitFactor:lossTotal?winTotal/lossTotal:null,totalReturnPct:values[0]>0?(values.at(-1)/values[0]-1)*100:0,
 grossProfit:sum('pnlGross'),totalFees:sum('fee'),totalSlippage:sum('slippage'),netProfit:sum('pnlNet'),
 maxDrawdownPct:dd*100,sharpe:variance>0?mean/Math.sqrt(variance)*Math.sqrt(365*86400/barSeconds):null,
 avgWin:avg(wins,'pnlNet'),avgLoss:avg(losses,'pnlNet'),
 // Favourable move is max(0, realised gross move) in USD, not intrabar highs.
 avgFavourableMove:avg(trades,'favourableMove'),breakevenMove:avg(trades,'breakeven')};
}
