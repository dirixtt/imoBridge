import assert from "node:assert/strict";
import test from "node:test";
import { pilotWidth, preparePilot } from "../packages/recognition/pilot.ts";
// Synthetic, non-identifying landmark fixtures only.
function sample(n, start, end) {
  const x = new Float32Array(pilotWidth * n);
  for (let i = start; i <= end; i++) {
    x[i * pilotWidth] = i / n;
    x[i * pilotWidth + 42] = 1;
  }
  return x;
}
test("empty, very short and sparse pilot clips abstain", () => {
  assert.equal(preparePilot(new Float32Array(0)), null);
  assert.equal(preparePilot(sample(24, 3, 9)), null);
  assert.equal(preparePilot(sample(41, 1, 8)), null);
});
test("pilot trim respects both endpoints, gaps and frame masks", () => {
  const input = sample(40, 2, 25);
  input[9 * pilotWidth + 42] = 0;
  const result = preparePilot(input);
  assert.equal(result.length, 24 * pilotWidth);
  assert.deepEqual(result, input.slice(2 * pilotWidth, 26 * pilotWidth));
  assert.equal(preparePilot(sample(40, 4, 11)).length, 24 * pilotWidth);
});
test("partial frames, invalid masks and nonfinite points are rejected", () => {
  assert.throws(() => preparePilot(new Float32Array(3)));
  const x = sample(32, 0, 31);
  x[85] = 0.7;
  assert.throws(() => preparePilot(x));
  x[85] = 0;
  x[0] = NaN;
  assert.throws(() => preparePilot(x));
});
