import { expect, test, type Page } from "@playwright/test";
import { ready, simulationModule, stats } from "./support";

/** Opens the page with the flight's code held back, so that a visitor can act while it loads. Call the
 * result to let the flight start. */
async function openWhileLoading(page: Page) {
  const flight = Promise.withResolvers<void>();
  await page.route(simulationModule, async (route) => {
    await flight.promise;
    await route.continue();
  });
  // WebKit can ask for the held script before the page's `load` event, which then waits for it.
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveClass(/profile-ready/);
  return flight.resolve;
}

const openPlaces = (page: Page) =>
  page.locator('[data-open="places"]').first().click();

const twoFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

for (const [name, first, changes] of [
  ["turned on, then off,", "no-preference", ["reduce", "no-preference"]],
  ["on at first, then off,", "reduce", ["no-preference"]],
] as const)
  for (const sheet of [false, true])
    test(`reduced motion ${name} while the flight loads${sheet ? " behind a sheet" : ""} starts it paused`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: first });
      const letGo = await openWhileLoading(page);
      if (sheet) await openPlaces(page);
      for (const reducedMotion of changes) {
        await page.emulateMedia({ reducedMotion });
        // A browser reports a changed media query with the next frame.
        await twoFrames(page);
      }
      letGo();
      await ready(page);
      if (sheet) {
        await page.keyboard.press("Escape");
        await expect(page.locator("#places")).toBeHidden();
        // The page hears that a dialog has closed a moment after it goes.
        await twoFrames(page);
      }
      expect((await stats(page)).paused).toBe(true);
    });

test("reduced motion turned on, then off, after the world has begun to build starts it paused", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Startup yields between its steps. The first yield comes after the flight is told whether to start
  // paused, so hold it there.
  await page.addInitScript(() => {
    const world = Promise.withResolvers<void>();
    Object.defineProperty(window, "scheduler", {
      value: {
        yield: () => {
          Object.assign(window, { buildWorld: world.resolve });
          return world.promise;
        },
      },
    });
  });
  await page.goto("./");
  await page.waitForFunction(() => "buildWorld" in window);
  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    await page.emulateMedia({ reducedMotion });
    await twoFrames(page);
  }
  await page.evaluate(() =>
    (window as unknown as { buildWorld(): void }).buildWorld(),
  );
  await ready(page);
  expect((await stats(page)).paused).toBe(true);
});

test("a sheet opened while the flight loads holds it only until the sheet closes", async ({
  page,
}) => {
  const letGo = await openWhileLoading(page);
  await openPlaces(page);
  letGo();
  await ready(page);
  expect((await stats(page)).paused).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await stats(page)).paused).toBe(false);
});
