export const openSettings = (page) => page.locator(".settings-open").click();
export const closeSettings = (page) => page.locator(".settings-close").click();

// Make the mode under test explicit, even when the live defaults change.
export async function recognition(
  page,
  { context = false, rolling = false, personal = false } = {},
) {
  await openSettings(page);
  await page
    .locator(".uz-mode")
    .nth(personal ? 1 : 0)
    .click();
  if (!personal) {
    await page.locator(".context-controls input").setChecked(context);
    await page.locator(".stream-control input").setChecked(rolling);
  }
  await closeSettings(page);
}
