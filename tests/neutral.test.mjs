import test from "node:test";
import assert from "node:assert/strict";
import { IsolatedSigns } from "../packages/recognition/live.ts";
import { RollingSigns } from "../packages/recognition/stream.ts";
import model from "../packages/recognition/uzsl-model.json" with { type: "json" };
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };

// Synthetic motion only. Sweep where the release falls against the 8 Hz
// model clock. Both signs deliberately have the same simulated title.
const blank = new Float32Array(86);
function motion(i) {
  const row = new Float32Array(86);
  row.fill(0.25 + (i % 5) / 20, 0, 42);
  row[42] = 1;
  return row;
}
const choice = {
  logits: model.labels.map((_, id) => (id === 2 ? 14 : 0)),
  similarity: model.labels.map(() => 1),
};
// One output per class, then three for altered motion.
const order = Array.from({ length: model.labels.length + 3 }, (_, id) =>
  id === 2 ? 14 : 0,
);

function replay(rolling, fps, length, pause) {
  const gate = rolling
    ? new RollingSigns(model, phases.rollingMargin)
    : new IsolatedSigns(model);
  let count = 0,
    index = 0;
  function push(row) {
    const event = gate.push(Math.round((index++ * 1000) / fps), row);
    if (event?.samples) count++;
    if (!rolling) return;
    for (let job = gate.next(); job; job = gate.next()) {
      if (
        job.finish(
          job.samples.map(() => choice),
          order,
        )?.title
      )
        count++;
    }
  }
  for (let i = 0; i < length; i++) push(motion(i));
  for (const row of pause) push(row);
  for (let i = 0; i < 32; i++) push(motion(i));
  for (let i = 0; i < 12; i++) push(blank);
  return count;
}

for (const rolling of [false, true]) {
  const name = rolling ? "rolling" : "isolated";
  test(
    name +
      " separates deliberate repeats at 10–15 FPS regardless of sample alignment",
    () => {
      let correct = 0;
      for (let fps = 10; fps <= 15; fps++) {
        const n = Math.ceil((model.neutralMs * fps) / 1000) + 1;
        for (let length = 24; length < 54; length++)
          if (replay(rolling, fps, length, Array(n).fill(blank)) === 2)
            correct++;
      }
      assert.equal(correct, 180);
    },
  );

  test(
    name + " keeps a repeat locked when hands return between model samples",
    () => {
      let correct = 0;
      for (let fps = 10; fps <= 15; fps++) {
        for (let length = 24; length < 54; length++) {
          const pause = [blank, blank, blank, motion(2), blank, blank, blank];
          if (replay(rolling, fps, length, pause) === 1) correct++;
        }
      }
      assert.equal(correct, 180);
    },
  );
}
