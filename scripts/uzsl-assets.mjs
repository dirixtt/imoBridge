import { readFile, mkdir, copyFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const dir = "apps/web/public/uzsl";
const baseline = JSON.parse(
  await readFile("packages/recognition/uzsl-model.json", "utf8"),
);
const context = JSON.parse(
  await readFile("packages/recognition/uzsl-context.json", "utf8"),
);
// Both input modes share one classifier, stored next to its contract.
if (
  [baseline, context].some(
    (p) =>
      p.batchAxis !== 0 ||
      p.maxBatch !== 16 ||
      p.labels.length < 2 ||
      p.paths.length !== p.labels.length ||
      p.similarity.length !== p.labels.length,
  ) ||
  baseline.sha256 !== context.sha256 ||
  JSON.stringify(context.labels) !== JSON.stringify(baseline.labels) ||
  JSON.stringify(context.paths) !== JSON.stringify(baseline.paths)
)
  throw Error("UzSL model contract mismatch");
await mkdir(dir, { recursive: true });
for (const asset of [
  "ort.wasm.min.js",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]) {
  await copyFile(
    "node_modules/onnxruntime-web/dist/" + asset,
    dir + "/" + asset,
  );
}
const bytes = await readFile("packages/recognition/uzsl-v7.bin");
if (createHash("sha256").update(bytes).digest("hex") !== baseline.sha256)
  throw Error("UzSL digest mismatch");
await writeFile(dir + "/" + baseline.sha256 + ".onnx", bytes);
