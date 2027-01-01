import { test, expect } from "@playwright/test";
import {
  openSettings,
  closeSettings,
  recognition,
  showRates,
} from "./preferences.mjs";
import context from "../packages/recognition/uzsl-context.json" with { type: "json" };
import { palm } from "./palm-fixture.mjs";

test("fresh mobile view keeps text, audio and camera private before start", async ({
  page,
}) => {
  const requests = [];
  page.on("request", (req) => {
    if (/\.task$|\.onnx$|\.wasm$/.test(req.url()) || req.method() === "POST")
      requests.push(req.url());
  });
  await page.addInitScript(() => {
    window.mediaCalls = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.mediaCalls++;
      throw Error();
    };
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.clip = text;
        },
      },
    });
  });
  await page.goto("/");
  await expect(page.getByText("Model yuklanmagan")).toHaveCount(0);
  await expect(
    page.locator(".uz-scores, .camera-rates, .uz-remove"),
  ).toHaveCount(0);
  for (const [lang, width] of [
    ["uz", 390],
    ["ru", 320],
    ["en", 360],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator("nav select").selectOption(lang);
    const menu = page.locator(".settings-dialog");
    await expect(menu).toBeHidden();
    await expect(page.locator(".entry textarea")).toBeInViewport();
    await openSettings(page);
    await expect(menu).toBeVisible();
    await expect(menu.locator(".switches input:checked")).toHaveCount(3);
    await expect(menu.locator(".uz-mode").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.keyboard.press("Escape");
    // The menu closes, so focus returns to the button that opened it.
    await expect(page.locator(".more")).toBeFocused();
  }
  await page.locator(".entry textarea").fill("Salom");
  await page.getByRole("button", { name: "Copy text" }).click();
  expect(await page.evaluate(() => [window.clip, window.mediaCalls])).toEqual([
    "Salom",
    0,
  ]);
  expect(requests).toEqual([]);
});

test("fresh camera retries an interrupted model file and keeps the model on pause", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = [];
  await page.route("**/uzsl/*.onnx", (route) => {
    requests.push(route.request().url());
    return requests.length === 1
      ? route.fulfill({ status: 503, body: "" })
      : route.continue();
  });
  await page.goto("/");
  await showRates(page);
  await page.locator(".intro button").click();
  const framing = page.locator("[data-phase=ready]");
  await expect(framing).toBeVisible({ timeout: 60000 });
  await expect(page.locator(".fps")).toContainText(/[1-9]\d* FPS/, {
    timeout: 30000,
  });
  await openSettings(page);
  await expect(page.locator("[data-phase=off]")).toBeEmpty();
  await closeSettings(page);
  await expect(framing).toBeVisible();
  await page.locator(".live-controls .primary").click();
  await expect(page.locator("[data-phase=off]")).toBeEmpty();
  await page.locator(".live-controls .primary").click();
  await expect(framing).toBeVisible();
  expect(requests).toHaveLength(2);
  await page.locator(".live-controls .secondary").click();
});

test("a context download failure offers explicitly switching to hands while keeping sequences", async ({
  page,
}) => {
  const file = "**/uzsl/" + context.sha256 + ".onnx";
  await page.route(file, (r) => r.abort());
  await page.goto("/");
  await recognition(page, { context: true, rolling: true });
  await page.locator(".entry textarea").fill("Salom");
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=failure]")).toContainText(
    "Yuz va yelka",
    { timeout: 60000 },
  );
  await page.unroute(file);
  await page.locator(".use-hands").click();
  await expect(page.locator("[data-phase=ready]")).toContainText("Ishora ko‘rsating", {
    timeout: 60000,
  });
  await expect(page.locator(".entry textarea")).toHaveValue("Salom");
  await expect(page.locator(".stream-control input")).toBeChecked();
  await page.locator(".live-controls .secondary").click();
});

test("page canvas fallback tracks a synthetic palm with real MediaPipe and real rolling UzSL", async ({
  page,
}) => {
  // Emulate a browser with WebGL on the page only.
  await page.route("**/vision/worker.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: "self.OffscreenCanvas=undefined;\n" + (await response.text()),
    });
  });
  await page.goto("/");
  await page.addScriptTag({ content: palm.toString() });
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      window.palm(c, 0.9);
      const ctx = c.getContext("2d");
      ctx.resetTransform();
      window.tick = setInterval(() => ctx.fillRect(0, 0, 1, 1), 80);
      window.track = (window.cam = c.captureStream(12)).getVideoTracks()[0];
      return window.cam;
    };
  });
  await recognition(page, { context: true, rolling: true });
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=framing]")).toBeVisible({
    timeout: 60000,
  });
  await expect(page.locator(".fps")).toContainText("1/2", { timeout: 20000 });
  await expect(page.locator(".entry textarea")).toHaveValue("");
  await page.locator(".live-controls .secondary").click();
  expect(
    await page.evaluate(() => {
      clearInterval(window.tick);
      return window.track.readyState;
    }),
  ).toBe("ended");
});

test("a fresh device recovers from a failed runtime import while tracking is still loading", async ({
  page,
}) => {
  // Generated browser camera, real WASM. Hold the first tracker download so
  // the test cannot pass if the two downloads become serial again.
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  let requests = 0;
  await page.route("**/vision/worker.js", async (route) => {
    await waiting;
    await route.continue();
  });
  await page.route("**/uzsl/ort.wasm.min.js", (route) =>
    ++requests === 1
      ? route.fulfill({ status: 503, body: "" })
      : route.continue(),
  );
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  await draft.fill("Salom");
  await recognition(page, { context: true, rolling: true });
  await page.locator(".intro button").click();
  try {
    await expect.poll(() => requests, { timeout: 30000 }).toBe(2);
    await expect(page.locator("[data-phase=off]")).toBeEmpty();
  } finally {
    release();
  }
  await expect(page.locator("[data-phase=framing]")).toBeVisible({
    timeout: 60000,
  });
  await expect(draft).toHaveValue("Salom");
  await expect(page.locator(".stream-control input")).toBeChecked();
  expect(requests).toBe(2);
  await page.locator(".live-controls .secondary").click();
});

test("persistent runtime failure stops after one retry and manual recovery keeps the draft", async ({
  page,
}) => {
  let requests = 0;
  const script = "**/uzsl/ort-wasm-simd-threaded.mjs";
  await page.route(script, (route) => {
    requests++;
    return route.fulfill({ status: 503, body: "" });
  });
  await page.goto("/");
  await recognition(page, { context: true, rolling: true });
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=failure]")).toBeVisible({
    timeout: 60000,
  });
  expect(requests).toBe(2);
  await expect(page.locator(".use-hands, .use-single")).toHaveCount(0);
  const draft = page.locator(".entry textarea");
  await draft.fill("Salom");
  await page.unroute(script);
  await page.locator(".uz-review .test").click();
  await expect(page.locator("[data-phase=framing]")).toBeVisible({
    timeout: 60000,
  });
  await expect(draft).toHaveValue("Salom");
  await page.locator(".live-controls .secondary").click();
});
