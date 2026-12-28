import { test, expect } from "@playwright/test";

// Synthetic camera and injected worker replies only. Tests the real segment
// gate, UI and pause boundary, not the model's recognition quality.
async function injectWorkers(page) {
  await page.addInitScript(() => {
    window.fixture = { loads: 0, closed: 0, frames: 0, replies: 0 };
    const state = window.fixture;
    // Use a deterministic synthetic capture clock. A host
    // stall over 550 ms would otherwise split one fixture into two gestures.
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
          this.labels = load.labels;
          state.loads++;
          this.reply({ ready: true });
          return;
        }
        if (frame) {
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
          this.reply({ type: "result", epoch, hands, poses: [] });
          return;
        }
        const outputs = samples.map(() => ({
          logits: this.labels.map((_, i) => (i === state.id ? 14 : 0)),
          similarity: this.labels.map(() => 1),
        }));
        if (state.replies++ === 0) {
          const button = document.querySelector(".live-controls .primary");
          button.click();
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              button.click();
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  this.reply({ outputs });
                  state.resumed = true;
                }),
              );
            }),
          );
        } else this.reply({ outputs });
      }
      terminate() {
        if (this.uzsl) state.closed++;
      }
    };
  });
}
test("synthetic signs preserve source words and discard results across a pause", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.goto("/");
  const draft = page.locator(".entry textarea");
  const source = page.locator(".uz-source li");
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
  await expect(source).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture)).toMatchObject({
    loads: 1,
    closed: 0,
    mode: "uzsl",
  });
  await sign(2);
  await expect(draft).toHaveValue("Test Rahmat", { timeout: 25000 });
  await draft.fill("Rahmat!");
  await sign(3);
  await expect(source).toHaveText(["Rahmat", "Yordam"], { timeout: 25000 });
  await expect(draft).toHaveValue("Rahmat! Yordam");
  await draft.fill("");
  await expect(source).toHaveCount(0);
  await page.locator(".live-controls .secondary").click();
  await expect.poll(() => page.evaluate(() => window.fixture.closed)).toBe(1);
});

test("sparse dictionary matches require review and a manual end waits for neutral", async ({
  page,
}) => {
  await injectWorkers(page);
  await page.setViewportSize({ width: 350, height: 780 });
  await page.goto("/");
  await page.locator("nav select").selectOption("ru");
  const draft = page.locator(".entry textarea");
  const source = page.locator(".uz-source li");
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
  const candidate = page.locator(".uz-review strong");
  await expect(candidate).toHaveText("Rahmat");
  await expect(draft).toHaveValue("Test");
  await expect(source).toHaveCount(0);
  await page.locator(".uz-review .test").click();
  await expect(candidate).toHaveCount(0);
  await expect(draft).toHaveValue("Test");
  await sparse();
  await expect(candidate).toHaveText("Rahmat");
  await draft.fill("Test!");
  await page.locator(".uz-review .primary").click();
  await expect(draft).toHaveValue("Test! Rahmat");
  await expect(source).toHaveText(["Rahmat"]);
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
  await expect(draft).toHaveValue("Test! Rahmat Yordam");
  await expect(source).toHaveText(["Rahmat", "Yordam"]);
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
