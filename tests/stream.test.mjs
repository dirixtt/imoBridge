import test from "node:test";
import assert from "node:assert/strict";
import { RollingSigns } from "../packages/recognition/stream.ts";
import model from "../packages/recognition/uzsl-model.json" with { type: "json" };

// Synthetic motion and logits only. These fixtures measure control flow.
function hand(i) {
  const row = new Float32Array(86);
  if (i === null) return row;
  for (let k = 0; k < 42; k += 2) row[k] = 0.2 + 0.04 * (i % 8);
  row[42] = 1;
  return row;
}
function output(id, sim = 1) {
  return {
    logits: model.labels.map((_, i) => (i === id ? 14 : 0)),
    similarity: model.labels.map(() => sim),
  };
}
function simulation() {
  const stream = new RollingSigns(model),
    titles = [];
  let time = 0,
    calls = 0;
  function run(n, id, sim = 1, hold = false) {
    for (let k = 0; k < n; k++) {
      stream.push(time, hand(id === null ? null : hold ? 0 : k));
      time += 125;
      for (let job = stream.next(); job; job = stream.next()) {
        assert.ok(++calls < 500);
        assert.ok(job.samples.length <= 11);
        assert.ok(job.samples.every((s) => s.length === 24 * 86));
        assert.equal(stream.next(), undefined);
        const result = job.finish(
          job.samples.map((_, i) =>
            output(typeof id === "function" ? id(i) : id, sim),
          ),
        );
        if (result?.title) titles.push(result.title);
      }
    }
    return calls;
  }
  return { stream, titles, run };
}
test("rolling signs in order, repeat lock, neutral and explicit repeat", () => {
  const { stream, titles, run } = simulation();
  run(37, 2);
  run(30, 3);
  run(20, 3, 1, true);
  assert.deepEqual(titles, ["Rahmat", "Yordam"]);
  run(6, null);
  run(20, 3);
  stream.reset();
  run(20, 3);
  assert.deepEqual(titles, ["Rahmat", "Yordam", "Yordam", "Yordam"]);
});
test("static hands, unknown motion, weak similarity and conflicts do not qualify", () => {
  const { run, titles } = simulation();
  assert.equal(run(100, 2, 1, true), 0);
  run(60, 0);
  run(20, 2, 0.93);
  run(40, (i) => (i % 2 ? 2 : 3));
  assert.deepEqual(titles, []);
});
test("overload skips old scans and ignores replies after interruption or pause", () => {
  const stream = new RollingSigns(model);
  for (let i = 0; i < 9; i++) stream.push(i * 125, hand(i));
  const old = stream.next();
  for (let i = 9; i < 31; i++) stream.push(i * 125, hand(i));
  assert.equal(stream.next(), undefined);
  assert.equal(old.finish(old.samples.map(() => output(2))), null);
  const current = stream.next();
  assert.equal(current.samples[0].at(-86), hand(30)[0]);
  assert.equal(stream.push(5500, hand(3)), "interrupted");
  assert.equal(current.finish([]), null);
  for (let i = 0; i < 9; i++) stream.push(6000 + i * 125, hand(i));
  const paused = stream.next();
  stream.reset();
  assert.equal(paused.finish([]), null);
  assert.equal(stream.next(), undefined);
});
test("three endings must agree, malformed worker results fail closed", () => {
  const stream = new RollingSigns(model);
  for (let i = 0; i < 9; i++) stream.push(i * 125, hand(i));
  const first = stream.next();
  assert.equal(first.finish([output(2)]).title, undefined);
  stream.push(1125, hand(9));
  stream.push(1250, hand(10));
  assert.equal(stream.next().finish([output(2)]), null);
  const verify = stream.next();
  assert.equal(verify.samples.length, 2);
  assert.equal(verify.finish([output(2), output(3)]).title, undefined);
  stream.push(1375, hand(11));
  stream.push(1500, hand(12));
  assert.throws(() => stream.next().finish([]), /Invalid stream/);
});
