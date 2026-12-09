// Smoke tests for the pure cost helpers in src/engine.mjs.
// Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { roundTripFee, slippageCost, breakevenMove } from "../src/engine.mjs";

test("roundTripFee charges the taker fee on both sides", () => {
  // $1,000 notional at 0.25% taker fee: $2.50 buy + $2.50 sell = $5.00.
  assert.equal(roundTripFee(1000, 0.0025), 5);
  assert.equal(roundTripFee(0, 0.0025), 0);
});

test("slippageCost converts basis points correctly", () => {
  // $1,000 notional at 10 bps slippage = $1.00.
  assert.equal(slippageCost(1000, 10), 1);
  assert.equal(slippageCost(1000, 0), 0);
});

test("breakevenMove is fee + slippage for one round trip", () => {
  assert.equal(breakevenMove(1000, 0.0025, 10), 6);
});
