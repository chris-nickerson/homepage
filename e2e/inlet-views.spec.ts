import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { collectErrors, ready, stats, touchscreen } from "./support";

/** Seed, viewport width and moment of each tile in inlet-views.png, left to right. */
const views = [
  [42, 1440, "home"],
  [42, 390, "home"],
  [43, 1440, "flight"],
  [44, 390, "home"],
  [42, 390, "dock"],
] as const;

/** Tiles are 144 px tall, so a tile's width follows its viewport's aspect ratio. */
const tileHeight = 144;
const heightFor = (width: number) => (width === 390 ? 844 : 900);
const tileOffsets = views.map((_, i) =>
  views
    .slice(0, i)
    .reduce(
      (left, [, width]) =>
        left + Math.round((tileHeight * width) / heightFor(width)),
      0,
    ),
);

/** Mean absolute RGB difference from the approved tile after both shrink to 32 × 24. */
async function differenceFromApproved(
  page: Page,
  shot: Buffer,
  left: number,
  tileWidth: number,
) {
  const approved = await readFile(new URL("inlet-views.png", import.meta.url));
  return page.evaluate(
    async ({ approved, shot, left, tileWidth }) => {
      async function decode(data: string) {
        const image = new Image();
        image.src = "data:image/png;base64," + data;
        await image.decode();
        return image;
      }
      const [reference, current] = await Promise.all([
        decode(approved),
        decode(shot),
      ]);
      const ctx = new OffscreenCanvas(32, 24).getContext("2d", {
        willReadFrequently: true,
      })!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(current, 0, 0, 32, 24);
      const actual = ctx.getImageData(0, 0, 32, 24).data;
      ctx.drawImage(
        reference,
        left,
        0,
        tileWidth,
        reference.height,
        0,
        0,
        32,
        24,
      );
      const expected = ctx.getImageData(0, 0, 32, 24).data;
      let delta = 0;
      for (let i = 0; i < expected.length; i += 4)
        for (let c = 0; c < 3; c++)
          delta += Math.abs(actual[i + c] - expected[i + c]);
      return delta / (32 * 24 * 3);
    },
    {
      approved: approved.toString("base64"),
      shot: shot.toString("base64"),
      left,
      tileWidth,
    },
  );
}

/** Banks right then left with the keyboard, or with the touch stick in portrait. */
async function steerBothWays(page: Page, portrait: boolean) {
  const touch = portrait ? await touchscreen(page) : undefined;
  if (portrait) await expect(page.locator("#joystick")).toBeVisible();
  const stick = portrait
    ? (await page.locator("#joystick").boundingBox())!
    : undefined;
  if (!portrait) await page.locator("#scene canvas").click();
  for (const direction of [1, -1]) {
    const { heading } = await stats(page);
    if (touch && stick) {
      const x = stick.x + stick.width / 2,
        y = stick.y + stick.height / 2;
      await touch("touchStart", [{ x, y }]);
      await touch("touchMove", [{ x: x + direction * 36, y }]);
    } else await page.keyboard.down(direction === 1 ? "d" : "a");
    await page.waitForFunction(
      ({ heading, direction }) => {
        const s = window.__AFTER_RAIN__!.stats();
        return (
          !s.paused &&
          !s.assisted &&
          direction * Math.sin(s.heading - heading) > 0.03
        );
      },
      { heading, direction },
      { timeout: 8000 },
    );
    if (touch) await touch("touchEnd");
    else await page.keyboard.up(direction === 1 ? "d" : "a");
  }
}

views.forEach(([seed, width, moment], i) => {
  const portrait = width === 390;
  const height = heightFor(width);
  test.describe(`seed ${seed} at ${width} px`, () => {
    test.use({
      viewport: { width, height },
      reducedMotion: "reduce",
      isMobile: portrait,
      hasTouch: portrait,
      deviceScaleFactor: portrait ? 1.5 : 1,
    });

    test(`the ${moment} view matches the approved render and steers`, async ({
      page,
    }, testInfo) => {
      const errors = collectErrors(page);
      if (moment !== "home")
        await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
      await page.goto(`./?seed=${seed}`, { waitUntil: "networkidle" });
      await ready(page);
      await page.waitForFunction(() => window.__AFTER_RAIN__!.stats().skyReady);
      expect((await stats(page)).seed).toBe(seed);
      const launch = page.getByRole("button", {
        name: "Go flying",
        exact: true,
      });
      if (moment !== "home") {
        // Fly a third of a second on a fixed clock, so the frame is the same on every run.
        await page.clock.pauseAt(new Date("2025-01-01T01:00:00Z"));
        if (moment === "dock")
          await page.evaluate(() =>
            window.__AFTER_RAIN__!.practiceLanding("dock"),
          );
        else
          await launch.evaluate((button: HTMLButtonElement) => button.click());
        await page.clock.runFor(368);
        await page.evaluate(() => document.getElementById("pause")!.click());
        const state = await stats(page);
        expect(state.paused && !state.assisted).toBe(true);
        expect(Math.abs(state.elapsed - 0.36)).toBeLessThan(0.027);
        if (moment === "dock") expect(state.manualApproach).toBe("dock");
        await page.clock.resume();
      }
      const shot = await page.locator("#scene canvas").screenshot({
        style:
          "#experience > :not(#scene),body > :not(#experience) {visibility:hidden!important}",
      });
      await testInfo.attach("render", { body: shot, contentType: "image/png" });
      const tileWidth = Math.round((tileHeight * width) / height);
      // Matching renders measure about three levels of 255 from their tiles. Six leaves room for driver
      // noise and still rejects a frame partway to another look, which measures about ten.
      expect(
        await differenceFromApproved(page, shot, tileOffsets[i], tileWidth),
        `compare the attached render with tile ${i + 1} from the left in e2e/inlet-views.png; if the change is intended, replace that tile`,
      ).toBeLessThanOrEqual(6);
      if (moment === "home") await launch.click();
      else
        await page.getByRole("button", { name: "Resume simulation" }).click();
      await steerBothWays(page, portrait);
      expect(errors).toEqual([]);
    });
  });
});
