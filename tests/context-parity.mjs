// Offline only. Compare Python and browser-ready TS, then replay in a
// network-isolated Chromium worker. Never write out individual tracks.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { packContext } from "../packages/recognition/context.ts";
import {
  IsolatedSigns,
  packHands,
  resolveTitle,
} from "../packages/recognition/live.ts";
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
const synthetic = run(`from train_context import *
pair = np.random.default_rng(42).uniform(.3,.7,size=(2,43)).astype(np.float32)
pair[:,42]=1
ref=np.array([[.5,.2,1],[.49,.25,1],[.51,.25,1],[.68,.36,.8],[.33,.4,1]])
print(json.dumps([pair.tolist(),ref.tolist(),normalize(pair,ref).tolist()]))`);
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
assert.deepEqual(
  packContext(toHands(synthetic[0]), 16 / 9, toAnchors(synthetic[1])),
  Float32Array.from(synthetic[2].flat()),
);
const fixtures = JSON.parse(
  readFileSync("private/uzsl-variants/context-synthetic.json"),
);
const records =
  process.env.PRIVATE_DIAGNOSTIC === "1"
    ? run(`import numpy as np,json,os
data=[]
for i,r in enumerate(json.load(open("private/uzsl-v2/sources.json"))):
 with np.load(os.path.join(os.environ["PRIVATE_TRACKS"],f"{i}.npz"),allow_pickle=False) as d:
  data.append([r["title"] if r["role"]=="target" else None,d["hands"].tolist(),d["anchors"].tolist()])
print(json.dumps(data))`)
    : [];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  for (const policy of [context, baseline]) {
    if (policy === baseline && !records.length) continue;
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
    await page.evaluate(async (load) => {
      window.w = new Worker("/uzsl-worker.js");
      window.call = (data) =>
        new Promise((resolve, reject) => {
          w.onmessage = (e) =>
            e.data.failed ? reject(Error("inference failed")) : resolve(e.data);
          w.onerror = () => reject(Error("worker failed"));
          w.postMessage(data);
        });
      if (!(await window.call({ load })).ready) throw Error("model load");
    }, policy);
    const infer = async (samples) =>
      page.evaluate(
        async (input) =>
          (
            await window.call({
              samples: input.map((a) => Float32Array.from(a)),
            })
          ).outputs,
        samples.map((a) => Array.from(a)),
      );
    if (policy === context) {
      const outputs = await infer(fixtures.map((f) => f.hands));
      const error = Math.max(
        ...outputs.flatMap((o, i) =>
          policy.outputs.flatMap((k) =>
            o[k].map((v, j) => Math.abs(v - fixtures[i][k][j])),
          ),
        ),
      );
      assert.ok(error < 1e-4);
      console.log("synthetic parity", fixtures.length, error);
    }
    if (!records.length) continue;
    for (const [name, scale, tx, ty, degrees = 0] of [
      ["original", 1, 0, 0],
      ["shift", 0.72, 0.09, 0.12],
      ["zoom", 1.14, -0.05, -0.015],
      ["tilt-left", 1, 0, 0, -15],
      ["tilt-right", 1, 0, 0, 15],
    ]) {
      const rad = (degrees * Math.PI) / 180;
      const c = scale * Math.cos(rad),
        s = scale * Math.sin(rad);
      const transform = (p) => ({
        ...p,
        x: (p.x - 0.5) * c - ((p.y - 0.5) * s * 9) / 16 + 0.5 + tx,
        y: (p.y - 0.5) * c + ((p.x - 0.5) * s * 16) / 9 + 0.5 + ty,
      });
      let correct = 0,
        wrong = 0,
        miss = 0,
        falsePositive = 0,
        excluded = 0;
      for (const [label, hands, anchors] of records) {
        const gate = new IsolatedSigns(policy),
          words = [];
        for (let j = 0; j < hands.length + 6; j++) {
          const pts = toHands(hands[j] ?? []).map((h) => h.map(transform));
          const refs = toAnchors(
            anchors[Math.min(j - (j % 2), anchors.length - 1)],
          ).map(transform);
          const features =
            policy === context
              ? packContext(pts, 16 / 9, refs)
              : packHands(pts, 16 / 9);
          if (!features) {
            excluded++;
            gate.reset();
            continue;
          }
          const event = gate.push(j * 125, features);
          if (event && typeof event !== "string") {
            const decision = resolveTitle(
              await infer(event.samples),
              policy,
              event.reviewOnly,
            );
            if (decision) words.push(decision.word ?? decision.suggestion);
          }
        }
        if (!label) {
          if (words.length) falsePositive++;
        } else if (!words.length) miss++;
        else if (words.length === 1 && words[0] === label) correct++;
        else wrong++;
      }
      console.log(policy.version, name, "training only", {
        correct,
        miss,
        wrong,
        falsePositive,
        excluded,
      });
    }
    await page.close();
  }
} finally {
  await browser.close();
}
