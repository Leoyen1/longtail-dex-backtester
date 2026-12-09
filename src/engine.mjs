// Backtest engine: mechanical, bar-by-bar, no lookahead.
//
// Rules (from the backtest skill — see the Codex brief):
//   - Write the strategy rules down exactly before coding them; one change per version.
//   - Signals fire on CLOSED bars only; fills happen at the NEXT bar's open.
//   - Charge the FULL taker fee on every round trip and report gross profit,
//     fees and net profit separately for every version.
//   - Compute the breakeven move from the round-trip fee and compare it with
//     the average favourable move. If breakeven > average move, the economics
//     fail at any leverage — say so in the report.

/** Fee for one round trip (buy + sell) on a notional in USD. */
export function roundTripFee(notionalUsd, takerFeeRate) {
  return notionalUsd * takerFeeRate * 2;
}

/** Slippage cost of one fill on a notional in USD. */
export function slippageCost(notionalUsd, slippageBps) {
  return (notionalUsd * slippageBps) / 10000;
}

/** Breakeven favourable move (in USD on the same notional) for one round trip. */
export function breakevenMove(notionalUsd, takerFeeRate, slippageBps = 0) {
  return roundTripFee(notionalUsd, takerFeeRate) + slippageCost(notionalUsd, slippageBps);
}

/**
 * Run one strategy over one universe + window.
 * @param {{strategy: object, from: string, to: string}} args
 * @returns {Promise<{trades: Array, equityCurve: Array, summary: object}>}
 * TODO (Codex): implement the bar loop per the brief — closed-bar signals,
 * next-bar-open fills, full fee + slippage accounting, per-trade records.
 * A version that trades far more often than the strategy intends, or that
 * wins only because fees were left out, is a bug, not a result.
 */
export async function runBacktest(args) {
  void args;
  throw new Error("runBacktest not implemented yet — see the Codex brief.");
}
