import { readFile, mkdir, copyFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const dir = "apps/web/public/uzsl";
const { sha256 } = JSON.parse(
  await readFile("packages/recognition/uzsl-model.json", "utf8"),
);
if (!/^[a-f0-9]{64}$/.test(sha256))
  throw Error("Unexpected UzSL model identifier");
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
const file = dir + "/" + sha256 + ".onnx";
// Seed a release from the approved binary. Future Git builds use the same
// content-addressed artifact from production and verify it before serving.
const local = [
  "release/uzsl-v2.bin",
  "private/uzsl-v2/model/uzsl-v2.onnx",
  file,
].find(existsSync);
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
