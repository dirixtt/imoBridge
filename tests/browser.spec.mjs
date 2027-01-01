import { previewFixture } from "./preview-fixture.mjs";
import {
  recognition,
  openSettings,
  closeSettings,
  showRates,
} from "./preferences.mjs";
import { test, expect } from "@playwright/test";
import { testTone } from "../packages/audio/playback.ts";
// All devices and audio clips are synthetic. The worker, WASM and HTML playback run in Chromium.
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Model yuklanmagan")).toHaveCount(0);
  await expect(page.locator("[data-phase=off]")).toBeEmpty();
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
test("video-only synthetic camera, real CPU tracking, pause, resume, revoke and release", async ({
  page,
}) => {
  await recognition(page);
  const tasks = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(".task")) tasks.push(path);
  });
  await page.evaluate(() => {
    window.uzslLoads = 0;
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (url === "/uzsl-worker.js") window.uzslLoads++;
      }
    };
    const get = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (opts) => {
      window.constraints = opts;
      window.track = (window.stream = await get(opts)).getVideoTracks()[0];
      return window.stream;
    };
  });
  await button(page, "Kamerani yoqish").click();
  await expect(page.locator(".fps")).toHaveText(/[1-9]\d* FPS/, {
    timeout: 35000,
  });
  console.log(
    "Synthetic camera + real MediaPipe",
    await page.locator(".fps").innerText(),
  );
  expect(await page.evaluate(() => window.constraints.audio)).toBe(false);
  await page.locator(".fps").click();
  await expect(page.locator(".camera-rates")).toHaveText(
    /Video \d+ FPS.*Ko‘rish \d+ FPS.*Tahlil \d+ FPS.*\d+ ms/,
  );
  await expect(page.locator("textarea")).toHaveValue("");
  await button(page, "Pauza").click();
  expect(await page.evaluate(() => window.track.enabled)).toBe(false);
  await expect(page.locator(".camera-rates")).toHaveCount(0);
  await button(page, "Davom etish").click();
  await expect(page.locator(".fps")).toHaveText(/[1-9]\d* FPS/, {
    timeout: 12000,
  });
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 45000,
  });
  expect(await page.evaluate(() => window.uzslLoads)).toBe(1);
  expect(tasks).toEqual(["/vision/hands-1c454b1f.task"]);
  await page.evaluate(() => window.track.dispatchEvent(new Event("ended")));
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  expect(await page.evaluate(() => window.track.readyState)).toBe("ended");
  await button(page, "Kamerani yoqish").click();
  await button(page, "Kamerani o‘chirish").click();
  expect(await page.evaluate(() => window.track.readyState)).toBe("ended");
});
test("denial leaves typing, undo, tone and local sample usable", async ({
  page,
}) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await button(page, "Kamerani yoqish").click();
  await expect(page.locator("main").getByRole("alert")).toContainText("ruxsat");
  const input = page.locator("textarea");
  await input.fill("Salom");
  await button(page, "Tozalash").click();
  await button(page, "Bekor qilish").click();
  await expect(input).toHaveValue("Salom");
  await expect(button(page, "Ovoz chiqarib o‘qish")).toBeDisabled();
  await openSettings(page);
  await button(page, "Sinash").click();
  await expect(page.getByText("Ijro tugadi")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "synthetic.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from(await testTone().arrayBuffer()),
  });
  await page.evaluate(() => {
    // Interrupt synchronously at the first audible frame, independent of automation latency.

    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener(
        "playing",
        () => document.querySelector(".settings-dialog .stop").click(),
        { once: true },
      );
      return play.call(this);
    };
  });
  await button(page, "Audioni ijro etish").click();
  await expect(page.getByText("Ijro to‘xtatildi")).toBeVisible();
  await button(page.locator(".settings-dialog"), "Ovozni o‘chirish").click();
  await expect(button(page, "Sinash")).toBeDisabled();
  await button(page.locator(".settings-dialog"), "Ovozni yoqish").click();
  await expect(button(page, "Sinash")).toBeEnabled();
});
test("explicit synthetic sink, unplug and reselect", async ({ page }) => {
  await openSettings(page);
  const output = page.locator(".device select");
  await expect(output.locator("option").nth(1)).toBeAttached();
  await output.selectOption({ index: 1 });
  await button(page, "Sinash").click();
  await expect(page.getByText("Ijro tugadi")).toBeVisible();
  await page.evaluate(() => {
    navigator.mediaDevices.enumerateDevices = async () => [];
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  });
  await expect(button(page, "Sinash")).toBeDisabled();
  await expect(page.getByText(/Qurilma uzildi/)).toBeVisible();
  await output.selectOption("");
  await expect(button(page, "Sinash")).toBeEnabled();
});
test("unsupported selection, responsive layout and translations", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(HTMLMediaElement.prototype, "setSinkId", {
      value: undefined,
    }),
  );
  await page.reload();
  await openSettings(page);
  await expect(page.locator(".device select")).toBeDisabled();
  await expect(page.getByText(/Faqat standart/)).toBeVisible();
  await closeSettings(page);
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    for (const locale of ["ru", "en", "uz"]) {
      await page.locator("nav select").selectOption(locale);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
});
test("same-origin speech endpoint accepts a local request without sending text", async ({
  page,
}) => {
  // Invalid message never invokes an external provider, even when credentials are present.
  const result = await page.evaluate(
    async () =>
      (
        await fetch("/api/speech", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        })
      ).status,
  );
  expect([400, 503]).toContain(result);
});

test("a generated 1 FPS input is diagnosed and a stalled feed drops to zero", async ({
  page,
}) => {
  await page.locator("nav select").selectOption("ru");
  await page.setViewportSize({ width: 360, height: 760 });
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(0);
      const track = stream.getVideoTracks()[0];
      let n = 0;
      const draw = () => {
        ctx.fillStyle = n++ % 2 ? "#ffe" : "#eef";
        ctx.fillRect(0, 0, 640, 480);
        track.requestFrame();
      };
      window.timer = setInterval(draw, 1000);
      draw();
      return stream;
    };
  });
  await recognition(page);
  await page.locator(".intro button").click();
  await page.locator(".fps").click();
  const rates = page.locator(".camera-rates");
  await expect(rates).toHaveText(
    /Вход 1 FPS.*Просмотр 1 FPS.*Анализ 1 FPS.*Мало входящих кадров/,
    { timeout: 45000 },
  );
  expect(await rates.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await expect(rates).toContainText(/Подготовка кадра.*MediaPipe.*ms/);
  await page.evaluate(() => clearInterval(window.timer));
  await expect(rates).toHaveText(/Вход 0 FPS.*Просмотр 0 FPS.*Анализ 0 FPS/);
  await expect(rates).not.toContainText("Подготовка кадра");
  await expect(page.locator(".entry textarea")).toHaveValue("");
  await page.locator(".live-controls .secondary").click();
  await expect(rates).toHaveCount(0);
});

test("a synthetic 1 FPS camera recovers on the same video track at 480p", async ({
  page,
}) => {
  // Chromium's fake video device starts at the negotiated rate. No mocked
  // capability, timing, applyConstraints implementation or tracking results.
  await page.evaluate(() => {
    const get = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    window.openCount = 0;
    window.rateChanges = 0;
    navigator.mediaDevices.getUserMedia = async (options) => {
      window.openCount++;
      const stream = await get({
        ...options,
        video: { ...options.video, frameRate: { ideal: 1 } },
      });
      const track = (window.cameraTrack = stream.getVideoTracks()[0]);
      window.initialRate = track.getSettings().frameRate;
      const apply = track.applyConstraints.bind(track);
      track.applyConstraints = (constraints) => {
        window.rateChanges++;
        return apply(constraints);
      };
      return stream;
    };
  });
  const badge = page.locator(".fps");
  await showRates(page);
  await page.locator(".intro button").click();
  await badge.click({ timeout: 60000 });
  await expect(page.locator(".camera-rates")).toContainText(
    /Video (?:1[0-9]|2[0-9]) FPS/,
    { timeout: 45000 },
  );
  expect(
    await page.evaluate(() => {
      const track = document
        .querySelector("video")
        .srcObject.getVideoTracks()[0];
      const { width, height } = track.getSettings();
      return [
        window.initialRate,
        window.openCount,
        window.rateChanges,
        track === window.cameraTrack,
        width,
        height,
      ];
    }),
  ).toEqual([1, 1, 1, true, 640, 480]);
  await expect(page.locator(".entry textarea")).toHaveValue("");
  await page.locator(".live-controls .secondary").click();
  expect(await page.evaluate(() => window.cameraTrack.readyState)).toBe(
    "ended",
  );
});

test("slow synthetic preview callbacks recover fresh analysis without changing the camera or the preview counter", ({
  page,
}) => checkSlowPreview(page, false));

test("slow synthetic preview callbacks support widescreen 480p without replaying a resized frame", ({
  page,
}) => checkSlowPreview(page, true));

async function checkSlowPreview(page, wide) {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate(previewFixture, "slow");
  await page.evaluate((wide) => {
    // Do not change the camera cadence. Only the notifications are throttled.
    window.probes = {
      attempts: 0,
      frames: 0,
      duplicates: 0,
      wideFrames: 0,
      resized: 0,
    };
    const get = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (options) => {
      let stream;
      if (wide) {
        const canvas = document.createElement("canvas");
        canvas.width = 854;
        canvas.height = 480;
        const ctx = canvas.getContext("2d");
        stream = canvas.captureStream(24);
        let n = 0;
        const paint = setInterval(() => {
          if (!stream.active) return clearInterval(paint);
          ctx.fillStyle = n++ % 2 ? "#475462" : "#8293a4";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }, 42);
      } else stream = await get(options);
      const track = stream.getVideoTracks()[0];
      const apply = track.applyConstraints.bind(track);
      track.applyConstraints = (options) => {
        window.probes.attempts++;
        return apply(options);
      };
      return stream;
    };
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (!["uzsl", "context"].includes(options?.name)) return;
        const send = this.postMessage.bind(this);
        let last;
        this.postMessage = (data, transfer) => {
          if (data.frame) {
            const time = data.frame.timestamp;
            if (data.frame.displayWidth === 854 && Number.isFinite(time))
              window.probes.wideFrames++;
            if (data.frame.width === 640 && data.frame.height === 360)
              window.probes.resized++;
            if (Number.isFinite(time) && time === last)
              window.probes.duplicates++;
            last = time;
            window.probes.frames++;
          }
          send(data, transfer);
        };
      }
    };
  }, wide);
  await showRates(page);
  await page.locator(".intro button").click();
  await page.locator(".fps").click({ timeout: 60000 });
  const rates = page.locator(".camera-rates");
  await expect(rates).toContainText("Tahlil yangi kadrlarni bevosita oladi.", {
    timeout: 30000,
  });
  await expect(rates).toContainText(/Ko‘rish (?:0|0\.5|1|1\.5) FPS/);
  await expect(rates).toContainText(/Tahlil (?:[3-9]|1[0-5]) FPS/);
  expect(await rates.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.locator(".live-controls .primary").click();
  const paused = await page.evaluate(() => window.probes.frames);
  const resized = await page.evaluate(() => window.probes.resized);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.probes.frames)).toBe(paused);
  await page.evaluate(() => {
    window.previewDelay = 0;
  });
  await page.locator(".live-controls .primary").click();
  await expect(rates).toContainText(/Ko‘rish (?:1[0-9]|2[0-9]) FPS/);
  await expect(rates).not.toContainText("Tahlil yangi kadrlarni");
  const probes = await page.evaluate(() => window.probes);
  expect(probes).toMatchObject({ attempts: 0, duplicates: 0 });
  if (wide) {
    expect(probes.wideFrames).toBeGreaterThan(1);
    expect(probes.resized).toBeGreaterThan(resized);
    expect(probes.resized + probes.wideFrames).toBe(probes.frames);
  }
  await page.locator(".live-controls .secondary").click();
}
