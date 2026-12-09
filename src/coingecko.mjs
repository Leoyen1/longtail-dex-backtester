import './env.mjs';
// CoinGecko Pro API client (Analyst plan key).
//
// The hackathon Analyst key is a Pro-plan key, so it uses the Pro base URL
// and the x-cg-pro-api-key header — NOT the public api.coingecko.com base and
// NOT the x-cg-demo-api-key header used by LongTail Scout's free Demo key.
// Verify against https://docs.coingecko.com/ before shipping.
//
// Endpoints this project needs (verify exact paths/params in the docs):
//   GET /onchain/networks/solana/pools/{pool_address}/ohlcv/{timeframe}
//       Pool OHLCV history (minute/second history from 2021) — the price series.
//   GET /onchain/networks/solana/pools/{pool_address}
//       Pool detail: liquidity, volume, token metadata.
//   GET /onchain/networks/solana/tokens/{token_address}
//       Token detail for universe building.
//   GET /coins/{id}/market_chart/range?vs_currency=usd&from=&to=
//       Coin price/market-cap/volume history — cross-check + buy-and-hold benchmark.
//
// Rate limits on the Analyst plan: 500k calls/month, 500 RPM. Cache OHLCV
// under DATA_DIR so a backtest re-run does not re-download history.
import { COINGECKO_PRO_BASE, CG_KEY, CG_DELAY_MS } from "./config.mjs";
import { fetchJson, sleep } from "./http.mjs";

const headers = CG_KEY ? { "x-cg-pro-api-key": CG_KEY } : {};

async function cg(path) {
  if (!CG_KEY) {
    throw new Error(
      "COINGECKO_API_KEY is not set. Copy .env.example to .env and add your Analyst plan key."
    );
  }
  const data = await fetchJson(`${COINGECKO_PRO_BASE}${path}`, { headers });
  await sleep(CG_DELAY_MS);
  return data;
}

/**
 * Pool OHLCV history. `timeframe` is e.g. "minute", "hour", "day".
 * Verified against the pool OHLCV reference: `aggregate`, `before_timestamp` and
 * `limit` params in the CoinGecko docs, and the response shape (OHLCV rows).
 */
export async function poolOhlcv(poolAddress, timeframe, opts = {}) {
  // include_empty_intervals=true: idle intervals come back at last close,
  // zero volume (the standard way to build a continuous price series).
  // Classification and minBars always judge traded bars only (volume > 0);
  // see classifyStatus in scripts/build-universe.mjs and runBacktest.
  const q = new URLSearchParams({ currency: "usd", token: "base", include_empty_intervals: "true" });
  if (opts.aggregate) q.set("aggregate", String(opts.aggregate));
  if (opts.beforeTimestamp) q.set("before_timestamp", String(opts.beforeTimestamp));
  if (opts.limit) q.set("limit", String(opts.limit));
  const qs = q.toString() ? `?${q.toString()}` : "";
  return cg(`/onchain/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}${qs}`);
}

/** Pool detail (liquidity, volume, token metadata). */
export async function poolDetail(poolAddress) {
  return cg(`/onchain/networks/solana/pools/${poolAddress}`);
}

/** Coin price / market-cap / volume history for a date range (unix seconds). */
export async function marketChartRange(coinId, from, to) {
  return cg(
    `/coins/${encodeURIComponent(coinId)}/market_chart/range` +
      `?vs_currency=usd&from=${from}&to=${to}`
  );
}

export async function tokenDetail(address) { return cg(`/onchain/networks/solana/tokens/${encodeURIComponent(address)}`); }
