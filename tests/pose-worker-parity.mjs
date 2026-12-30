// Local-only graph comparison. No camera, files from signers or exported points.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { palm } from "./palm-fixture.mjs";
const url = new URL(process.env.BENCH_URL || "http://127.0.0.1:3000/");
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw Error("Loopback only");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage();
  // Reuse the served build. Simulate device capabilities only in the outer worker.
  await page.route("**/vision/worker.js?mode=*", async (route) => {
    const mode = new URL(route.request().url()).searchParams.get("mode");
    const response = await route.fetch();
    const prelude =
      mode === "blocked"
        ? 'self.Worker=class{constructor(){throw Error("disabled")}};'
        : mode === "failure"
          ? `self.Worker=class{
        constructor(){queueMicrotask(()=>this.onerror(new ErrorEvent("error",{cancelable:true})));}
        terminate(){}
      };`
          : mode === "mismatch"
            ? `self.Worker=class{
        constructor(){queueMicrotask(()=>this.onmessage({data:{type:"ready"}}));}
        postMessage({time,epoch}){queueMicrotask(()=>this.onmessage({data:{time,epoch:epoch-1,anchors:[]}}));}
        terminate(){}
      };`
            : "";
    const cores = mode === "serial" ? 1 : 2;
    await route.fulfill({
      response,
      body:
        prelude +
        'Object.defineProperty(navigator,"hardwareConcurrency",{value:' +
        cores +
        "});\n" +
        (await response.text()),
    });
  });
  await page.goto(url.href);
  await page.addScriptTag({ content: palm.toString() });
  const stats = await page.evaluate(async () => {
    const source = document.createElement("canvas"),
      canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    const progress = {
      compared: 0,
      hands: 0,
      anchors: 0,
      poseRuns: 0,
      overlap: 0,
    };
    const frames = [];
    for (const mode of [
      "serial",
      "parallel",
      "blocked",
      "mismatch",
      "failure",
    ]) {
      const worker = new Worker("/vision/worker.js?mode=" + mode, {
        name: "context",
      });
      const reply = () =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(Error("Vision timeout")),
            60000,
          );
          worker.onerror = () => {
            clearTimeout(timeout);
            reject(Error("Worker error"));
          };
          worker.onmessage = ({ data }) => {
            clearTimeout(timeout);
            resolve(data);
          };
        });
      try {
        const ready = await reply();
        if (
          ready.type !== "ready" ||
          ready.parallelPose !== (mode === "parallel" || mode === "mismatch")
        )
          throw Error("Wrong pose path");
        let last = -Infinity,
          epoch = -1;
        for (let i = 0; i < 12; i++) {
          window.palm(source, 0.88, 0.04 * Math.sin(i / 3));
          ctx.resetTransform();
          ctx.fillStyle = "#475462";
          ctx.fillRect(0, 0, 640, 480);
          if (i > 0)
            for (let n = 0; n < 2; n++) {
              ctx.drawImage(source, 100, 0, 440, 480, 6, 72, 308, 336);
              ctx.translate(640, 0);
              ctx.scale(-1, 1);
            }
          const time = 100 * i + 100;
          const frame =
            i % 2
              ? new VideoFrame(canvas, { timestamp: time * 1000 })
              : await createImageBitmap(canvas);
          const current = Number(i >= 7);
          const force = current !== epoch || time - last >= 250;
          const pending = reply();
          worker.postMessage({ frame, epoch: current, time }, [frame]);
          const data = await pending;
          if (
            data.type !== "result" ||
            data.epoch !== current ||
            Number.isFinite(data.bodyMs) !== force ||
            !Number.isFinite(data.handsMs)
          )
            throw Error("Pose clock or frame mismatch");
          if (force) {
            progress.poseRuns++;
            last = time;
            epoch = current;
            if (
              mode === "parallel" &&
              data.computeMs < data.handsMs + data.bodyMs
            )
              progress.overlap++;
          }
          const observed = JSON.stringify([data.hands, data.anchors]);
          if (mode === "serial") {
            frames.push(observed);
            progress.hands += data.hands.length;
            progress.anchors += data.anchors.length;
          } else {
            if (observed !== frames[i])
              throw Error("Graph mismatch at synthetic frame " + i);
            progress.compared++;
          }
        }
      } finally {
        worker.terminate();
      }
    }
    return progress;
  });
  console.log(stats);
  assert.equal(stats.compared, 48);
  assert.equal(stats.poseRuns, 25);
  assert.ok(stats.hands > 0);
} finally {
  await browser.close();
}
