import { expect, test } from "@playwright/test";
import { ready } from "./support";

// The "timing" project runs this file alone, after the other browser tests, so the GPU is not shared.
// To run it without them: npx playwright test --project=timing --no-deps

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  const phone = width < 600;
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });

    test("a fly-in reaches its story within seven and a half seconds", async ({
      page,
    }) => {
      await page.goto("./");
      await ready(page);
      for (const id of ["memory", "workshop", "dock"]) {
        await page
          .getByRole("button", { name: "Meet Chris", exact: true })
          .click();
        const start = performance.now();
        await page.locator(`[data-visit="${id}"]`).click();
        // The previous berth's panel stays up under the travel veil, so wait for this landing first.
        await page.waitForFunction(
          (id) => {
            const arrival = window.__AFTER_RAIN__!.stats().arrival;
            return arrival?.place === id && arrival.stage !== "approach";
          },
          id,
          { timeout: 15_000 },
        );
        await expect(page.locator("#leave-place")).toBeVisible();
        // What a visitor waits from the click: the travel veil and a guided approach of about six seconds.
        expect(performance.now() - start, id).toBeLessThan(7500);
      }
    });
  });
}
