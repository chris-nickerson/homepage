import { expect, test } from "@playwright/test";
import { profile } from "../src/page/profile";
import {
  collectErrors,
  expectNoHorizontalScroll,
  ready,
  stats,
  touchscreen,
} from "./support";

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("profile, keyboard flight, watershed, persistence and travel", async ({
    page,
    baseURL,
  }) => {
    // The watershed needs two minutes of accelerated ground time, then the flight visits a berth.
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.goto("./");
    await ready(page);
    await expect(page.locator(".loading-screen")).toBeHidden();

    await page
      .getByRole("button", { name: "About Chris", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Hi, I’m Chris." }),
    ).toBeVisible();
    await expect(page.locator("#about-personal")).toHaveText(profile.aboutMe, {
      useInnerText: true,
    });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "My links", exact: true }).click();
    const links = page.locator("#contact-links a");
    await expect(links.locator("span")).toHaveText(
      profile.links.map(({ label }) => label),
    );
    expect(
      await links.evaluateAll((anchors) =>
        anchors.map((a) => (a as HTMLAnchorElement).href),
      ),
    ).toEqual(profile.links.map(({ url }) => new URL(url).href));
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Go flying", exact: true }).click();
    const before = await stats(page);
    const scene = page.locator("#scene");
    await scene.dispatchEvent("keydown", { key: "=", code: "Equal" });
    await page.waitForFunction(
      (start) => window.__AFTER_RAIN__!.stats().throttle > start,
      before.throttle,
    );
    // Shift turns = into + on release; the throttle key must still let go.
    await scene.dispatchEvent("keyup", {
      key: "+",
      code: "Equal",
      shiftKey: true,
    });
    const released = await stats(page);
    await page.waitForFunction(
      (at) => window.__AFTER_RAIN__!.stats().elapsed > at + 0.2,
      released.elapsed,
    );
    expect((await stats(page)).throttle).toBe(released.throttle);
    await page.keyboard.down("d");
    await page.keyboard.down("s");
    await page.waitForTimeout(1800);
    await page.keyboard.up("d");
    await page.keyboard.up("s");
    const steered = await stats(page);
    expect(steered.assisted).toBe(false);
    expect(steered.position[0]).not.toBe(before.position[0]);

    const water = page.locator("#water");
    await water.click();
    await scene.focus();
    await page.keyboard.press("Space");
    const toggledAt = (await stats(page)).elapsed;
    await page.waitForFunction(
      (at) => window.__AFTER_RAIN__!.stats().elapsed > at + 0.4,
      toggledAt,
    );
    await expect(
      water,
      "Space alone does not stop a toggled release",
    ).toHaveAttribute("aria-pressed", "true");
    await water.click();
    await scene.focus();
    await page.keyboard.down("Space");
    await page.waitForTimeout(1200);
    await page.keyboard.up("Space");
    await expect(water).toHaveAttribute("aria-pressed", "false");

    await page.keyboard.press("Escape");
    expect((await stats(page)).assisted).toBe(true);
    await page.keyboard.press("p");
    const paused = await stats(page);
    await page.waitForTimeout(800);
    expect((await stats(page)).elapsed).toBe(paused.elapsed);
    await page.keyboard.press("p");

    await page.keyboard.press("m");
    await expect(
      page.getByRole("heading", { name: "The watershed" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Watch it grow/ }).click();
    const groundBefore = await stats(page);
    await page.waitForFunction(
      (ground) => window.__AFTER_RAIN__!.stats().groundTime > ground + 120,
      groundBefore.groundTime,
      { timeout: 30_000 },
    );
    const growth = await stats(page);
    // Ground time runs twelve times faster than flight time while growing.
    expect(
      (growth.groundTime - groundBefore.groundTime) /
        (growth.elapsed - groundBefore.elapsed),
    ).toBeGreaterThan(10);
    // The opening crosses open water, so the earlier release counts as sea discharge.
    expect(growth.delivered).toBeGreaterThan(0);
    await page.reload();
    await ready(page);
    expect((await stats(page)).delivered).toBeGreaterThanOrEqual(
      growth.delivered,
    );

    await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
    await page.locator('[data-story="memory"]').first().click();
    await expect(
      page.getByRole("heading", { name: "A little about me." }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    // places.spec.ts covers every berth; one visit shows travel still works after flying and watering.
    await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
    await page.locator('[data-visit="workshop"]').click();
    await page.waitForFunction(
      () => {
        const arrival = window.__AFTER_RAIN__!.stats().arrival;
        return arrival?.place === "workshop" && arrival.stage === "water";
      },
      null,
      { timeout: 45_000 },
    );
    await page
      .locator("#place-panel")
      .getByRole("button", { name: "Back to the sky", exact: true })
      .click();
    await expect.poll(async () => (await stats(page)).arrival).toBe(null);
    await expect(
      page.getByRole("button", { name: "Go flying", exact: true }),
    ).toBeEnabled();

    await page
      .getByRole("button", { name: "How this world works", exact: true })
      .click();
    await page.getByLabel("Rendering", { exact: true }).selectOption("low");
    expect((await stats(page)).pixelRatio).toBe(0.8);
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Enable sound", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Disable sound", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("button", { name: "Disable sound", exact: true })
      .click();

    expect(errors).toEqual([]);
    const origin = new URL(baseURL!).origin;
    expect(
      requests.filter(
        (url) => !url.startsWith("data:") && new URL(url).origin !== origin,
      ),
      "the flight loads nothing from other origins",
    ).toEqual([]);
  });
});

test.describe("phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });

  test("touch flight, the watershed map and a visit", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("./");
    await ready(page);
    await page.getByRole("button", { name: "Go flying", exact: true }).click();
    const touch = await touchscreen(page);
    const stick = (await page.locator("#joystick").boundingBox())!;
    const x = stick.x + stick.width / 2,
      y = stick.y + stick.height / 2;
    await touch("touchStart", [{ x, y }]);
    await touch("touchMove", [{ x: x + 30, y: y + 22 }]);
    const knob = page.locator("#joystick i");
    const held = await knob.evaluate((el) => el.style.transform);
    expect(held).toContain("translate");
    // Another pointer's cancellation must not release the stick.
    await page
      .locator("#joystick")
      .dispatchEvent("pointercancel", { pointerId: 9876 });
    expect(await knob.evaluate((el) => el.style.transform)).toBe(held);
    await page.waitForTimeout(1500);
    await touch("touchEnd");
    expect((await stats(page)).assisted).toBe(false);
    await page.getByRole("button", { name: "Let it fly", exact: true }).click();
    expect((await stats(page)).assisted).toBe(true);

    await page.getByRole("button", { name: "Watershed", exact: true }).click();
    const opened = (await stats(page)).elapsed;
    await page.waitForFunction(
      (t) => window.__AFTER_RAIN__!.stats().elapsed > t + 4,
      opened,
    );
    const map = await page.evaluate(() => {
      const s = window.__AFTER_RAIN__!.stats();
      const { view, projection } = s.camera;
      const apply = (m: number[], [x, y, z, w]: number[]) =>
        [0, 1, 2, 3].map(
          (i) => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12] * w,
        );
      const screen = (x: number, y: number, z: number) => {
        const clip = apply(projection, apply(view, [x, y, z, 1]));
        return [
          ((clip[0] / clip[3] + 1) / 2) * innerWidth,
          ((1 - clip[1] / clip[3]) / 2) * innerHeight,
        ];
      };
      // The trail records a point every 0.8 s; the last 13 span ten seconds.
      const recent = s.route.recent.slice(-39),
        route = [];
      for (let i = 0; i < recent.length; i += 3)
        route.push(screen(recent[i], recent[i + 1], recent[i + 2]));
      return {
        aircraftBottom: ((1 - s.aircraftBounds.bottom) / 2) * innerHeight,
        route,
        width: innerWidth,
        routeVisible: s.route.visible,
        panelTop: document
          .getElementById("watershed-panel")!
          .getBoundingClientRect().top,
      };
    });
    expect(map.routeVisible).toBe(true);
    expect(map.route.length).toBeGreaterThanOrEqual(5);
    expect(
      map.aircraftBottom,
      "the panel leaves the aircraft in view",
    ).toBeLessThan(map.panelTop);
    for (const [x, y] of map.route) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(map.width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(map.panelTop);
    }
    await expect(page.locator("#persistence-note")).toBeInViewport({
      ratio: 1,
    });

    await page.getByRole("button", { name: "Back to flight" }).click();
    await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
    await page.locator('[data-visit="dock"]').click();
    await page.waitForFunction(() => {
      const arrival = window.__AFTER_RAIN__!.stats().arrival;
      return arrival?.place === "dock" && arrival.stage === "water";
    });
    await page.getByRole("button", { name: "Read more", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Away from the keyboard." }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !window.__AFTER_RAIN__!.stats().paused);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });
});

test.describe("reduced motion", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });

  test("the first frame holds still and the page works by keyboard", async ({
    page,
  }) => {
    await page.goto("./");
    await ready(page);
    const first = await stats(page);
    await page.waitForTimeout(1000);
    expect(first.paused).toBe(true);
    expect((await stats(page)).elapsed).toBe(first.elapsed);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Hi, I’m Chris." }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    expect((await stats(page)).paused).toBe(true);
  });
});
