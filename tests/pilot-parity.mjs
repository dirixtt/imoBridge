// Private ONNX smoke test with synthetic 24-frame tensors. No network or camera.
import ts from "typescript";
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const load = (p) => readFileSync("private/pilot/" + p);
const manifest = JSON.parse(load("model/manifest.json"));
const model = load("model/pilot.onnx");
const fixtures = JSON.parse(load("synthetic-parity.json"));
assert.equal(manifest.live, false);
assert.deepEqual(manifest.shape, [1, 24, 2, 43]);
assert.equal(createHash("sha256").update(model).digest("hex"), manifest.sha256);
const prep = fixtures.pop();
const js = ts.transpileModule(
  readFileSync("packages/recognition/pilot.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const worker = String.raw`
importScripts("/ort.wasm.min.js");
onmessage=async({data})=>{
 try {
   ort.env.wasm.numThreads=1;
   ort.env.wasm.wasmPaths=self.location.origin+"/";
   const session=await ort.InferenceSession.create("/pilot.onnx",{executionProviders:["wasm"]});
   const result=[];
   const timings=[];
   for(let i=0;i<22;i++){
    const hands=new ort.Tensor("float32",Float32Array.from(data[i%2].hands),[1,24,2,43]);
    const start=performance.now();
    const {logits}=await session.run({hands});
    if (i>=2)timings.push(performance.now()-start);
    else result.push(Array.from(logits.data));
    hands.dispose();
    logits.dispose();
   }
   await session.release();
   postMessage({result,timings});
 } catch(error){postMessage({error:String(error)});}
};
`;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage();
  const site = "http://127.0.0.1:8723";
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== site) return route.abort();
    const name = url.pathname.slice(1);
    if (!name)
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Private model check</title>",
      });
    if (name === "pilot.onnx")
      return route.fulfill({
        body: model,
        contentType: "application/octet-stream",
      });
    if (name === "worker.js")
      return route.fulfill({ body: worker, contentType: "text/javascript" });
    if (
      [
        "ort.wasm.min.js",
        "ort-wasm-simd-threaded.mjs",
        "ort-wasm-simd-threaded.wasm",
      ].includes(name)
    )
      return route.fulfill({
        path: "node_modules/onnxruntime-web/dist/" + name,
        contentType: name.endsWith("wasm")
          ? "application/wasm"
          : "text/javascript",
      });
    return route.abort();
  });
  await page.goto(site);
  const correct = await page.evaluate(
    async ({ js, prep }) => {
      const url = URL.createObjectURL(
        new Blob([js], { type: "text/javascript" }),
      );
      const { preparePilot } = await import(url);
      URL.revokeObjectURL(url);
      const actual = preparePilot(Float32Array.from(prep.raw));
      return (
        actual.length === prep.expected.length &&
        actual.every((v, i) => v === prep.expected[i])
      );
    },
    { js, prep },
  );
  assert.ok(correct, "Browser did not reproduce the temporal sample");
  const run = await page.evaluate(
    (data) =>
      new Promise((resolve, reject) => {
        const w = new Worker("/worker.js");
        const timer = setTimeout(() => {
          w.terminate();
          reject(Error("Timeout"));
        }, 90000);
        w.onerror = (event) => {
          clearTimeout(timer);
          reject(Error(event.message));
        };
        w.onmessage = (e) => {
          clearTimeout(timer);
          w.terminate();
          resolve(e.data);
        };
        w.postMessage(data);
      }),
    fixtures,
  );
  if (run.error) throw Error(run.error);
  let max = 0;
  for (const [i, f] of fixtures.entries()) {
    assert.equal(run.result[i].length, manifest.labels.length);
    assert.equal(run.result[i].length, f.logits.length);
    f.logits.forEach((value, j) => {
      max = Math.max(max, Math.abs(value - run.result[i][j]));
    });
  }
  assert.ok(max < 1e-4, "Unexpected CPU/WASM drift: " + max);
  const timings = run.timings.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      synthetic: true,
      preprocessMatched: correct,
      shape: manifest.shape,
      outputs: manifest.labels.length,
      fixtures: fixtures.length,
      maxAbsoluteError: max,
      forwardRuns: timings.length,
      medianMs: (timings[9] + timings[10]) / 2,
      p95Ms: timings[18],
    }),
  );
} finally {
  await browser.close();
}
