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
