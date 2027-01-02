// node media/reel/render.mjs                 → media/reel/out/imobridge-reel.mp4 and cover.jpg
// node media/reel/render.mjs --stills 1,9.5  → single frames for review
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";

const FPS = 30;
const SECONDS = 34;
const WORKERS = 4;
const here = import.meta.dirname;
const root = path.resolve(here, "../..");
const dir = path.join(here, "out");
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
};
await mkdir(dir, { recursive: true });

const server = createServer((request, response) => {
  const file = path.join(
    root,
    path.normalize(new URL(request.url, "http://x").pathname),
  );
  response.setHeader(
    "content-type",
    types[path.extname(file)] ?? "application/octet-stream",
  );
  createReadStream(file)
    .on("error", () => response.writeHead(404).end())
    .pipe(response);
}).listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}/media/reel/index.html#still`;

const run = async (args) => {
  const [code] = await once(
    spawn("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" }),
    "exit",
  );
  if (code) throw new Error(`ffmpeg exited with ${code}`);
};
async function open() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1920 },
  });
  page.on("pageerror", (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  await page.goto(url);
  await page.waitForFunction(() => window.ready);
  return {
    browser,
    frame: async (t, options) => {
      await page.evaluate((at) => window.seek(at), t);
      return page.screenshot(options);
    },
  };
}

const stills = process.argv.indexOf("--stills");
if (stills > 0) {
  const { browser, frame } = await open();
  for (const t of process.argv[stills + 1].split(","))
    await frame(+t, {
      path: path.join(dir, `still-${t.padStart(6, "0")}.png`),
    });
  await browser.close();
} else {
  const total = FPS * SECONDS;
  const size = Math.ceil(total / WORKERS);
  await Promise.all(
    Array.from({ length: WORKERS }, async (_, n) => {
      const { browser, frame } = await open();
      const part = spawn(
        "ffmpeg",
        [
          "-v",
          "error",
          "-y",
          "-f",
          "image2pipe",
          "-framerate",
          `${FPS}`,
          "-c:v",
          "mjpeg",
          "-i",
          "-",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-qp",
          "8",
          "-pix_fmt",
          "yuv444p",
          path.join(dir, `part${n}.mkv`),
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      );
      const closed = once(part, "exit");
      for (let i = n * size; i < Math.min(total, (n + 1) * size); i++) {
        if (
          !part.stdin.write(await frame(i / FPS, { type: "jpeg", quality: 97 }))
        )
          await once(part.stdin, "drain");
      }
      part.stdin.end();
      if ((await closed)[0]) throw new Error("encoding failed");
      if (!n)
        await frame(10.9, {
          path: path.join(dir, "cover.jpg"),
          type: "jpeg",
          quality: 94,
        });
      await browser.close();
    }),
  );
  const parts = Array.from({ length: WORKERS }, (_, n) =>
    path.join(dir, `part${n}.mkv`),
  );
  await run([
    ...parts.flatMap((p) => ["-i", p]),
    "-i",
    path.join(dir, "music.wav"),
    "-filter_complex",
    `${parts.map((_, n) => `[${n}:v]`).join("")}concat=n=${WORKERS}:v=1,scale=in_color_matrix=bt601:out_color_matrix=bt709,noise=alls=2:allf=t,format=yuv420p[v]`,
    "-map",
    "[v]",
    "-map",
    `${WORKERS}:a`,
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "18",
    "-maxrate",
    "14M",
    "-bufsize",
    "28M",
    "-profile:v",
    "high",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-color_range",
    "tv",
    "-c:a",
    "aac",
    "-b:a",
    "256k",
    "-ar",
    "48000",
    "-t",
    `${SECONDS}`,
    "-movflags",
    "+faststart",
    path.join(dir, "imobridge-reel.mp4"),
  ]);
  await Promise.all(parts.map((p) => rm(p)));
}
server.close();
