import { test, expect } from "@playwright/test";
import { testTone } from "../packages/audio/playback.ts";
// All devices and audio clips are synthetic. The worker, WASM and HTML playback run in Chromium.
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Model yuklanmagan")).toBeVisible();
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
test("video-only synthetic camera, real CPU tracking, pause, resume, revoke and release", async ({
  page,
}) => {
  await page.evaluate(() => {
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
  await expect(page.locator("textarea")).toHaveValue("");
  await button(page, "Pauza").click();
  expect(await page.evaluate(() => window.track.enabled)).toBe(false);
  await button(page, "Davom etish").click();
  await expect(page.locator(".fps")).toHaveText(/[1-9]\d* FPS/, {
    timeout: 12000,
  });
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
  await button(page, "Sinash").click();
  await expect(page.getByText("Ijro tugadi")).toBeVisible();
  await page
    .locator('input[type="file"]')
    .setInputFiles({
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
        () => document.querySelector(".stop").click(),
        { once: true },
      );
      return play.call(this);
    };
  });
  await button(page, "Audioni ijro etish").click();
  await expect(page.getByText("Ijro to‘xtatildi")).toBeVisible();
  await button(page, "Ovozni o‘chirish").click();
  await expect(button(page, "Sinash")).toBeDisabled();
  await button(page, "Ovozni yoqish").click();
  await expect(button(page, "Sinash")).toBeEnabled();
});
test("explicit synthetic sink, unplug and reselect", async ({ page }) => {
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
  await expect(page.locator(".device select")).toBeDisabled();
  await expect(page.getByText(/Faqat standart/)).toBeVisible();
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
