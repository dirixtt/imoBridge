import test from "node:test";
import assert from "node:assert/strict";
import { RollingSigns } from "../packages/recognition/stream.ts";
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };
import { motionIssue } from "../packages/recognition/phases.ts";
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
function order(id) {
  // One output per class, then three for altered motion.
  return Array.from({ length: model.labels.length + 3 }, (_, i) =>
    i === id ? 14 : 0,
  );
}
function simulation() {
  const stream = new RollingSigns(model, phases.rollingMargin),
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
          order(id),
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
  run(20, 2, model.streamSimilarity - 0.02);
  run(40, (i) => (i % 2 ? 2 : 3));
  assert.deepEqual(titles, []);
});
test("overload skips old scans and ignores replies after interruption or pause", () => {
  const stream = new RollingSigns(model, phases.rollingMargin);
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
  const stream = new RollingSigns(model, phases.rollingMargin);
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

test("a tracker dropout cannot unlock a duplicate or join partial signs", () => {
  const { stream, titles, run } = simulation();
  run(21, 2);
  // Duplicate camera timestamp invalidates the partial segment.
  assert.equal(stream.push(2500, hand(3)), "interrupted");
  run(20, 2);
  stream.interrupt(); // lost body references
  run(20, 2);
  assert.deepEqual(titles, ["Rahmat"]);
  stream.interrupt();
  run(6, null);
  run(20, 2);
  assert.deepEqual(titles, ["Rahmat", "Rahmat"]);
});

test("a 775 ms camera stall preserves the repeat lock and allows a different word", () => {
  const stream = new RollingSigns(model, phases.rollingMargin);
  const titles = [];
  let time = 0;
  for (const id of [2, 2, 3]) {
    for (let i = 0; i < 24; i++) {
      stream.push(time, hand(i));
      time += 125;
      for (let j = stream.next(); j; j = stream.next()) {
        const res = j.finish(
          j.samples.map(() => output(id)),
          order(id),
        );
        if (res?.title) titles.push(res.title);
      }
    }
    time += 650;
  }
  assert.deepEqual(titles, ["Rahmat", "Yordam"]);
});

test("neutral reuses a scan exactly once and still checks both earlier endings", () => {
  for (const delayed of [false, true]) {
    const stream = new RollingSigns(model, phases.rollingMargin);
    for (let i = 0; i < 9; i++) stream.push(125 * i, hand(i));
    const scan = stream.next();
    assert.equal(scan.samples.length, 1);
    if (!delayed) scan.finish([output(2)]);
    for (let i = 9; i < 13; i++) stream.push(125 * i, hand(null));
    if (delayed) scan.finish([output(2)]);
    const verify = stream.next();
    assert.equal(verify.samples.length, 2);
    assert.equal(verify.samples[0].at(-86), hand(7)[0]);
    assert.equal(verify.samples[1].at(-86), hand(6)[0]);
    assert.equal(
      verify.finish([output(2), output(delayed ? 3 : 2)], order(2)).title,
      delayed ? undefined : "Rahmat",
    );
    assert.equal(stream.next(), undefined);
  }
});

test("neutral skips a completed negative scan and checks a newly visible endpoint", () => {
  const { run, titles } = simulation();
  const calls = run(81, 0);
  assert.equal(run(6, null), calls);
  assert.deepEqual(titles, []);
  const stream = new RollingSigns(model, phases.rollingMargin);
  for (let i = 0; i < 9; i++) stream.push(i * 125, hand(i));
  const first = stream.next();
  stream.push(1125, hand(9));
  first.finish([output(2)]);
  for (let i = 10; i < 14; i++) stream.push(i * 125, hand(null));
  const latest = stream.next();
  assert.equal(latest.samples.length, 1);
  assert.equal(latest.samples[0].at(-86), hand(9)[0]);
  assert.equal(latest.finish([output(0)]).title, undefined);
  assert.equal(stream.next(), undefined);
});

test("a 1 FPS feed cannot assemble a sign from unrelated frames", () => {
  const stream = new RollingSigns(model, phases.rollingMargin);
  for (let i = 0; i < 30; i++) {
    stream.push(i * 1000, hand(i));
    assert.equal(stream.next(), undefined);
  }
});

test("an interrupted single-end candidate cannot be verified after a dropout", () => {
  const stream = new RollingSigns(model, phases.rollingMargin);
  for (let i = 0; i < 9; i++) stream.push(i * 125, hand(i));
  stream.next().finish([output(2)]);
  stream.interrupt();
  for (let i = 9; i < 15; i++) stream.push(i * 125, hand(null));
  assert.equal(stream.next(), undefined);
});

test("a reversed, reordered or partial motion cannot become a rolling title", () => {
  const count = model.labels.length;
  for (const [veto, issue] of [
    [count, "direction"],
    [count + 1, "sequence"],
    [count + 2, "sequence"],
    [0, "sequence"],
    [3, "sequence"],
  ]) {
    const stream = new RollingSigns(model, phases.rollingMargin);
    for (let i = 0; i <= 8; i++) stream.push(i * 125, hand(i));
    const first = stream.next();
    assert.equal(first.order, undefined);
    first.finish([output(2)]);
    for (let i = 9; i <= 12; i++) stream.push(i * 125, hand(null));
    const final = stream.next();
    assert.deepEqual(final.order, first.samples[0]);
    const response = final.finish([output(2), output(2)], order(veto));
    assert.equal(response.issue, issue);
    assert.equal(response.title, undefined);
  }
});

test("motion checks require valid logits and agreement by a full margin", () => {
  const count = model.labels.length,
    margin = phases.margin;
  const close = order(2);
  close[3] = 14 - margin + 0.01;
  assert.equal(motionIssue(2, close, count, margin), "sequence");
  close[3] = 14 - margin;
  assert.equal(motionIssue(2, close, count, margin), null);
  for (const values of [undefined, [0], order(1).fill(NaN)]) {
    assert.throws(
      () => motionIssue(2, values, count, margin),
      /Invalid motion/,
    );
  }
});

import boundary from "../packages/recognition/uzsl-starts.json" with { type: "json" };

test("a learned cut rechecks the previous end once, without bypassing evidence", () => {
  for (const [score, valid] of [
    [0.99, true],
    [0.99, false],
    [0.6, false],
  ]) {
    const stream = new RollingSigns(model, phases.rollingMargin, boundary);
    for (let i = 0; i < 16; i++) stream.push(i * 125, hand(i));
    const scan = stream.next();
    assert.equal(scan.trace.length, 24 * 86);
    assert.ok(scan.trace.slice(0, 8 * 86).every((x) => !x));
    assert.equal(scan.trace[8 * 86], hand(0)[0]);
    const starts = Array(24).fill(0);
    starts[19] = score;
    starts[23] = 1; // insufficient future evidence
    assert.equal(
      scan.finish(
        scan.samples.map(() => output(0)),
        undefined,
        starts,
      ).title,
      undefined,
    );
    const cut = stream.next();
    if (score < boundary.endThreshold) {
      assert.equal(cut, undefined);
      continue;
    }
    assert.equal(cut.trace, undefined);
    assert.equal(cut.samples[0].at(-86), hand(10)[0]);
    cut.finish(cut.samples.map(() => output(2)));
    const verify = stream.next();
    assert.equal(verify.samples.length, 2);
    const result = verify.finish([output(2), output(2)], order(valid ? 2 : 3));
    assert.equal(result.title, valid ? "Rahmat" : undefined);
    assert.equal(stream.next(), undefined);
  }
});
test("invalid onset replies fail closed and a reset drops a pending cut", () => {
  for (const bad of [
    undefined,
    [],
    Array(24).fill(NaN),
    Array(24).fill(1.1),
    Array(24).fill(-0.1),
  ]) {
    const stream = new RollingSigns(model, phases.rollingMargin, boundary);
    for (let i = 0; i < 16; i++) stream.push(i * 125, hand(i));
    const scan = stream.next();
    assert.throws(
      () =>
        scan.finish(
          scan.samples.map(() => output(2)),
          undefined,
          bad,
        ),
      /Invalid onset/,
    );
  }
  const stream = new RollingSigns(model, phases.rollingMargin, boundary);
  for (let i = 0; i < 16; i++) stream.push(i * 125, hand(i));
  const scan = stream.next();
  scan.finish(
    scan.samples.map(() => output(0)),
    undefined,
    Array(24).fill(1),
  );
  stream.interrupt();
  assert.equal(stream.next(), undefined);
});
test("three changes spread over repeated frames cannot identify a rolling sign", () => {
  const stream = new RollingSigns(model, phases.rollingMargin, boundary);
  for (let i = 0; i < 16; i++) {
    stream.push(i * 125, hand(Math.floor(i / 4)));
    assert.equal(stream.next(), undefined);
  }
});

// Synthetic poses and model replies. Two starts for the same second word
// agree on the class but disagree on whether the transition belongs to it.
function linkedSign(second = () => output(3)) {
  const stream = new RollingSigns(model, phases.rollingMargin, boundary);
  let next = 0;
  function scan(until, predict) {
    while (next <= until) {
      stream.push(next * 125, hand(next));
      next++;
    }
    const job = stream.next();
    assert.ok(job.trace);
    assert.ok(job.samples.length <= model.maxBatch);
    return job.finish(
      job.samples.map((_, i) => predict(i)),
      undefined,
      Array(24).fill(0),
    );
  }
  scan(8, () => output(2));
  scan(10, () => output(2));
  const first = stream.next();
  assert.equal(first.finish([output(2), output(2)], order(2)).title, "Rahmat");
  scan(26, second);
  scan(28, second);
  return stream;
}

test("a linked sign can move its start once, with independent ending and phase checks", () => {
  for (const outcome of ["accept", "phase", "disagree", "pause"]) {
    const stream = linkedSign();
    const first = stream.next();
    const votes = [output(3), output(3)];
    assert.equal(first.finish(votes, order(4)), null);
    const retry = stream.next();
    assert.equal(stream.next(), undefined);
    assert.equal(retry.samples.length, 2);
    assert.notDeepEqual(retry.order, first.order);
    assert.deepEqual(retry.order.slice(-86), first.order.slice(-86));
    if (outcome === "pause") stream.interrupt();
    const result = retry.finish(
      outcome === "disagree" ? [output(3), output(4)] : votes,
      order(outcome === "phase" ? 4 : 3),
    );
    assert.equal(result?.title, outcome === "accept" ? "Yordam" : undefined);
    assert.equal(stream.next(), undefined);
  }
});

test("no boundary retry after a reversal, a weak alternative or a competing title", () => {
  for (const [predict, veto] of [
    [() => output(3), model.labels.length],
    [(i) => output(3, i ? 0.95 : 1), 4],
    [(i) => output(i ? 4 : 3, i ? 0.96 : 1), 4],
  ]) {
    const stream = linkedSign(predict);
    const result = stream.next().finish([output(3), output(3)], order(veto));
    assert.equal(
      result.issue,
      veto === model.labels.length ? "direction" : "sequence",
    );
    assert.equal(stream.next(), undefined);
  }
});

test("a learned onset offers neighbouring starts only after a confirmed sign", () => {
  const stream = new RollingSigns(model, phases.rollingMargin, boundary);
  // Make every wrist distinct so the first sample identifies its position.
  function push(a, b) {
    for (let i = a; i <= b; i++) {
      const row = hand(i);
      row[0] = i / 64;
      stream.push(i * 125, row);
    }
  }
  function vote(id, start) {
    const scan = stream.next();
    const starts = Array(24).fill(0);
    if (start !== undefined) starts[start] = 0.75;
    scan.finish(
      scan.samples.map(() => output(id)),
      undefined,
      starts,
    );
  }
  push(0, 8);
  vote(2);
  push(9, 10);
  vote(2);
  stream.next().finish([output(2), output(2)], order(2));
  push(11, 26);
  vote(0, 11); // 24-row trace begins on observation 3, so onset is 14
  push(27, 28);
  const starts = stream.next().samples.map((s) => s[0] * 64);
  assert.ok([12, 14, 16].every((i) => starts.includes(i)));
  assert.equal(starts.length, new Set(starts).size);
  assert.ok(starts.length <= model.maxBatch);
});

test("one performance is enough without a phase model", () => {
  const stream = new RollingSigns(model);
  const titles = [];
  for (let i = 0; i < 20; i++) {
    stream.push(i * 125, hand(i));
    for (let job = stream.next(); job; job = stream.next()) {
      const result = job.finish(job.samples.map(() => output(2)));
      assert.equal(result?.issue, undefined);
      if (result?.title) titles.push(result.title);
    }
  }
  assert.deepEqual(titles, ["Rahmat"]);
});
