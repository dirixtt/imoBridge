import { glide } from "./transition-fixture.mjs";
import boundary from "../packages/recognition/uzsl-starts.json" with { type: "json" };
import { RollingSigns } from "../packages/recognition/stream.ts";
// Compare synthetic tensors to a private PyTorch export. Optional local
// replay uses only authorized training data. No coordinates are logged.
import { readFileSync } from "node:fs";
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };
const edges = JSON.parse(
  readFileSync("private/uzsl-boundaries/synthetic.json", "utf8"),
);
const fixtures = JSON.parse(
  readFileSync("private/uzsl-variants/phases-synthetic.json", "utf8"),
);
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { chromium } from "playwright";
import { packContext } from "../packages/recognition/context.ts";
import { packHands } from "../packages/recognition/live.ts";
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import baseline from "../packages/recognition/uzsl-model.json" with { type: "json" };

const run = (code) =>
  JSON.parse(
    execFileSync(
      ".venv/bin/python",
      ["-c", "import sys;sys.path.insert(0,'ai')\n" + code],
      { maxBuffer: 16e6 },
    ),
  );
const toHands = (pair) =>
  pair
    .filter((slot) => slot[42])
    .map((slot) =>
      Array.from({ length: 21 }, (_, i) => ({
        x: slot[2 * i],
        y: slot[2 * i + 1],
        z: 0,
      })),
    );
const toAnchors = (points) =>
  points.map(([x, y, visibility]) => ({ x, y, visibility }));
const replay = process.env.PRIVATE_DIAGNOSTIC === "1";
if (replay && !process.env.PRIVATE_TRACKS)
  throw Error("Private clip directory and opt-in required");
const records = !replay
  ? []
  : run(`import numpy as np,json,os
data=[]
for i,r in enumerate(json.load(open("private/uzsl-v2/sources.json"))):
 if i not in (0,2,3) and r["title"] != "Tanishmoq": continue
 with np.load(os.path.join(os.environ["PRIVATE_TRACKS"],f"{i}.npz"),allow_pickle=False) as d:
  data.append([r["title"] if r["role"]=="target" else "other",d["hands"].tolist(),d["anchors"].tolist()])
print(json.dumps(data))`);
if (replay)
  assert.deepEqual(
    records.slice(0, 3).map(([label]) => label),
    ["Salomlashish", "Rahmat", "Yordam"],
  );
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  for (const policy of [context, baseline]) {
    assert.equal(policy.fps, 8);
    const page = await browser.newPage({ serviceWorkers: "block" });
    const origin = "http://127.0.0.1:4378";
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<title>Offline diagnostic</title>",
        });
      if (!/^\/(uzsl-worker\.js|uzsl\/[\w.-]+)$/.test(url.pathname))
        return route.abort();
      return route.fulfill({
        path: "apps/web/public" + url.pathname,
        contentType: url.pathname.endsWith(".wasm")
          ? "application/wasm"
          : url.pathname.endsWith(".onnx")
            ? "application/octet-stream"
            : "text/javascript",
      });
    });
    await page.goto(origin);
    await page.evaluate(
      async ({ load, phases, boundary }) => {
        window.w = new Worker("/uzsl-worker.js");
        window.call = (data) =>
          new Promise((resolve, reject) => {
            w.onmessage = (e) =>
              e.data.failed
                ? reject(Error("inference failed"))
                : resolve(e.data);
            w.onerror = () => reject(Error("worker failed"));
            w.postMessage(data);
          });
        if (!(await window.call({ load, phases, boundary })).ready)
          throw Error("model load");
      },
      { load: policy, phases, boundary },
    );
    const infer = async (samples, order, trace) =>
      page.evaluate(
        ({ input, verify, recent }) =>
          window.call({
            samples: input.map((a) => Float32Array.from(a)),
            order: verify ? Float32Array.from(verify) : undefined,
            trace: recent ? Float32Array.from(recent) : undefined,
          }),
        {
          input: samples.map((a) => Array.from(a)),
          verify: order ? Array.from(order) : null,
          recent: trace ? Array.from(trace) : null,
        },
      );
    let startError = 0;
    for (const fixture of edges) {
      const { starts } = await infer([fixture.hands], undefined, fixture.hands);
      assert.equal(starts.length, 24);
      for (const [i, value] of starts.entries())
        startError = Math.max(startError, Math.abs(value - fixture.starts[i]));
    }
    assert.ok(startError < 1e-4);
    console.log(boundary.version, { synthetic: edges.length, startError });
    let maxError = 0;
    for (const fixture of fixtures) {
      const { order } = await infer([fixture.hands], fixture.hands);
      assert.equal(order.length, phases.labels.length);
      for (const [i, logit] of order.entries())
        maxError = Math.max(maxError, Math.abs(logit - fixture.order[i]));
    }
    assert.ok(maxError < 1e-4);
    console.log(policy.version, { synthetic: fixtures.length, maxError });
    if (!replay) {
      await page.close();
      continue;
    }
    const empty = new Float32Array(86);
    const stimuli = records.map(([label, hs, refs]) => {
      const rows = hs.map((p, i) =>
        policy === context
          ? packContext(toHands(p), 16 / 9, toAnchors(refs[i - (i % 2)]))
          : packHands(toHands(p), 16 / 9),
      );
      assert.ok(
        rows.every(Boolean),
        "Missing reference. Check the extraction before replaying.",
      );
      const visible = (r) => r[42] || r[85];
      return [
        label,
        rows.slice(rows.findIndex(visible), rows.findLastIndex(visible) + 1),
      ];
    });
    const [hello, a, b] = stimuli.map((x) => x[1]);
    const forms = stimuli.filter(([label]) => label === "Tanishmoq");
    assert.equal(forms.length, 2);
    const slow = Array.from(
      { length: 105 },
      (_, i) => a[Math.round((i * (a.length - 1)) / 104)],
    );
    const pair = [...a, ...b];
    const rest = Array(6).fill(empty);
    for (const [name, rows, expected] of [
      ["variant one", forms[0][1], ["Tanishmoq"]],
      ["variant two", forms[1][1], ["Tanishmoq"]],
      ["triple", [...hello, ...a, ...b], ["Salomlashish", "Rahmat", "Yordam"]],
      [
        "curved transitions",
        glide(glide(hello.slice(2, -2), a.slice(2, -2), 4), b.slice(2, -2), 6),
        ["Salomlashish", "Rahmat", "Yordam"],
      ],
      [
        "long middle",
        [...hello, ...slow, ...b],
        ["Salomlashish", "Rahmat", "Yordam"],
      ],
      ["forward", pair, ["Rahmat", "Yordam"]],
      ["other order", [...b, ...a], ["Yordam", "Rahmat"]],
      [
        "double speed",
        pair.filter((_, i) => i % 2 === 0),
        ["Rahmat", "Yordam"],
      ],
      ["reverse", [...a.toReversed(), ...b.toReversed()], []],
      ["repeat", [...a, ...rest, ...a], ["Rahmat", "Rahmat"]],
    ]) {
      const stream = new RollingSigns(policy, phases.rollingMargin, boundary),
        words = [];
      for (const [i, row] of [...rows, ...rest].entries()) {
        stream.push(i * 125, row);
        for (let job = stream.next(); job; job = stream.next()) {
          const { outputs, order, starts } = await infer(
            job.samples,
            job.order,
            job.trace,
          );
          const result = job.finish(outputs, order, starts);
          if (result?.title) words.push(result.title);
        }
      }
      assert.deepEqual(words, expected);
      console.log("training replay", name, "ok");
    }
    await page.close();
  }
} finally {
  await browser.close();
}
