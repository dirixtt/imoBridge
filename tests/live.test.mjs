import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import {
  packHands,
  resolveTitle,
  rankTitles,
  rankWords,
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
    if (r && typeof r !== "string") events.push(r.samples);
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
    assert.ok(!r || typeof r === "string");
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
  // A score of 0.25, above the review floor and below the strict one, whatever
  // the number of words.
  const weak = Math.log((policy.labels.length - 1) / 3);
  const a = result(2);
  assert.deepEqual(resolveTitle([a, a, a], policy, false), { word: "Rahmat" });
  assert.deepEqual(resolveTitle([a, a, a], policy, true), {
    suggestion: "Rahmat",
  });
  assert.deepEqual(resolveTitle([a, a, result(2, weak)], policy, false), {
    suggestion: "Rahmat",
  });
  assert.equal(
    resolveTitle([a, result(2, weak), result(2, weak)], policy, false),
    null,
  );
  assert.equal(resolveTitle([a, a, result(2, 14, 0.43)], policy, true), null);
  for (const r of [
    result(0),
    result(1),
    result(2, 1),
    result(2, 14, 0.01),
    result(2, NaN),
    result(2, 10, Infinity),
  ]) {
    assert.equal(resolveTitle([a, r, a], policy, false), null);
  }
  assert.equal(resolveTitle([a], policy, false), null);
});

test("slow camera preserves endpoints in milliseconds instead of dropping two whole frames", () => {
  const g = new IsolatedSigns(policy);
  for (let i = 0; i < 12; i++) g.push(i * 333, frame(i));
  const result = g.complete();
  assert.equal(result.reviewOnly, false);
  assert.equal(result.samples.length, 3);
  for (const [i, seq] of result.samples.entries()) {
    const last = 11 - Math.round((i * 125) / 333);
    assert.deepEqual(seq.slice(-86), frame(last));
    assert.deepEqual(seq.slice(0, 86), frame(0));
  }
  assert.notDeepEqual(result.samples[0], result.samples[1]);
  assert.notDeepEqual(result.samples[1], result.samples[2]);
});
test("sparse real observations are review only and brief flickers never go to inference", () => {
  for (const [count, ms, expected] of [
    [5, 333, "short"],
    [6, 125, "short"],
    [6, 333, true],
    [9, 200, true],
    [10, 125, false],
  ]) {
    const g = new IsolatedSigns(policy);
    for (let i = 0; i < count; i++) g.push(i * ms, frame(i));
    const r = g.complete();
    assert.equal(typeof r === "string" ? r : r.reviewOnly, expected);
  }
});
test("manual ending and interruptions require neutral and cannot double insert", () => {
  for (const manual of [true, false]) {
    const g = new IsolatedSigns(policy);
    for (let i = 0; i < 15; i++) g.push(i * 125, frame(i));
    if (manual) assert.equal(g.complete().samples.length, 3);
    else assert.equal(g.push(3000, frame(0)), "interrupted");
    assert.equal(g.complete(), null);
    for (let i = 0; i < 15; i++)
      assert.equal(g.push(3250 + i * 125, frame(i)), null);
    for (let i = 0; i < 3; i++)
      assert.equal(g.push(5250 + i * 125, blank), null);
    assert.equal(g.push(5625, blank), "ready");
    assert.equal(g.push(5750, frame(0)), "collecting");
  }
});

test("model scores average softmax over all classes, including other", () => {
  const others = policy.labels.length - 1;
  const view = (id) => ({
    logits: policy.labels.map(
      (_, i) => 1000 + (id === i ? Math.log(others) : 0),
    ),
    similarity: policy.labels.map(() => 1),
  });
  const [top] = rankTitles([view(2)], policy);
  assert.equal(top.id, 2);
  assert.ok(Math.abs(top.score - 0.5) < 1e-10);
  const ranked = rankTitles([view(0), view(0), view(2)], policy);
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].id, 0);
  assert.equal(ranked[1].id, 2);
  assert.ok(Math.abs(ranked[0].score - (1 + 0.5 / others) / 3) < 1e-10);
  const invalid = view(1);
  invalid.logits[2] = NaN;
  assert.deepEqual(rankTitles([invalid], policy), []);
  assert.deepEqual(rankTitles([view(1), view(1)], policy), []);
});
test("preview neither consumes movement nor scores static hands or queues repeated work", () => {
  const g = new IsolatedSigns(policy),
    baseline = new IsolatedSigns(policy),
    idle = new IsolatedSigns(policy);
  let n = 0;
  for (let i = 0; i < 16; i++) {
    const t = i * 125;
    idle.push(t, frame(1));
    assert.equal(idle.preview(t), null);
    g.push(t, frame(i));
    baseline.push(t, frame(i));
    const prefix = g.preview(t);
    if (prefix) {
      n++;
      assert.equal(prefix.length, 24 * 86);
    }
    assert.equal(g.preview(t), null);
  }
  assert.equal(n, 4);
  assert.deepEqual(g.complete(), baseline.complete());
  g.reset();
  assert.equal(g.preview(5000), null);
});
test("a long interval can only yield a reviewed sign and a real stall cancels it", () => {
  for (const delay of [0, 650, 1200]) {
    const g = new IsolatedSigns(policy);
    let interrupted = false;
    for (let i = 0; i < 14; i++) {
      const r = g.push(i * 125 + (i >= 5 ? delay : 0), frame(i));
      if (r === "interrupted") interrupted = true;
    }
    assert.equal(interrupted, delay === 1200);
    if (interrupted) assert.equal(g.complete(), null);
    else assert.equal(g.complete().reviewOnly, delay > 0);
  }
});

test("two empty frames across a stall do not release a manually finished sign", () => {
  const gate = new IsolatedSigns(policy);
  for (let i = 0; i < 16; i++) gate.push(i * 125, frame(i));
  assert.ok(gate.complete().samples);
  assert.equal(gate.push(2000, blank), null);
  assert.equal(gate.push(3400, blank), null);
  assert.equal(gate.push(3525, frame(4)), null);
  assert.equal(gate.push(3650, blank), null);
  assert.equal(gate.push(4025, blank), "ready");
  assert.equal(gate.push(4100, frame(0)), "collecting");
});

test("12–16 second motions require review and an overrun requires release", () => {
  for (const length of [97, 113, 129, 130]) {
    const gate = new IsolatedSigns(policy);
    let last;
    for (let i = 0; i < length; i++) last = gate.push(i * 125, frame(i));
    const segment = gate.complete();
    if (length === 130) {
      assert.equal(last, "release");
      assert.equal(segment, null);
      assert.equal(gate.push(130 * 125, frame(130)), null);
    } else {
      assert.equal(segment.reviewOnly, true);
      assert.equal(segment.samples.length, 3);
      assert.equal(segment.samples[0][0], frame(0)[0]);
    }
  }
});

test("the bundled classifier matches both pinned contracts", async () => {
  const bytes = await readFile("packages/recognition/uzsl-v7.bin");
  const digest = createHash("sha256").update(bytes).digest("hex");
  for (const contract of [policy, context])
    assert.equal(contract.sha256, digest);
});

test("a word just below the constant other score leads and is only proposed", () => {
  const view = (scores) => {
    const similarity = policy.labels.map((_, i) => scores[i] ?? 0.1);
    similarity[0] = 0.45;
    return { similarity, logits: similarity.map((x) => x * 16) };
  };
  const three = (scores) => Array(3).fill(view(scores));
  const near = three({ 2: 0.4, 3: 0.25 });
  assert.equal(rankTitles(near, policy)[0].id, 0);
  assert.equal(resolveTitle(near, policy, false), null);
  const ranked = rankWords(near, policy);
  assert.equal(ranked.title, "Rahmat");
  assert.equal(ranked.items[0].id, 2);
  assert.ok(ranked.items.every(({ id }) => id > 0));
  // Two close words need a choice. An unfamiliar movement stays other.
  assert.equal(rankWords(three({ 2: 0.4, 3: 0.37 }), policy).title, undefined);
  const far = rankWords(three({ 2: 0.25 }), policy);
  assert.equal(far.title, undefined);
  assert.equal(far.items[0].id, 0);
  const split = [view({ 2: 0.6 }), view({ 3: 0.5 }), view({ 3: 0.35 })];
  split[2].similarity[4] = 0.4;
  assert.equal(rankWords(split, policy).title, undefined);
});
