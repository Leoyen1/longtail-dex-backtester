# LongTail DEX Backtester

Read-only Solana DEX strategy research for the Superteam × CoinGecko Long Tail Trading track. Node.js >=18, plain ESM, no dependencies or build step. No wallet, signing or live trading. Market data provided by CoinGecko API.

**Status:** engine, two strategies, cost accounting, metrics, JSON/HTML reports, pagination/cache, historical-manifest validation and the universe builder are implemented. A real 300-bar sample is included. A verified historical universe now exists for 2026-12-04–2026-12-09 (see "Historical universe" below): 29 pools in the manifest, 22 in the universe, 8 with complete traded hourly bars backtested — MA crossover v2 net −$105.07 (12 trades, win rate 16.7%, Sharpe −4.58), Donchian v2 net +$97.46 (9 trades, win rate 44.4%, profit factor 1.60, Sharpe 3.11), buy-and-hold benchmark −$842.45, all reconciled (gross − fees − slippage = net, per trade). Idle mid-window hours are now filled at last close, zero volume (`include_empty_intervals=true` plus a local fill safety net); filled bars are flagged and counted per pool (14 total: fight 1, QOOMER 3, antx 2, mu 8). Dead pools retained in the universe: 0 — the one confirmed-dead pool found (FINE, $0 reserve, no bars) is listed in the report's dead-pool list with evidence, having been excluded for missing start-liquidity data. This project does not claim to have eliminated all survivorship bias.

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
npm run build-universe
npm run backtest -- --strategy strategies/ma-crossover-v2.json --from 2026-12-04 --to 2026-12-09
npm run backtest -- --strategy strategies/donchian-breakout-v2.json --from 2026-12-04 --to 2026-12-09
npm run chart
```

`npm run chart` regenerates `docs/equity-chart.html` (combined MA / Donchian / buy-and-hold net-equity chart) from the two JSON reports; the benchmark curve is recomputed with the engine's own simulation over the same cached bars and checked against the stored benchmark metrics.

`build-universe` fetches the pinned historical snapshot, resolves pool addresses, classifies end-window status, writes `data/historical-pools.json`, validates it into `data/universe-2026-12-04-2026-12-09.json`, and caches each pool's hourly OHLCV under `data/ohlcv-<sha256>.json` so the backtests run offline afterwards. Re-runs are safe (cached OHLCV is reused). It needs network but no API key: OHLCV comes from CoinGecko Pro when `COINGECKO_API_KEY` is set, otherwise from the public GeckoTerminal API (same CoinGecko onchain data); pool resolution always uses GeckoTerminal, whose token-pools endpoint still lists dead pools. GeckoTerminal shares a per-IP budget with other tools on this machine, so the builder waits 5s between calls and backs off 65s on HTTP 429 — expect a few minutes per run.

## Historical universe (built 2026-12-09)

**Source.** The universe is the LongTail Scout hourly top-30 snapshot at pinned commit `1224cf5` (`generated_at` 2026-12-03T11:30:15Z) — a dated, public, auditable historical list, not today's listings: https://github.com/Leoyen1/longtail-scout/blob/1224cf5/docs/data/latest.json. **Window:** 2026-12-04 → 2026-12-09 (5 days, 120 hourly bars; the earliest Scout snapshot is 2026-12-03, so this is the longest hourly window it can anchor). **Segment:** only the Scout 2026-12-03 top-30; every other Solana pool/date is an uncovered segment, recorded in the manifest.

**Method.** Each snapshot token's mint is resolved to a pool via GeckoTerminal `GET /networks/solana/tokens/{mint}/pools`, preferring the snapshot's DEX family (raydium → `raydium*`, meteora → `meteora*`, etc.), otherwise the highest-reserve pool. Start liquidity is the snapshot's token aggregate DEX liquidity, observed 2026-12-03. End-window status is classified from the pool's own hourly OHLCV in the window plus its current reserve, observed 2026-12-09: `dead` only on positive evidence (no bars in the window and reserve < $100, or no trades in the final 24h plus a ≥98% price collapse or a sub-$100 reserve); anything inconclusive is `unknown`, never `alive`. Status is judged on traded bars only (volume > 0); volume-0 filled bars never count as trading.

**Idle hours are filled, not treated as missing data.** OHLCV is fetched with `include_empty_intervals=true` (API returns idle hours at last close, zero volume) and `loadBars()` additionally fills any residual interior gap deterministically (same shape: last close, volume 0). Only interior gaps are filled — a pool whose first trade is after the window start, or whose last trade is before the window end, keeps that gap and is still excluded for an incomplete window. Filled bars are marked by volume exactly 0 and counted per pool in the universe file and the report; `minBars` counts traded bars only. A pool whose start liquidity is missing or below the $10,000 threshold is still admitted when its traded OHLCV series is complete (≥ `minBars` traded bars covering the whole window) — the full price series proves it existed and traded — and is flagged `liquidityGateWaived` on its pool record; pools with no OHLCV at all stay excluded and are listed in the report's dead-pool list with evidence.

**Results (2026-12-09 build, methodology updated same day).** 30 snapshot tokens → 29 pools in the manifest (1 token, eurcv, has no mint) → 22 in the universe → **8 pools with complete traded hourly bars backtested** (swarms, pump, trump, pengu, fight, antx, QOOMER, mu; 14 filled bars total: fight 1, QOOMER 3, antx 2, mu 8). Exclusions, all logged with reasons: 7 for missing/insufficient start liquidity (all pump.fun tokens — their bonding curves report no reserve, including FINE, the one confirmed-dead pool found; none of the 7 had a complete OHLCV series, so no liquidity waiver applied); 14 for insufficient traded OHLCV history (< 100 traded bars). The backtest reports carry the full exclusion list and the dead-pool list (FINE, with evidence).

**Known limits (read before citing the numbers).**
- Start liquidity is the *token's* aggregate DEX liquidity from the snapshot, not a single-pool reserve observation — historical per-pool reserve is not exposed by CoinGecko onchain, GeckoTerminal or DexScreener. The manifest records this per pool (`liquidityNote`).
- The validator accepts a start-liquidity observation dated on the window-start date or within 2 days before it. The original strict rule (observed exactly at window start) is jointly unsatisfiable with any real daily snapshot — a snapshot observed during day D can satisfy `observedAt <= from` only when `from` is D+1 or later, so its liquidity date can never equal `from`. The tolerance preserves the anti-fraud intent (observation must be dated at/before window start, never after).
- Hourly completeness is now handled by filling, not by exclusion: idle mid-window hours are filled at last close, zero volume (`include_empty_intervals=true` plus a local fill safety net in `loadBars`); `minBars` counts traded bars only, and leading/trailing gaps are never filled. The limit that remains: a filled bar carries no new price information, so a series that is mostly filled can still mislead — every report shows the filled count per pool, so it is auditable.
- Dead-pool coverage in this window is thin: dead=0 retained, unknown=0 among the 8 backtested pools. FINE (the one confirmed-dead pool, $0 reserve, 0 bars) now appears in the report's dead-pool list with evidence, but it was excluded for missing start-liquidity data and had no price series, so this window still does not demonstrate dead-pool retention in the backtest itself — only the classification machinery (unit-tested, and FINE was correctly classified dead). No pool needed the liquidity waiver in this build: the 7 liquidity-excluded pools all lacked a complete OHLCV series too.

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

Data eligibility requires at least `minBars` traded bars, a complete regular traded sequence across the entire UTC half-open window `[from,to)`, positive valid prices, and no missing bars after filling (a non-contiguous series after fill is treated as a bug, not silently excluded). Idle mid-window hours are filled at last close, zero volume and counted per pool; leading/trailing gaps are never filled. Dead pools with complete historical data are retained. A vanished/drained pool with missing prices is explicitly excluded and listed in the dead-pool list with evidence, **not** assigned a fictitious recovery/sale price. This exclusion can itself bias results. Dead pools with zero prices cannot currently be valued. The system therefore does not fully solve mid-window pool death; this is an outstanding limitation, not a success claim. API/auth failures abort the run instead of silently shrinking the universe.

## Execution and costs

Signals use closed bars only; orders fill at the next bar open. SMA requires a genuine crossing, not simply fast above slow. Donchian compares the current close against the preceding 20 bars' highs/lows. See strategy JSON for periods, thresholds and exact rules. Both are long-only, 1x, fixed $1,000 notional, with explicitly disabled stops/targets. Unsupported stops, leverage or missing numbers fail validation.

Capital is $2,007 per independent pool sleeve under default costs: twice the notional plus full round-trip cost reserve. No compounding or cross-pool cash reallocation. An entry requires enough available equity for notional and round-trip reserve. The final observed bar's open is a pre-scheduled window exit; no last-close liquidation or fresh final-bar entry. Buy-and-hold uses the same first-to-last open window, capital and full costs.

Costs use the skeleton's **fixed entry-notional model**, not variable exit-notional exchange invoicing: fee = `2 * entryNotional * takerFeeRate`; slippage = `2 * entryNotional * slippageBps / 10000`. Default $1,000 round trip is $5 fees + $2 slippage. Raw prices remain reference prices; slippage is charged separately in USD. Per trade `gross - fee - slippage = net`. Marked equity reserves both entry/exit costs immediately while holding. Slippage is a fixed assumption, not an AMM impact/liquidity simulation; no network fees, MEV or executable quote guarantee.

Breakeven uses the existing helper with **both** slippage legs (`2 * slippageBps`); its original public helper default/semantics are preserved. Average favourable move = average `max(0, realised gross PnL)` per closed trade (not maximum intrabar excursion). If below cost breakeven, the report says economics fail at any leverage under the fixed assumptions; this is not a mathematical proof for other execution models.

Metrics: return from initial/final portfolio equity; net win rate; net profit factor; mean net win/loss; peak-to-trough marked-equity drawdown; sample-standard-deviation Sharpe annualised with 365 days, risk-free zero. Flat/no-return Sharpe and profit factor with no losses are `null` (undefined), never fake zero/infinity. Formula comments live in `src/metrics.mjs`. No-trade runs do not assess economics.

Strategy files must remain unchanged after a reported run: copy to a new version and change one parameter. Reports embed the full strategy and SHA-256 hash for auditing. This is a documented workflow; automatic semantic one-change enforcement is not implemented.

## How CoinGecko API is used

Pro base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key` (never Demo credentials). OHLCV actually drives signals, fills, equity and buy-and-hold:

- `GET /onchain/networks/solana/pools/{address}/ohlcv/{timeframe}` with `aggregate=1`, `before_timestamp`, `limit=1000`, `currency=usd`, `token=base`, `include_empty_intervals=true`. Pagination moves backwards to the requested start; duplicates across pages are deduplicated and bars are sorted/validated. Empty intervals are returned by the API at last close, zero volume, and are additionally filled locally by loadBars for any residual gap; filled bars are marked (volume 0) and counted per pool in the universe file and report. Leading/trailing gaps are never filled. Hour/minute/day strategy timeframes supported; no second-bar promise.
- `GET /onchain/networks/solana/pools/{address}` and `/onchain/networks/solana/tokens/{address}` client helpers are available, **not used to establish historical membership**.
- `GET /coins/{id}/market_chart/range?vs_currency=usd&from=...&to=...` helper available; not used in performance metrics. Benchmark is costed buy-and-hold of the same pool's base-token USD OHLCV, not an unrelated coin series.
- Universe building (`scripts/build-universe.mjs`) uses GeckoTerminal `GET /networks/solana/tokens/{mint}/pools` to resolve pool addresses (it still lists dead pools) and the same OHLCV endpoint above for bar coverage and end-window status; with a Pro key the OHLCV comes from the Pro base instead. Pool resolution never uses today's top-pools listings — the candidate list is the pinned historical snapshot (see "Historical universe").

Official parameter reference checked: https://docs.coingecko.com/reference/pool-ohlcv-contract-address . Data retention/access depends on plan; no assumption that every pool has history back to 2021. OHLCV is cached in git-ignored `data/ohlcv-SHA256.json`, keyed by pool, timeframe, window, USD/base-token settings. Successful cached re-runs require no OHLCV downloads. HTTP calls have timeout/retry and sequential delay. Public fixture fallback: `https://api.geckoterminal.com/api/v2/networks/solana/pools/{address}/ohlcv/hour`.

## How Solana is used

Instruments are Solana pool addresses and their base-token USD prices. Optional `ENRICH_CURRENT=1` requests Solana mainnet JSON-RPC `getMultipleAccounts` (max 100 unique mints per batch, `jsonParsed`, finalized) to record mint/freeze authorities and slot. Classic Token and Token-2022 owners are recognised; extensions are not a safety audit. Missing/unparsed accounts remain unknown. Set a provider in `SOLANA_RPC_URL` if public RPC rate limits you.

Optional current DexScreener `GET https://api.dexscreener.com/latest/dex/tokens/{mint}` records existing Solana pair liquidity/volume/age. Both enrichments are timestamped **current-only**, never determine historical inclusion, end-window death or signal timing. They cannot reconstruct historical safety. Enrichment failure is marked unavailable; no secrets or RPC URLs are echoed.

## Reports and limitations

Historical runs print a console table and always save a JSON report plus a standalone HTML net-equity chart under `data/`; `--out` saves an additional full JSON. Reports include window, strategy hash, fixed cost assumptions, universe/dead/unknown counts, exclusions, per-pool filled-bar counts, the dead-pool list with evidence, net/gross breakdown, benchmark and CoinGecko attribution.

Combined chart: [docs/equity-chart.html](docs/equity-chart.html) plots MA crossover v2, Donchian breakout v2 and the buy-and-hold benchmark on one chart (regenerate with `npm run chart` after the backtests).

![Net equity chart](docs/screenshots/equity-chart.png)

![MA backtest console output](docs/screenshots/backtest-terminal.png)

![Historical universe list](docs/screenshots/universe-list.png)

Coverage is limited to retained CoinGecko onchain history; pools vanished before coverage are absent. DexScreener returns current pairs only and cannot source a historical universe. A supplied archive may also be incomplete. In-sample returns establish no future profit. Current liquidity or authority state is never historical evidence. No live trading.

Remaining before submission: do a clean-clone historical run (`npm run build-universe`, then the two backtests, then `npm run chart`). No demo video, submission or external contact is performed by this tool. The sample run is available now. New project; only client patterns are shared with LongTail Scout. MIT license.
