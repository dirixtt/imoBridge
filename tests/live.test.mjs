import test from "node:test";
import assert from "node:assert/strict";
import {
  packHands,
  agreedLabel,
  IsolatedSigns,
} from "../packages/recognition/live.ts";
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };

// Artificial landmark and score fixtures only.
const hand = (x) => Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0 }));
const frame = (i) => packHands([hand(0.2 + 0.03 * (i % 9))], 16 / 9);
const blank = packHands([], 1);
test("UzSL preserves source orientation, padding, both slot masks and wrist order", () => {
  const pair = packHands([hand(0.8), hand(0.2)], 4 / 3);
  assert.ok(
    Math.abs(pair[0] - 0.275) < 1e-6 && Math.abs(pair[43] - 0.725) < 1e-6,
  );
  assert.equal(pair[42] + pair[85], 2);
  assert.equal(frame(0)[85], 0);
  assert.deepEqual(packHands([hand(NaN)], 1), blank);
});
test("one movement followed by neutral emits exactly one group, then permits a repeat", () => {
  const gate = new IsolatedSigns(policy);
  const events = [];
  for (let i = 0; i < 56; i++) {
    const r = gate.push(i * 125, i % 28 < 17 ? frame(i) : blank);
    if (Array.isArray(r)) events.push(r);
  }
  assert.equal(events.length, 2);
  assert.equal(events[0].length, 3);
  assert.ok(events.flat().every((t) => t.length === 24 * 86));
});
test("no words from idle hands, short motion, empty frames or interrupted clips", () => {
  const gate = new IsolatedSigns(policy);
  for (let i = 0; i < 95; i++) {
    const x =
      i < 21
        ? frame(0)
        : i < 38
          ? blank
          : i < 44
            ? frame(i)
            : i < 50
              ? blank
              : i < 56
                ? frame(i)
                : blank;
    const r = gate.push(i * 125 + (i < 53 ? 0 : 1200), x);
    assert.equal(Array.isArray(r), false);
  }
  gate.reset();
  assert.equal(gate.push(0, frame(0)), "collecting");
});
test("decision rejects background, low score, dissimilar, unstable and invalid outputs", () => {
  function result(id, score = 13, sim = 1) {
    const logits = policy.labels.map(() => 0);
    logits[id] = score;
    return { logits, similarity: logits.map(() => sim) };
  }
  const a = result(2);
  assert.equal(agreedLabel([a, a, a], policy), "Rahmat");
  for (const r of [
    result(0),
    result(1),
    result(2, 2),
    result(2, 14, 0.01),
    result(2, NaN),
    result(2, 10, Infinity),
  ]) {
    assert.equal(agreedLabel([a, r, a], policy), null);
  }
  assert.equal(agreedLabel([a], policy), null);
});
