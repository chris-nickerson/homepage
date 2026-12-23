import { expect, test } from "@playwright/test";
import {
  collectErrors,
  expectAircraftInFrame,
  misnamed,
  ready,
  stats,
} from "./support";

test("a go-around restores free flight and the flyby camera", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.getByRole("button", { name: "How this world works" }).click();
  await page.getByRole("button", { name: "Practice a water landing" }).click();
  const pass = page.locator("#flyby");
  await expect(page.locator("#landing-panel")).toBeVisible();
  await expect(pass).toBeHidden();
  await page.locator("#throttle").press("End");
  await expect(page.locator("#landing-panel")).toBeHidden();
  await expect(pass).toBeVisible();
  expect(await stats(page)).toMatchObject({
    assisted: false,
    onWater: false,
    manualApproach: null,
  });
});

for (const [width, height] of [
  [1440, 900],
  [320, 568],
  [844, 390],
]) {
  const touch = width < 1000;
  test.describe(`flyby at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
    test("the camera tracks a pass, then returns to the pilot", async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./?seed=42");
      await ready(page);
      const pass = page.locator("#flyby");
      await expect(pass).toBeHidden();
      await page.locator("#fly").click();
      if (touch) {
        await expect(page.locator("#joystick")).toBeVisible();
        await pass.tap();
      } else {
        await page.keyboard.press("v");
      }
      await expect(pass).toHaveAccessibleName("Chase camera");
      await expect(pass).toHaveClass(/\bon\b/);
      expect(await misnamed(page)).toEqual([]);
      const begin = await stats(page);
      expect(begin.flyby).toBe(true);
      const midway = await page.waitForFunction((t) => {
        const now = window.__AFTER_RAIN__!.stats();
        return now.elapsed > t + 1.85 && now;
      }, begin.elapsed);
      const side = (await midway.jsonValue()) as typeof begin;
      expect(side.flyby).toBe(true);
      expect(side.camera.view).not.toEqual(begin.camera.view);
      expectAircraftInFrame(side);
      await expect(pass).toHaveAccessibleName("Flyby camera");
      await expect(pass).not.toHaveClass(/\bon\b/);
      expect(await misnamed(page)).toEqual([]);
      const after = await stats(page);
      expect(after.assisted).toBe(false);
      expectAircraftInFrame(after);
      await pass.click();
      await expect(pass).toHaveAccessibleName("Chase camera");
      await page.keyboard.press("r");
      expect((await stats(page)).flyby).toBe(false);
      expect(errors).toEqual([]);
    });
  });
}
