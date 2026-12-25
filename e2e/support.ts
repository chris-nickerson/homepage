import { expect, type Page } from "@playwright/test";
import { Box3, Matrix4, Vector3 } from "three";
import { isJet } from "../src/fleet";
import type { FlightHook } from "../src/main";
import type { PlaceId } from "../src/simulation/inlet/places";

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
    (until) => window.__AFTER_RAIN__!.stats().elapsed > until,
    elapsed + seconds,
  );
}

/** Opens the list of places and chooses one to fly to. The flight cuts to its approach a moment later. */
export async function visit(page: Page, id: PlaceId) {
  await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
  await page.locator(`#places [data-visit="${id}"]`).click();
}

/** Waits for a guided arrival to touch the water at this place. */
export async function touchdown(page: Page, id: PlaceId) {
  await page.waitForFunction(
    (id) => {
      const arrival = window.__AFTER_RAIN__!.stats().arrival;
      return arrival?.place === id && arrival.stage === "water";
    },
    id,
    { timeout: 45_000 },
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

/** The key that moves focus to the next link. WebKit on macOS passes over links unless Option is held. */
export function tabKey(browserName: string) {
  return browserName === "webkit" && process.platform === "darwin"
    ? "Alt+Tab"
    : "Tab";
}

type TouchPoint = { x: number; y: number; id?: number };
type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

/** Multi-touch input through Chromium's DevTools protocol, which Playwright's touchscreen lacks.
 * A test that uses it skips itself in other browsers. */
export async function touchscreen(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: TouchType, touchPoints: TouchPoint[] = []) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
}

/** Where a point in the world shows, from -1 to 1 across the view, up it and into it. */
function project({ camera }: Stats, point: Vector3) {
  return point
    .clone()
    .applyMatrix4(new Matrix4().fromArray(camera.view))
    .applyMatrix4(new Matrix4().fromArray(camera.projection));
}

/** Where a point of the aircraft is in the world, given in metres to its right, above it and behind it.
 * The model is drawn larger than it was built, so the scale in its matrix is left out. */
export function onAircraft(
  { aircraft }: Stats,
  x: number,
  y: number,
  z: number,
) {
  const drawn = new Matrix4().fromArray(aircraft);
  return new Vector3(x, y, z).applyMatrix4(
    new Matrix4().extractRotation(drawn).copyPosition(drawn),
  );
}

/** The edges of a box round the aircraft, as projected, and the depth of its farthest corner. */
export function aircraftBounds(now: Stats) {
  const [nose, tail] = isJet(now.aircraftId) ? [-20, 16] : [-13, 13];
  const corners = [-23, 23].flatMap((x) =>
    [-8, 8].flatMap((y) =>
      [nose, tail].map((z) => project(now, onAircraft(now, x, y, z))),
    ),
  );
  const { min, max } = new Box3().setFromPoints(corners);
  return {
    left: min.x,
    right: max.x,
    top: max.y,
    bottom: min.y,
    far: max.z,
  };
}

/** Every edge of the aircraft's projected bounds lies inside the viewport. An aircraft behind the camera
 * projects there too, and only its depth gives it away. */
export function expectAircraftInFrame(now: Stats) {
  const b = aircraftBounds(now);
  for (const edge of [b.left, b.right, b.top, b.bottom])
    expect(Math.abs(edge)).toBeLessThan(0.97);
  expect(b.far, "the aircraft is ahead of the camera").toBeLessThan(1);
}

/** Where a point in the world shows on the page, in pixels, and whether it is in view. Its depth is below 1
 * ahead of the camera and above 1 behind it. */
export function onPage(page: Page, now: Stats, point: Vector3) {
  const { width, height } = page.viewportSize()!;
  const { x, y, z } = project(now, point);
  return {
    x: ((1 + x) * width) / 2,
    y: ((1 - y) * height) / 2,
    depth: z,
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

/** Hides everything but the rendered scene in a screenshot. */
export const sceneOnly =
  "#experience > :not(#scene), body > :not(#experience) {visibility:hidden!important}";

type Region = { x: number; y: number; width: number; height: number };

/** A picture, or a region of it, reduced to 32 × 24 RGB values so lighting changes show and noise does not. */
export function samples(page: Page, png: Buffer, region?: Region) {
  return page.evaluate(
    async ({ png, region }) => {
      const image = new Image();
      image.src = "data:image/png;base64," + png;
      await image.decode();
      const ctx = new OffscreenCanvas(32, 24).getContext("2d", {
        willReadFrequently: true,
      })!;
      ctx.imageSmoothingQuality = "high";
      const { x, y, width, height } = region ?? {
        x: 0,
        y: 0,
        width: image.width,
        height: image.height,
      };
      ctx.drawImage(image, x, y, width, height, 0, 0, 32, 24);
      return Array.from(ctx.getImageData(0, 0, 32, 24).data).filter(
        (_, i) => i % 4 !== 3,
      );
    },
    { png: png.toString("base64"), region },
  );
}

export async function sceneSamples(page: Page, clip?: Region) {
  return samples(page, await page.screenshot({ clip, style: sceneOnly }));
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

/** Starts a probe with `step(hz)`: one display frame at that rate, on a clock the test owns. */
export async function startStepper(page: Page) {
  const probe = await startProbe(page);
  return probe.evaluateHandle((sim) => {
    sim.setPaused(false);
    let clock = 1000;
    sim["last"] = clock;
    return {
      sim,
      step(hz: number) {
        clock += 1000 / hz;
        sim["animate"](clock);
        cancelAnimationFrame(sim["frame"]);
      },
    };
  });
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
