import { expect, test, type Page } from "@playwright/test";
import {
  collectErrors,
  expectAircraftInFrame,
  flyFor,
  ready,
  startProbe,
  stats,
} from "./support";

/** Do two page regions overlap? */
async function overlap(page: Page, a: string, b: string) {
  const [p, q] = await Promise.all([
    page.locator(a).boundingBox(),
    page.locator(b).boundingBox(),
  ]);
  if (!p || !q) return false;
  return !(
    p.x + p.width <= q.x ||
    q.x + q.width <= p.x ||
    p.y + p.height <= q.y ||
    q.y + q.height <= p.y
  );
}

for (const [width, height, place] of [
  [1440, 900, "memory"],
  [390, 844, "dock"],
  [320, 568, "dock"],
] as const) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test(`a keyboard pilot lands at the ${place} berth, looks around, and takes off`, async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./");
      await ready(page);
      await page.getByRole("button", { name: "About Chris" }).click();
      await expect(
        page.getByRole("heading", { name: "Hi, I’m Chris." }),
      ).toBeVisible();
      await page.keyboard.press("Escape");

      if (place === "dock") {
        await page
          .getByRole("button", { name: "How this world works" })
          .click();
        await page
          .getByRole("button", { name: "Practice a water landing" })
          .click();
      } else {
        await page.evaluate(
          (place) => window.__AFTER_RAIN__!.practiceLanding(place),
          place,
        );
      }
      await page.waitForFunction(
        (place) => window.__AFTER_RAIN__!.stats().manualApproach === place,
        place,
      );
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        "scene",
      );
      await page.locator("#throttle").focus();
      await page.keyboard.press("ArrowRight");
      // W lowers the nose to descend; S raises it for the flare.
      await page.keyboard.down("w");
      await page.waitForFunction(
        () => window.__AFTER_RAIN__!.stats().position[1] < 20,
      );
      await page.keyboard.up("w");
      await page.keyboard.down("s");
      await flyFor(page, 0.6);
      await page.keyboard.up("s");
      await page.waitForFunction(
        () => window.__AFTER_RAIN__!.stats().onWater,
        null,
        { timeout: 30_000 },
      );
      await expect(page.locator("#takeoff")).toBeVisible();
      // Touchdown idles the engine, and the slider must say so even to the pilot who last held it.
      await expect(page.locator("#throttle")).toHaveValue("0");

      await page.mouse.move(width * 0.4, height * 0.53);
      await page.mouse.down();
      await page.mouse.move(width * 0.8, height * 0.58, { steps: 20 });
      await page.mouse.up();
      await flyFor(page, 1.2);
      const afloat = await stats(page);
      expect(afloat.onWater).toBe(true);
      expect(afloat.arrival).toBe(null);
      expect(afloat.position[1]).toBeLessThan(8);
      expect(Math.abs(afloat.look.yaw)).toBeGreaterThan(0.3);
      expectAircraftInFrame(afloat);

      // The scene keeps hold of a drag that ends over a button, and lets go there.
      expect(afloat.look.dragging, "letting go ended the first drag").toBe(
        false,
      );
      const about = (await page.locator(".identity").boundingBox())!;
      await page.mouse.move(width * 0.4, height * 0.53);
      await page.mouse.down();
      await page.mouse.move(about.x + 10, about.y + about.height / 2, {
        steps: 20,
      });
      expect((await stats(page)).look.dragging).toBe(true);
      await page.mouse.up();
      expect(
        (await stats(page)).look.dragging,
        "letting go over a button ends the drag",
      ).toBe(false);
      await flyFor(page, 0.5);
      expect(
        (await stats(page)).look.yaw,
        "the second drag turned the view back",
      ).toBeLessThan(afloat.look.yaw - 0.3);
      await expect(page.locator("#about")).toBeHidden();

      await page.locator("#takeoff").click();
      await page.waitForFunction(
        () => !window.__AFTER_RAIN__!.stats().onWater,
        null,
        { timeout: 30_000 },
      );
      await expect
        .poll(async () => (await stats(page)).position[1])
        .toBeGreaterThan(15);
      expect((await stats(page)).manualApproach).toBe(null);
      await expect(page.locator("#pilot-power")).toBeVisible();
      await expect(page.locator(".instruments")).toBeVisible();
      expect(
        await overlap(page, "#pilot-power", ".instruments"),
        "the power slider clears the instruments",
      ).toBe(false);
      expect(errors).toEqual([]);
    });
  });
}

test("letting the aircraft fly itself ends a practice approach before the next tick", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [during, after] = await probe.evaluate((sim) => {
    const look = () => [sim.flight.approach, sim.canFlyby];
    sim.practiceLanding("dock");
    sim.setPilot(true);
    const during = look();
    sim.setPilot(false);
    sim.setPilot(true);
    return [during, look()];
  });
  expect(during).toEqual(["dock", false]);
  expect(after).toEqual([undefined, true]);
});

test("letting go on the water idles the engine and leaves the pilot in control", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [takingOff, after] = await probe.evaluate((sim) => {
    const look = () => ({
      landed: sim.landed,
      assisted: sim.flight.assisted,
      throttle: sim.flight.throttle,
    });
    sim.practiceLanding("dock");
    sim.setPilot(true);
    sim.input.pitch = -0.3;
    for (let i = 0; i < 3600 && !sim.landed; i++) sim["step"](1 / 60);
    sim.flight.requestTakeoff();
    const takingOff = look();
    sim.setPilot(false);
    return [takingOff, look()];
  });
  expect(takingOff).toEqual({ landed: true, assisted: false, throttle: 1 });
  expect(after).toEqual({ landed: true, assisted: false, throttle: 0 });
});
