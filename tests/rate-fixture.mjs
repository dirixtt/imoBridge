import { chromium } from "@playwright/test";
import { palm } from "./palm-fixture.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Chromium's file-backed fake camera honors real capture constraints.
// Only render our generated palms, never load a recording or a user path.
export async function slowCameraFile() {
  const dir = mkdtempSync(join(tmpdir(), "imobridge-rate-"));
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "pair.y4m");
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const page = await b.newPage();
    await page.addScriptTag({ content: palm.toString() });
    const frames = await page.evaluate(() => {
      const c = document.createElement("canvas"),
        source = document.createElement("canvas");
      window.palm(source, 0.88);
      c.width = 640;
      c.height = 480;
      const ctx = c.getContext("2d");
      return Array.from({ length: 48 }, (_, i) => {
        ctx.resetTransform();
        ctx.fillStyle = "#475462";
        ctx.fillRect(0, 0, 640, 480);
        for (let k = 0; k < 2; k++) {
          ctx.drawImage(
            source,
            100,
            0,
            440,
            480,
            6,
            72 + Math.round(36 * Math.sin((i * Math.PI) / 24)),
            308,
            336,
          );
          ctx.translate(640, 0);
          ctx.scale(-1, 1);
        }
        return c.toDataURL().split(",")[1];
      });
    });
    execFileSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "image2pipe",
        "-framerate",
        "24",
        "-i",
        "pipe:0",
        "-threads",
        "1",
        "-pix_fmt",
        "yuv420p",
        "-f",
        "yuv4mpegpipe",
        path,
      ],
      { input: Buffer.concat(frames.map((f) => Buffer.from(f, "base64"))) },
    );
    return path;
  } finally {
    await b.close();
  }
}
