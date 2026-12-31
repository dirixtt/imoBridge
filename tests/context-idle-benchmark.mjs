// Alternate the default context worker with the same worker forced to
// run all empty-frame detections. No camera, microphone or signer data.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { palm } from "./palm-fixture.mjs";
const site = new URL(process.env.BENCH_URL || "http://127.0.0.1:3000/");
assert.ok(
  ["localhost", "127.0.0.1"].includes(site.hostname) &&
    site.protocol === "http:",
  "Local HTTP benchmark only",
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const cdp = await browser.newBrowserCDPSession();
  const cpu = async () =>
    new Map(
      (await cdp.send("SystemInfo.getProcessInfo")).processInfo.map((p) => [
        p.id,
        p.cpuTime,
      ]),
    );
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === site.origin
      ? route.continue()
      : route.abort(),
  );
  await page.goto(site.href);
  await page.addScriptTag({ content: palm.toString() });
  await page.evaluate(() => {
    window.stats = { skips: 0, count: 0, pose: 0, hands: 0 };
    window.allowIdle = false;
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas"),
        p = document.createElement("canvas");
      window.palm(p, 0.9);
      c.width = 640;
      c.height = 480;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#475462";
      window.clearPalm = () => ctx.fillRect(0, 0, 640, 480);
      window.showPalm = () => {
        window.onset = performance.now();
        window.wake = null;
        ctx.drawImage(p, 0, 0);
      };
      window.clearPalm();
      const clock = setInterval(() => ctx.fillRect(0, 0, 1, 1), 42);
      const stream = c.captureStream(24);
      window.finishFixture = () => {
        clearInterval(clock);
        stream.getTracks().forEach((track) => track.stop());
      };
      return stream;
    };
    window.Worker = class extends Worker {
      constructor(url, o) {
        super(url, o);
        if (o?.name !== "context") return;
        const post = this.postMessage.bind(this);
        this.postMessage = (data, transfer) => {
          if (data.frame && !window.allowIdle) data.checkIdle = false;
          post(data, transfer);
        };
        this.addEventListener("message", ({ data }) => {
          const v = window.stats;
          if (data.type === "unchanged") v.skips++;
          if (data.type === "result") {
            v.count++;
            v.pose += Number(Number.isFinite(data.bodyMs));
            v.hands += data.handsMs;
            if (data.hands.length && window.wake === null)
              window.wake = performance.now() - window.onset;
          }
        });
      }
    };
    const video = document.querySelector("video");
    window.preview = 0;
    function show() {
      window.preview++;
      video.requestVideoFrameCallback(show);
    }
    video.requestVideoFrameCallback(show);
  });
  await page.locator(".intro button").click();
  await page.locator("[data-phase=framing]").waitFor({ timeout: 60000 });
  await page.waitForTimeout(2400);
  for (const on of [false, true, true, false, true, false, false, true]) {
    await page.evaluate((on) => {
      window.allowIdle = on;
      window.clearPalm();
    }, on);
    await page.waitForTimeout(1600);
    const a = await cpu();
    const stats = await page.evaluate(async () => {
      const q = () =>
        document.querySelector("video").getVideoPlaybackQuality()
          .totalVideoFrames;
      const frames = q(),
        preview = window.preview;
      window.stats = { skips: 0, count: 0, pose: 0, hands: 0 };
      const t = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 4850));
      const sec = (performance.now() - t) / 1000;
      const { count, skips, pose, hands } = window.stats;
      return {
        sec,
        fps: count / sec,
        skips,
        pose,
        ms: hands / count,
        input: (q() - frames) / sec,
        preview: (window.preview - preview) / sec,
      };
    });
    const end = await cpu();
    let total = 0;
    for (const [id, v] of end) if (a.has(id)) total += v - a.get(id);
    assert.ok(stats.fps > 0 && stats.pose > 0, "Expected hand and body checks");
    if (!on) assert.equal(stats.skips, 0);
    await page.evaluate(() => window.showPalm());
    await page.waitForFunction(() => window.wake !== null);
    console.log(
      JSON.stringify({
        on,
        ...stats,
        cpu: (100 * total) / stats.sec,
        wake: await page.evaluate(() => window.wake),
      }),
    );
  }
  await page.locator(".live-controls .secondary").click();
  await page.evaluate(() => window.finishFixture());
} finally {
  await browser.close();
}
