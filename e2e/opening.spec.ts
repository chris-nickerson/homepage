import { expect, test, type Locator, type Route } from "@playwright/test";
import {
  ready,
  rgbDifference,
  sceneSamples,
  simulationModule,
  stats,
} from "./support";

const loadingScreen = ".loading-screen";

/** Opaque, visible, and (when `pointable`) the element a click at its centre would reach. */
async function expectInFront(locator: Locator, { pointable = true } = {}) {
  await expect
    .poll(
      () =>
        locator.evaluate((element, pointable) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          let opacity = 1;
          for (
            let node: Element | null = element;
            node;
            node = node.parentElement
          )
            opacity *= Number(getComputedStyle(node).opacity);
          const onTop = element.contains(
            document.elementFromPoint(x + width / 2, y + height / 2),
          );
          return (
            opacity > 0.95 &&
            getComputedStyle(element).visibility === "visible" &&
            (onTop || !pointable)
          );
        }, pointable),
      { message: "hidden, faded or covered" },
    )
    .toBe(true);
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the static profile and its links still read", async ({ page }) => {
    await page.goto("./");
    const fallback = page.locator(".no-script");
    await expect(fallback).toBeVisible();
    await expect(page.locator("#fallback-note")).toBeHidden();
    await expect(
      fallback.getByRole("link", { name: "Writer" }),
    ).toHaveAttribute("href", "https://writer.com/");
    await expect(
      fallback.getByRole("link", { name: "GitHub" }),
    ).toHaveAttribute("href", "https://github.com/chris-nickerson");
  });
});

test("a failed entry script leaves the static introduction", async ({
  page,
}) => {
  await page.route(/\/assets\/index-[^/]+\.js(?:\?|$)/, (route) =>
    route.abort(),
  );
  await page.goto("./");
  const fallback = page.locator(".no-script");
  // The page waits out the eight-second loading cap before it gives up on the script.
  await expect(fallback).toBeVisible({ timeout: 12_000 });
  await expect(fallback.getByRole("link", { name: "GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/chris-nickerson",
  );
  await expect(page.locator("#fallback-note")).toBeHidden();
  await expect(page.locator(".hero-actions")).toBeHidden();
});

test.describe("while the renderer downloads", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the eclipse covers each viewport, then the chart replaces it", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2025-01-01T00:01:00Z"));
    const held = Promise.withResolvers<Route>();
    await page.route(simulationModule, (route) => held.resolve(route));
    const [artwork] = await Promise.all([
      page.waitForResponse(/\/images\/moonwater-portrait\.webp$/),
      page.goto("./", { waitUntil: "domcontentloaded" }),
    ]);
    await page.clock.runFor(100);
    const route = await held.promise;
    try {
      expect(artwork.ok()).toBe(true);
      for (const name of ["Go flying", "Sound off", "Pause simulation"])
        await expect(
          page.getByRole("button", { name, exact: true }),
        ).toBeDisabled();
      await expect(page.locator("#story-visit")).toBeDisabled();
      const loading = page.locator(loadingScreen);
      for (const [width, height] of [
        [390, 844],
        [1440, 900],
        [900, 520],
        [320, 568],
      ]) {
        await page.setViewportSize({ width, height });
        await expect(loading).toBeVisible();
        await expect
          .poll(() =>
            loading
              .locator("img")
              .evaluate((img: HTMLImageElement) =>
                img.complete && img.naturalWidth
                  ? new URL(img.currentSrc).pathname
                  : "",
              ),
          )
          .toMatch(
            width < height ? /moonwater-portrait\.webp$/ : /moonwater\.webp$/,
          );
        expect(await loading.locator("img").boundingBox()).toEqual({
          x: 0,
          y: 0,
          width,
          height,
        });
        await expect(page.locator(".introduction")).toBeVisible();
        await expectInFront(page.locator(".intro-copy"), { pointable: false });
        await expectInFront(
          page.getByRole("button", { name: "Get to know me", exact: true }),
        );
      }

      await page.emulateMedia({ reducedMotion: "no-preference" });
      const pixels = () =>
        loading.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
          const data = canvas
            .getContext("2d")!
            .getImageData(canvas.width >> 1, canvas.height * 0.8, 16, 10).data;
          return Array.from(data).join(",");
        });
      const blank = Array(16 * 10 * 4)
        .fill(0)
        .join(",");
      await page.clock.runFor(160);
      await expect.poll(pixels).not.toBe(blank);
      const initial = await pixels();
      await page.clock.runFor(240);
      await expect
        .poll(pixels, { message: "the ripples move" })
        .not.toBe(initial);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect
        .poll(pixels, { message: "reduced motion is still" })
        .toBe(blank);
      await expect(loading).toBeVisible();

      await page.clock.fastForward(8000);
      await page.clock.resume();
      await expect(loading).toBeHidden();
      await expect(loading.locator("canvas")).toHaveJSProperty("width", 0);
      const chart = page.locator(".flight-chart");
      await expect(chart).toBeVisible();
      const chartWidth = await chart
        .locator("image")
        .evaluate(async (node: SVGImageElement) => {
          const image = new Image();
          image.src = node.href.baseVal;
          await image.decode();
          return image.naturalWidth;
        });
      expect(chartWidth).toBeGreaterThan(0);
      for (const [width, height] of [
        [320, 568],
        [900, 900],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        const bounds = (await chart.boundingBox())!;
        expect(bounds.x).toBeLessThanOrEqual(1);
        expect(bounds.x + bounds.width).toBeGreaterThanOrEqual(width - 1);
        await expect(chart.locator(".chart-aircraft")).toBeInViewport();
      }
      await page.getByRole("button", { name: "About Chris" }).click();
      await expect(page.locator("#about")).toBeVisible();
    } finally {
      await route.continue();
    }
    await ready(page);
    await expect(page.locator("#story-visit")).toBeEnabled();
    await expect(page.locator("#fallback")).toBeHidden();
    await expect(page.locator("#about")).toBeVisible();
  });

  test("the skip link reaches the biography", async ({ page, browserName }) => {
    await page.route(simulationModule, () => {});
    await Promise.all([
      page.waitForRequest(simulationModule),
      page.goto("./", { waitUntil: "domcontentloaded" }),
    ]);
    await expect(page.locator(loadingScreen)).toBeVisible();
    // WebKit on macOS moves focus to links with Option+Tab.
    const tab =
      browserName === "webkit" && process.platform === "darwin"
        ? "Alt+Tab"
        : "Tab";
    await page.keyboard.press(tab);
    await expect(page.locator("#skip")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#about-heading")).toBeFocused();
    await expect(page.locator(loadingScreen)).toBeVisible();
  });
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the eclipse dissolves into a flight that already takes input", async ({
    page,
  }) => {
    await page.route(simulationModule, async (route) => {
      await page
        .locator(".loading-screen img")
        .evaluate((img: HTMLImageElement) => img.decode());
      await route.continue();
    });
    await page.addInitScript(() => {
      document.addEventListener("animationstart", (event) => {
        if (event.animationName !== "eclipse-departure") return;
        const screen = event.target as HTMLElement;
        screen.getAnimations().forEach((animation) => animation.pause());
        Object.assign(window, {
          eclipseReveal: {
            inert: screen.inert,
            live: !document.querySelector<HTMLButtonElement>("#fly")!.disabled,
            chart: getComputedStyle(document.getElementById("fallback")!)
              .visibility,
          },
        });
      });
    });
    await page.goto("./");
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as { eclipseReveal?: object }).eclipseReveal,
        ),
      )
      .toEqual({ inert: true, live: true, chart: "hidden" });
    await page.locator("#fly").click();
    await expect(page.locator("#experience")).toHaveClass(/piloting/);
    await page
      .locator(loadingScreen)
      .evaluate((el) => el.getAnimations().forEach((a) => a.play()));
    await expect(page.locator(loadingScreen)).toBeHidden();
    await expect(page.locator(".loading-screen canvas")).toHaveJSProperty(
      "width",
      0,
    );
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the eclipse is removed without a dissolve", async ({ page }) => {
    await page.addInitScript(() => {
      new MutationObserver((records) => {
        if (
          records.some(
            (r) =>
              r.attributeName === "inert" &&
              (r.target as Element).matches(".loading-screen"),
          )
        )
          Object.assign(window, { attemptedDissolve: true });
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ["inert"],
      });
    });
    await page.goto("./");
    await ready(page);
    await expect(page.locator(loadingScreen)).toBeHidden();
    expect(await page.evaluate(() => "attemptedDissolve" in window)).toBe(
      false,
    );
  });
});

test.describe("on a still frame", () => {
  test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

  test("the storm panorama repaints the paused sky when it arrives", async ({
    page,
  }) => {
    let skyRequest: Route | undefined;
    await page.route(/\/storm-sky(?:-[^/?]+)?\.webp(?:\?|$)/, (route) => {
      skyRequest = route;
    });
    await page.goto("./?seed=42", { waitUntil: "domcontentloaded" });
    await ready(page);
    await expect.poll(() => Boolean(skyRequest)).toBe(true);
    await expect(page.locator(loadingScreen)).toBeHidden();
    await expect(page.locator("#fly")).toBeEnabled();
    const { width, height } = page.viewportSize()!;
    const upperSky = { x: 0, y: 0, width, height: Math.ceil(height / 3) };
    const fallbackSky = await sceneSamples(page, upperSky);
    await skyRequest!.continue();
    await expect
      .poll(
        async () =>
          rgbDifference(fallbackSky, await sceneSamples(page, upperSky)),
        { message: "the panorama visibly replaces the paused fallback sky" },
      )
      .toBeGreaterThan(10);
    expect(await stats(page)).toMatchObject({ paused: true, elapsed: 0 });
    await page.getByRole("button", { name: "Go flying", exact: true }).click();
    await expect(page.locator("#experience")).toHaveClass(/piloting/);
  });
});

test("coming back to the page draws the flight as the rendering choice says", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.locator("#help").click();
  await page.locator("#quality").selectOption("low");
  await page.goto("./icons.svg");
  await page.goBack();
  await ready(page);
  // Safari puts the choice back as it was, and Chromium starts it afresh.
  const low = (await page.locator("#quality").inputValue()) === "low";
  const scale = expect(page.locator("#performance"));
  await (low ? scale : scale.not).toContainText("0.80× render scale");
});
