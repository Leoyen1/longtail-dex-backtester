// Report: prints the run as a console table + JSON, always with the cost
// assumptions and the buy-and-hold comparison next to the headline numbers.
// A report that hides fees, slippage or the benchmark is not acceptable.

/**
 * @param {{summary: object, trades: Array, equityCurve: Array, meta: object}} result
 * @returns {string} human-readable report text
 * TODO (Codex): implement — console table + the assumptions block
 * (taker fee, slippage, window, universe size, dead pools included) +
 * buy-and-hold comparison for the same window. HTML chart output is a
 * stretch goal for Dec 13 (see the brief).
 */
export function renderReport(result) {
  void result;
  throw new Error("renderReport not implemented yet — see the Codex brief.");
}
