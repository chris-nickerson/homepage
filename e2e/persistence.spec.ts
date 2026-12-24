import { expect, test } from "@playwright/test";
import { ready, startProbe, stats } from "./support";

/** The key visitors' saves already live under. Changing it needs a migration, not a new test fixture. */
const SAVE_KEY = "after-rain.watershed.v1";

test("a paused map redraws runoff after a storage change and a reset", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const result = await probe.evaluate((sim, key) => {
    sim.setMap(true);
    const { watershed } = sim;
    const runoff = sim.world.runoff;
    // The channels change only when a frame is drawn, so these counts also show that one was.
    const channels = () =>
      runoff.mesh.visible ? runoff.mesh.geometry.drawRange.count : 0;
    const saved = watershed.snapshot();
    saved.moisture[watershed.index(-900, 2400)] = 10;
    saved.delivered = 10;
    localStorage.setItem(key, JSON.stringify(saved));
    window.dispatchEvent(new StorageEvent("storage", { key }));
    const restored = channels();
    sim.clear();
    return { restored, cleared: channels(), elapsed: sim["elapsed"] };
  }, SAVE_KEY);
  expect(result.restored).toBeGreaterThan(0);
  expect(result.cleared).toBe(0);
  expect(result.elapsed).toBe(0);
});

test("progress written in another tab survives a focus handoff", async ({
  context,
}) => {
  const flight = await context.newPage();
  await flight.goto("./");
  await ready(flight);
  // ?fallback skips the renderer, so this tab only reads and writes storage.
  const writer = await context.newPage();
  await writer.goto("./?fallback");
  await writer.evaluate(
    (key) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          moisture: Array(128 * 128).fill(0),
          delivered: 31,
        }),
      ),
    SAVE_KEY,
  );
  await flight.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().delivered === 31,
  );
  await flight.bringToFront();
  await flight.getByRole("button", { name: "Go flying", exact: true }).click();
  await flight.locator("#water").click();
  await flight.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().delivered > 31,
  );
  const delivered = await flight.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    return window.__AFTER_RAIN__!.stats().delivered;
  });
  expect(
    await writer.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).delivered,
      SAVE_KEY,
    ),
  ).toBe(delivered);
});

test("a browser that denies storage still flies", async ({ page }) => {
  await page.addInitScript(() => {
    const deny = () => {
      throw new DOMException("Blocked", "SecurityError");
    };
    Storage.prototype.getItem = deny;
    Storage.prototype.setItem = deny;
  });
  await page.goto("./");
  await ready(page);
  expect((await stats(page)).storageAvailable).toBe(false);
  await page.getByRole("button", { name: "Watershed", exact: true }).click();
  await expect(
    page.getByText("This browser can’t save soil moisture between visits."),
  ).toBeVisible();
});
