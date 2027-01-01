import { menu } from "./preferences.mjs";
import { test, expect } from "@playwright/test";
// Artificial dictionary records. Fail the clip request explicitly, with no third-party calls.
const group = { slug: "7-test", uz: "Sinov", ru: "Проверка", en: "Test" };
const term = { slug: "229-example", uz: "Misol", ru: "Пример", en: "Example" };
const data = {
  source: "https://imo-ishora.uz/dictionary",
  date: "2026-01-01",
  groups: [{ ...group, items: [term] }],
};
test("local dictionary keeps search private, requests only one clip and inserts only after confirmation", async ({
  page,
}) => {
  const requests = [];
  await page.route("**/sharoit.json", (route) => route.fulfill({ json: data }));
  await page.route("**/api/dictionary", (route) => {
    requests.push(route.request().headers()["x-imobridge-sign"]);
    return route.fulfill({ status: 502 });
  });
  await page.goto("/");
  const editor = page.locator(".entry > textarea");
  await editor.fill("Test");
  for (const [code, width] of [
    ["uz", 320],
    ["en", 768],
    ["ru", 1280],
  ]) {
    await page.setViewportSize({ width, height: 760 });
    await page.locator("nav select").selectOption(code);
    await menu(page);
    await page.locator(".dict-open").click();
    const dialog = page.locator(".dictionary");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".dict-result")).toHaveCount(1);
    expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
      true,
    );
    await dialog.locator("input").fill("приМЕР");
    await dialog.locator(".dict-result").click();
    await expect(dialog.locator("h3")).toHaveText("Misol");
    expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
      true,
    );
    expect(requests).toEqual([]);
    await expect(editor).toHaveValue("Test");
    if (code !== "ru") {
      await page.keyboard.press("Escape");
      await expect(dialog.locator("input")).toHaveValue("приМЕР");
      await dialog.locator(".icon").click();
      await expect(dialog).toHaveCount(0);
    }
  }
  await page.locator(".dict-stage button").click();
  await expect(page.locator(".dict-stage [role=alert]")).toBeVisible();
  expect(requests).toEqual(["7-test/229-example"]);
  await page.locator(".dict-foot button").click();
  await expect(editor).toHaveValue("Test Misol");
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(editor).toHaveValue("Test");
});
test("missing catalog leaves typing available and shows the source", async ({
  page,
}) => {
  await page.route("**/sharoit.json", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto("/");
  await menu(page);
  await page.locator(".dict-open").click();
  await expect(page.locator(".dictionary [role=alert]")).toContainText(
    "npm run dictionary",
  );
  await page.keyboard.press("Escape");
  await page.locator(".entry > textarea").fill("Test");
});
test("unknown signs and untrusted origins are rejected before downloading", async ({
  request,
  baseURL,
}) => {
  const path = "/api/dictionary";
  for (const [key, site, status] of [
    ["1-test/2-test", "https://example.org", 403],
    ["../unsafe", baseURL, 400],
    ["9999-none/9999-none", baseURL, 404],
  ]) {
    const res = await request.post(path, {
      headers: { origin: site, "x-imobridge-sign": key },
    });
    expect(res.status()).toBe(status);
  }
});
