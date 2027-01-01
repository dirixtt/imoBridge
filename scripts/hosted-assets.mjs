// Publish an explicit list. A local checkout can contain a private dictionary,
// recordings and research models, none of which belong on the demo site.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const out = "apps/hosted/out";
const { sha256 } = JSON.parse(
  await readFile("packages/recognition/uzsl-model.json", "utf8"),
);
const assets = [
  "vision/pose-59929e1d.task",
  "manifest.webmanifest",
  ...[180, 192, 512].map((size) => "icon-" + size + ".png"),
  "uzsl-worker.js",
  "uzsl/" + sha256 + ".onnx",
  "uzsl/ort.wasm.min.js",
  "uzsl/ort-wasm-simd-threaded.mjs",
  "uzsl/ort-wasm-simd-threaded.wasm",
  "microphone.js",
  "vision/gesture.task",
  "vision/hands-1c454b1f.task",
  "vision/worker.js",
  ...["internal", "module_internal", "nosimd_internal"].flatMap((type) =>
    ["js", "wasm"].map((ext) => "vision/wasm/vision_wasm_" + type + "." + ext),
  ),
  "dictation/worker.js",
  ...["uz-0.22", "ru-0.22", "en-us-0.15"].map(
    (name) => "dictation/vosk-model-small-" + name + ".tar.gz",
  ),
];
for (const file of assets) {
  await mkdir(dirname(out + "/" + file), { recursive: true });
  await copyFile("apps/web/public/" + file, out + "/" + file);
}
await copyFile("apps/web/app/icon.svg", out + "/icon.svg");
const notices = [
  "Experimental imoBridge UzSL model. Training source: SHAROIT PLYUS, https://imo-ishora.uz/dictionary. No dictionary recordings included.",
  "The UzSL sign encoder was pretrained on the hand landmarks of Slovo: Russian Sign Language Dataset by Alexander Kapitanov, Karina Kvanchiani, Alexander Nagaev and Elizaveta Petrova, https://github.com/hukenovs/slovo. The model is a modified derivative, provided without warranty under the same public license with attribution and conditions reserved, https://github.com/hukenovs/slovo/blob/master/license/en_us.pdf.",
  "ONNX Runtime Web 1.23.2",
  await readFile("docs/onnxruntime-license.txt", "utf8"),
  "Google MediaPipe Tasks Vision, Pose Landmarker Lite float16 v1 and Gesture Recognizer float16 v1, vosk-browser by Ciaran O'Reilly and Vosk small uz-0.22, ru-0.22 and en-us-0.15 by Alpha Cephei use Apache 2.0. The Vosk archives have been repacked and the worker scripts extracted or bundled for local browser use.",
  "https://github.com/dirixtt/imoBridge/blob/main/docs/third-party-licenses.md",
  await readFile("docs/Apache-2.0.txt", "utf8"),
];
for (const file of [
  "@fontsource-variable/manrope/LICENSE",
  "lucide-react/LICENSE",
  "react/LICENSE",
  "react-dom/LICENSE",
  "next/license.md",
  "tailwindcss/LICENSE",
]) {
  notices.push(file, await readFile("node_modules/" + file, "utf8"));
}
await writeFile(out + "/licenses.txt", notices.join("\n\n"));
