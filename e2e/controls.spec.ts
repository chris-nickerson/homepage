import { expect, test } from "@playwright/test";
import { misnamed, ready } from "./support";

test("each control says what it shows, and never contradicts its state", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  expect(await misnamed(page)).toEqual([]);
  for (const [id, off, on] of [
    ["storm", "Call the rain", "Clear the sky"],
    ["pause", "Pause simulation", "Resume simulation"],
    ["view", "Watershed", "Back to flight"],
  ]) {
    const button = page.locator(`#${id}`);
    await expect(button).toHaveAccessibleName(off);
    await button.click();
    await expect(button).toHaveAccessibleName(on);
    await expect(button).toHaveClass("on");
    await expect(button).not.toHaveAttribute("aria-pressed");
    expect(await misnamed(page)).toEqual([]);
    await button.click();
    await expect(button).toHaveAccessibleName(off);
    await expect(button).not.toHaveClass("on");
  }
  for (const [id, off, on] of [
    ["sound", "Sound off", "Sound on"],
    ["night-flight", "Night flight", "Night flight"],
    ["fullscreen", "Full screen", "Full screen"],
  ]) {
    const button = page.locator(`#${id}`);
    await expect(button).toHaveAccessibleName(off);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveAccessibleName(on);
    expect(await misnamed(page)).toEqual([]);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
});

test("holding Spray does not select its label", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./?seed=42");
  await ready(page);
  await page.locator("#fly").click();
  const spray = page.locator("#touch-water");
  await expect(spray).toBeVisible();
  // Safari would otherwise open a text menu over the controls after a long press.
  expect(
    await spray.evaluate((el) => getComputedStyle(el).webkitUserSelect),
  ).toBe("none");
});

test("the map's growth button offers only what a click will do", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.locator("#view").click();
  const grow = page.locator("#grow");
  await expect(grow).toHaveAccessibleName("Watch it grow 12× time");
  await grow.click();
  await expect(grow).toHaveAccessibleName("Normal speed");
  await expect(grow).toHaveClass(/\bon\b/);
  await expect(grow).not.toHaveAttribute("aria-pressed");
});

test("the growth button resumes a paused flight only to watch it grow", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.locator("#view").click();
  const grow = page.locator("#grow");
  const pause = page.locator("#pause");
  await pause.click();
  await expect(pause).toHaveAccessibleName("Resume simulation");
  await grow.click();
  await expect(grow).toHaveAccessibleName("Normal speed");
  await expect(pause).toHaveAccessibleName("Pause simulation");
  await pause.click();
  await grow.click();
  await expect(grow).toHaveAccessibleName("Watch it grow 12× time");
  await expect(pause).toHaveAccessibleName("Resume simulation");
});

test("the flight view shows a focus ring only when a key brought focus there", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  const scene = page.locator("#scene");
  const ring = page.locator(".scrim");
  await page.locator("#fly").click();
  await expect(scene).toBeFocused();
  await page.keyboard.press("w");
  await expect(ring, "steering after a click").toHaveCSS(
    "outline-style",
    "none",
  );
  await page.locator("#autopilot").click();
  await page.locator("#fly").focus();
  await page.keyboard.press("Enter");
  await expect(scene).toBeFocused();
  await expect(ring).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  await expect(scene).not.toBeFocused();
  await expect(ring).toHaveCSS("outline-style", "none");
});
