// Phones keep the sections in a menu, larger screens show them all.
export async function menu(page) {
  const more = page.locator(".more");
  if (await more.isVisible()) await more.click();
}
export async function openSettings(page) {
  await menu(page);
  await page.locator(".settings-open").click();
}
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
  // Tests read the analysis rate and the scores.
  await page.locator(".diagnostics-control input").setChecked(true);
  await closeSettings(page);
}

// The analysis rate is hidden until a person asks for technical details.
export async function showRates(page) {
  await openSettings(page);
  await page.locator(".diagnostics-control input").setChecked(true);
  await closeSettings(page);
}
