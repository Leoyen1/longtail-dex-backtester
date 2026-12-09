# LongTail DEX Backtester

Read-only Solana DEX strategy research for the Superteam × CoinGecko Long Tail Trading track. Node.js >=18, plain ESM, no dependencies or build step. No wallet, signing or live trading. Market data provided by CoinGecko API.

**Status:** engine, two strategies, cost accounting, metrics, JSON/HTML reports, pagination/cache and historical-manifest validation implemented. A real 300-bar sample is included. A verified historical pool archive has **not** been supplied: full historical-universe results are blocked until it is available. This project does not yet demonstrate elimination of survivorship bias. Current pool lists cannot solve this.

## Run from a clean clone (no key needed)

```sh
git clone https://github.com/Leoyen1/longtail-dex-backtester.git
cd longtail-dex-backtester
npm test
npm run sample
```

`sample` runs both strategies on the checked-in **real** CoinGecko OHLCV fixture and writes `data/sample-*.json` and self-contained `data/sample-*.html`. Open either HTML file in your browser. These are clearly labelled **sample diagnostics on a selected current pool**, not unbiased strategy evidence. The fixture records its API URL, pool, fetch time and actual timestamps; its dates are the reproducible demo window. No fabricated demo bars. Some tests use small synthetic sequences solely to check arithmetic and signal timing.

No `npm install` is required. Copy `.env.example` to `.env` (`Copy-Item .env.example .env` in PowerShell; `cp` on Unix) only if you have not already configured it. Never overwrite an existing key. `.env` is automatically loaded, process environment takes precedence. Refresh real sample data with `npm run fetch-sample`; it uses Pro if a key exists, otherwise GeckoTerminal public API. Tests and `sample` need neither network nor credentials.

## Historical run

```sh
npm run backtest -- --strategy strategies/ma-crossover.json --from 2025-01-01 --to 2025-12-01
npm run backtest -- --strategy strategies/donchian-breakout.json --from 2025-01-01 --to 2025-12-01 --out data/donchian.json
```

These commands require a Pro key **and a real historical pool manifest**. Without the manifest they refuse to emit performance numbers. There is no verified historical-membership endpoint in the implemented API client. CoinGecko OHLCV for known addresses does not establish what the historical pool universe was. Obtain an independently archived, documented historical snapshot; never export today's list and relabel it historical.

Set `UNIVERSE_FILE` in `.env` (default `data/historical-pools.json`). Schema:

```json
{
  "network": "solana",
  "observedAt": "2025-01-01T00:00:00Z",
  "source": {
    "kind": "historical-snapshot",
    "url": "https://YOUR-VERIFIABLE-ARCHIVE",
    "description": "Archive methodology and scope; not a current pool list"
  },
  "uncoveredSegments": ["Describe excluded DEXes, dates or missing archives"],
  "pools": [{
    "address": "REAL_SOLANA_POOL_ADDRESS",
    "baseMint": "REAL_BASE_TOKEN_MINT",
    "liquidityUsdAtStart": 20000,
    "liquidityObservedAt": "2025-01-01",
    "statusAtEnd": "dead",
    "statusObservedAt": "2025-12-01",
    "statusEvidence": "Verifiable end-window archive reference"
  }]
}
```

The above is a **schema example, not market data**. Caller-supplied provenance is validated structurally, not independently authenticated. `observedAt` must precede/equal window start, liquidity must refer to start, and end status (`dead`, `alive`, `unknown`) needs dated evidence. No filter on end status: dead and unknown pools remain eligible. Every enumerated exclusion is saved in `data/universe-FROM-TO.json`; uncovered segments are also recorded. Listing omissions cannot be enumerated from an incomplete archive.

Data eligibility requires at least `minBars`, a complete regular sequence across the entire UTC half-open window `[from,to)`, positive valid prices and no missing bars. Dead pools with complete historical data are retained. A vanished/drained pool with missing prices is explicitly excluded, **not** assigned a fictitious recovery/sale price. This exclusion can itself bias results. Dead pools with zero prices cannot currently be valued. The system therefore does not fully solve mid-window pool death; this is an outstanding limitation, not a success claim. API/auth failures abort the run instead of silently shrinking the universe.

## Execution and costs

Signals use closed bars only; orders fill at the next bar open. SMA requires a genuine crossing, not simply fast above slow. Donchian compares the current close against the preceding 20 bars' highs/lows. See strategy JSON for periods, thresholds and exact rules. Both are long-only, 1x, fixed $1,000 notional, with explicitly disabled stops/targets. Unsupported stops, leverage or missing numbers fail validation.

Capital is $2,007 per independent pool sleeve under default costs: twice the notional plus full round-trip cost reserve. No compounding or cross-pool cash reallocation. An entry requires enough available equity for notional and round-trip reserve. The final observed bar's open is a pre-scheduled window exit; no last-close liquidation or fresh final-bar entry. Buy-and-hold uses the same first-to-last open window, capital and full costs.

Costs use the skeleton's **fixed entry-notional model**, not variable exit-notional exchange invoicing: fee = `2 * entryNotional * takerFeeRate`; slippage = `2 * entryNotional * slippageBps / 10000`. Default $1,000 round trip is $5 fees + $2 slippage. Raw prices remain reference prices; slippage is charged separately in USD. Per trade `gross - fee - slippage = net`. Marked equity reserves both entry/exit costs immediately while holding. Slippage is a fixed assumption, not an AMM impact/liquidity simulation; no network fees, MEV or executable quote guarantee.

Breakeven uses the existing helper with **both** slippage legs (`2 * slippageBps`); its original public helper default/semantics are preserved. Average favourable move = average `max(0, realised gross PnL)` per closed trade (not maximum intrabar excursion). If below cost breakeven, the report says economics fail at any leverage under the fixed assumptions; this is not a mathematical proof for other execution models.

Metrics: return from initial/final portfolio equity; net win rate; net profit factor; mean net win/loss; peak-to-trough marked-equity drawdown; sample-standard-deviation Sharpe annualised with 365 days, risk-free zero. Flat/no-return Sharpe and profit factor with no losses are `null` (undefined), never fake zero/infinity. Formula comments live in `src/metrics.mjs`. No-trade runs do not assess economics.

Strategy files must remain unchanged after a reported run: copy to a new version and change one parameter. Reports embed the full strategy and SHA-256 hash for auditing. This is a documented workflow; automatic semantic one-change enforcement is not implemented.

## How CoinGecko API is used

Pro base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key` (never Demo credentials). OHLCV actually drives signals, fills, equity and buy-and-hold:

- `GET /onchain/networks/solana/pools/{address}/ohlcv/{timeframe}` with `aggregate=1`, `before_timestamp`, `limit=1000`, `currency=usd`, `token=base`, `include_empty_intervals=false`. Pagination moves backwards to the requested start; duplicates across pages are deduplicated and bars are sorted/validated. Empty intervals are not fabricated. Hour/minute/day strategy timeframes supported; no second-bar promise.
- `GET /onchain/networks/solana/pools/{address}` and `/onchain/networks/solana/tokens/{address}` client helpers are available, **not used to establish historical membership**.
- `GET /coins/{id}/market_chart/range?vs_currency=usd&from=...&to=...` helper available; not used in performance metrics. Benchmark is costed buy-and-hold of the same pool's base-token USD OHLCV, not an unrelated coin series.

Official parameter reference checked: https://docs.coingecko.com/reference/pool-ohlcv-contract-address . Data retention/access depends on plan; no assumption that every pool has history back to 2021. OHLCV is cached in git-ignored `data/ohlcv-SHA256.json`, keyed by pool, timeframe, window, USD/base-token settings. Successful cached re-runs require no OHLCV downloads. HTTP calls have timeout/retry and sequential delay. Public fixture fallback: `https://api.geckoterminal.com/api/v2/networks/solana/pools/{address}/ohlcv/hour`.

## How Solana is used

Instruments are Solana pool addresses and their base-token USD prices. Optional `ENRICH_CURRENT=1` requests Solana mainnet JSON-RPC `getMultipleAccounts` (max 100 unique mints per batch, `jsonParsed`, finalized) to record mint/freeze authorities and slot. Classic Token and Token-2022 owners are recognised; extensions are not a safety audit. Missing/unparsed accounts remain unknown. Set a provider in `SOLANA_RPC_URL` if public RPC rate limits you.

Optional current DexScreener `GET https://api.dexscreener.com/latest/dex/tokens/{mint}` records existing Solana pair liquidity/volume/age. Both enrichments are timestamped **current-only**, never determine historical inclusion, end-window death or signal timing. They cannot reconstruct historical safety. Enrichment failure is marked unavailable; no secrets or RPC URLs are echoed.

## Reports and limitations

Historical runs print a console table and always save a JSON report plus a standalone HTML net-equity chart under `data/`; `--out` saves an additional full JSON. Reports include window, strategy hash, fixed cost assumptions, universe/dead/unknown counts, exclusions, net/gross breakdown, benchmark and CoinGecko attribution.

Coverage is limited to retained CoinGecko onchain history; pools vanished before coverage are absent. DexScreener returns current pairs only and cannot source a historical universe. A supplied archive may also be incomplete. In-sample returns establish no future profit. Current liquidity or authority state is never historical evidence. No live trading.

Remaining before submission: source and audit genuine historical membership plus dead-pool coverage; resolve or explicitly accept missing-price death handling; run both strategies with that archive; capture 2–4 real screenshots on Dec 13–14 and do a clean-clone historical run. No demo video, submission or external contact is performed by this tool. The sample run is available now. New project; only client patterns are shared with LongTail Scout. MIT license.
