import boundary from "../packages/recognition/uzsl-starts.json" with { type: "json" };
// Fitted-data checks only. Every transformation shares a source with training.
import assert from "node:assert/strict";
import * as ort from "onnxruntime-web";
import { load, pack, records } from "./private-tracks.mjs";
import { IsolatedSigns, resolveTitle } from "../packages/recognition/live.ts";
import { motionIssue } from "../packages/recognition/phases.ts";
import { RollingSigns } from "../packages/recognition/stream.ts";
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import baseline from "../packages/recognition/uzsl-model.json" with { type: "json" };
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };

const empty = new Float32Array(86);
function variants(rows, label) {
  if (!label) return { other: rows };
  const n = rows.length,
    m = Math.floor(n / 2),
    q = Math.floor(n / 4);
  return {
    normal: rows,
    slow: rows.flatMap((row, i) => (i % 3 ? [row] : [row, row])),
    fast: rows.filter((_, i) => !(i % 2)),
    trim: rows.slice(2, -3),
    missing: rows.map((r, i) => (i % 9 === 4 ? empty : r)),
    reversed: rows.toReversed(),
    swap: [
      ...rows.slice(0, q),
      ...rows.slice(m, m + q),
      ...rows.slice(q, m),
      ...rows.slice(m + q),
    ],
    shift: [...rows.slice(m), ...rows.slice(0, m)],
    half: rows.slice(0, m),
    // A different partition from the four equal parts used in the first model.
    thirds: [
      ...rows.slice(Math.floor((2 * n) / 3)),
      ...rows.slice(0, Math.floor((2 * n) / 3)),
    ],
  };
}

const tensor = (data) => new ort.Tensor("float32", data, [1, 24, 2, 43]);
const starts = await load(boundary.sha256);
const guard = await load(phases.sha256);
async function verify(order) {
  const out = await guard.run({ hands: tensor(order) });
  return Array.from(out.order.data);
}

async function replay(session, policy, rows, mode) {
  const words = [];
  const stream =
    mode === "rolling"
      ? new RollingSigns(policy, phases.rollingMargin, boundary)
      : new IsolatedSigns(policy);
  async function infer(samples) {
    const results = [];
    for (const input of samples) {
      const { logits, similarity } = await session.run({
        hands: tensor(input),
      });
      results.push({
        logits: Array.from(logits.data),
        similarity: Array.from(similarity.data),
      });
    }
    return results;
  }
  for (const [i, row] of [...rows, ...Array(6).fill(empty)].entries()) {
    const step = stream.push((i * 1000) / policy.fps, row);
    if (mode === "isolated") {
      if (!step || typeof step === "string") continue;
      const choice = resolveTitle(
        await infer(step.samples),
        policy,
        step.reviewOnly,
      );
      if (!choice) continue;
      const title = choice.word ?? choice.suggestion;
      if (
        !motionIssue(
          policy.labels.indexOf(title),
          await verify(step.samples[0]),
          policy.labels.length,
          phases.margin,
        )
      )
        words.push(title);
      continue;
    }
    for (let job = stream.next(); job; job = stream.next()) {
      const res = job.finish(
        await infer(job.samples),
        job.order ? await verify(job.order) : undefined,
        job.trace
          ? Array.from(
              (await starts.run({ hands: tensor(job.trace) })).starts.data,
            )
          : undefined,
      );
      if (res?.title) words.push(res.title);
    }
  }
  return words;
}

for (const policy of [baseline, context]) {
  const session = await load(policy.sha256);
  const counts = {};
  for (const [label, hands, anchors] of records) {
    if (label) assert.ok(policy.labels.includes(label));
    const rows = pack(policy, hands, anchors);
    for (const [name, sequence] of Object.entries(variants(rows, label))) {
      const group = (counts[name] ??= {});
      for (const mode of ["isolated", "rolling"]) {
        const words = await replay(session, policy, sequence, mode);
        const score = (group[mode] ??= { matched: 0, unexpected: 0, empty: 0 });
        if (!words.length) score.empty++;
        else if (words.length === 1 && words[0] === label) score.matched++;
        else score.unexpected++;
      }
    }
  }
  console.log(
    JSON.stringify({
      trainingOnly: true,
      policy: policy.version,
      phase: phases.version,
      counts,
    }),
  );
  await session.release();
}
await guard.release();
await starts.release();
