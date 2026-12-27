// Local headless benchmark with Chromium's generated camera. No calls or recordings.
import { chromium } from "@playwright/test";
import { palm } from "./palm-fixture.mjs";
const usePalm = process.env.PALM_FIXTURE === "1";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  const client = await browser.newBrowserCDPSession();
  const page = await browser.newPage();
  const cpu = async () =>
    new Map(
      (await client.send("SystemInfo.getProcessInfo")).processInfo.map((p) => [
        p.id,
        p.cpuTime,
      ]),
    );
  // Count completed inference responses, retaining timings only.
  await page.addInitScript(() => {
    window.times = [];
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(url, options) {
        super(url, options);
        if (url === "/vision/worker.js") {
          let start = 0;
          const send = this.postMessage.bind(this);
          this.postMessage = (...args) => {
            start = performance.now();
            send(...args);
          };
          this.addEventListener("message", ({ data }) => {
            if (data.type === "result")
              window.times.push(performance.now() - start);
          });
        }
      }
    };
  });
  await page.goto("http://127.0.0.1:3000/", { timeout: 90000 });
  if (usePalm) {
    await page.addScriptTag({ content: palm.toString() });
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        window.palm(canvas, 0.9);
        const stream = canvas.captureStream(24);
        const context = canvas.getContext("2d");
        context.resetTransform();
        setInterval(() => context.fillRect(0, 0, 1, 1), 42);
        return stream;
      };
    });
  }
  await page.locator(".intro button").click();
  await page.waitForFunction(() => window.times.length >= 5, undefined, {
    timeout: 90000,
  });
  const before = await cpu();
  const data = await page.evaluate(async () => {
    const video = document.querySelector("video");
    window.times = [];
    const start = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 12000));
    return {
      duration: (performance.now() - start) / 1000,
      latencies: window.times.slice(),
      match: document.querySelector(".pose-info h2")?.textContent,
      width: video.videoWidth,
      height: video.videoHeight,
    };
  });
  const after = await cpu();
  const cpuSeconds = Array.from(after).reduce(
    (sum, [id, t]) =>
      sum + (before.has(id) ? Math.max(0, t - before.get(id)) : 0),
    0,
  );
  const values = data.latencies.sort((a, b) => a - b);
  if (!values.length) throw Error("No frames analyzed");
  const quantile = (p) => Math.round(values[Math.ceil(p * values.length) - 1]);
  console.log(
    JSON.stringify({
      chromium: browser.version(),
      synthetic: true,
      source: usePalm ? "synthetic open palm" : "generated camera",
      ...(usePalm ? { displayedPose: data.match } : {}),
      width: data.width,
      height: data.height,
      seconds: data.duration,
      completed: values.length,
      analysisFps: +(values.length / data.duration).toFixed(2),
      medianWorkerMs: quantile(0.5),
      p95WorkerMs: quantile(0.95),
      browserCpuPercentOneCore: Math.round((cpuSeconds / data.duration) * 100),
    }),
  );
} finally {
  await browser.close();
}
