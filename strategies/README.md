# Strategy files

A strategy is a JSON file that states the mechanical rules **exactly**, before any
code runs. The engine executes only what is written here — no discretionary
signal-picking at run time. If a number is missing, the run refuses to start;
ask for it instead of guessing.

## Format

```json
{
  "name": "ma-crossover",
  "description": "Long-only MA crossover on hourly pool closes.",
  "timeframe": "hour",
  "universe": {
    "minLiquidityUsdAtStart": 10000,
    "minBars": 200,
    "includeDeadPools": true
  },
  "rules": {
    "indicator": "sma",
    "fastPeriod": 20,
    "slowPeriod": 50,
    "entry": "fast SMA crosses above slow SMA on a closed bar",
    "exit": "fast SMA crosses below slow SMA on a closed bar",
    "stopLossPct": null,
    "takeProfitPct": null
  },
  "position": {
    "notionalUsd": 1000,
    "leverage": 1
  },
  "costs": {
    "takerFeeRate": 0.0025,
    "slippageBps": 10
  }
}
```

## Rules of the format

- `timeframe`: the bar size the strategy reads (`minute`, `hour`, `day`).
- `universe.includeDeadPools` must be `true` — a strategy that only runs on
  survivors is not a result this project reports.
- `costs` are mandatory and are printed next to every result. Leave a cost out
  and the run fails.
- One change per version: copy the file, change ONE thing, bump the version in
  the filename (`ma-crossover-v2.json`), and keep the old file. Never edit a
  strategy file after it has produced a reported result.

## Implemented execution details

`npm run sample` runs both examples without a key, using a recorded real API fixture. Sample diagnostics do not establish historical universe membership. For production runs use the historical manifest described in the root README.

The second example is `donchian-breakout.json`: a close above the preceding 20 bars' highest high enters at the next open; a close below the preceding 20 bars' lowest low exits at the next open. Version 1 supports exactly this 20-bar rule. Entry/exit text is validated against the supported rules; changing prose cannot silently change execution. Stops/targets must explicitly be null; leverage must be 1.

Capital per pool is twice the fixed notional plus a full cost reserve. Both fee and slippage legs use entry notional. Positions close at the final bar open on a predetermined schedule; no final-bar entries. Reports embed the strategy and its SHA-256 hash. Keep old strategy versions and reports; change one parameter in a copied file for a new version.
