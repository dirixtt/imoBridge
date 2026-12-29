import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { preparePilot } from "../packages/recognition/pilot.ts";
import { resolveTitle, IsolatedSigns } from "../packages/recognition/live.ts";
const base = "private/uzsl-v2/";
const contract = JSON.parse(
  readFileSync("packages/recognition/uzsl-model.json"),
);
const fixtures = JSON.parse(
  readFileSync("private/uzsl-variants/model-synthetic.json"),
);
const prep = JSON.parse(readFileSync(base + "sampler.json"));
assert.deepEqual(
  Array.from(preparePilot(Float32Array.from(prep.raw))),
  prep.expected,
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage();
  const site = "http://127.0.0.1:4378";
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== site) return r.abort();
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<title>Offline parity</title>",
      });
    if (!/^\/(uzsl-worker\.js|uzsl\/[\w.-]+)$/.test(u.pathname))
      return r.abort();
    return r.fulfill({
      path: "apps/web/public" + u.pathname,
      contentType: u.pathname.endsWith(".wasm")
        ? "application/wasm"
        : u.pathname.endsWith(".onnx")
          ? "application/octet-stream"
          : "text/javascript",
    });
  });
  await page.goto(site);
  await page.evaluate(
    (contract) =>
      new Promise((resolve, reject) => {
        window.w = new Worker("/uzsl-worker.js");
        w.onerror = () => reject(Error("worker failed"));
        w.onmessage = ({ data }) =>
          data.ready ? resolve() : reject(Error("loading failed"));
        w.postMessage({ load: contract });
      }),
    contract,
  );
  const infer = (samples) =>
    page.evaluate(
      (rows) =>
        new Promise((resolve, reject) => {
          w.onmessage = ({ data }) =>
            data.outputs
              ? resolve(data.outputs)
              : reject(Error("inference failed"));
          w.postMessage({ samples: rows.map((r) => Float32Array.from(r)) });
        }),
      samples.map((s) => Array.from(s)),
    );
  const outputs = await infer(fixtures.map((f) => f.hands));
  let maxError = 0;
  for (const [i, out] of outputs.entries())
    for (const name of contract.outputs) {
      assert.equal(out[name].length, contract.labels.length);
      out[name].forEach((v, j) => {
        maxError = Math.max(maxError, Math.abs(v - fixtures[i][name][j]));
      });
    }
  assert.ok(maxError < 1e-4);
  console.log({ maxError, synthetic: outputs.length });
  // Optional in-sample diagnostics. Never send recorded coordinates to a remote page.
  if (process.env.PRIVATE_DIAGNOSTIC === "1") {
    const { execFileSync } = await import("node:child_process");
    const rows = JSON.parse(
      execFileSync(
        ".venv/bin/python",
        [
          "-c",
          `import json,numpy as np
p='private/uzsl-v2/'
print(json.dumps([[r['entry'],r['title'] if r['role']=='target' else None,np.load(p+'landmarks/'+r['sha256']+'.npy',allow_pickle=False).reshape(-1,86).tolist()] for r in json.load(open(p+'inventory.json'))]))`,
        ],
        { maxBuffer: 8e6 },
      ),
    );
    let correct = 0,
      wrong = 0,
      rejected = 0,
      other = 0;
    for (const [id, label, frames] of rows) {
      const gate = new IsolatedSigns(contract);
      const words = [];
      let i = 0;
      for (const row of [...frames, ...Array(6).fill(new Float32Array(86))]) {
        const event = gate.push(i++ * 125, Float32Array.from(row));
        if (event && typeof event !== "string") {
          const decision = resolveTitle(
            await infer(event.samples),
            contract,
            event.reviewOnly,
          );
          if (decision && "word" in decision) words.push(decision.word);
        }
      }
      if (words.length === 1 && words[0] === label) correct++;
      else if (words.length) wrong++;
      else if (label) {
        rejected++;
        console.log("abstention", id);
      } else other++;
    }
    console.log({ trainingOnly: true, correct, wrong, rejected, other });
  }
} finally {
  await browser.close();
}
