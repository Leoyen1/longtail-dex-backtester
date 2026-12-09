// Universe builder: which pools the backtest runs on.
//
// THE point of this project: the universe must include pools that DIED during
// the window (drained, delisted, rugged, migrated) — not just the ones still
// listed today. A universe built from today's listings is survivorship-biased
// and its results are not to be trusted.
//
// Method (see the Codex brief for the full spec):
//   1. Pull historical Solana pool lists for the window from CoinGecko onchain
//      endpoints (pool lists + OHLCV availability), not from today's listings.
//   2. Enrich with DexScreener pairs (liquidity, volume, pair age) and Solana
//      RPC mint/freeze authority.
//   3. Apply the documented inclusion rules (min liquidity at pool start,
//      min bars of history, ...) and RECORD every exclusion with its reason.
//   4. Write the universe to data/universe-<from>-<to>.json so a run is
//      reproducible from the file alone.
//
// Honest limits (must be stated in the README of every run):
//   - Coverage is limited to what CoinGecko's onchain data keeps. Pools that
//     vanished before its coverage window are not in the data.
//   - DexScreener only returns currently existing pairs, so it can enrich but
//     cannot be the source of the dead-pool list.

/**
 * Build the backtest universe for a date window.
 * @param {{from: string, to: string}} window ISO dates, e.g. { from: "2025-01-01", to: "2025-12-01" }
 * @returns {Promise<{pools: Array, excluded: Array<{pool: string, reason: string}>, meta: object}>}
 * TODO (Codex): implement per the brief. Do not ship a universe built from
 * today's listings only — that defeats the project.
 */
export async function buildUniverse(window) {
  void window;
  throw new Error("buildUniverse not implemented yet — see the Codex brief.");
}
