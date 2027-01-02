import { recognition, menu, openSettings } from "./preferences.mjs";
import { test, expect } from "@playwright/test";
import policy from "../packages/recognition/uzsl-model.json" with { type: "json" };

// Synthetic camera and injected worker replies only. Tests the real segment
// gate, UI and pause boundary, not the model's recognition quality.
async function injectWorkers(page) {
  await page.addInitScript(() => {
    window.fixture = {
      loads: 0,
      closed: 0,
      frames: 0,
      replies: 0,
      captures: 0,
    };
    const state = window.fixture;
    // Use a deterministic synthetic capture clock. A host
    // stall over 1100 ms would otherwise split one fixture into two gestures.
    // Wall-clock capture and stalled inputs are covered in browser.spec.mjs.
    let capture = performance.now();
    performance.now = () => capture;
    const Native = window.Worker;
    window.Worker = class {
      constructor(url, options) {
        if (url === "/vision/worker.js") {
          state.mode = options.name;
          this.reply({ type: "ready", gestures: false });
        } else if (url === "/uzsl-worker.js") {
          this.uzsl = true;
        } else return new Native(url, options);
      }
      reply(data) {
        queueMicrotask(() => this.onmessage?.({ data }));
      }
      postMessage({ frame, epoch, load, samples }) {
        if (load) {
          state.version = load.version;
          this.labels = load.labels;
          state.loads++;
          this.reply({ ready: true });
          return;
        }
        if (frame) {
          state.captures++;
          capture += state.period ?? 125;
          frame.close();
          const hands = [];
          if (state.frames > 0 || state.hold) {
            const x = 0.2 + 0.04 * (state.frames % 9);
            if (state.frames > 0) state.frames--;
            hands.push({
              side: "Right",
              confidence: 1,
              points: Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0 })),
            });
          }
          const anchors = state.anchored
            ? [
                [0.5, 0.2],
                [0.48, 0.25],
                [0.52, 0.25],
                [0.65, 0.4],
                [0.35, 0.4],
              ].map(([x, y]) => ({ x, y, visibility: 1 }))
            : undefined;
          const data = { type: "result", epoch, hands, poses: [], anchors };
          if (state.cold && state.captures === 1) {
            // Hold a first frame until the classifier and newer video are ready.
            state.releaseCold = () => {
              capture += state.cold;
              this.reply({ ...data, computeMs: state.cold });
            };
            return;
          }
          this.reply(data);
          return;
        }
        const outputs = samples.map(() => ({
          logits: this.labels.map((_, i) =>
            i === state.id
              ? (state.logit ?? 14)
              : i === state.rival
                ? state.logit - 1
                : 0,
          ),
          similarity: this.labels.map((_, i) =>
            i === state.id ? (state.sim ?? 1) : 0.2,
          ),
        }));
        const reply = {
          outputs,
        };
        if (samples.length === 1) {
          if (state.defer) state.sendPreview = () => this.reply(reply);
          else this.reply(reply);
          return;
        }
        if (state.replies++ === 0) {
          const button = document.querySelector(".live-controls .primary");
          button.click();
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              button.click();
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  this.reply(reply);
                  state.resumed = true;
                }),
              );
            }),
          );
        } else this.reply(reply);
      }
      terminate() {
        if (this.uzsl) state.closed++;
      }
    };
  });
}
test("dialogs suspend capture, discard partial motion and respect a manual pause", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.goto("/");
  await recognition(page);
  const editor = page.locator(".entry textarea");
  await editor.fill("Test");
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible();
  await page.evaluate(() =>
    Object.assign(window.fixture, { frames: 1000, replies: 1, id: 2 }),
  );
  await expect(page.locator("[data-phase=collecting]")).toBeVisible();
  await page.locator(".uz-list").click();
  await expect(page.locator(".uz-dialog")).toBeVisible();
  await expect(page.locator("[data-phase=off]")).toHaveCount(1);
  // Wait for real preview callbacks rather than assuming a device frame rate.
  const duringPreview = () =>
    page.evaluate(async () => {
      const v = document.querySelector("video");
      const before = window.fixture.captures;
      for (let i = 0; i < 8; i++)
        await new Promise((resolve) => v.requestVideoFrameCallback(resolve));
      return window.fixture.captures - before;
    });
  expect(await duringPreview()).toBe(0);
  await page.evaluate(() => (window.fixture.frames = 0));
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-phase=ready]")).toBeVisible();
  expect(await duringPreview()).toBeGreaterThan(0);
  await expect(editor).toHaveValue("Test");
  const toggle = page.locator(".live-controls .primary");
  await toggle.click();
  await menu(page);
  await page.locator(".open-guide").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-phase=off]")).toHaveCount(1);
  expect(
    await page.evaluate(
      () =>
        document.querySelector("video").srcObject.getVideoTracks()[0].enabled,
    ),
  ).toBe(false);
  await toggle.click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible();
  const state = await page.evaluate(() => window.fixture);
  expect(state.loads).toBe(1);
  expect(state.replies).toBe(1);
  await page.locator(".live-controls .secondary").click();
});

test("synthetic signs keep user edits and discard results across a pause", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.goto("/");
  await recognition(page);
  const draft = page.locator(".entry textarea");
  await draft.fill("Test");
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 30000,
  });
  const sign = (id) =>
    page.evaluate((id) => {
      window.fixture.id = id;
      window.fixture.frames = 32;
    }, id);
  await sign(1);
  await page.waitForFunction(() => window.fixture.resumed, undefined, {
    timeout: 30000,
  });
  await expect(page.locator("[data-phase=ready]")).toBeVisible();
  await expect(draft).toHaveValue("Test");
  expect(await page.evaluate(() => window.fixture)).toMatchObject({
    loads: 1,
    closed: 0,
    mode: "uzsl",
  });
  await sign(2);
  await expect(draft).toHaveValue("Test Rahmat", { timeout: 25000 });
  await draft.fill("Rahmat!");
  await sign(3);
  await expect(draft).toHaveValue("Rahmat! Yordam", { timeout: 25000 });
  await draft.fill("");
  await page.locator(".live-controls .secondary").click();
  await expect.poll(() => page.evaluate(() => window.fixture.closed)).toBe(1);
});

test("sparse dictionary matches enter at once, can be taken back and a manual end waits for neutral", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.setViewportSize({ width: 350, height: 780 });
  await page.goto("/");
  await recognition(page);
  await page.locator("nav select").selectOption("ru");
  const draft = page.locator(".entry textarea");
  await draft.fill("Test");
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 30000,
  });
  const sparse = () =>
    page.evaluate(() => {
      Object.assign(window.fixture, {
        replies: 1,
        period: 333,
        id: 2,
        frames: 7,
      });
    });
  await sparse();
  const caption = page.locator(".caption strong");
  await expect(draft).toHaveValue("Test Rahmat");
  await expect(caption).toHaveText("Rahmat");
  // An uncertain word is marked as such, and one tap restores the draft.
  await expect(page.locator("[data-phase=suggestion]")).toBeVisible();
  await page.locator(".uz-remove").click();
  await expect(caption).toHaveCount(0);
  await expect(draft).toHaveValue("Test");
  await draft.fill("Test!");
  await sparse();
  await expect(draft).toHaveValue("Test! Rahmat");
  // Typing after the word must not be undone by the button.
  await draft.fill("Test! Rahmat.");
  await expect(page.locator(".uz-remove")).toHaveCount(0);
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      period: 125,
      id: 3,
      frames: 15,
      hold: true,
    }),
  );
  await page.waitForFunction(() => window.fixture.frames === 0);
  await page.getByRole("button", { name: "Завершить жест" }).click();
  await expect(draft).toHaveValue("Test! Rahmat. Yordam");
  await page.evaluate(() =>
    Object.assign(window.fixture, { hold: false, frames: 15 }),
  );
  await page.waitForFunction(() => window.fixture.frames === 0);
  await expect(page.locator("[data-phase=added]")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await page.locator(".live-controls .secondary").click();
});

test("live percentages use model scores and rejected titles stay manual", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.setViewportSize({ width: 350, height: 810 });
  await page.goto("/");
  await recognition(page);
  await page.locator("nav select").selectOption("ru");
  const draft = page.locator(".entry textarea");
  const panel = page.locator(".uz-scores");
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 45000,
  });
  await expect(panel.locator("li")).toHaveCount(0);
  await page.evaluate(
    (others) =>
      Object.assign(window.fixture, {
        frames: 12,
        hold: true,
        replies: 1,
        id: 2,
        logit: Math.log(others),
        sim: 0.2,
      }),
    policy.labels.length - 1,
  );
  await expect(panel.locator("li")).toHaveCount(3);
  await expect(panel.locator("li").first()).toHaveText("Rahmat50%");
  await expect(panel.locator("strong")).toHaveText("Пока вы показываете жест");
  await expect(draft).toHaveValue("");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await page.evaluate(() => (window.fixture.hold = false));
  await expect(panel.locator("strong")).toHaveText("Итоговые оценки");
  await expect(draft).toHaveValue("");
  await page.locator(".uz-manual button").first().click();
  await expect(draft).toHaveValue("Rahmat");
  await page.evaluate(() =>
    Object.assign(window.fixture, { frames: 14, id: 0, logit: 10 }),
  );
  await expect(panel.locator("li").first()).toContainText("Другой жест");
  await expect(panel.locator("strong")).toHaveText("Итоговые оценки");
  await expect(page.locator(".uz-manual")).toHaveCount(0);
  await expect(draft).toHaveValue("Rahmat");
  await page.locator(".live-controls .primary").click();
  await expect(panel).toHaveCount(0);
  await page.locator(".live-controls .primary").click();
  await expect(panel.locator("li")).toHaveCount(0);
  await page.locator(".live-controls .secondary").click();
});

test("a slow preview cannot overwrite the final decision or swallow its frames", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.goto("/");
  await recognition(page);
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 45000,
  });
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      replies: 1,
      id: 2,
      frames: 14,
      defer: true,
    }),
  );
  await expect(page.locator("[data-phase=checking]")).toBeVisible();
  await page.evaluate(() => {
    window.fixture.id = 3;
    window.fixture.sendPreview();
  });
  await expect(page.locator(".entry textarea")).toHaveValue("Yordam");
  await expect(page.locator(".uz-scores li").first()).toContainText("Yordam");
  await page.locator(".live-controls .secondary").click();
});

test("synthetic context requires framing and marks the inserted word for a check", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  await recognition(page, { context: true });
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=framing]")).toBeVisible({
    timeout: 30000,
  });
  expect(
    await page.evaluate(() => [window.fixture.mode, window.fixture.version]),
  ).toEqual(["context", "uzsl-v7-fewshot-context"]);
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      replies: 1,
      anchored: true,
      frames: 20,
      id: 2,
    }),
  );
  await expect(page.locator("[data-phase=suggestion]")).toBeVisible({
    timeout: 30000,
  });
  await expect(draft).toHaveValue("Rahmat");
  await expect(page.locator(".caption strong")).toHaveText("Rahmat");
  await page.evaluate(() => Object.assign(window.fixture, { hold: true }));
  await expect(page.locator("[data-phase=collecting]")).toBeVisible();
  await page.evaluate(() => (window.fixture.anchored = false));
  await expect(page.locator("[data-phase=framing]")).toBeVisible();
  await expect(page.locator(".uz-scores li")).toHaveCount(0);
  await recognition(page);
  await expect
    .poll(() => page.evaluate(() => window.fixture.version))
    .toBe("uzsl-v7-fewshot");
  await expect(draft).toHaveValue("Rahmat");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.locator(".live-controls .secondary").click();
});

test("rolling signs enter the draft in order and the last one can be removed", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  await draft.fill("Test");
  await recognition(page, { rolling: true });
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 30000,
  });
  await page.evaluate(() =>
    Object.assign(window.fixture, { replies: 1, frames: 500, id: 2 }),
  );
  await expect(draft).toHaveValue("Test Rahmat", { timeout: 25000 });
  await page.locator(".fps").click();
  await expect(page.locator(".camera-rates")).toContainText(
    /UzSL hisoblash vaqti [0-9.]+ ms/,
  );
  await page.locator(".fps").click();
  await page.evaluate(() => {
    window.fixture.id = 3;
  });
  await expect(draft).toHaveValue("Test Rahmat Yordam", { timeout: 25000 });
  await page.evaluate(() => {
    window.fixture.id = 8;
  });
  await expect(draft).toHaveValue("Test Rahmat Yordam Kutmoq", {
    timeout: 25000,
  });
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  // Lowered hands separate a deliberate repeat.
  await page.evaluate(() => (window.fixture.frames = 0));
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window.fixture.frames = 200));
  await expect(draft).toHaveValue("Test Rahmat Yordam Kutmoq Kutmoq", {
    timeout: 25000,
  });
  await page.locator(".uz-remove").click();
  await expect(draft).toHaveValue("Test Rahmat Yordam Kutmoq");
  await page.locator(".live-controls .primary").click();
  await expect(draft).toHaveValue("Test Rahmat Yordam Kutmoq");
});

test("rolling mode inserts a word once through synthetic framing loss", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.goto("/");
  await recognition(page, { context: true, rolling: true });
  await page.locator(".intro button").click();
  const draft = page.locator(".entry textarea");
  await expect(page.locator("[data-phase=framing]")).toBeVisible({
    timeout: 30000,
  });
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      replies: 1,
      anchored: true,
      frames: 500,
      id: 2,
    }),
  );
  await expect(draft).toHaveValue("Rahmat", { timeout: 25000 });
  await page.evaluate(() => {
    window.fixture.anchored = false;
  });
  await expect(page.locator("[data-phase=framing]")).toBeVisible();
  await page.evaluate(() => {
    window.fixture.frames = 300;
    window.fixture.anchored = true;
  });
  await page.waitForFunction(() => window.fixture.frames < 274, undefined, {
    timeout: 30000,
  });
  await expect(draft).toHaveValue("Rahmat");
  await page.evaluate(() => {
    window.fixture.id = 3;
  });
  await expect(draft).toHaveValue("Rahmat Yordam", { timeout: 25000 });
  await page.locator(".live-controls .secondary").click();
});

test("a delayed first hand cannot lock the next synthetic sign on startup", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.goto("/");
  await recognition(page);
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      cold: 3500,
      replies: 1,
      frames: 25,
      id: 2,
    }),
  );
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 30000,
  });
  await page.waitForFunction(() => window.fixture.releaseCold !== undefined);
  await page.evaluate(async () => {
    const preview = document.querySelector("video");
    await new Promise((resolve) =>
      preview.requestVideoFrameCallback(() =>
        preview.requestVideoFrameCallback(resolve),
      ),
    );
    window.fixture.releaseCold();
  });
  await expect(page.locator(".entry textarea")).toHaveValue("Rahmat", {
    timeout: 25000,
  });
  await page.locator(".live-controls .secondary").click();
});

test("another likely word replaces the inserted one in place", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await recognition(page);
  const draft = page.locator(".entry textarea");
  await draft.fill("Test");
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 30000,
  });
  // A close rival keeps a visible share of the score.
  await page.evaluate(() =>
    Object.assign(window.fixture, {
      replies: 1,
      id: 2,
      frames: 14,
      logit: 6,
      rival: 3,
    }),
  );
  await expect(draft).toHaveValue("Test Rahmat");
  const options = page.locator(".uz-manual button");
  const other = await options.first().textContent();
  await options.first().click();
  await expect(draft).toHaveValue("Test " + other);
  await expect(page.locator(".caption strong")).toHaveText(other);
  await expect(options.first()).toHaveText("Rahmat");
  await page.locator(".uz-remove").click();
  await expect(draft).toHaveValue("Test");
  await page.locator(".live-controls .secondary").click();
});

// The reply is synthetic. Checks consent, timing and what leaves the browser.
async function sentenceService(page, sentences) {
  const sent = [];
  await page.route("**/api/sentence", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { ready: true } });
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { sentences } });
  });
  return sent;
}
test("words become a sentence only after consent and a choice", async ({
  page,
}) => {
  const sent = await sentenceService(page, [
    "Otam kasal bo‘ldi.",
    "Otam kasalmi?",
  ]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  const make = page.locator(".sentence .test");
  await draft.fill("Ota");
  await expect(page.locator(".sentence")).toHaveCount(0);
  await draft.fill("Ota Kasal bo‘lmoq");
  await make.click();
  const consent = page.locator("dialog[open]");
  await expect(consent).toContainText("Anthropic");
  await consent.locator(".secondary").click();
  expect(sent).toEqual([]);
  await make.click();
  await consent.locator(".primary").click();
  const options = page.locator(".sentence-option");
  await expect(options).toHaveCount(2);
  await expect(draft).toHaveValue("Ota Kasal bo‘lmoq");
  expect(sent).toEqual([{ text: "Ota Kasal bo‘lmoq" }]);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await options.first().click();
  await expect(draft).toHaveValue("Otam kasal bo‘ldi.");
  await expect(options).toHaveCount(0);

  // A chosen sentence is kept. Only the words after it are sent.
  await draft.fill("Otam kasal bo‘ldi. Yordam Kutmoq");
  await page.waitForTimeout(3000);
  expect(sent).toHaveLength(1);
  await make.click();
  await expect(options).toHaveCount(2);
  expect(sent[1]).toEqual({ text: "Yordam Kutmoq" });
  await options.last().click();
  await expect(draft).toHaveValue("Otam kasal bo‘ldi. Otam kasalmi?");
  // One tap brings the words back, with the same choice and no new request.
  await make.click();
  await expect(draft).toHaveValue("Otam kasal bo‘ldi. Yordam Kutmoq");
  await expect(options).toHaveCount(2);
  expect(sent).toHaveLength(2);
  // The permission is remembered, the message is not.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(
    '{"imobridge.sentences":"1"}',
  );
});
test("signed words are offered as a sentence after a pause", async ({
  page,
}) => {
  const sent = await sentenceService(page, ["Yordam kutyapman."]);
  await injectWorkers(page);
  await page.addInitScript(() =>
    localStorage.setItem("imobridge.sentences", "1"),
  );
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  await recognition(page, { rolling: true });
  await page.locator(".intro button").click();
  await expect(page.locator("[data-phase=ready]")).toBeVisible({
    timeout: 30000,
  });
  await page.evaluate(() =>
    Object.assign(window.fixture, { replies: 1, frames: 500, id: 3 }),
  );
  await expect(draft).toHaveValue("Yordam", { timeout: 25000 });
  await page.evaluate(() => (window.fixture.id = 8));
  await expect(draft).toHaveValue("Yordam Kutmoq", { timeout: 25000 });
  await page.evaluate(() => (window.fixture.frames = 0));
  const option = page.locator(".sentence-option");
  await expect(option).toHaveText("Yordam kutyapman.");
  expect(sent).toEqual([{ text: "Yordam Kutmoq" }]);
  await expect(draft).toHaveValue("Yordam Kutmoq");
  await option.click();
  await expect(draft).toHaveValue("Yordam kutyapman.");
  // The switch turns automatic requests off again.
  await openSettings(page);
  await page.locator(".sentence-settings input").uncheck();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
test("a failed or missing sentence service leaves the words alone", async ({
  page,
}) => {
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  await draft.fill("Yordam Kutmoq");
  await expect(page.locator(".sentence")).toHaveCount(0);
  await page.route("**/api/sentence", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { ready: true } })
      : route.fulfill({ status: 502 }),
  );
  await page.addInitScript(() =>
    localStorage.setItem("imobridge.sentences", "1"),
  );
  await page.reload();
  await draft.fill("Yordam Kutmoq");
  await page.locator(".sentence .test").click();
  await expect(page.locator(".sentence p")).toBeVisible();
  await expect(draft).toHaveValue("Yordam Kutmoq");
  await expect(page.locator(".sentence .test")).toBeEnabled();
});
