import { expect, test } from "@playwright/test";
import {
  collectErrors,
  expectAircraftInFrame,
  ready,
  stats,
  visit,
} from "./support";

for (const [width, height] of [
  [1440, 900],
  [320, 568],
]) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 600 });

    test("each aircraft can be chosen, and the choice survives a visit and a reload", async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./");
      await ready(page);
      const hangar = page.getByRole("button", { name: "Hangar", exact: true });
      await expect(hangar).toBeEnabled();
      expect((await stats(page)).aircraftId).toBe("survey");
      for (const id of ["survey", "kestrel", "alder", "marlin"]) {
        await hangar.click();
        const dialog = page.getByRole("dialog", { name: "The hangar" });
        const options = dialog.locator("[data-aircraft]");
        await expect(options).toHaveCount(4);
        if (id === "survey")
          // Each preview decodes at the width scripts/render-hangar-previews.ts writes.
          for (const option of await options.all())
            await expect(option.locator("img")).toHaveJSProperty(
              "naturalWidth",
              840,
            );
        const before = await stats(page);
        await dialog.locator(`[data-aircraft="${id}"]`).click();
        const after = await stats(page);
        expect(after.aircraftId).toBe(id);
        expect(after.onWater, "choosing does not move the flight").toBe(
          before.onWater,
        );
        expect(after.arrival?.place).toBe(before.arrival?.place);
        // The guided path is the same for every aircraft, so only one flies it. The Kestrel has code of
        // its own on the water, and the Alder and the Marlin are then chosen at the berth.
        if (id !== "kestrel") continue;
        await visit(page, "workshop");
        await page.waitForFunction(
          () => window.__AFTER_RAIN__!.stats().arrival?.place === "workshop",
        );
        await expect(page.locator("#place-panel")).toBeVisible({
          timeout: 16_000,
        });
        const landed = await stats(page);
        expect(landed.aircraftId).toBe(id);
        expect(landed.arrival?.place).toBe("workshop");
        expect(landed.onWater).toBe(true);
        expect(landed.position[1]).toBeLessThan(8);
      }

      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.reload();
      await expect(hangar).toBeEnabled();
      expect((await stats(page)).aircraftId).toBe("marlin");
      await hangar.click();
      await expect(
        page.locator('[aria-pressed="true"][data-aircraft]'),
      ).toContainText("Marlin Twin");
      await page.getByRole("button", { name: /Alder Courier/ }).click();
      expect(
        (await stats(page)).paused,
        "closing the hangar keeps a reduced-motion flight paused",
      ).toBe(true);
      await page.goto("./?fallback");
      await expect(hangar).toBeDisabled();
      expect(errors).toEqual([]);
    });
  });
}

test("a tap plants flowers, and changing planes restores the water release", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("./?seed=42");
  await ready(page);
  await page.locator("#open-hangar").click();
  await page.locator('[data-aircraft="kestrel"]').click();
  await expect(page.locator("#water")).toHaveAccessibleName("Drop flowers");
  await page.keyboard.press("Space");
  await page.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().bloomCount > 0,
  );
  const planted = await stats(page);
  expect(planted.delivered).toBe(0);
  expectAircraftInFrame(planted);
  await page.locator("#water").click();
  await page.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().bloomCount > 60,
  );
  await page.locator("#open-hangar").click();
  await page.locator('[data-aircraft="alder"]').click();
  await expect(page.locator("#water")).toHaveAccessibleName("Release water");
  expect((await stats(page)).delivered).toBe(0);
  await page.locator("#water").click();
  await page.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().delivered > 0,
  );
  await page.locator("#view").click();
  await page.locator("#reset-world").click();
  await expect(page.locator("#water")).toHaveAttribute("aria-pressed", "false");
  expect((await stats(page)).bloomCount).toBe(0);
  expect(errors).toEqual([]);
});
