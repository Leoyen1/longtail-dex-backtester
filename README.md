# LongTail DEX Backtester

A **DEX strategy backtester without survivorship bias**, built for the Superteam × CoinGecko
[Long Tail hackathon](https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data/)
(Trading & Financial Markets track, 1–15 December 2026).

Test a rule-based trading strategy on **real Solana pool history — including tokens and pools
that have since died** — with fees and slippage shown next to every result. The numbers must be
right and the risk visible. **You don't need to show profits; this tool makes no profit claims.**

> Status: in active development for the hackathon (9–15 Dec 2026). This is a **new project**,
> not a re-submission of LongTail Scout. It reuses only the API-client *patterns* from
> [LongTail Scout](https://github.com/Leoyen1/longtail-scout) (CoinGecko/DexScreener/Solana
> clients), rewritten for historical OHLCV backtesting.

## What it does

1. **Build a backtest universe** from Solana DEX pools over a chosen window — including pools
   that are dead, drained or delisted by the end of the window, so results are not just the
   survivors.
2. **Run a mechanical, rule-based strategy** bar by bar (no lookahead): entries and exits fire
   on closed-bar signals and fill at the next bar's open.
3. **Charge full costs on every trade**: taker fee on every round trip + a slippage assumption,
   reported separately from gross profit.
4. **Report honestly**: total return, Sharpe, max drawdown, win rate, profit factor, total fees,
   total slippage, and a buy-and-hold comparison — plus the breakeven move vs the average
   favourable move, so a strategy whose economics fail on fees is visible as such.

## Quickstart

```bash
git clone https://github.com/Leoyen1/longtail-dex-backtester.git
cd longtail-dex-backtester
npm install
cp .env.example .env   # then put your CoinGecko API key in .env (never commit it)
npm run backtest -- --strategy strategies/ma-crossover.json --from 2025-01-01 --to 2025-12-01
npm test
```

Node >= 18 required.

## How CoinGecko API is used

CoinGecko API is the core data source — the product does not work without it.

- **Pool OHLCV history** (`/onchain/networks/solana/pools/{pool_address}/ohlcv/{timeframe}`):
  minute/second history back to 2021 is the price series the engine backtests on.
- **Pool and token data** (`/onchain/networks/solana/pools/...`, `/onchain/networks/solana/tokens/...`):
  pool list, liquidity, volume and token metadata used to build the universe, including pools
  that have since died.
- **Coin market history** (`/coins/{id}/market_chart/range`): cross-checks prices and supplies
  the buy-and-hold benchmark.
- **DexScreener** (`/latest/dex/tokens/{mint}`) enriches pairs with liquidity, volume and pair
  age; **Solana RPC** (`getMultipleAccounts`) checks mint/freeze authority for token safety.

Data is cached locally under `data/` (git-ignored) so a backtest can be re-run without
re-downloading history. Attribution: market data provided by CoinGecko API, shown wherever
prices appear, following the [CoinGecko attribution guide](https://brand.coingecko.com/).

## How Solana is used

- Every backtested instrument is a **Solana DEX pool** (Raydium, Orca, Meteora and others):
  onchain pool addresses, pool creation time, liquidity and volume come from Solana onchain
  data via the CoinGecko onchain endpoints.
- Token safety (mint authority / freeze authority renounced or not) is read from Solana
  mainnet via JSON-RPC and recorded in the universe file.
- The tool is read-only analysis: it never connects a wallet, never signs a transaction and
  never trades live.

## Data & limitations (read this before trusting a result)

- **Survivorship-bias handling:** the universe is built from historical pool lists, not from
  today's listings, and dead pools are kept in. But coverage is limited to what CoinGecko's
  onchain data keeps: pools that vanished before its coverage window are not in the data, and
  DexScreener only returns currently existing pairs. The README of each run records exactly
  which pools were included and which were excluded, and why.
- **Fees and slippage are assumptions, shown next to every result.** Default: 0.25% taker fee
  per side (configurable per strategy file) + 0.10% slippage. Change them and the results
  change — the report always prints the assumptions used.
- **A backtest proves nothing about the future.** A strategy that loses net of fees here is
  reported as losing; a strategy that wins in-sample is reported with its in-sample window,
  trade count and drawdown, not as a promise.
- **No live trading.** This tool never places orders.

## License

MIT — see [LICENSE](LICENSE).
