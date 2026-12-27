import test from "node:test";
import assert from "node:assert/strict";
import { poses, PoseGate } from "../packages/recognition/poses.ts";
// Synthetic classifier scores for decision logic only. See gestures.spec.mjs for inference.
const one = (labelId = "Open_Palm", confidence = 0.9) => [
  { labelId, confidence },
];
function hold(gate, time, values = one()) {
  gate.push(time, values);
  gate.push(time + 125, values);
  return gate.push(time + 250, values);
}
test("each supported pose needs a stable label, enough time and enough frames", () => {
  for (const pose of poses) {
    const gate = new PoseGate();
    assert.equal(gate.push(0, one(pose)).pending, null);
    assert.equal(gate.push(130, one(pose)).pending, null);
    assert.equal(gate.push(240, one(pose)).pending, null);
    assert.equal(gate.push(250, one(pose)).pending, pose);
  }
});
test("no suggestion for empty, unknown, weak, nonfinite or conflicting observations", () => {
  const gate = new PoseGate();
  for (const sample of [
    [],
    one("None"),
    one("Salom"),
    one("Unknown"),
    one("Open_Palm", 0.749),
    one("Victory", NaN),
    one("Victory", 1.1),
    [...one(), ...one("Thumb_Up")],
  ]) {
    assert.equal(hold(gate, 0, sample).pending, null);
  }
  assert.equal(hold(gate, 500, [...one(), ...one()]).pending, "Open_Palm");
});
test("a new label, timestamp discontinuity or low score breaks the streak", () => {
  for (const [t, sample] of [
    [1000, one()],
    [130, one("Thumb_Up")],
    [130, one("Open_Palm", 0.5)],
    [0, one()],
  ]) {
    const gate = new PoseGate();
    gate.push(0, one());
    gate.push(125, one());
    assert.equal(gate.push(t, sample).pending, null);
    assert.equal(gate.push(t + 250, one()).pending, null);
  }
});
test("pending review is frozen, duplicate matches stay blocked until neutral or explicit reset", () => {
  const gate = new PoseGate();
  assert.equal(hold(gate, 0).pending, "Open_Palm");
  assert.equal(hold(gate, 500, one("Victory")).pending, "Open_Palm");
  assert.equal(hold(gate, 1000, []).pending, "Open_Palm");
  gate.dismiss();
  assert.equal(hold(gate, 1500).phase, "blocked");
  assert.equal(hold(gate, 2100, one("Open_Palm", 0.4)).phase, "blocked");
  gate.push(2500, []);
  assert.equal(hold(gate, 3000).phase, "blocked");
  assert.equal(hold(gate, 3500, []).phase, "ready");
  assert.equal(hold(gate, 4000).pending, "Open_Palm");
  gate.dismiss();
  gate.reset();
  assert.equal(hold(gate, 4500).pending, "Open_Palm");
  gate.reset();
  assert.equal(gate.push(5000, one()).pending, null);
});
