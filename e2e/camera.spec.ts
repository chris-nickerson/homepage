import { expect, test } from "@playwright/test";
import {
  collectErrors,
  expectAircraftInFrame,
  flyFor,
  ready,
  stats,
  touchscreen,
} from "./support";

for (const [width, height] of [
  [390, 844],
  [320, 568],
  [844, 390],
]) {
  test.describe(`touch at ${width}×${height}`, () => {
    test.use({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });

    test("orbiting keeps the aircraft in frame and the view resets", async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./?seed=42");
      await ready(page);
      const touch = await touchscreen(page);
      async function swipe(dx: number, dy: number) {
        const x = width * 0.4,
          y = height * 0.5;
        await touch("touchStart", [{ x, y, id: 1 }]);
        for (let i = 1; i <= 10; i++) {
          await touch("touchMove", [
            { x: x + (dx * i) / 10, y: y + (dy * i) / 10, id: 1 },
          ]);
          expectAircraftInFrame(await stats(page));
        }
        await touch("touchEnd");
      }
      for (let i = 0; i < 8; i++)
        await swipe(width * 0.4, i < 3 ? height * 0.2 : -height * 0.1);
      expect(Math.abs((await stats(page)).look.yaw)).toBeGreaterThan(1);
      await page.locator("#reset-view").click();
      expect(
        Math.cos((await stats(page)).look.yaw),
        "the view faces forward again",
      ).toBeGreaterThan(0.9999);
      expect(errors).toEqual([]);
    });

    if (width < height)
      test("a second finger orbits while the stick lands the aircraft", async ({
        page,
      }) => {
        const errors = collectErrors(page);
        await page.goto("./?seed=42");
        await ready(page);
        await page.evaluate(() =>
          window.__AFTER_RAIN__!.practiceLanding("workshop"),
        );
        await flyFor(page, 0.5);
        const touch = await touchscreen(page);
        const r = (await page.locator("#joystick").boundingBox())!;
        const stick = {
            x: r.x + r.width / 2,
            y: r.y + r.height / 2 - 30,
            id: 1,
          },
          look = { x: width * 0.5, y: height * 0.56, id: 2 };
        await touch("touchStart", [stick]);
        await touch("touchStart", [stick, look]);
        for (let i = 1; i <= 12; i++)
          await touch("touchMove", [
            stick,
            { ...look, x: look.x + (width * 0.25 * i) / 12 },
          ]);
        const twoFingers = await stats(page);
        expect(twoFingers.look.dragging, "the second finger orbits").toBe(true);
        expect(Math.abs(twoFingers.look.yaw)).toBeGreaterThan(0.1);
        await touch("touchCancel");
        await expect
          .poll(async () => (await stats(page)).look.dragging)
          .toBe(false);
        await page.locator("#reset-view").click();
        // Push forward to descend, then pull back to flare.
        await touch("touchStart", [stick]);
        await page.waitForFunction(
          () => window.__AFTER_RAIN__!.stats().position[1] < 20,
          null,
          { timeout: 20_000 },
        );
        await touch("touchMove", [{ ...stick, y: r.y + r.height / 2 + 25 }]);
        await flyFor(page, 0.6);
        await touch("touchEnd");
        await page.waitForFunction(
          () => window.__AFTER_RAIN__!.stats().onWater,
          null,
          { timeout: 15_000 },
        );
        // Orbit afloat too, where the camera sits lower and closer.
        for (let i = 0; i < 6; i++) {
          const x = width * 0.4,
            y = height * 0.5;
          await touch("touchStart", [{ x, y, id: 1 }]);
          for (let j = 1; j <= 10; j++) {
            await touch("touchMove", [
              {
                x: x + (width * 0.4 * j) / 10,
                y: y + ((i % 2 ? -1 : 1) * height * 0.1 * j) / 10,
                id: 1,
              },
            ]);
            expectAircraftInFrame(await stats(page));
          }
          await touch("touchEnd");
        }
        expect(errors).toEqual([]);
      });
  });
}
