import { test } from "node:test";
import assert from "node:assert/strict";
import {
  prepareUzWindow,
  uzInput,
  UzWindow,
} from "../packages/recognition/uzslr.ts";

// Artificial coordinates only.
const points = (n, x) => Array.from({ length: n }, () => ({ x, y: 0.5, z: 0 }));
const both = {
  left: points(21, 0.2),
  right: points(21, 0.8),
  face: points(468, 0.5),
};
const absent = { left: null, right: null, face: null };
test("UzSLR rejects incomplete input and nonfinite coordinates", () => {
  assert.throws(() => prepareUzWindow([both]));
  for (const bad of [
    { left: [] },
    { right: points(21, Infinity) },
    { face: points(467, 0) },
  ]) {
    assert.throws(() => prepareUzWindow(Array(32).fill({ ...both, ...bad })));
  }
  assert.ok(
    prepareUzWindow(Array(32).fill(absent)).features.every((x) => x === 0),
  );
});
test("UzSLR hand order, boundary differences, mask and input dimensions", () => {
  const { features, mask } = prepareUzWindow(Array(32).fill(both));
  assert.deepEqual(uzInput.shape, [1, 32, 708]);
  assert.equal(features.length, 32 * 708);
  assert.ok(features[80] < 0 && features[122] > 0);
  assert.ok(features.slice(236, 708).every((x) => x === 0));
  assert.deepEqual(mask, new Uint8Array(32).fill(1));
});
test("UzSLR waits for both hands, blocks hand-only windows and clears discontinuities", () => {
  const seq = new UzWindow();
  for (let t = 0; t < 40; t++)
    assert.equal(seq.push(t, { ...both, right: null }), null);
  for (let t = 40; t < 80; t++)
    assert.equal(seq.push(t, { ...both, face: null }), null);
  seq.reset();
  for (let t = 0; t < 31; t++) assert.equal(seq.push(t, both), null);
  assert.ok(seq.push(31, both));
  for (let t = 32; t < 37; t++) assert.ok(seq.push(t, absent));
  assert.equal(seq.push(37, absent), null);
  assert.equal(seq.push(38, both), null);
  for (let t = 39; t < 70; t++) seq.push(t, both);
  assert.equal(seq.push(1000, both), null);
});
