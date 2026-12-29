// Isolate rolling-window scheduling on synthetic input. No model, camera,
// browser or network. Use the same script at both revisions.
import assert from "node:assert/strict";
import { RollingSigns } from "../packages/recognition/stream.ts";
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };

const negative = {
  logits: policy.labels.map((_, i) => (i === 0 ? 14 : 0)),
  similarity: policy.labels.map(() => 1),
};
const rows = Array.from({ length: 87 }, (_, i) => {
  const row = new Float32Array(86);
  if (i < 81) {
    for (const offset of [0, 43]) {
      row.fill(0.4 + Math.sin(i / 2) * 0.15, offset, offset + 42);
      row[offset + 42] = 1;
    }
  }
  return row;
});
function run() {
  const stream = new RollingSigns(policy, phases.rollingMargin);
  let jobs = 0,
    windows = 0,
    finalWindows = 0;
  for (const [i, row] of rows.entries()) {
    stream.push(i * 125, row);
    for (let job = stream.next(); job; job = stream.next()) {
      jobs++;
      windows += job.samples.length;
      if (!row[42]) finalWindows += job.samples.length;
      const event = job.finish(job.samples.map(() => negative));
      assert.equal(event?.title, undefined);
    }
  }
  return { jobs, windows, finalWindows };
}
const counts = run();
for (let i = 0; i < 20; i++) run();
const times = [];
for (let i = 0; i < 100; i++) {
  const t = performance.now();
  const result = run();
  times.push(performance.now() - t);
  assert.deepEqual(result, counts);
}
times.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    ...counts,
    synthetic: true,
    medianMs: +times[49].toFixed(2),
    p95Ms: +times[94].toFixed(2),
  }),
);
