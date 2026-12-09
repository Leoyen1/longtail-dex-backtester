// CLI entry point for the DEX backtester.
// Usage:
//   npm run backtest -- --strategy strategies/ma-crossover.json --from 2025-01-01 --to 2025-12-01
//   npm run backtest -- --help
//
// The engine, universe builder and metrics modules are implemented in
// engine.mjs / universe.mjs / metrics.mjs (see the Codex brief in the goal files
// for the full spec). This file only parses arguments and wires the run.
import { runBacktest } from "./engine.mjs";

function usage() {
  console.log(`longtail-dex-backtester — DEX strategy backtester without survivorship bias
Usage:
  node src/cli.mjs --strategy <strategy.json> --from <YYYY-MM-DD> --to <YYYY-MM-DD> [--out <report.json>]
  node src/cli.mjs --help

Strategy files live in strategies/ and define the rules (see strategies/README.md).
Environment: copy .env.example to .env and set COINGECKO_API_KEY (Analyst plan key).`);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--help" || argv[i] === "-h") out.help = true;
    else if (argv[i] === "--strategy") out.strategy = argv[++i];
    else if (argv[i] === "--from") out.from = argv[++i];
    else if (argv[i] === "--to") out.to = argv[++i];
    else if (argv[i] === "--out") out.out = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.strategy || !args.from || !args.to) {
    usage();
    process.exit(args.help ? 0 : 1);
  }
  const result = await runBacktest(args);
  console.log(JSON.stringify(result.summary, null, 2));
  if (args.out) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(args.out, JSON.stringify(result, null, 2));
    console.log(`Full report written to ${args.out}`);
  }
}

main().catch((e) => {
  console.error(`[backtester] ${e.message}`);
  process.exit(1);
});
