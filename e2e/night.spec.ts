import { expect, test } from "@playwright/test";
import { places } from "../src/simulation/inlet/places";
import { lighthouseCenter } from "../src/simulation/land/buildings";
import {
  collectErrors,
  rgbDifference,
  sceneSamples,
  startProbe,
  stats,
} from "./support";

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  const phone = viewport.width < 700;
  test.describe(`at ${viewport.width}×${viewport.height}`, () => {
    test.use({
      viewport,
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: phone ? 1.5 : 1,
      reducedMotion: "reduce",
    });

    test("night flight relights a paused frame and works in flight", async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./?seed=42", { waitUntil: "networkidle" });
      await page.waitForFunction(() => {
        const s = window.__AFTER_RAIN__?.stats();
        return s?.skyReady && s.rainbow.ready;
      });
      const night = page.getByRole("button", {
        name: "Night flight",
        exact: true,
      });
      const still = { paused: true, elapsed: 0 };
      await expect(night).toHaveAttribute("aria-pressed", "false");
      expect(await stats(page)).toMatchObject({ night: false, ...still });
      const dayFrame = await sceneSamples(page);

      await night.click();
      await expect(night).toHaveAttribute("aria-pressed", "true");
      expect(await stats(page)).toMatchObject({ night: true, ...still });
      const nightFrame = await sceneSamples(page);
      expect(
        rgbDifference(dayFrame, nightFrame),
        "night visibly relights the paused inlet",
      ).toBeGreaterThan(20);
      const intensity: number[] = [];
      for (let i = 0; i < nightFrame.length; i += 3)
        intensity.push(
          (nightFrame[i] + nightFrame[i + 1] + nightFrame[i + 2]) / 3,
        );
      intensity.sort((a, b) => a - b);
      const percentile = (p: number) =>
        intensity[Math.floor(p * intensity.length)];
      expect(
        percentile(0.9) - percentile(0.1),
        "the night scene keeps visible detail",
      ).toBeGreaterThan(18);

      await night.click();
      await expect(night).toHaveAttribute("aria-pressed", "false");
      await expect
        .poll(async () => rgbDifference(dayFrame, await sceneSamples(page)), {
          message: "daylight returns to the same paused scene",
        })
        .toBeLessThan(2);
      expect(await stats(page)).toMatchObject({ night: false, ...still });

      await page
        .getByRole("button", { name: "Go flying", exact: true })
        .click();
      await night.click();
      await page.waitForFunction(() => {
        const s = window.__AFTER_RAIN__!.stats();
        return s.night && !s.paused && !s.assisted && s.elapsed > 0.3;
      });
      if (!phone) {
        await expect(page.locator("#scene")).toBeFocused();
        const { heading } = await stats(page);
        await page.keyboard.down("d");
        await page.waitForFunction(
          (start) =>
            Math.sin(window.__AFTER_RAIN__!.stats().heading - start) > 0.03,
          heading,
        );
        await page.keyboard.up("d");
      }
      await night.click();
      expect(await stats(page)).toMatchObject({
        night: false,
        paused: false,
        assisted: false,
      });
      expect(errors).toEqual([]);
    });
  });
}

test.describe("night lighting", () => {
  test.use({
    viewport: { width: 960, height: 600 },
    reducedMotion: "no-preference",
  });

  test("the aurora, landing light, lighthouse and berth lamp all draw", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "pixel counts are calibrated on Chromium",
    );
    const probe = await startProbe(page);
    const aims = { tower: lighthouseCenter, berth: places.dock.berth };
    const lit = await probe.evaluate((sim, { tower, berth }) => {
      sim.setNight(true);
      const gl = sim.renderer.getContext();
      function pixels(x: number, y: number, width: number, height: number) {
        sim["render"]();
        const rgba = new Uint8Array(width * height * 4);
        gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        return rgba;
      }
      function count(rgba: Uint8Array, test: (i: number) => boolean) {
        let found = 0;
        for (let i = 0; i < rgba.length; i += 4) if (test(i)) found++;
        return found;
      }

      sim["camera"].position.set(0, 2200, 0);
      sim["camera"].lookAt(0, 2800, -1800);
      const sky = pixels(0, 100, 960, 420);
      const aurora = count(sky, (i) => {
        const [r, g, b] = [sky[i], sky[i + 1], sky[i + 2]];
        return g - r > 34 && b - g < 20 && g > 58;
      });

      sim.practiceLanding("dock");
      sim.setPaused(true);
      sim.flight.position.y = 7;
      sim["resetPresentation"]();
      sim["updateCamera"](0, true);
      const water = () => pixels(460, 130, 175, 115);
      const litWater = water();
      sim["landingLight"].intensity = 0;
      const unlitWater = water();
      const landing = count(litWater, (i) => litWater[i] - unlitWater[i] > 12);

      const dock = sim.world.buildings.roots.dock.position;
      const towerX = dock.x + tower.x;
      sim["camera"].position.set(towerX, dock.y + 46, dock.z + 180);
      sim["camera"].lookAt(towerX, dock.y + 46, dock.z + tower.z);
      const seaward = () => pixels(96, 260, 280, 80);
      const beam = seaward();
      const update = sim.world.buildings.update;
      sim.world.buildings.update = (time, aircraft) =>
        update(time + 14, aircraft);
      const turned = seaward();
      const lighthouse = count(beam, (i) => beam[i] - turned[i] > 12);

      sim["camera"].position.set(berth.x - 10, 20, berth.z + 57);
      sim["camera"].lookAt(berth.x + 15, 1.6, berth.z + 14);
      const berthLamp = () => pixels(458, 278, 44, 44);
      const marker = berthLamp();
      sim.world.buildings.setNight(false);
      const dark = berthLamp();
      const dockLamp = count(
        marker,
        (i) =>
          marker[i + 1] - dark[i + 1] > 25 && marker[i + 1] - marker[i] > 8,
      );
      return { aurora, landing, lighthouse, dockLamp };
    }, aims);
    // Each minimum is a small fraction of what the scene draws (about 44,000, 730, 600 and 270 pixels),
    // so a light that goes missing fails while a change of shade does not.
    expect(lit.aurora, "a green aurora in the north sky").toBeGreaterThan(800);
    expect(lit.landing, "the landing light on the water").toBeGreaterThan(80);
    expect(lit.lighthouse, "the lighthouse beam sweeps").toBeGreaterThan(120);
    expect(lit.dockLamp, "a green lamp at the berth").toBeGreaterThan(20);
  });
});
