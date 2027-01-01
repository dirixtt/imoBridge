// Local CPU comparison using two snapshots of each synthetic video frame.
// Keep all landmarks in the page and return only aggregate discrepancies.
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
  await page.goto(url.href);
  await page.addScriptTag({ content: palm.toString() });
  const stats = await page.evaluate(async (wide) => {
    const canvas = document.createElement("canvas"),
      source = document.createElement("canvas");
    canvas.width = wide ? 854 : 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    const video = document.createElement("video");
    video.muted = true;
    const stream = canvas.captureStream(0);
    video.srcObject = stream;
    const [track] = stream.getVideoTracks();
    const workers = [0, 1].map(
      () => new Worker("/vision/worker.js", { name: "uzsl" }),
    );
    function wait(worker) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Worker timeout")), 60000);
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (
            data.type === "ready" &&
            !data.gestures &&
            (!wide || data.resizeVideoFrame)
          )
            resolve();
          else if (data.type === "result")
            resolve(data.hands.sort((a, b) => a.points[0].x - b.points[0].x));
          else reject(Error("Unexpected fallback or worker failure"));
        };
        worker.onerror = () => reject(Error("Worker error"));
      });
    }
    try {
      await Promise.all(workers.map(wait));
      let detected = [0, 0],
        mismatches = 0,
        sideChanges = 0,
        points = 0,
        distance = 0,
        maxPx = 0;
      const misses = [];
      const latency = [[], []];
      for (let i = 0; i < 30; i++) {
        const count = i < 3 ? 0 : i < 15 ? 1 : 2;
        ctx.resetTransform();
        ctx.fillStyle = "#475462";
        ctx.fillRect(0, 0, canvas.width, 480);
        ctx.translate((canvas.width - 640) / 2, 0);
        window.palm(source, 0.88, 0.04 * Math.sin(i / 3));
        if (count === 1) ctx.drawImage(source, 0, 0);
        if (count === 2)
          for (let j = 0; j < 2; j++) {
            ctx.drawImage(source, 100, 0, 440, 480, 6, 72, 308, 336);
            ctx.translate(640, 0);
            ctx.scale(-1, 1);
          }
        const presented = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error("Video timeout")), 10000);
          video.requestVideoFrameCallback(() => {
            clearTimeout(timer);
            resolve();
          });
        });
        track.requestFrame();
        if (!i) await video.play();
        await presented;
        // Compare the old page-side resize with a worker resizing the
        // exact same camera frame. Keep both CPU graphs at the same size.
        const height = Math.round((480 * 640) / canvas.width);
        const hands = [];
        // Alternate the order on the same still frame so host load affects
        // both paths. Time capture through reply, excluding the cold graph.
        for (const j of i % 2 ? [1, 0] : [0, 1]) {
          const start = performance.now();
          const frame = j
            ? new VideoFrame(video)
            : await createImageBitmap(
                video,
                wide
                  ? {
                      resizeWidth: 640,
                      resizeHeight: height,
                      resizeQuality: "low",
                    }
                  : {},
              );
          const result = wait(workers[j]);
          workers[j].postMessage({ frame, time: 100 + i * 100, epoch: 0 }, [
            frame,
          ]);
          hands[j] = await result;
          if (i >= 4) latency[j].push(performance.now() - start);
          detected[j] += hands[j].length;
          if (count !== hands[j].length) misses.push([i, j, hands[j].length]);
        }
        const [a, b] = hands;
        if (a.length !== b.length) {
          mismatches++;
          continue;
        }
        for (let j = 0; j < a.length; j++) {
          if (a[j].side !== b[j].side) sideChanges++;
          for (let k = 0; k < 21; k++) {
            const p = a[j].points[k],
              q = b[j].points[k];
            const error = Math.hypot(640 * (p.x - q.x), height * (p.y - q.y));
            points++;
            distance += error;
            maxPx = Math.max(maxPx, error);
          }
        }
      }
      return {
        detected,
        misses,
        mismatches,
        sideChanges,
        points,
        meanPx: distance / points,
        maxPx,
        medianP95Ms: latency.map((samples) => {
          samples.sort((a, b) => a - b);
          return [0.5, 0.95].map(
            (p) => +samples[Math.ceil(p * samples.length) - 1].toFixed(1),
          );
        }),
      };
    } finally {
      track.stop();
      workers.forEach((w) => w.terminate());
    }
  }, process.env.WIDE_FIXTURE === "1");
  console.log(stats);
  assert.equal(stats.mismatches, 0);
  assert.equal(stats.sideChanges, 0);
  for (const [i, , count] of stats.misses) {
    assert.equal(i, 15);
    assert.equal(count, 1);
  }
  assert.ok(stats.points > 0 && stats.meanPx < 1 && stats.maxPx < 8);
} finally {
  await browser.close();
}
