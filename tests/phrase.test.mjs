import test from "node:test";
import assert from "node:assert/strict";
import { PhraseSigns } from "../packages/recognition/phrase.ts";
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };

// Synthetic motion and scores only. These fixtures measure control flow.
// The sign shown in a frame is encoded in the wrist height.
function hand(i, id, still) {
  const row = new Float32Array(86);
  if (id === null) return row;
  for (let k = 0; k < 42; k += 2) row[k] = 0.2 + (still ? 0 : 0.04 * (i % 8));
  row[1] = id / 100;
  row[42] = 1;
  return row;
}
// A window scores by the share of its frames that belong to one sign.
function score(sample, ceiling) {
  const counts = new Map();
  for (let i = 0; i < 24; i++) {
    const id = Math.round(sample[i * 86 + 1] * 100);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const similarity = policy.labels.map((_, id) =>
    id ? 0.2 + ceiling * ((counts.get(id) ?? 0) / 24) ** 3 : 0.45,
  );
  return { similarity, logits: similarity.map((x) => x * 16) };
}
function signer(ceiling = 0.6) {
  const phrase = new PhraseSigns(policy);
  const words = [];
  let time = 0;
  function run(n, id, still = false) {
    for (let i = 0; i < n; i++) {
      phrase.push((time += 125), hand(i, id, still));
      words.push(...phrase.flush());
      for (let job = phrase.next(); job; job = phrase.next()) {
        assert.ok(job.samples.length <= 7);
        assert.ok(job.samples.every((s) => s.length === 24 * 86));
        assert.equal(phrase.next(), undefined);
        const result = job.finish(job.samples.map((s) => score(s, ceiling)));
        if (result) words.push(...result.words);
        assert.equal(job.finish([]), null);
      }
    }
    return words.map(({ title }) => title);
  }
  return { phrase, run, words, skip: (ms) => (time += ms) };
}

test("a phrase without pauses is split into its words in order", () => {
  const { run } = signer();
  run(12, 2);
  run(12, 3);
  assert.deepEqual(run(12, 8).slice(0, 2), ["Rahmat", "Yordam"]);
  assert.deepEqual(run(6, null), ["Rahmat", "Yordam", "Kutmoq"]);
});

test("a word appears while the next sign is under way", () => {
  const { run } = signer();
  run(12, 2);
  assert.deepEqual(run(8, 3), ["Rahmat"]);
});

test("a long sign is written once and a repeat after lowered hands again", () => {
  const { run } = signer();
  assert.deepEqual(run(60, 2), ["Rahmat"]);
  assert.deepEqual(run(4, null), ["Rahmat"]);
  run(12, 2);
  assert.deepEqual(run(4, null), ["Rahmat", "Rahmat"]);
});

test("resting hands, unfamiliar motion and short fragments stay silent", () => {
  for (const [ceiling, n, still] of [
    [0.6, 40, true],
    [0.25, 40, false],
    [0.6, 3, false],
  ]) {
    const { run } = signer(ceiling);
    run(n, 2, still);
    assert.deepEqual(run(6, null), []);
  }
});

test("lost frames drop the partial sign without writing the last word twice", () => {
  const { run, skip, phrase } = signer();
  run(20, 2);
  skip(2000);
  assert.equal(phrase.push(0, hand(0, 2)), "interrupted");
  assert.deepEqual(run(20, 2), ["Rahmat"]);
  assert.deepEqual(run(14, 3), ["Rahmat", "Yordam"].slice(0, 2));
});

test("replies from before a reset and malformed scores are rejected", () => {
  const phrase = new PhraseSigns(policy);
  let job;
  for (let i = 0; i < 12 && !job; i++) {
    phrase.push(i * 125, hand(i, 2));
    job = phrase.next();
  }
  phrase.reset();
  assert.equal(job.finish(job.samples.map((s) => score(s, 0.6))), null);
  let again;
  for (let i = 20; i < 34 && !again; i++) {
    phrase.push(i * 125, hand(i, 2));
    again = phrase.next();
  }
  assert.throws(() => again.finish([]), /Invalid phrase outputs/);
});
