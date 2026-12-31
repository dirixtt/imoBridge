// Synthetic hand paths and background votes. Exercise both motion gates,
// without changing the wrist-sorted tensors that reach either classifier.
import assert from "node:assert/strict";
import test from "node:test";
import {
  difference,
  IsolatedSigns,
  packHands,
} from "../packages/recognition/live.ts";
import { RollingSigns } from "../packages/recognition/stream.ts";
import model from "../packages/recognition/uzsl-model.json" with { type: "json" };
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };

function palm(x, y) {
  return Array.from({ length: 21 }, (_, k) => ({
    x: x + (k % 4) * 0.01,
    y: y - Math.floor(k / 4) * 0.012,
    z: 0,
  }));
}

test("motion pairs hands once, ignores missing slots and leaves the masks intact", () => {
  const a = packHands([palm(0.2, 0.3), palm(0.8, 0.4)], 4 / 3);
  const b = packHands([palm(0.8, 0.4)], 4 / 3);
  const absent = packHands([], 4 / 3);
  const rightOnly = absent.slice();
  rightOnly.set(b.subarray(0, 43), 43);
  for (const row of [b, rightOnly, absent]) {
    assert.equal(difference(row, a), 0);
    assert.equal(difference(a, row), 0);
  }
  assert.deepEqual(b, packHands([palm(0.8, 0.4)], 4 / 3));
  assert.deepEqual(a, packHands([palm(0.2, 0.3), palm(0.8, 0.4)], 4 / 3));
  const joined = packHands([palm(0.8, 0.4), palm(0.81, 0.4)], 4 / 3);
  assert.ok(difference(joined, a) > 0.3);
});

function trial(kind, fps, period, phase, dir) {
  const stream = new RollingSigns(model, phases.rollingMargin);
  const iso = new IsolatedSigns(model);
  let scans = 0,
    previews = 0;
  for (let i = 0; i < 4 * fps; i++) {
    const flip = (i + phase) % period === 0;
    const move = 0.055 * Math.sin((i * 4 * Math.PI) / fps);
    const arm = kind === "moving" || kind === "single";
    const stable = palm(0.5 + dir * 0.25, 0.55 + (arm ? move : 0));
    let hands = [stable, palm(0.5 - dir * 0.25, 0.5)];
    if (kind === "single" || flip) hands.pop();
    if (kind === "crossed")
      hands = [palm(0.5 + (flip ? -1 : 1) * 0.001, 0.36), palm(0.5, 0.65)];
    if (kind === "fingers") for (let k = 6; k < 21; k++) stable[k].x += move;
    const row = packHands(hands, 4 / 3),
      time = (i * 1000) / fps;
    iso.push(time, row);
    if (iso.preview(time)) previews++;
    stream.push(time, row);
    const job = stream.next();
    if (job) {
      scans++;
      job.finish(
        job.samples.map(() => ({
          logits: model.labels.map((_, j) => (j === 0 ? 20 : 0)),
          similarity: model.labels.map(() => 0),
        })),
      );
    }
  }
  return { scans, previews, result: iso.complete() };
}

for (const kind of ["clipped", "crossed", "moving", "single", "fingers"]) {
  test("synthetic motion gate across four input rates • " + kind, () => {
    const expected = kind !== "clipped" && kind !== "crossed";
    for (const fps of [8, 10, 12, 15])
      for (const period of [2, 3, 4])
        for (const phase of [0, 1])
          for (const dir of [-1, 1]) {
            const { scans, previews, result } = trial(
              kind,
              fps,
              period,
              phase,
              dir,
            );
            assert.equal(scans > 0, expected);
            assert.equal(previews > 0, expected);
            if (expected) assert.equal(result.samples.length, model.stable);
            else assert.equal(result, "unknown");
          }
  });
}
