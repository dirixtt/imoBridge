import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
// Synthetic Chromium device only. The remote outcome is manually entered test data.
test("a local tone never marks any destination verified automatically", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("footer button").click();
  const call = page.locator(".call-check");
  await expect(call).toBeVisible();
  const play = call.locator(".primary");
  await expect(play).toBeDisabled();
  const output = call.locator(".device select");
  await output.selectOption({ index: 1 });
  await expect(play).toBeDisabled();
  await call.getByRole("checkbox").check();
  await play.click();
  const result = call.locator(".call-select select").last();
  await expect(call.locator(".call-select select")).toHaveCount(2);
  await expect(result).toHaveValue("unverified");
  await result.selectOption("repeatEcho");
  const downloading = page.waitForEvent("download");
  await call.locator("button.test").click();
  const file = await downloading;
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain("Telegram Desktop");
  expect(text).toContain("Repeated or echo");
  expect(text).not.toContain("Fake Audio");
  for (const dest of ["meetMic", "zoomMic"]) {
    await call.locator(".call-select select").first().selectOption(dest);
    await expect(call.locator(".call-select select")).toHaveCount(1);
    await expect(play).toBeDisabled();
  }
  await page.keyboard.press("Escape");
  await expect(call).toBeHidden();
});
