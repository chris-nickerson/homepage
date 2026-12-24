import { expect, type Page } from "@playwright/test";
import { Matrix4, type Vector3 } from "three";
import type { FlightHook } from "../src/main";

export type Stats = ReturnType<FlightHook["stats"]>;

/** The renderer's chunk in a production build. */
export const simulationModule = /\/assets\/simulation-[^/]+\.js(?:\?|$)/;

/** Waits for the flight to start, failing early if the page fell back to the static chart. */
export async function ready(page: Page) {
  await page.waitForFunction(
    () =>
      window.__AFTER_RAIN__?.stats().ready ||
      document.querySelector(".fallback-mode"),
    null,
    { timeout: 30_000 },
  );
  expect(
    await page.evaluate(() => !!window.__AFTER_RAIN__?.stats().ready),
    "the renderer did not start",
  ).toBe(true);
}

export function stats(page: Page) {
  return page.evaluate(() => window.__AFTER_RAIN__!.stats());
}

/** Waits for this many seconds of flight, however long the machine takes over them. */
export async function flyFor(page: Page, seconds: number) {
  const { elapsed } = await stats(page);
  await page.waitForFunction(
    (until) => window.__AFTER_RAIN__!.stats().elapsed >= until,
    elapsed + seconds,
  );
}

/** Page errors and console errors, for a test to assert are empty at the end. */
export function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

type TouchPoint = { x: number; y: number; id?: number };
type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

/** Multi-touch input through Chromium's DevTools protocol, which Playwright's touchscreen lacks. */
export async function touchscreen(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: TouchType, touchPoints: TouchPoint[] = []) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
}

/** Every edge of the aircraft's projected bounds lies inside the viewport. An aircraft behind the camera
 * projects there too, and only its depth gives it away. */
export function expectAircraftInFrame({ aircraftBounds: b }: Stats) {
  for (const edge of [b.left, b.right, b.top, b.bottom])
    expect(Math.abs(edge)).toBeLessThan(0.97);
  expect(b.far, "the aircraft is ahead of the camera").toBeLessThan(1);
}

/** Where a point in the world shows on the page, in pixels, and whether it is in view. */
export function onPage(page: Page, { camera }: Stats, point: Vector3) {
  const { width, height } = page.viewportSize()!;
  const { x, y, z } = point
    .clone()
    .applyMatrix4(new Matrix4().fromArray(camera.view))
    .applyMatrix4(new Matrix4().fromArray(camera.projection));
  return {
    x: ((1 + x) * width) / 2,
    y: ((1 - y) * height) / 2,
    visible: Math.abs(z) < 1 && Math.abs(x) < 0.96 && Math.abs(y) < 0.92,
  };
}

export function expectNoHorizontalScroll(page: Page) {
  return expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
}

/** The rendered scene alone, reduced to 32 × 24 RGB values so lighting changes show and noise does not. */
export async function sceneSamples(
  page: Page,
  clip?: { x: number; y: number; width: number; height: number },
) {
  const screenshot = await page.screenshot({
    clip,
    style:
      "#experience > :not(#scene), body > :not(#experience) {visibility:hidden!important}",
  });
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const ctx = new OffscreenCanvas(32, 24).getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, 32, 24);
    return Array.from(ctx.getImageData(0, 0, 32, 24).data).filter(
      (_, i) => i % 4 !== 3,
    );
  }, screenshot.toString("base64"));
}

/** Mean absolute difference per RGB channel, on a 0–255 scale. */
export function rgbDifference(before: number[], after: number[]) {
  return (
    after.reduce((sum, value, i) => sum + Math.abs(value - before[i]), 0) /
    after.length
  );
}

/** Starts a second, hand-driven Simulation from the production chunk on a page whose own renderer is
 * switched off by ?fallback, and returns a handle to it with its frame loop stopped. Tests reach its
 * private members as `sim["name"]`, which TypeScript allows and still checks. */
export async function startProbe(page: Page, seed = 42) {
  const [module] = await Promise.all([
    page.waitForRequest(simulationModule),
    page.goto(`./?seed=${seed}`),
  ]);
  await page.goto(`./?seed=${seed}&fallback`);
  await page.locator(".fallback-mode").waitFor();
  return page.evaluateHandle(async (url) => {
    const { Simulation }: typeof import("../src/simulation/simulation") =
      await import(url);
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0";
    document.body.append(host);
    const sim = await Simulation.create(host, true, "survey");
    cancelAnimationFrame(sim["frame"]);
    while (!sim.stats().skyReady)
      await new Promise((resolve) => setTimeout(resolve, 50));
    return sim;
  }, module.url());
}

/** Buttons on screen whose accessible name leaves out words they show, which voice control needs. */
export const misnamed = (page: Page) =>
  page.evaluate(() => {
    const words = (text: string) =>
      text
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu)
        ?.join(" ") ?? "";
    return Array.from(
      document.querySelectorAll<HTMLElement>("button[aria-label]"),
    )
      .filter((button) => button.checkVisibility())
      .map((button) => {
        const seen = Array.from(button.querySelectorAll<HTMLElement>("*"))
          .concat(button)
          .filter((el) => !el.closest("[aria-hidden]") && el.checkVisibility())
          .flatMap((el) => Array.from(el.childNodes))
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => words(node.textContent!));
        return { name: button.ariaLabel!, seen: seen.filter(Boolean) };
      })
      .filter(({ name, seen }) => !seen.every((t) => words(name).includes(t)));
  });
