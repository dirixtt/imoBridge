import { recognition } from "./preferences.mjs";
import { test, expect } from "@playwright/test";
import { palm } from "./palm-fixture.mjs";

// Generated scenes only. Compare against the unthrottled graph in the same
// browser. Landmarks stay in the page, only the aggregate difference leaves it.
test("idle detection wakes on the first changed capture and preserves both hands", async ({
  page,
}) => {
  await page.goto("/");
  await page.addScriptTag({ content: palm.toString() });
  const stats = await page.evaluate(async () => {
    const canvas = document.createElement("canvas"),
      source = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    const workers = [false, true].map(
      () => new Worker("/vision/worker.js", { name: "uzsl" }),
    );
    const reply = (w) =>
      new Promise((resolve, reject) => {
        w.onmessage = ({ data }) => resolve(data);
        w.onerror = () => reject(Error("Worker failed"));
      });
    const ready = await Promise.all(workers.map(reply));
    if (!ready.every((r) => r.type === "ready" && r.idleProbe))
      throw Error("Idle probe unavailable");
    let time = 0,
      skipped = 0,
      checked = 0,
      maxError = 0;
    async function run(checkIdle, expectedCount, requireFull = false) {
      time += 84;
      const results = [];
      for (const [j, w] of workers.entries()) {
        const frame = await createImageBitmap(canvas);
        const answer = reply(w);
        w.postMessage(
          { frame, epoch: 0, time, checkIdle: j === 1 && checkIdle },
          [frame],
        );
        results.push(await answer);
      }
      const [ref, candidate] = results;
      if (ref.type !== "result" || ref.hands.length !== expectedCount)
        throw Error("Unexpected reference detection");
      if (candidate.type === "unchanged") {
        if (!checkIdle || requireFull || expectedCount || candidate.hands)
          throw Error("Missed a required frame");
        skipped++;
        return;
      }
      if (
        candidate.type !== "result" ||
        candidate.hands.length !== ref.hands.length
      )
        throw Error("Hand count differs");
      ref.hands.forEach((hand, h) =>
        hand.points.forEach((p, k) => {
          for (const axis of ["x", "y", "z"]) {
            maxError = Math.max(
              maxError,
              Math.abs(p[axis] - candidate.hands[h].points[k][axis]),
            );
            checked++;
          }
        }),
      );
    }
    try {
      for (const count of [1, 2]) {
        ctx.resetTransform();
        ctx.fillStyle = "#475462";
        ctx.fillRect(0, 0, 640, 480);
        await run(false, 0, true);
        await run(true, 0, true);
        await run(true, 0);
        await run(true, 0);
        await run(true, 0, true); // 252 ms since the last required analysis
        workers[1].postMessage({ type: "forget" });
        await run(true, 0, true); // simulate a pause on the same background
        await run(true, 0);
        window.palm(source, 0.88);
        if (count === 1) ctx.drawImage(source, 0, 0);
        else
          for (let i = 0; i < 2; i++) {
            ctx.drawImage(source, 100, 0, 440, 480, 6, 72, 308, 336);
            ctx.translate(640, 0);
            ctx.scale(-1, 1);
          }
        await run(true, count, true); // changed image inside the 200 ms interval
        await run(false, count, true); // a stationary visible hand is still analyzed
      }
      return { checked, skipped, maxError };
    } finally {
      workers.forEach((w) => w.terminate());
    }
  });
  expect(stats.skipped).toBeGreaterThan(0);
  expect(stats.checked).toBe(6 * 21 * 3);
  expect(stats.maxError).toBeLessThan(1e-5);
});

test("the camera explains a quiet scene and returns to full checks for a stationary palm", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await page.locator("nav select").selectOption("ru");
  await page.addScriptTag({ content: palm.toString() });
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas"),
        source = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#475462";
      ctx.fillRect(0, 0, 640, 480);
      window.palm(source, 0.88);
      const stream = canvas.captureStream(24);
      window.showPalm = () => ctx.drawImage(source, 0, 0);
      const timer = setInterval(() => ctx.fillRect(0, 0, 1, 1), 42);
      window.finishFixture = () => clearInterval(timer);
      return stream;
    };
    window.probes = { skipped: 0, visible: 0, full: 0 };
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (options?.name !== "uzsl" || url !== "/vision/worker.js") return;
        this.addEventListener("message", ({ data }) => {
          if (data.type === "unchanged") window.probes.skipped++;
          if (data.type === "result") {
            window.probes.full++;
            if (data.hands.length) window.probes.visible++;
          }
        });
      }
    };
  });
  await recognition(page);
  await page.locator(".intro button").click();
  await page.locator(".fps").click({ timeout: 45000 });
  const rates = page.locator(".camera-rates");
  await expect(rates).toContainText("Без рук и движения", { timeout: 45000 });
  expect(await rates.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await expect(page.locator(".fps")).toContainText("Ожидание");
  expect(await page.evaluate(() => window.probes.skipped)).toBeGreaterThan(0);
  await page.evaluate(() => window.showPalm());
  await page.waitForFunction(() => window.probes.visible >= 3);
  const skipped = await page.evaluate(() => window.probes.skipped);
  await page.waitForFunction(() => window.probes.visible >= 12);
  expect(await page.evaluate(() => window.probes.skipped)).toBe(skipped);
  await expect(rates).not.toContainText("Без рук и движения");
  await expect(page.locator(".fps")).toContainText("1/2");
  await expect(page.locator(".entry textarea")).toHaveValue("");
  await page.locator(".live-controls .secondary").click();
  await page.evaluate(() => window.finishFixture());
});

// Only generated images, with synthetic timestamps to exercise both clocks.
test("context idle checks keep pose updates on time and wake on a visible palm", async ({
  page,
}) => {
  await page.goto("/");
  await page.addScriptTag({ content: palm.toString() });
  const events = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#475462";
    ctx.fillRect(0, 0, c.width, c.height);
    const worker = new Worker("/vision/worker.js", { name: "context" });
    const reply = () =>
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = () => reject(Error("Tracker failed"));
      });
    const summary = [];
    async function capture(time, epoch = 0) {
      const frame = await createImageBitmap(c);
      const answer = reply();
      worker.postMessage({ time, frame, epoch, checkIdle: true }, [frame]);
      const result = await answer;
      if (result.epoch !== epoch) throw Error("Stale result");
      if (result.type === "unchanged" && (result.hands || result.anchors))
        throw Error("Replayed observation");
      summary.push([
        result.type,
        result.hands?.length ?? null,
        Number.isFinite(result.bodyMs),
      ]);
    }
    try {
      const ready = await reply();
      if (!ready.idleProbe) throw Error("Context probe unavailable");
      await capture(100);
      await capture(180);
      ctx.fillStyle = "#986952";
      ctx.fillRect(0, 0, c.width, c.height);
      await capture(260); // Lighting changed, no hands. Reset comparison image.
      await capture(350); // Due body update, even with a recent reference.
      await capture(440);
      await capture(530, 1); // First capture after a pause.
      await capture(610, 1);
      window.palm(c, 0.9);
      await capture(690, 1);
      await capture(770, 1); // Never cache a visible hand as an empty frame.
      return summary;
    } finally {
      worker.terminate();
    }
  });
  const pose = ["result", 0, true],
    skip = ["unchanged", null, false],
    hand = ["result", 1, false];
  expect(events).toEqual([
    pose,
    skip,
    ["result", 0, false],
    pose,
    skip,
    pose,
    skip,
    hand,
    hand,
  ]);
});
