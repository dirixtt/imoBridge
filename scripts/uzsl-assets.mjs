import { readFile, mkdir, copyFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const dir = "apps/web/public/uzsl";
const baseline = JSON.parse(
  await readFile("packages/recognition/uzsl-model.json", "utf8"),
);
const context = JSON.parse(
  await readFile("packages/recognition/uzsl-context.json", "utf8"),
);
const phases = JSON.parse(
  await readFile("packages/recognition/uzsl-phases.json", "utf8"),
);
const boundaries = JSON.parse(
  await readFile("packages/recognition/uzsl-starts.json", "utf8"),
);
if (
  [baseline, context].some(
    (p) => p.batchAxis !== 0 || p.maxBatch !== 16 || p.labels.length !== 21,
  ) ||
  boundaries.output !== "starts" ||
  JSON.stringify(boundaries.shape) !== JSON.stringify(baseline.shape) ||
  boundaries.fps !== baseline.fps ||
  !(boundaries.threshold > 0 && boundaries.threshold <= 1) ||
  !(
    boundaries.endThreshold > boundaries.threshold &&
    boundaries.endThreshold <= 1
  ) ||
  boundaries.lookahead !== 4 ||
  phases.labels.length !== 24 ||
  JSON.stringify(phases.labels) !==
    JSON.stringify([...baseline.labels, "reversed", "reordered", "fragment"]) ||
  phases.fps !== baseline.fps ||
  phases.bins * phases.stepsPerBin !== baseline.shape[1] ||
  JSON.stringify(phases.shape) !== JSON.stringify(baseline.shape) ||
  !(phases.margin > 0) ||
  !(phases.rollingMargin >= phases.margin) ||
  phases.output !== "order" ||
  !context.manualOnly ||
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
for (const [sha256, release, training] of [
  [
    boundaries.sha256,
    "release/uzsl-starts.bin",
    "private/uzsl-boundaries/starts.onnx",
  ],
  [
    phases.sha256,
    "release/uzsl-phases.bin",
    "private/uzsl-variants/phase.onnx",
  ],
  [baseline.sha256, "release/uzsl-v3.bin", "private/uzsl-batch/model.onnx"],
  [
    context.sha256,
    "release/uzsl-context.bin",
    "private/uzsl-batch/context.onnx",
  ],
]) {
  if (!/^[a-f0-9]{64}$/.test(sha256))
    throw Error("Unexpected UzSL model identifier");
  const file = dir + "/" + sha256 + ".onnx";
  // Seed a release from the approved binary. Future Git builds use the same
  // content-addressed artifact from production and verify it before serving.
  const local = [release, training, file].find(existsSync);
  try {
    const bytes = local
      ? await readFile(local)
      : execFileSync(
          "curl",
          [
            "-q",
            "-fsS",
            "--retry",
            "2",
            "--max-time",
            "25",
            "--max-filesize",
            "1000000",
            "https://imobridge.vercel.app/uzsl/" + sha256 + ".onnx",
          ],
          { maxBuffer: 1000000 },
        );
    if (createHash("sha256").update(bytes).digest("hex") !== sha256)
      throw Error("UzSL digest mismatch");
    await writeFile(file, bytes);
  } catch (error) {
    if (process.env.VERCEL || local) throw error;
    console.warn("UzSL model unavailable. Retry npm run assets when online.");
  }
}
