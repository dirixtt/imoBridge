import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  rename,
  rm,
} from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const cache = resolve(".cache/speech");
const dest = resolve("apps/web/public/dictation");
await mkdir(cache, { recursive: true });
await mkdir(dest, { recursive: true });
// Unpack the worker from the pinned 0.0.8 UMD bundle like its own WorkerFactory.
// A dedicated same-origin worker allows immediate cancellation during WASM initialization.
const bundle = await readFile("node_modules/vosk-browser/dist/vosk.js", "utf8");
const payload = bundle.match(
  /var WorkerFactory = createBase64WorkerFactory\('([A-Za-z0-9+/=]+)'/,
);
if (!payload) throw Error("Review vosk-browser worker format before upgrading");
const source = Buffer.from(payload[1], "base64").toString("utf8");
await writeFile(dest + "/worker.js", source);

const models = {
  uz: [
    "uz-0.22",
    "ffb77328df64f222a3fac6e368e0baff9dc1258f11b6b5ca5deaa82e5f688e6a",
  ],
  ru: [
    "ru-0.22",
    "961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4",
  ],
  en: [
    "en-us-0.15",
    "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498",
  ],
};
async function digest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
async function prepare(lang) {
  const [version, expected] = models[lang];
  const name = "vosk-model-small-" + version;
  const file = dest + "/" + name + ".tar.gz";
  const stamp = cache + "/" + name + ".sha256";
  if (
    existsSync(file) &&
    existsSync(stamp) &&
    (await digest(file)) === (await readFile(stamp, "utf8"))
  )
    return;
  const work = await mkdtemp(cache + "/stage-");
  try {
    const archive = cache + "/" + name + ".zip";
    if (!existsSync(archive) || (await digest(archive)) !== expected) {
      console.log("Downloading verified Vosk model", name);
      const path = work + "/download.zip";
      await run("curl", [
        "-fsSL",
        "--max-time",
        "210",
        "--output",
        path,
        "https://alphacephei.com/vosk/models/" + name + ".zip",
      ]);
      if ((await digest(path)) !== expected) throw Error("checksum mismatch");
      await rename(path, archive);
    }
    // Extract only pinned archives. Windows ships bsdtar, which also reads ZIP.
    if (process.platform === "win32")
      await run("tar", ["-xf", archive, "-C", work]);
    else await run("unzip", ["-q", archive, "-d", work]);
    await rename(work + "/" + name, work + "/model");
    await run("tar", ["-czf", "model.tar.gz", "model"], { cwd: work });
    await rename(work + "/model.tar.gz", file);
    await writeFile(stamp, await digest(file));
    console.log("Ready", name);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
const standalone = process.argv[1] === resolve("scripts/speech-models.mjs");
const wanted =
  standalone && process.argv.length > 2
    ? process.argv.slice(2)
    : Object.keys(models);
if (process.env.IMOBRIDGE_SKIP_MODELS !== "1" || standalone) {
  for (const lang of new Set(wanted)) {
    if (!Object.hasOwn(models, lang))
      throw Error("Supported model codes: uz ru en");
    try {
      await prepare(lang);
    } catch (error) {
      console.warn(
        "Dictation unavailable for " +
          lang +
          ". Check curl, tar, unzip and network. Retry npm run models -- " +
          lang +
          ".",
        error.code ?? error.message,
      );
      if (standalone) process.exitCode = 1;
    }
  }
}
