// Local synthetic parity test. Compare both graphs on the same ordered images.
// Only aggregate timing and coordinate errors leave the browser.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { palm } from "./palm-fixture.mjs";
const url = new URL(process.env.BENCH_URL || "http://127.0.0.1:3000/");
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw Error("Local test only");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage();
  const taskRequests = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(".task")) taskRequests.push(path);
  });
  await page.goto(url.href);
  await page.addScriptTag({ content: palm.toString() });
  const stats = await page.evaluate(async () => {
    const source = document.createElement("canvas");
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    function reply(worker) {
      return new Promise((resolve, reject) => {
        const deadline = setTimeout(
          () => reject(Error("Vision timeout")),
          90000,
        );
        worker.onmessage = ({ data }) => {
          clearTimeout(deadline);
          if (data.type === "failure") reject(Error("Vision failure"));
          else resolve(data);
        };
        worker.onerror = () => {
          clearTimeout(deadline);
          reject(Error("Vision worker failed"));
        };
      });
    }
    async function sequence(name) {
      const worker = new Worker("/vision/worker.js", { name });
      try {
        const ready = await reply(worker);
        if (ready.type !== "ready" || ready.gestures !== (name === "personal"))
          throw Error("Unexpected fallback");
        const frames = [];
        for (let i = 0; i < 30; i++) {
          const count = i < 3 ? 0 : i < 15 ? 1 : 2;
          ctx.fillStyle = "#475462";
          ctx.fillRect(0, 0, 640, 480);
          if (count) {
            window.palm(source, 0.88, 0.04 * Math.sin(i / 3));
            if (count === 1) ctx.drawImage(source, 0, 0);
            else {
              for (let j = 0; j < 2; j++) {
                ctx.drawImage(source, 100, 0, 440, 480, 6, 72, 308, 336);
                ctx.translate(640, 0);
                ctx.scale(-1, 1);
              }
            }
          }
          const frame = await createImageBitmap(canvas);
          const result = reply(worker);
          worker.postMessage({ frame, epoch: 0, time: 100 + i * 100 }, [frame]);
          const { hands, computeMs } = await result;
          frames.push({
            count,
            hands: hands.sort((a, b) => a.points[0].x - b.points[0].x),
            computeMs,
          });
        }
        return frames;
      } finally {
        worker.terminate();
      }
    }
    const timings = { uzsl: [], personal: [] };
    const misses = [];
    let compared = 0,
      maxError = 0,
      disagreements = 0;
    let reference = null;
    for (const mode of ["uzsl", "personal", "personal", "uzsl"]) {
      const rows = await sequence(mode);
      const durations = rows
        .slice(3)
        .map((r) => r.computeMs)
        .sort((a, b) => a - b);
      timings[mode].push(
        +durations[Math.floor(durations.length / 2)].toFixed(2),
      );
      for (const [i, { hands, count }] of rows.entries()) {
        if (count !== hands.length)
          misses.push({ mode, i, expected: count, detected: hands.length });
        if (reference) {
          const previous = reference[i].hands;
          if (previous.length !== hands.length) {
            disagreements++;
            continue;
          }
          hands.forEach((h, j) => {
            if (h.points.length !== 21 || previous[j].points.length !== 21)
              throw Error("Invalid landmark count");
            h.points.forEach((p, k) => {
              for (const dim of ["x", "y", "z"]) {
                maxError = Math.max(
                  maxError,
                  Math.abs(p[dim] - previous[j].points[k][dim]),
                );
                compared++;
              }
            });
          });
        }
      }
      reference = reference ? null : rows;
    }
    return { timings, compared, misses, disagreements, maxError };
  });
  console.log(stats);
  assert.ok(taskRequests.includes("/vision/hands-1c454b1f.task"));
  assert.ok(taskRequests.includes("/vision/gesture.task"));
  assert.equal(stats.disagreements, 0);
  // At frame 15 the drawing jumps instantly from one centered hand to
  // two smaller ones. Both tracking graphs can need one frame to reacquire.
  // Fail on any graph difference, false positive or miss outside that cut.
  for (const { i, expected, detected } of stats.misses) {
    assert.equal(i, 15);
    assert.equal(expected, 2);
    assert.equal(detected, 1);
  }
  assert.ok(stats.compared > 0 && stats.maxError < 1e-5);
} finally {
  await browser.close();
}
