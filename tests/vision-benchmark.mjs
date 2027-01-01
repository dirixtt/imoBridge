import { recognition } from "./preferences.mjs";
// Local Chromium benchmark. Uses only generated video and synthetic tensors.
import { chromium } from "@playwright/test";
import baseline from "../packages/recognition/uzsl-model.json" with { type: "json" };
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import boundary from "../packages/recognition/uzsl-starts.json" with { type: "json" };
import phases from "../packages/recognition/uzsl-phases.json" with { type: "json" };
import { palm } from "./palm-fixture.mjs";
import { slowCameraFile } from "./rate-fixture.mjs";
import { previewFixture } from "./preview-fixture.mjs";
const callbackMode = process.env.PREVIEW_FIXTURE;
const wide = process.env.WIDE_FIXTURE === "1";
const lowRate = process.env.LOW_RATE === "1";
const contextual = process.env.CONTEXT === "1";
const dictionary = process.env.DICTIONARY === "1";
const policy = contextual ? context : baseline;
const rolling = process.env.ROLLING === "1";
const idle = process.env.PALM_FIXTURE === "0";
const moving = lowRate || (!idle && process.env.MOVE_PALM === "1");
const pair = process.env.PALM_FIXTURE === "2";
const usePalm = idle || pair || process.env.PALM_FIXTURE === "1";
const url = new URL(process.env.BENCH_URL || "http://127.0.0.1:3000/");
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw Error("Local benchmark only");
if (lowRate && usePalm)
  throw Error("LOW_RATE provides its own synthetic camera");
if (callbackMode && (!["slow", "missing"].includes(callbackMode) || !pair))
  throw Error("PREVIEW_FIXTURE=slow or missing requires PALM_FIXTURE=2");
if (wide && (!pair || !moving))
  throw Error("WIDE_FIXTURE requires PALM_FIXTURE=2 MOVE_PALM=1");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    ...(lowRate
      ? ["--use-file-for-fake-video-capture=" + (await slowCameraFile())]
      : []),
  ],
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
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const renderer = await page.context().newCDPSession(page);
  await renderer.send("Performance.enable");
  const main = async () =>
    Object.fromEntries(
      (await renderer.send("Performance.getMetrics")).metrics.map(
        ({ name, value }) => [name, value],
      ),
    );
  await page.addInitScript(() => {
    // ImageBitmap drops the camera clock. For the resize path only, record
    // the timestamp when the browser takes the snapshot. No images are kept.
    const clocks = new WeakMap();
    const bitmap = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (image, ...args) => {
      let time;
      if (image instanceof HTMLVideoElement) {
        const frame = new VideoFrame(image);
        time = frame.timestamp;
        frame.close();
      } else if (image instanceof VideoFrame) time = image.timestamp;
      const result = await bitmap(image, ...args);
      if (time !== undefined) clocks.set(result, time);
      return result;
    };
    window.times = [];
    window.jobs = [];
    window.skipped = 0;
    window.boot = {};
    document.addEventListener(
      "click",
      (e) => {
        if (e.target.closest(".intro button")) window.epoch = performance.now();
      },
      true,
    );
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (String(url).includes("/uzsl-worker.js")) {
          const post = this.postMessage.bind(this);
          let started, size;
          this.postMessage = (data, ...rest) => {
            if (data.samples) {
              started = performance.now();
              size = data.samples.length;
            }
            post(data, ...rest);
          };
          this.addEventListener("message", ({ data }) => {
            if (data.outputs)
              window.jobs.push({ size, ms: performance.now() - started });
          });
          window.loads = (window.loads || 0) + 1;
          this.addEventListener("message", ({ data }) => {
            if (data.ready)
              window.boot.uzsl ??= performance.now() - window.epoch;
          });
        }
        if (String(url).includes("/vision/worker.js")) {
          let sent = 0,
            captured = 0,
            direct = false,
            width = 0,
            sourceTime;
          const send = this.postMessage.bind(this);
          this.postMessage = (data, ...rest) => {
            if (data.frame) {
              sent = performance.now();
              captured = data.time;
              direct =
                typeof VideoFrame === "function" &&
                data.frame instanceof VideoFrame;
              sourceTime = data.frame.timestamp ?? clocks.get(data.frame);
              width = data.frame.displayWidth ?? data.frame.width;
            }
            send(data, ...rest);
          };
          this.addEventListener("message", ({ data }) => {
            if (data.type === "unchanged") window.skipped++;
            if (data.type === "ready") {
              window.boot.vision = performance.now() - window.epoch;
              window.boot.parallelPose = data.parallelPose === true;
            }
            if (data.type === "result")
              window.boot.first ??= performance.now() - window.epoch;
            if (data.type === "result")
              window.times.push({
                direct,
                sourceTime,
                captured,
                compute: data.computeMs,
                body: data.bodyMs,
                handMs: data.handsMs ?? data.computeMs - (data.bodyMs ?? 0),
                anchors: data.anchors?.length ?? 0,
                sent,
                worker: performance.now() - sent,
                prepare: sent - captured,
                hands: data.hands.length,
                width,
              });
          });
        }
      }
    };
  });
  await page.goto(url.href);
  if (lowRate) {
    await page.evaluate(() => {
      const get = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      navigator.mediaDevices.getUserMedia = async (options) => {
        const stream = await get({
          ...options,
          video: { ...options.video, frameRate: { ideal: 1 } },
        });
        const track = stream.getVideoTracks()[0];
        window.boot.initialRate = track.getSettings().frameRate;
        window.boot.rateRequests = 0;
        const apply = track.applyConstraints.bind(track);
        track.applyConstraints = async (constraints) => {
          window.boot.rateRequests++;
          return apply(constraints);
        };
        return stream;
      };
    });
  }
  if (callbackMode) await page.evaluate(previewFixture, callbackMode);
  if (usePalm) {
    await page.addScriptTag({ content: palm.toString() });
    await page.evaluate(
      ({ pair, moving, idle, sparse, wide }) => {
        navigator.mediaDevices.getUserMedia = async () => {
          const canvas = document.createElement("canvas");
          window.palm(canvas, 0.9);
          if (pair) {
            const source = document.createElement("canvas");
            window.palm(source, 0.88);
            const context = canvas.getContext("2d");
            context.resetTransform();
            context.fillStyle = "#475462";
            context.fillRect(0, 0, 640, 480);
            // Two mirrored copies of the same original synthetic drawing.
            for (let i = 0; i < 2; i++) {
              context.drawImage(source, 100, 0, 440, 480, 6, 72, 308, 336);
              context.translate(640, 0);
              context.scale(-1, 1);
            }
          }
          const ctx = canvas.getContext("2d");
          ctx.resetTransform();
          const original = document.createElement("canvas");
          original.width = canvas.width;
          original.height = canvas.height;
          original.getContext("2d").drawImage(canvas, 0, 0);
          // Preserve palm size and add side margins for widescreen 480p.
          const left = wide ? 107 : 0;
          if (wide) {
            canvas.width = 854;
            ctx.fillStyle = "#475462";
            ctx.fillRect(0, 0, canvas.width, 480);
            ctx.drawImage(original, left, 0);
          }
          const stream = canvas.captureStream(sparse ? 0 : 24);
          if (idle) {
            ctx.fillStyle = "#475462";
            ctx.fillRect(0, 0, 640, 480);
            window.showHand = () => {
              window.appeared = performance.now();
              ctx.drawImage(original, 0, 0);
            };
          }
          window.generated = 0;
          setInterval(
            () => {
              if (moving) {
                ctx.fillStyle = "#475462";
                ctx.fillRect(0, 0, canvas.width, 480);
                ctx.drawImage(
                  original,
                  left,
                  Math.round(36 * Math.sin((window.generated * Math.PI) / 12)),
                );
              } else ctx.fillRect(0, 0, 1, 1);
              if (sparse) stream.getVideoTracks()[0].requestFrame();
              window.generated++;
            },
            sparse ? 500 : 42,
          );
          return stream;
        };
      },
      { pair, moving, idle, sparse: callbackMode === "missing", wide },
    );
  }
  await recognition(page, { context: contextual, rolling });
  await page.locator(".intro button").click();
  await page.waitForFunction(
    () =>
      window.times.length >= 8 &&
      !!document.querySelector(
        "[data-phase=ready],[data-phase=collecting],[data-phase=release],[data-phase=interrupted],[data-phase=framing]",
      ),
    undefined,
    { timeout: 90000 },
  );
  const warmup = await page.evaluate(() => window.times[0].worker);
  if (lowRate || callbackMode) {
    // Allow the same settling time for both builds, independent of throughput.
    await page.waitForFunction(
      () => performance.now() - window.epoch - window.boot.vision >= 10000,
    );
    if (lowRate && (await page.evaluate(() => window.boot.initialRate !== 1)))
      throw Error("Expected a 1 FPS test camera");
  }
  if (idle) await page.waitForTimeout(1800);
  if (dictionary) {
    await page.locator(".uz-list").click();
    await page.locator(".uz-dialog[open]").waitFor();
    // Let the single capture already in flight drain before measuring idle CPU.
    await page.waitForTimeout(1200);
  }
  const startMain = await main();
  const before = await cpu();
  const stats = await page.evaluate(
    async (ms) => {
      const v = document.querySelector("video");
      const track = v.srcObject.getVideoTracks()[0];
      const quality = () => v.getVideoPlaybackQuality().totalVideoFrames;
      const generated = window.generated;
      const total = quality();
      let preview = 0;
      function frame() {
        preview++;
        v.requestVideoFrameCallback(frame);
      }
      v.requestVideoFrameCallback?.(frame);
      window.times = [];
      window.jobs = [];
      window.skipped = 0;
      const start = performance.now();
      await new Promise((resolve) => setTimeout(resolve, ms));
      return {
        seconds: (performance.now() - start) / 1000,
        source:
          window.generated === undefined ? null : window.generated - generated,
        received: quality() - total,
        preview,
        requested: track.getSettings().frameRate,
        phase: document.querySelector("[data-phase]")?.dataset.phase,
        jobs: window.jobs.slice(),
        rows: window.times.slice(),
        skipped: window.skipped,
        width: v.videoWidth,
        height: v.videoHeight,
      };
    },
    Number(process.env.BENCH_MS || 12000),
  );
  const after = await cpu();
  const endMain = await main();
  const cpuSeconds = [...after].reduce(
    (s, [id, t]) => s + (before.has(id) ? Math.max(0, t - before.get(id)) : 0),
    0,
  );
  const boot = await page.evaluate(() => window.boot);
  let returnMs;
  if (dictionary) {
    await page.evaluate(() => {
      document.querySelector(".uz-dialog").addEventListener(
        "cancel",
        () => {
          window.closedAt = performance.now();
        },
        { once: true },
      );
    });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() =>
      window.times.some((r) => r.captured >= window.closedAt),
    );
    returnMs = await page.evaluate(() => {
      const first = window.times.find((r) => r.captured >= window.closedAt);
      return Math.round(first.sent + first.worker - window.closedAt);
    });
  }
  let wakeMs;
  if (idle && !dictionary) {
    await page.evaluate(() => window.showHand());
    await page.waitForFunction(() => window.times.some((r) => r.hands > 0));
    wakeMs = await page.evaluate(() => {
      const first = window.times.find((r) => r.hands > 0);
      return Math.round(first.sent + first.worker - window.appeared);
    });
  }
  const toggle = page.locator(".live-controls .primary");
  await toggle.click();
  await page.waitForFunction(() => document.querySelector("[data-phase=off]"));
  await page.evaluate(() => {
    window.times = [];
    document.querySelector(".live-controls .primary").addEventListener(
      "click",
      () => {
        window.resumeStart = performance.now();
      },
      { once: true, capture: true },
    );
  });
  await toggle.click();
  await page.waitForFunction(
    () =>
      window.times.length > 0 &&
      !!document.querySelector(
        "[data-phase=ready],[data-phase=collecting],[data-phase=release],[data-phase=interrupted],[data-phase=framing]",
      ),
    undefined,
    { timeout: 90000 },
  );
  const resumed = await page.evaluate(() => ({
    resumeMs: Math.round(performance.now() - window.resumeStart),
    loads: window.loads,
  }));
  // Time verification and rolling searches separately. No camera data enters this probe.
  await page.locator(".live-controls .secondary").click();
  const onnx = await page.evaluate(
    async ({ contract, phases, boundary }) => {
      const worker = new Worker("/uzsl-worker.js");
      await new Promise((resolve, reject) => {
        worker.addEventListener(
          "message",
          (e) => (e.data.ready ? resolve() : reject(Error("ONNX failed"))),
          { once: true },
        );
        worker.onerror = () => reject(Error("Worker unavailable"));
        worker.postMessage({ load: contract, phases, boundary });
      });
      const measure = async (count, search) => {
        const ticks = [];
        const windows = Array.from({ length: count }, (_, i) =>
          Float32Array.from({ length: 24 * 86 }, (_, j) =>
            j % 43 === 42 ? 1 : 0.4 + 0.2 * Math.sin(((i + 2) * j) / 2000),
          ),
        );
        const extra = search ? "trace" : "order";
        for (let i = 0; i < 78; i++) {
          const samples = windows.map((w) => w.slice());
          const frame = windows[0].slice();
          const t = performance.now();
          const result = await new Promise((resolve) => {
            worker.addEventListener("message", ({ data }) => resolve(data), {
              once: true,
            });
            worker.postMessage(
              { samples, [extra]: frame },
              [...samples, frame].map((w) => w.buffer),
            );
          });
          if (
            result.outputs?.length !== count ||
            !(search ? result.starts : result.order)
          )
            throw Error("Missing ONNX outputs");
          if (i >= 18) ticks.push(performance.now() - t);
        }
        return ticks;
      };
      const verification = await measure(3, false);
      const search = await measure(10, true);
      worker.terminate();
      return { verification, search };
    },
    { contract: policy, phases, boundary },
  );
  const { rows, seconds } = stats;
  if (!rows.length && !dictionary) throw Error("No analyzed frames");
  const rate = (n) => (n === null ? null : +(n / seconds).toFixed(2));
  const quantiles = (values) =>
    !values.length
      ? null
      : [0.5, 0.95].map(
          (p) =>
            +values
              .sort((a, b) => a - b)
              [Math.ceil(p * values.length) - 1].toFixed(2),
        );
  console.log(
    JSON.stringify({
      browser: browser.version(),
      dictionary,
      returnMs,
      contextual,
      withAnchors: rows.filter((r) => r.anchors === 5).length,
      rolling,
      moving,
      jobs: stats.jobs.length,
      windows: stats.jobs.reduce((total, j) => total + j.size, 0),
      liveOnnxMs: stats.jobs.length
        ? quantiles(stats.jobs.map((j) => j.ms))
        : null,
      wakeMs,
      skipped: stats.skipped,
      synthetic: lowRate
        ? "low-rate-pair"
        : idle
          ? "empty"
          : pair
            ? "pair"
            : usePalm
              ? "palm"
              : "camera",
      initialRate: boot.initialRate,
      rateRequests: boot.rateRequests,
      resolution: [stats.width, stats.height],
      seconds: +seconds.toFixed(2),
      trackSetting: stats.requested,
      generatedFps: rate(stats.source),
      receivedFps: rate(stats.received),
      previewFps: callbackMode === "missing" ? null : rate(stats.preview),
      callbackMode,
      timestampedFrames: rows.filter((r) => Number.isFinite(r.sourceTime))
        .length,
      repeatedFrames: rows.filter(
        (r, i) =>
          i &&
          Number.isFinite(r.sourceTime) &&
          r.sourceTime === rows[i - 1].sourceTime,
      ).length,
      analysisFps: rate(rows.length),
      // Averages hide stalls that can interrupt a single dictionary sign.
      endPhase: stats.phase,
      gapsOverLimit: rows
        .slice(1)
        .filter((row, i) => row.captured - rows[i].captured > policy.gapMs)
        .length,
      captureIntervalMs:
        rows.length > 1
          ? quantiles(
              rows.slice(1).map((row, i) => row.captured - rows[i].captured),
            )
          : null,
      visionReadyMs: Math.round(boot.vision),
      firstResultMs: Math.round(boot.first),
      uzslReadyMs: Math.round(boot.uzsl),
      usableMs: Math.round(Math.max(boot.uzsl, boot.first)),
      ...resumed,
      firstWorkerMs: +warmup.toFixed(2),
      both: rows.filter((r) => r.hands === 2).length,
      mainMsPerFrame: !rows.length
        ? null
        : +(
            ((endMain.TaskDuration - startMain.TaskDuration) * 1000) /
            rows.length
          ).toFixed(2),
      layouts: endMain.LayoutCount - startMain.LayoutCount,
      detected: rows.filter((r) => r.hands).length,
      total: rows.length,
      directFrames: rows.filter((r) => r.direct).length,
      inputWidths: [...new Set(rows.map((r) => r.width))],
      prepareMs: quantiles(rows.map((r) => r.prepare)),
      parallelPose: boot.parallelPose,
      handsMs: quantiles(rows.map((r) => r.handMs).filter(Number.isFinite)),
      poseRuns: rows.filter((r) => Number.isFinite(r.body)).length,
      overlapMs: quantiles(
        rows
          .filter((r) => Number.isFinite(r.body))
          .map((r) => Math.max(0, r.handMs + r.body - r.compute)),
      ),
      poseMs: quantiles(rows.map((r) => r.body).filter(Number.isFinite)),
      ...(rows.every((r) => Number.isFinite(r.compute))
        ? {
            computeMs: quantiles(rows.map((r) => r.compute)),
            messagingMs: quantiles(rows.map((r) => r.worker - r.compute)),
          }
        : {}),
      workerMs: quantiles(rows.map((r) => r.worker)),
      // Includes any deliberate pacing when the worker beats the cap.
      dispatchGapMs:
        rows.length > 1
          ? quantiles(
              rows
                .slice(1)
                .map((r, i) => r.sent - rows[i].sent - rows[i].worker),
            )
          : null,
      onnx3WithOrderMs: quantiles(onnx.verification),
      onnx10WithStartsMs: quantiles(onnx.search),
      cpuPercentOneCore: Math.round((cpuSeconds / seconds) * 100),
    }),
  );
} finally {
  await browser.close();
}
