// Central configuration for the DEX backtester.
// No secrets here. Env vars (never commit them — see .env.example):
//   COINGECKO_API_KEY — Analyst plan (Pro API) key. Sent as x-cg-pro-api-key.
//   SOLANA_RPC_URL    — Solana JSON-RPC endpoint (default: public mainnet-beta).
//   DATA_DIR          — local cache dir for downloaded OHLCV (default: ./data).

export const COINGECKO_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
export const DEXSCREENER_BASE = "https://api.dexscreener.com";
export const SOLANA_RPC_URL =
  process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

export const CG_KEY = process.env.COINGECKO_API_KEY || "";
export const DATA_DIR = process.env.DATA_DIR || "./data";

// Analyst plan: 500 RPM. Stay well under it; OHLCV is cached so re-runs are cheap.
export const CG_DELAY_MS = 200;
export const DEX_DELAY_MS = 300;
export const RPC_DELAY_MS = 800;

export const FETCH_TIMEOUT_MS = 30000;
export const FETCH_RETRIES = 2;

// Default cost assumptions (overridable per strategy file — and always printed
// next to the results). 0.25% taker fee per side, 0.10% slippage per fill.
export const DEFAULT_TAKER_FEE_RATE = 0.0025;
export const DEFAULT_SLIPPAGE_BPS = 10;
