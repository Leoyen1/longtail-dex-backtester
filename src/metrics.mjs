// Metrics: computed from the trade list + equity curve, nothing else.
// Every number the report prints comes from here, so a metric must be
// defined exactly once, in this file, with its formula in the comment.

/**
 * @param {Array<{pnlNet: number, pnlGross: number, fee: number, slippage: number}>} trades
 * @param {Array<number>} equityCurve portfolio value per bar (starting capital = equityCurve[0])
 * @returns {{
 *   tradeCount: number, winRate: number, profitFactor: number,
 *   totalReturnPct: number, grossProfit: number, totalFees: number,
 *   totalSlippage: number, netProfit: number,
 *   maxDrawdownPct: number, sharpe: number,
 *   avgWin: number, avgLoss: number, avgFavourableMove: number,
 *   breakevenMove: number
 * }}
 * TODO (Codex): implement per the brief. Sharpe is annualised with risk-free
 * rate 0; max drawdown is peak-to-trough on the equity curve; win rate counts
 * trades with net PnL > 0. Buy-and-hold comparison lives in report.mjs.
 */
export function computeMetrics(trades, equityCurve) {
  void trades;
  void equityCurve;
  throw new Error("computeMetrics not implemented yet — see the Codex brief.");
}
