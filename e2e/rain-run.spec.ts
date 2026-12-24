import { expect, test, type Page } from "@playwright/test";
import {
  collectErrors,
  ready,
  startStepper,
  stats,
  touchscreen,
} from "./support";

async function startRun(page: Page) {
  await page
    .getByRole("button", { name: "How this world works", exact: true })
    .click();
  await page.getByRole("button", { name: /Try a rain run/ }).click();
  await page
    .getByRole("button", { name: "Start the rain run", exact: true })
    .click();
  await page.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().rainRun?.index === 0,
  );
}

function waitFor(page: Page, condition: "aimed" | "complete" | "missed") {
  return page.waitForFunction(
    (condition) => window.__AFTER_RAIN__!.stats().rainRun?.[condition],
    condition,
    { timeout: 40_000 },
  );
}

/** The aiming cross sits clear of the panels at the top and bottom of the screen. */
async function expectAimInView(page: Page) {
  const { height } = page.viewportSize()!;
  const aim = (await page.locator("#water-aim").boundingBox())!;
  expect(aim.y).toBeGreaterThan(height * 0.25);
  expect(aim.y + aim.height).toBeLessThan(height - 95);
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  test.describe(`opening at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test("the aiming mark opens where the water would land, on a first run and a retry", async ({
      page,
    }) => {
      const stepper = await startStepper(page);
      const runs = await stepper.evaluate(({ sim, step }) => {
        const start = (fresh: boolean) => {
          sim.startRainRun(0, fresh);
          const opening = sim.rainGuide();
          step(10);
          return { opening, flying: sim.rainGuide() };
        };
        const first = start(true);
        // Fly on, so that the retry starts from somewhere else.
        for (let i = 0; i < 20; i++) step(10);
        return [first, start(false)];
      });
      for (const { opening, flying } of runs)
        for (const mark of ["aim", "grove"] as const) {
          expect(opening[mark].visible, `the ${mark} is in view`).toBe(true);
          for (const axis of ["x", "y"] as const)
            expect(
              Math.abs(opening[mark][axis] - flying[mark][axis]),
              `how far the ${mark} moves in a tenth of a second`,
            ).toBeLessThan(5);
        }
    });
  });
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("all three groves take root, then the run lands at the field station", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await page.goto("./");
    await ready(page);
    await startRun(page);
    for (let grove = 0; grove < 3; grove++) {
      await waitFor(page, "aimed");
      await expectAimInView(page);
      await page.keyboard.down("Space");
      await waitFor(page, "complete");
      await page.keyboard.up("Space");
      if (grove < 2) {
        await page
          .getByRole("button", { name: "Next grove", exact: true })
          .click();
        await page.waitForFunction(
          (next) => window.__AFTER_RAIN__!.stats().rainRun?.index === next,
          grove + 1,
        );
      }
    }
    expect((await stats(page)).rainRun?.finished).toBe(true);
    await page
      .getByRole("button", { name: "Land at the field station", exact: true })
      .click();
    await page.waitForFunction(
      () => {
        const arrival = window.__AFTER_RAIN__!.stats().arrival;
        return arrival?.place === "memory" && arrival.stage === "water";
      },
      null,
      { timeout: 45_000 },
    );
    expect(errors).toEqual([]);
  });
});

test.describe("phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });

  test("holding Spray waters a grove", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("./");
    await ready(page);
    await startRun(page);
    await waitFor(page, "aimed");
    await expectAimInView(page);
    const spray = (await page.locator("#touch-water").boundingBox())!;
    const touch = await touchscreen(page);
    await touch("touchStart", [
      { x: spray.x + spray.width / 2, y: spray.y + spray.height / 2 },
    ]);
    await waitFor(page, "complete");
    await touch("touchEnd");
    await page.getByRole("button", { name: "End run", exact: true }).click();
    expect((await stats(page)).rainRun).toBe(null);
    expect(errors).toEqual([]);
  });
});

test.describe("small screen", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("a missed pass can be retried, and Escape ends the run", async ({
    page,
  }) => {
    await page.goto("./");
    await ready(page);
    await startRun(page);
    await waitFor(page, "missed");
    expect((await stats(page)).rainRun?.progress).toBe(0);
    await page
      .getByRole("button", { name: "Try this pass again", exact: true })
      .click();
    await page.waitForFunction(
      () => !window.__AFTER_RAIN__!.stats().rainRun?.missed,
    );
    expect((await stats(page)).rainRun?.progress).toBe(0);
    await page.keyboard.press("Escape");
    expect((await stats(page)).rainRun).toBe(null);
  });
});
