import { glide } from "./transition-fixture.mjs";
import boundary from "../packages/recognition/uzsl-starts.json" with { type: "json" };
// Training replay only. Construct artificial joins in memory, never upload
// examples, and count success only for a complete ordered list with no extras.
import * as ort from "onnxruntime-web";
import { load, pack, records } from "./private-tracks.mjs";
import { RollingSigns } from "../packages/recognition/stream.ts";
import { IsolatedSigns, resolveTitle } from "../packages/recognition/live.ts";
import { motionIssue } from "../packages/recognition/phases.ts";
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import baseline from "../packages/recognition/uzsl-model.json" with { type: "json" };
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };

const tensor = (data) => new ort.Tensor("float32", data, [1, 24, 2, 43]);
const rest = Array.from({ length: 6 }, () => new Float32Array(86));
function retime(rows, length) {
  return Array.from(
    { length },
    (_, i) => rows[Math.round((i * (rows.length - 1)) / (length - 1))],
  );
}
// Three artificial transition observations. Keep each visible hand intact
// while shifting its position. Never use these generated frames for parity.
function join(left, right) {
  const a = left.at(-1),
    b = right[0];
  return [
    ...left,
    ...[0.25, 0.5, 0.75].map((t) => {
      const row = (t < 0.5 ? a : b).slice();
      for (const p of [0, 43]) {
        if (!a[p + 42] || !b[p + 42]) continue;
        for (let i = 0; i < 42; i++)
          row[p + i] +=
            (b[p + (i % 2)] - a[p + (i % 2)]) * (t < 0.5 ? t : t - 1);
      }
      return row;
    }),
    ...right,
  ];
}
function* suites(clips) {
  const good = clips.filter((c) => c.label);
  const other = clips.filter((c) => !c.label);
  for (const [i, a] of good.entries()) {
    const b = good[(i + 7) % good.length],
      c = good[(i + 16) % good.length];
    const pair = [a, b],
      triple = [a, b, c];
    const timed = triple.map(({ rows }, j) =>
      retime(
        rows.slice(2, -2),
        Math.max(10, Math.round(rows.length * [0.77, 1.2, 0.63][j])),
      ),
    );
    yield ["pairs", pair, pair.flatMap((x) => x.rows)];
    yield ["triples", triple, triple.flatMap((x) => x.rows)];
    yield ["transitions", triple, timed.reduce(join)];
    const trimmed = triple.map(({ rows }) => {
      const edge = Math.max(1, Math.floor(rows.length / 10));
      return rows.slice(edge, -edge);
    });
    const [x, y, z] = trimmed;
    yield ["glidePair", pair, glide(x, y, 2 + (i % 6))];
    yield ["glideTriple", triple, glide(glide(x, y, 3), z, 6)];
    yield [
      "blinkTriple",
      triple,
      glide(glide(timed[0], timed[1], 6, true), timed[2], 4, true),
    ];
    const hold = [...x, x.at(-1), x.at(-1)];
    yield ["holdTriple", triple, glide(glide(hold, y, 4), [z[0], ...z], 3)];
    // Different neighbours for stress tests. Keep all three titles distinct.
    const others = good.filter((r) => r.label !== a.label);
    const next = others[(i + 3) % others.length];
    const remaining = others.filter((r) => r.label !== next.label);
    const last = remaining[(i + 11) % remaining.length];
    const flow = [a, next, last].map(({ rows }, j) =>
      retime(
        rows.slice(2, -2),
        Math.max(10, Math.round(rows.length * [0.85, 0.76, 1.12][j])),
      ),
    );
    const path = glide(glide(flow[0], flow[1], 5), flow[2], 3);
    yield [
      "phoneTriple",
      [a, next, last],
      retime(path, Math.round((path.length * 10) / 8)),
      100,
    ];
    yield ["reverseMiddle", [a, c], glide(glide(x, y.toReversed(), 4), z, 3)];
    const long = retime(a.rows, 113);
    yield ["longStream", [a], long];
    yield ["longIsolated", [a], long];
    yield [
      "longMiddle",
      triple,
      [...a.rows, ...retime(b.rows, 105), ...c.rows],
    ];
  }
  for (const [i, x] of other.entries()) {
    const a = good[i],
      b = good[i + 5];
    yield ["glideUnknown", [a, b], glide(glide(a.rows, x.rows, 4), b.rows, 5)];
    yield ["unknownMiddle", [a, b], [...a.rows, ...x.rows, ...b.rows]];
    yield [
      "unknownPair",
      [],
      [...x.rows, ...other[(i + 3) % other.length].rows],
    ];
  }
}
const starts = await load(boundary.sha256);
const verifier = await load(phases.sha256);
for (const policy of [baseline, context]) {
  const model = await load(policy.sha256);
  // Mirror one worker request at a time, including the ordered batch.
  async function classify(samples) {
    const n = samples.length;
    if (!n || n > policy.maxBatch) throw Error("Window count outside contract");
    const data = new Float32Array(n * 24 * 86);
    samples.forEach((s, i) => data.set(s, i * 24 * 86));
    const hands = new ort.Tensor("float32", data, [n, 24, 2, 43]);
    const { logits, similarity } = await model.run({ hands });
    const classes = policy.labels.length;
    const part = (t, i) =>
      Array.from(t.data.subarray(i * classes, (i + 1) * classes));
    return samples.map((_, i) => ({
      logits: part(logits, i),
      similarity: part(similarity, i),
    }));
  }
  async function verify(sample) {
    return Array.from(
      (await verifier.run({ hands: tensor(sample) })).order.data,
    );
  }
  const clips = records.map(([label, hands, refs]) => ({
    label,
    rows: pack(policy, hands, refs),
  }));
  const report = {};
  for (const [name, expected, rows, stepMs = 125] of suites(clips)) {
    const sequence = expected.map((x) => x.label);
    const isolated = name === "longIsolated";
    const stream = isolated
      ? new IsolatedSigns(policy)
      : new RollingSigns(policy, phases.rollingMargin, boundary);
    const found = [];
    for (const [i, row] of [...rows, ...rest].entries()) {
      const step = stream.push(i * stepMs, row);
      if (isolated) {
        if (!step || typeof step === "string") continue;
        const votes = await classify(step.samples);
        const match = resolveTitle(votes, policy, step.reviewOnly);
        if (!match) continue;
        const word = match.word ?? match.suggestion;
        if (
          !motionIssue(
            policy.labels.indexOf(word),
            await verify(step.samples[0]),
            policy.labels.length,
            phases.margin,
          )
        )
          found.push(word);
        continue;
      }
      for (let job = stream.next(); job; job = stream.next()) {
        const votes = await classify(job.samples);
        const onset = job.trace
          ? Array.from(
              (await starts.run({ hands: tensor(job.trace) })).starts.data,
            )
          : undefined;
        const result = job.finish(
          votes,
          job.order ? await verify(job.order) : undefined,
          onset,
        );
        if (result?.title) found.push(result.title);
      }
    }
    const count = (report[name] ??= { exact: 0, miss: 0, unexpected: 0 });
    let idx = 0;
    const ordered = found.every((word) => {
      idx = sequence.indexOf(word, idx) + 1;
      return idx > 0;
    });
    if (!ordered) count.unexpected++;
    else if (found.length === sequence.length) count.exact++;
    else count.miss++;
  }
  console.log(
    JSON.stringify({ trainingOnly: true, policy: policy.version, report }),
  );
  await model.release();
}
await verifier.release();
await starts.release();
