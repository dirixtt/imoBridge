import { recognition, openSettings, closeSettings } from "./preferences.mjs";
import { test, expect } from "@playwright/test";
import { palm } from "./palm-fixture.mjs";

test("synthetic canvas camera through real gesture model to one reviewed shortcut", async ({
  page,
}) => {
  test.setTimeout(150000);
  const posts = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  await page.goto("/");
  await recognition(page, { personal: true });
  await page.addScriptTag({ content: palm.toString() });
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      palm(canvas, 0.9);
      const stream = canvas.captureStream(12);
      const ctx = canvas.getContext("2d");
      ctx.resetTransform();
      window.pump = setInterval(() => ctx.fillRect(0, 0, 1, 1), 80);
      return stream;
    };
  });
  await page.locator("nav select").selectOption("ru");
  await page.locator(".pose-settings").click();
  await expect(page.locator(".pose-line")).toHaveCount(7);
  await page.locator("input[name=Open_Palm]").fill("Salom");
  await page.locator(".pose-save .primary").click();
  const editor = page.locator(".entry > textarea");
  await editor.fill("Test");
  await page.locator(".intro button").click();
  const add = page.locator(".pose-actions .primary");
  await expect(page.locator(".pose-info h2")).toHaveText("Открытая ладонь", {
    timeout: 85000,
  });
  await expect(page.locator(".pose-info .model")).toHaveText("Salom");
  await expect(editor).toHaveValue("Test");
  const overlay = page.locator("canvas.overlay");
  const hasDrawing = () =>
    overlay.evaluate((canvas) =>
      canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((channel) => channel !== 0),
    );
  await expect.poll(hasDrawing).toBe(true);
  await openSettings(page);
  const toggle = page.locator(".overlay-control input");
  await toggle.click();
  await expect(overlay).toHaveCount(0);
  await toggle.click();
  await closeSettings(page);
  await expect.poll(hasDrawing).toBe(true);
  await expect(editor).toHaveValue("Test");
  if (process.env.POSE_SCREENSHOT)
    await page.screenshot({
      path: "shared/imoBridge-synthetic-palm.png",
      fullPage: true,
    });
  await editor.fill("a".repeat(500));
  await expect(add).toBeDisabled();
  await editor.fill("Test");
  await add.click();
  await expect(editor).toHaveValue("Test Salom");
  const repeat = page.locator(".pose-actions .test");
  await expect(repeat).toBeVisible();
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(editor).toHaveValue("Test");
  await repeat.click();
  await expect(add).toBeVisible({ timeout: 25000 });
  await page.locator(".pose-actions .secondary").click();
  await expect(editor).toHaveValue("Test");
  await page.locator(".live-controls .secondary").click();
  await expect(page.locator(".pose-actions")).toHaveCount(0);
  await page.evaluate(() => clearInterval(window.pump));
  expect(posts).toEqual([]);
  await page.reload();
  await recognition(page, { personal: true });
  await page.locator(".pose-settings").click();
  await expect(page.locator("input[name=Open_Palm]")).toHaveValue("");
});

test("missing gesture model leaves real landmark fallback and typing available", async ({
  page,
}) => {
  await page.route("**/vision/gesture.task", (route) => route.abort());
  await page.goto("/");
  await recognition(page, { personal: true });
  await page.locator(".intro button").click();
  await expect(page.locator(".pose-info")).toContainText(
    "Faqat qo‘l nuqtalari",
    {
      timeout: 70000,
    },
  );
  await expect(page.locator(".fps")).toHaveText(/[1-9]\d* FPS/, {
    timeout: 20000,
  });
  await expect(page.locator(".pose-actions")).toHaveCount(0);
  await page.locator(".entry > textarea").fill("Salom");
  await page.locator(".live-controls .secondary").click();
  await expect(page.locator(".entry > textarea")).toHaveValue("Salom");
});

test("gesture dictionary fits narrow screens, changes language and cancels edits", async ({
  page,
}) => {
  await page.goto("/");
  await recognition(page, { personal: true });
  for (const [width, locale] of [
    [320, "uz"],
    [390, "ru"],
    [768, "en"],
  ]) {
    await page.setViewportSize({ width, height: 740 });
    await page.locator("nav select").selectOption(locale);
    await page.locator(".pose-settings").click();
    const dialog = page.locator(".pose-dialog");
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
      true,
    );
    const field = dialog.locator("input[name=Victory]");
    await expect(field).toHaveValue("");
    await field.fill("Test");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
});
