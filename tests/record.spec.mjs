import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };
import newWords from "../packages/recognition/new-words.json" with { type: "json" };

// Synthetic tracker replies. Checks the cue, storage and the exported file.
async function injectTracker(page) {
  await page.addInitScript(() => {
    const state = (window.fixture = { signing: false, frames: 0 });
    const Native = window.Worker;
    window.Worker = class {
      constructor(url, options) {
        if (url !== "/vision/worker.js") return new Native(url, options);
        state.mode = options.name;
        this.reply({ type: "ready", gestures: false });
      }
      reply(data) {
        queueMicrotask(() => this.onmessage?.({ data }));
      }
      postMessage({ frame, epoch }) {
        if (!frame) return;
        frame.close();
        const x = 0.3 + 0.04 * (state.frames++ % 9);
        const points = Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0 }));
        this.reply({
          type: "result",
          epoch,
          poses: [],
          hands: state.signing
            ? [{ side: "Right", confidence: 1, points }]
            : [],
        });
      }
      terminate() {}
    };
  });
}
const stage = (page, status) =>
  page.locator(`.record-stage[data-status=${status}]`);
async function sign(page) {
  await expect(stage(page, "go")).toBeVisible();
  await page.evaluate(() => (window.fixture.signing = true));
  await expect(stage(page, "signing")).toBeVisible();
  await page.waitForTimeout(900);
  await page.evaluate(() => (window.fixture.signing = false));
  await expect(stage(page, "kept")).toBeVisible();
}

test("a helper agrees, signs hands-free and sends one file without video", async ({
  page,
}) => {
  const requests = [];
  page.on("request", (r) => requests.push(r.method() + " " + r.url()));
  await injectTracker(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/record");
  const begin = page.locator(".record-actions .primary");
  await expect(begin).toBeDisabled();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page.locator(".record-agree input").check();
  await begin.click();
  const word = page.locator(".record-prompt strong");
  await expect(stage(page, "rest")).toBeVisible();
  const first = await word.textContent();
  await sign(page);
  await expect(word).not.toHaveText(first);
  const second = await word.textContent();
  await sign(page);
  await expect(page.locator(".record-bar span")).toHaveText("2 / 122");

  // The previous word can be recorded again, and a word can be skipped.
  await expect(stage(page, "rest")).toBeVisible();
  await page.locator(".record-tools button").first().click();
  await expect(word).toHaveText(second);
  await page.locator(".record-tools button").last().click();
  await expect(word).not.toHaveText(second);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);

  // Progress survives a reload.
  await page.reload();
  await expect(page.locator(".record-agree")).toHaveCount(0);
  await begin.click();
  await expect(page.locator(".record-bar span")).toHaveText("2 / 122");
  await page.locator(".record-bar button").first().click();
  await expect(page.locator(".record-card dd").first()).toHaveText("1 / 122");

  await page.evaluate(() => (navigator.canShare = undefined));
  const saving = page.waitForEvent("download");
  await begin.click();
  const download = await saving;
  const file = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(download.suggestedFilename()).toBe(`imobridge-${file.id}.txt`);
  expect(Object.keys(file).sort()).toEqual([
    "clips",
    "consent",
    "created",
    "format",
    "id",
  ]);
  expect(file.consent.version).toBe(1);
  expect(Object.keys(file.clips)).toEqual([first]);
  const clip = file.clips[first];
  // Words the dictionary lacks take turns with the known ones.
  expect(newWords).toContain(first);
  expect(clip.path).toBe("");
  expect(policy.labels).toContain(second);
  expect(Buffer.from(clip.hands, "base64").length).toBe(
    clip.times.length * 172,
  );
  expect(requests.filter((r) => !r.startsWith("GET"))).toEqual([]);
  expect(
    requests.filter((r) => !/ (http:\/\/127\.0\.0\.1:3100|blob:)/.test(r)),
  ).toEqual([]);

  // Deletion needs a second press and removes everything.
  const erase = page.locator(".record-erase");
  await erase.click();
  await erase.click();
  await expect(page.locator(".record-agree input")).not.toBeChecked();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("hiding the page pauses the recording and drops the partial sign", async ({
  page,
}) => {
  await injectTracker(page);
  await page.goto("/record");
  await page.locator(".record-agree input").check();
  await page.locator(".record-actions .primary").click();
  await expect(stage(page, "go")).toBeVisible();
  await page.evaluate(() => (window.fixture.signing = true));
  await expect(stage(page, "signing")).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    window.fixture.signing = false;
  });
  await expect(stage(page, "waiting")).toBeVisible();
  await page.locator(".record-bar button").last().click();
  await expect(stage(page, "go")).toBeVisible();
  await expect(page.locator(".record-bar span")).toHaveText("0 / 122");
});
