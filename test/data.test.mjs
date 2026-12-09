// Unit tests for fillEmptyIntervals: only interior gaps are filled, at last
// close with zero volume; leading/trailing gaps are never filled.
// No network is used here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillEmptyIntervals, validateBars } from '../src/data.mjs';

const H = 3600;
const bar = (ts, close, volume = 100) => [ts, close, close * 1.01, close * 0.99, close, volume];
const from = 1_000_000_000;
const to = from + 10 * H;

test('fillEmptyIntervals fills only interior gaps at last close, zero volume', () => {
  const bars = [bar(from, 10), bar(from + 2 * H, 12), bar(from + 5 * H, 11)];
  const { bars: out, filledCount, filledTimestamps } = fillEmptyIntervals(bars, from, to, H);
  assert.equal(out.length, 6);
  assert.equal(filledCount, 3);
  assert.deepEqual(filledTimestamps, [from + H, from + 3 * H, from + 4 * H]);
  // Gap after bar 0 (close 10): filled bar is flat at 10, volume 0.
  assert.deepEqual(out[1], [from + H, 10, 10, 10, 10, 0]);
  // Gap after bar 1 (close 12): filled bars flat at 12, volume 0.
  assert.deepEqual(out[3], [from + 3 * H, 12, 12, 12, 12, 0]);
  assert.deepEqual(out[4], [from + 4 * H, 12, 12, 12, 12, 0]);
  // Real bars are untouched.
  assert.equal(out[0][5], 100);
  assert.equal(out[2][5], 100);
  assert.equal(out[5][5], 100);
  // The filled series passes validation.
  assert.equal(validateBars(out).length, 6);
});

test('fillEmptyIntervals never fills leading or trailing gaps', () => {
  const bars = [bar(from + 2 * H, 10), bar(from + 4 * H, 12)];
  const { bars: out, filledCount } = fillEmptyIntervals(bars, from, to, H);
  assert.equal(filledCount, 1); // only the interior gap at from+3H
  assert.equal(out[0][0], from + 2 * H);
  assert.equal(out.at(-1)[0], from + 4 * H);
});

test('fillEmptyIntervals returns empty and continuous series as-is', () => {
  assert.deepEqual(fillEmptyIntervals([], from, to, H), {
    bars: [],
    filledCount: 0,
    filledTimestamps: [],
  });
  const bars = [bar(from, 10), bar(from + H, 11), bar(from + 2 * H, 12)];
  const r = fillEmptyIntervals(bars, from, to, H);
  assert.equal(r.filledCount, 0);
  assert.deepEqual(r.bars, bars);
  // Filled bars are marked by volume exactly 0, never by a real bar.
  assert.ok(r.bars.every((b) => b[5] > 0));
});
