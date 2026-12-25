import { expect, test } from "@playwright/test";
import {
  aircraftBounds,
  collectErrors,
  expectNoHorizontalScroll,
  ready,
  simulationModule,
  stats,
} from "./support";

test("the static-view message leaves both homepage actions clear", async ({
  page,
}) => {
  // A flight that cannot download leaves the longer of the two messages.
  await page.route(simulationModule, (route) => route.abort());
  await page.goto("./");
  const note = page.locator("#fallback-note");
  await expect(note).toBeVisible();
  await expect(note).not.toContainText("WebGL");
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [667, 282],
  ]) {
    await page.setViewportSize({ width, height });
    const actions = (await page.locator(".hero-actions").boundingBox())!;
    const header = (await page.locator(".site-header").boundingBox())!;
    const title = (await page.locator("#title").boundingBox())!;
    expect(title.y).toBeGreaterThan(header.y + header.height);
    const message = (await note.boundingBox())!;
    const toolbar = (await page.locator(".bottom-bar").boundingBox())!;
    expect(
      message.x >= actions.x + actions.width ||
        message.y >= actions.y + actions.height,
    ).toBe(true);
    expect(message.y + message.height).toBeLessThan(toolbar.y);
  }
});

test("the toolbar keeps to the page margin and its two groups stay apart", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  const labels = () =>
    page.evaluate(() =>
      ["view", "storm", "water", "pause"].map((id) => ({
        id,
        text: document.querySelector(`#${id} span`)!.textContent!,
      })),
    );
  const calm = await labels();
  await page.locator("#storm").click();
  await expect(page.locator("#storm")).toHaveClass("on");
  const stormy = await labels();
  // The longest labels the toolbar can show together. The pause keeps the storm from ending first.
  await page.locator("#pause").click();
  await page.getByRole("button", { name: "Hangar", exact: true }).click();
  await page.locator('[data-aircraft="kestrel"]').click();
  expect((await stats(page)).aircraftId).toBe("kestrel");
  await page.locator("#water").click();
  await expect(page.locator("#water")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#view").click();
  for (const id of ["view", "storm", "pause"])
    await expect(page.locator(`#${id}`)).toHaveClass("on");
  const states = [calm, stormy, await labels()];

  // The static view has the same toolbar and resizes quickly, so every width can be checked.
  await page.goto("./?fallback");
  await expect(page.locator("#fallback-note")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const faults: string[] = [];
  for (let width = 561; width <= 1200; width++) {
    await page.setViewportSize({ width, height: 560 });
    faults.push(
      ...(await page.evaluate((states) => {
        const box = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        return states.flatMap((state) => {
          for (const { id, text } of state)
            document.querySelector(`#${id} span`)!.textContent = text;
          const bar = box(".bottom-bar");
          const outside = Array.from(
            document.querySelectorAll(".bottom-bar button"),
          ).filter((button) => {
            const { left, right } = button.getBoundingClientRect();
            return left < bar.left - 0.5 || right > bar.right + 0.5;
          });
          const gap = box("#night-flight").left - box("#storm").right;
          const at = `${innerWidth}px, ${state.map(({ text }) => `“${text}”`).join(", ")}`;
          return [
            ...outside.map(({ id }) => `${at}: #${id} is past the margin`),
            ...(gap < 20 ? [`${at}: the groups are ${gap}px apart`] : []),
          ];
        });
      }, states)),
    );
  }
  expect(faults).toEqual([]);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("every toolbar control fits beside the next in a paused storm", async ({
    page,
  }) => {
    await page.goto("./?seed=42");
    await ready(page);
    await page.locator("#storm").click();
    await expect(page.locator("#storm")).toHaveClass("on");
    for (const width of [320, 390, 431, 561, 700, 801, 961, 1024, 1200, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoHorizontalScroll(page);
      const boxes = await page
        .locator(".bottom-bar button:visible")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const { left, right } = button.getBoundingClientRect();
            return { id: button.id, left, right };
          }),
        );
      boxes.forEach(({ id, left, right }, i) => {
        const limit = boxes[i + 1]?.left ?? width;
        expect(left, `#${id} at ${width}px`).toBeGreaterThanOrEqual(0);
        expect(right, `#${id} at ${width}px`).toBeLessThanOrEqual(limit);
      });
    }
  });
});

test.describe("compact touch layouts", () => {
  test.use({ hasTouch: true, isMobile: true, reducedMotion: "reduce" });

  test("the watershed clears navigation and the approach leaves the stick usable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 960, height: 540 });
    await page.goto("./");
    await ready(page);
    await page.locator("#view").tap();
    for (const [width, height] of [
      [1280, 720],
      [1025, 1025],
      [800, 600],
      [667, 282],
      [568, 320],
      [960, 540],
    ]) {
      await page.setViewportSize({ width, height });
      const panel = (await page.locator("#watershed-panel").boundingBox())!;
      const header = (await page.locator(".site-header").boundingBox())!;
      const caption = (await page.locator(".world-caption").boundingBox())!;
      expect(panel.y).toBeGreaterThan(header.y + header.height);
      expect(
        panel.y > caption.y + caption.height ||
          panel.x + panel.width < caption.x,
      ).toBe(true);
      await expect
        .poll(async () => {
          const plane = aircraftBounds(await stats(page));
          const left = (width * (plane.left + 1)) / 2;
          const bottom = (height * (1 - plane.bottom)) / 2;
          return left > panel.x + panel.width || bottom < panel.y;
        })
        .toBe(true);
    }
    await page.locator("#view").tap();
    await page.locator("#help").tap();
    await page.locator("#practice-landing").tap();
    const approach = page.locator("#landing-panel");
    await expect(approach).toBeVisible();
    const guide = (await approach.boundingBox())!;
    const stick = (await page.locator("#joystick").boundingBox())!;
    expect(guide.y + guide.height).toBeLessThan(stick.y);
  });
});

for (const [width, height] of [
  [1920, 1080],
  [320, 568],
  [844, 390],
])
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test("the toolbar fits and night flight is in reach", async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto("./");
      await ready(page);
      await expectNoHorizontalScroll(page);
      const toolbar = (await page.locator(".bottom-bar").boundingBox())!;
      expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(height);
      const night = page.getByRole("button", {
        name: "Night flight",
        exact: true,
      });
      await expect(night).toBeInViewport({ ratio: 1 });
      await night.click();
      await expect(night).toHaveAttribute("aria-pressed", "true");
      if (width === 320) {
        await page
          .getByRole("button", { name: "Go flying", exact: true })
          .click();
        const strip = (await page.locator(".world-caption").boundingBox())!;
        expect(strip.x).toBeGreaterThanOrEqual(0);
        expect(strip.x + strip.width).toBeLessThanOrEqual(width);
      }
      expect(errors).toEqual([]);
    });
  });
