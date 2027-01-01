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
    await expect(d.locator(".uz-words a")).toHaveCount(
      policy.labels.length - 1,
    );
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
        if (data.ready) {
          const blank = new Float32Array(24 * 86);
          w.postMessage({ samples: [blank] }, [blank.buffer]);
        } else {
          w.terminate();
          resolve(data);
        }
      };
      w.postMessage({ load: contract });
    });
  }, policy);
  expect(result.outputs[0].logits).toHaveLength(policy.labels.length);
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

test("real UzSL worker preserves window order in synthetic batches and rejects malformed input", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  const context = JSON.parse(
    readFileSync("packages/recognition/uzsl-context.json", "utf8"),
  );
  for (const contract of [policy, context]) {
    const checks = await page.evaluate(async (load) => {
      const w = new Worker("/uzsl-worker.js");
      const call = (data) =>
        new Promise((resolve, reject) => {
          w.onmessage = (event) => resolve(event.data);
          w.onerror = () => reject(Error("worker failed"));
          w.postMessage(data);
        });
      try {
        if (!(await call({ load })).ready) throw Error("model load");
        const samples = Array.from({ length: load.maxBatch }, (_, i) =>
          Float32Array.from({ length: 24 * 86 }, (_, j) =>
            j % 43 === 42 ? 1 : 0.4 + 0.2 * Math.sin(((i + 2) * j) / 2000),
          ),
        );
        const singles = [];
        for (const sample of samples)
          singles.push((await call({ samples: [sample] })).outputs[0]);
        let error = 0;
        for (const n of [2, 3, 8, load.maxBatch]) {
          const { outputs } = await call({ samples: samples.slice(0, n) });
          if (outputs.length !== n) throw Error("output count");
          for (const [i, values] of outputs.entries()) {
            for (const key of ["logits", "similarity"]) {
              if (values[key].length !== load.labels.length)
                throw Error("class count");
              values[key].forEach((v, j) => {
                error = Math.max(error, Math.abs(v - singles[i][key][j]));
              });
            }
          }
        }
        const rejected = [];
        for (const invalid of [
          [],
          [...samples, samples[0]],
          [samples[0], new Float32Array(86)],
        ]) {
          rejected.push((await call({ samples: invalid })).failed);
        }
        return {
          error,
          rejected,
          distinct: singles[0].logits.some(
            (v, j) => v !== singles[1].logits[j],
          ),
        };
      } finally {
        w.terminate();
      }
    }, contract);
    expect(checks.distinct).toBe(true);
    expect(checks.error).toBeLessThan(1e-5);
    expect(checks.rejected).toEqual([true, true, true]);
  }
});
