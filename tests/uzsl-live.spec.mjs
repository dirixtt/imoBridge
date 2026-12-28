import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const policy = JSON.parse(
  readFileSync("packages/recognition/uzsl-model.json", "utf8"),
);
test("UzSL list fits small screens and links to each reference", async ({
  page,
}) => {
  await page.goto("/");
  for (const lang of ["uz", "ru", "en"]) {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.locator("nav select").selectOption(lang);
    await page.locator(".uz-list").click();
    const d = page.locator(".uz-dialog");
    await expect(d).toBeVisible();
    await expect(d.locator(".uz-words a")).toHaveCount(20);
    expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.keyboard.press("Escape");
  }
});
test("real UzSL worker and WASM accept the pinned model and handle a synthetic blank", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async (contract) => {
    const w = new Worker("/uzsl-worker.js");
    return new Promise((resolve, reject) => {
      w.onerror = () => reject(Error("worker failed"));
      w.onmessage = ({ data }) => {
        if (data.ready) w.postMessage({ samples: [new Float32Array(24 * 86)] });
        else {
          w.terminate();
          resolve(data);
        }
      };
      w.postMessage({ load: contract });
    });
  }, policy);
  expect(result.outputs[0].logits).toHaveLength(21);
  expect(result.outputs[0].similarity.every(Number.isFinite)).toBe(true);
});
test("a corrupted model fails closed and leaves the editor available", async ({
  page,
}) => {
  await page.route("**/uzsl/*.onnx", (r) => r.fulfill({ body: "invalid" }));
  await page.goto("/");
  await page.locator(".intro button").click();
  await expect(page.locator('[data-phase="failure"]')).toBeVisible({
    timeout: 60000,
  });
  await page.locator(".entry textarea").fill("Sinov");
  await expect(page.locator(".entry textarea")).toHaveValue("Sinov");
  await page.locator(".live-controls .secondary").click();
});
