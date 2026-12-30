import boundary from "../packages/recognition/uzsl-starts.json" with { type: "json" };
// Training replay only. Construct artificial joins in memory, never upload
// examples, and count success only for a complete ordered list with no extras.
import * as ort from "onnxruntime-web";
import { createHash } from "node:crypto";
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
  const cache = new Map();
  async function infer(net, f) {
    const key =
      (net === model ? "m" : "v") +
      createHash("sha256").update(f).digest("base64");
    if (!cache.has(key)) {
      const out = await net.run({ hands: tensor(f) });
      cache.set(
        key,
        net === model
          ? {
              logits: Array.from(out.logits.data),
              similarity: Array.from(out.similarity.data),
            }
          : Array.from(out.order.data),
      );
    }
    return cache.get(key);
  }
  const clips = records.map(([label, hands, refs]) => ({
    label,
    rows: pack(policy, hands, refs),
  }));
  const report = {};
  for (const [name, expected, rows] of suites(clips)) {
    const sequence = expected.map((x) => x.label);
    const isolated = name === "longIsolated";
    const stream = isolated
      ? new IsolatedSigns(policy)
      : new RollingSigns(policy, phases.rollingMargin, boundary);
    const found = [];
    for (const [i, row] of [...rows, ...rest].entries()) {
      const step = stream.push(i * 125, row);
      if (isolated) {
        if (!step || typeof step === "string") continue;
        const votes = await Promise.all(
          step.samples.map((f) => infer(model, f)),
        );
        const match = resolveTitle(votes, policy, step.reviewOnly);
        if (!match) continue;
        const word = match.word ?? match.suggestion;
        if (
          !motionIssue(
            policy.labels.indexOf(word),
            await infer(verifier, step.samples[0]),
            policy.labels.length,
            phases.margin,
          )
        )
          found.push(word);
        continue;
      }
      for (let job = stream.next(); job; job = stream.next()) {
        const votes = await Promise.all(
          job.samples.map((f) => infer(model, f)),
        );
        const onset = job.trace
          ? Array.from(
              (await starts.run({ hands: tensor(job.trace) })).starts.data,
            )
          : undefined;
        const result = job.finish(
          votes,
          job.order ? await infer(verifier, job.order) : undefined,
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
