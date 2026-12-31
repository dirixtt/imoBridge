// Synthetic 480p palms only. Alternate workers on identical captures so
// that a slow part of the run affects both versions. Keep points in-page.
import { chromium } from "@playwright/test";
import { palm } from "./palm-fixture.mjs";
import assert from "node:assert/strict";

function local(url) {
  const site = new URL(url);
  if (
    !["localhost", "127.0.0.1"].includes(site.hostname) ||
    site.protocol !== "http:"
  )
    throw Error("Local static builds only");
  return site;
}
const current = local(process.env.BENCH_URL || "http://127.0.0.1:3000/");
const reference = process.env.REFERENCE_URL && local(process.env.REFERENCE_URL);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage();
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== current.origin) return route.abort();
    if (reference && url.pathname === "/vision/reference.js") {
      const response = await page.request.get(
        new URL("/vision/worker.js", reference).href,
        { maxRedirects: 0 },
      );
      assert.equal(response.status(), 200);
      return route.fulfill({ response });
    }
    return route.continue();
  });
  await page.goto(current.href);
  await page.addScriptTag({ content: palm.toString() });
  const config = {
    compare: Boolean(reference),
    mode: process.env.CONTEXT === "1" ? "context" : "uzsl",
  };
  const results = await page.evaluate(async ({ compare, mode }) => {
    const canvas = document.createElement("canvas"),
      source = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    const urls = compare ? ["reference", "worker"] : ["worker"];
    const workers = urls.map(
      (key) => new Worker("/vision/" + key + ".js", { name: mode }),
    );
    const reply = (w) =>
      new Promise((ok, bad) => {
        const timer = setTimeout(() => bad(Error("Worker timeout")), 60000);
        w.onmessage = ({ data }) => {
          clearTimeout(timer);
          ok(data);
        };
        w.onerror = () => {
          clearTimeout(timer);
          bad(Error("Worker failed"));
        };
      });
    const summary = urls.map((key) => ({
      key,
      scored: 0,
      partial: 0,
      miss: 0,
      extra: 0,
      first: [],
      bothMs: [],
      bothMiss: 0,
    }));
    let frameIndex = 0;
    async function check(pos, steps, first, steady = false) {
      ctx.resetTransform();
      ctx.fillStyle = "#475462";
      ctx.fillRect(0, 0, 640, 480);
      window.palm(source, 0.88, 0.04 * Math.sin(frameIndex / 3));
      ctx.drawImage(source, 100, 0, 440, 480, 6, 72, 308, 336);
      ctx.translate(640, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(
        source,
        100,
        0,
        440,
        480,
        6 - 320 * (1 - pos),
        72,
        308,
        336,
      );
      const order = workers.map((_, j) => j);
      if (frameIndex++ % 2) order.reverse();
      for (const j of order) {
        const frame = await createImageBitmap(canvas);
        const answer = reply(workers[j]);
        workers[j].postMessage({ time: 100 * frameIndex, epoch: 0, frame }, [
          frame,
        ]);
        const result = await answer;
        if (result.type !== "result" || !Number.isFinite(result.handsMs))
          throw Error("Missing detection");
        const n = result.hands.length,
          s = summary[j];
        if (steady) {
          if (n !== 2) s.bothMiss++;
          s.bothMs.push(result.handsMs);
        } else if (pos === 0 || pos === 1) {
          s.scored++;
          if (n < 1 + pos) s.miss++;
          if (n > 1 + pos) s.extra++;
          if (first) s.first.push({ steps, n, ms: Math.round(result.handsMs) });
        } else s.partial++;
      }
    }
    try {
      const ready = await Promise.all(workers.map(reply));
      if (ready.some((r) => r.type !== "ready" || r.gestures))
        throw Error("Hand tracker unavailable");
      for (const steps of [3, 6, 9]) {
        for (let k = 0; k < 6; k++) await check(0, steps);
        for (let k = 1; k < steps; k++) await check(k / steps, steps);
        for (let k = 0; k < 8; k++) await check(1, steps, k === 0);
        for (let k = steps - 1; k > 0; k--) await check(k / steps, steps);
        for (let k = 0; k < 6; k++) await check(0, steps);
      }
      for (let k = 0; k < 64; k++) await check(1, 0, false, true);
      return summary.map(({ bothMs, ...stats }) => {
        const times = bothMs.slice(4).sort((a, b) => a - b);
        return {
          ...stats,
          steady: times.length,
          medianP95: [0.5, 0.95].map(
            (p) => +times[Math.ceil(times.length * p) - 1].toFixed(1),
          ),
        };
      });
    } finally {
      workers.forEach((w) => w.terminate());
    }
  }, config);
  console.log(JSON.stringify(results));
  for (const stat of results) {
    assert.equal(stat.scored, 60);
    assert.equal(stat.partial, 30);
    assert.equal(stat.extra, 0);
    // On loaded machines the worker deliberately skips an expensive retry.
    assert.ok(stat.miss <= 1);
    assert.equal(stat.bothMiss, 0);
  }
} finally {
  await browser.close();
}
