import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  existsSync,
  renameSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import ts from "typescript";

const src = "node_modules/@mediapipe/tasks-vision";
const dest = "apps/web/public/vision";
mkdirSync(dest, { recursive: true });
cpSync(src + "/wasm", dest + "/wasm", { recursive: true });
// Classic worker is required by the MediaPipe WASM script loader.
const bundle = readFileSync(src + "/vision_bundle.cjs", "utf8");
const worker = ts.transpileModule(
  readFileSync("packages/vision/worker.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
writeFileSync(
  dest + "/worker.js",
  "const exports={};\n(function(exports){\n" +
    bundle +
    "\n})(exports);\n" +
    worker,
);
function installTask(name, url, digest) {
  const target = dest + "/" + name + ".task";
  function valid(path) {
    return (
      existsSync(path) &&
      createHash("sha256").update(readFileSync(path)).digest("hex") === digest
    );
  }
  if (valid(target)) return;
  if (existsSync(target))
    throw Error(
      "Unexpected checksum for " +
        target +
        ". Check provenance and move the file before retrying.",
    );
  try {
    execFileSync("curl", [
      "-fsSL",
      "--max-time",
      "60",
      "--output",
      target + ".part",
      url,
    ]);
    if (!valid(target + ".part")) throw Error("Checksum mismatch");
    renameSync(target + ".part", target);
  } catch {
    console.warn(
      name +
        ".task unavailable. Check curl/network and retry npm run assets. Text and audio are available.",
    );
  }
}
installTask(
  "pose-59929e1d",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
  "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
);
installTask(
  "gesture",
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
  "97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482",
);
// The pinned Gesture Recognizer ZIP stores this subtask uncompressed.
// Extract only the known entry and check its own digest before releasing it.
const gesture = dest + "/gesture.task";
if (existsSync(gesture)) {
  const archive = readFileSync(gesture);
  const header = 2; // MediaPipe task prefix
  const name = "hand_landmarker.task";
  const start =
    header +
    30 +
    archive.readUInt16LE(header + 26) +
    archive.readUInt16LE(header + 28);
  const model = archive.subarray(
    start,
    start + archive.readUInt32LE(header + 18),
  );
  if (
    archive.readUInt32LE(header) !== 0x04034b50 ||
    archive.readUInt16LE(header + 8) !== 0 ||
    archive.toString("utf8", header + 30, header + 30 + name.length) !== name ||
    createHash("sha256").update(model).digest("hex") !==
      "1c454b1f487e6a9f46d1e2cda05454c00189735d250e427d3b472e30c843ede1"
  )
    throw Error("Unexpected hand landmarker in the pinned gesture task");
  writeFileSync(dest + "/hands-1c454b1f.task", model);
}
installTask(
  "hand",
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
);
await import("./speech-models.mjs");
await import("./uzsl-assets.mjs");
