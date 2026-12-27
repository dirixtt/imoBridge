import { test } from "node:test";
import assert from "node:assert/strict";
import { HandSequence } from "../packages/vision/sequence.ts";
import { insertDraft, Session } from "../packages/dictation/session.ts";

// Synthetic, non-identifying coordinates only.
const hand = (x, side = "Left") => ({
  points: Array.from({ length: 21 }, () => ({ x, y: 0.4, z: 0 })),
  side,
  confidence: 0.95,
});
test("two hand sequence preserves identity across detector order changes and missing samples", () => {
  const sequence = new HandSequence();
  const a = hand(0.1),
    b = hand(0.9, "Right");
  sequence.push(0, [b, a]);
  sequence.push(75, [a, b]);
  sequence.push(150, [b]);
  sequence.push(225, [b, a]);
  assert.deepEqual(
    sequence.window().map((x) => x.slots),
    [
      [a, b],
      [a, b],
      [null, b],
      [a, b],
    ],
  );
  assert.deepEqual(sequence.push(300, []), [null, null]);
});
test("close crossing can use handedness and the raw model window never contains smoothed coordinates", () => {
  const sequence = new HandSequence();
  sequence.push(0, [hand(0.45), hand(0.55, "Right")]);
  const preview = sequence.push(50, [hand(0.47, "Right"), hand(0.53)]);
  assert.equal(sequence.window()[1].slots[0].points[0].x, 0.53);
  assert.ok(preview[0][0].x > 0.45 && preview[0][0].x < 0.53);
});
test("bounded session rejects invalid points, resets on gaps and pause", () => {
  const sequence = new HandSequence();
  for (let i = 0; i < 40; i++) sequence.push(i * 100, [hand(0.3)]);
  assert.equal(sequence.window().length, 32);
  sequence.push(5000, [hand(NaN)]);
  assert.deepEqual(sequence.window(), [{ time: 5000, slots: [null, null] }]);
  sequence.reset();
  assert.deepEqual(sequence.window(), []);
});
test("dictation respects existing edits and refuses silent truncation", () => {
  assert.equal(insertDraft("Hello", "  World  "), "Hello World");
  assert.equal(insertDraft("Salom\n", "dunyo"), "Salom\ndunyo");
  assert.equal(insertDraft("a".repeat(500), "test"), null);
  assert.equal(insertDraft("", "тест"), "тест");
});
test("a cancelled speech session cannot request the mic", async () => {
  const events = [];
  const session = new Session((draft) => events.push(draft));
  session.cancel();
  await session.start("uz");
  assert.deepEqual(events, []);
});
