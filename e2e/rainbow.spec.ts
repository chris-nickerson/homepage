import { expect, test, type Page } from "@playwright/test";
import { MathUtils, Matrix4, Vector3 } from "three";
import { inletSun } from "../src/simulation/inlet/light";
import { collectErrors, onPage, ready, stats, type Stats } from "./support";

type Point = { x: number; y: number };

/** Mean RGB of a (2r + 1)-pixel square around each point of a screenshot. */
function sample(page: Page, png: Buffer, points: (Point & { r: number })[]) {
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const g = new OffscreenCanvas(image.width, image.height).getContext(
        "2d",
      )!;
      g.drawImage(image, 0, 0);
      return points.map(({ x, y, r }) => {
        const size = 2 * r + 1;
        const d = g.getImageData(
          Math.round(x) - r,
          Math.round(y) - r,
          size,
          size,
        );
        const mean = [0, 0, 0];
        for (let i = 0; i < d.data.length; i += 4)
          for (let c = 0; c < 3; c++) mean[c] += d.data[i + c] / (size * size);
        return mean;
      });
    },
    { data: png.toString("base64"), points },
  );
}

/** Points on the page along one flank of the primary bow, `clock` degrees round from its top: its red
 * and violet edges, the paler sky just inside it and Alexander's dark band outside it, then both edges
 * as calm water mirrors them. */
function flank(page: Page, now: Stats, clock: number) {
  const eye = new Vector3().setFromMatrixPosition(
    new Matrix4().fromArray(now.camera.view).invert(),
  );
  const antisolar = inletSun.clone().negate();
  const outward = new Vector3(0, 1, 0)
    .projectOnPlane(antisolar)
    .normalize()
    .applyAxisAngle(antisolar, MathUtils.degToRad(clock));
  const ray = (degrees: number) => {
    const angle = MathUtils.degToRad(degrees);
    return antisolar
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(outward, Math.sin(angle));
  };
  const sky = (degrees: number) =>
    onPage(page, now, ray(degrees).multiplyScalar(1000).add(eye));
  // The mirrored ray from the camera meets the water, which lies at height 0.
  const water = (degrees: number) => {
    const down = ray(degrees).multiply(new Vector3(1, -1, 1));
    return onPage(page, now, down.multiplyScalar(-eye.y / down.y).add(eye));
  };
  return {
    bow: {
      red: sky(42.1),
      violet: sky(40.7),
      inside: sky(38.5),
      band: sky(46),
    },
    reflection: { red: water(42.1), violet: water(40.7) },
  };
}

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

test("the primary bow and its reflection show in spectral order", async ({
  page,
}) => {
  const errors = collectErrors(page);
  // Hold the optics until the camera faces the bow, so only their arrival can repaint the still frame.
  const optics = Promise.withResolvers<void>();
  await page.route(/rainbow-worker/, async (route) => {
    await optics.promise;
    await route.continue();
  });
  await page.goto("./?seed=42");
  await ready(page);
  // The panorama repaints the paused frame when it lands; take the baseline after it.
  await page.waitForFunction(() => window.__AFTER_RAIN__!.stats().skyReady);
  // 1300 px of drag turns the camera 2.9 radians, from the clearing toward the antisolar point.
  await page.mouse.move(100, 450);
  await page.mouse.down();
  await page.mouse.move(1400, 450, { steps: 40 });
  await page.mouse.up();
  expect((await stats(page)).rainbow.presence).toBe(0);
  const before = await page.screenshot();
  optics.resolve();
  await page.waitForFunction(
    () => window.__AFTER_RAIN__!.stats().rainbow.presence === 1,
  );
  const now = await stats(page);
  const flanks = [-50, 50].map((clock) => flank(page, now, clock));
  const probe = flanks
    .map(({ bow }) => bow)
    .find((p) => Object.values(p).every((point) => point.visible));
  expect(probe, "a flank of the primary bow is on screen").toBeTruthy();
  const reflection = flanks
    .map(({ reflection }) => reflection)
    .find((p) => p.red.visible && p.violet.visible);
  expect(reflection, "a flank's reflection is on screen").toBeTruthy();
  const after = await page.screenshot();

  const sky = (p: Point) => ({ ...p, r: 2 }),
    water = (p: Point) => ({ ...p, r: 4 });
  const [red, violet, inside, band] = await sample(page, after, [
    sky(probe!.red),
    sky(probe!.violet),
    sky(probe!.inside),
    sky(probe!.band),
  ]);
  // The same frame before the optics arrived separates the shower's reflected light from the water beneath.
  const mirrored = [water(reflection!.red), water(reflection!.violet)];
  const [mirroredRed, mirroredViolet] = await sample(page, after, mirrored);
  const [plainRed, plainViolet] = await sample(page, before, mirrored);
  const added = (lit: number[], plain: number[]) =>
    lit.map((v, c) => v - plain[c]);
  const reflectedRed = added(mirroredRed, plainRed),
    reflectedViolet = added(mirroredViolet, plainViolet);
  const warmth = ([r, , b]: number[]) => r - b;
  const sum = (rgb: number[]) => rgb.reduce((a, b) => a + b);

  expect(
    warmth(red) - warmth(band),
    "red at 42° stands out from Alexander's band",
  ).toBeGreaterThan(8);
  expect(
    warmth(red) - warmth(violet),
    "violet lies inside red",
  ).toBeGreaterThan(12);
  expect(
    warmth(inside) - warmth(violet),
    "violet is bluer than the paler sky 2° inside it",
  ).toBeGreaterThan(2);
  expect(
    warmth(reflectedRed) - warmth(reflectedViolet),
    "the water mirrors the bow, red outside violet",
  ).toBeGreaterThan(0.5);
  expect(sum(reflectedRed), "the water reflects the red edge").toBeGreaterThan(
    6,
  );
  expect(
    sum(reflectedViolet),
    "the water reflects the violet edge",
  ).toBeGreaterThan(4);

  await page.locator("#night-flight").click();
  await page.waitForFunction(() => window.__AFTER_RAIN__!.stats().night);
  expect(
    (await stats(page)).rainbow.presence,
    "the bow goes out under the moon",
  ).toBe(0);
  expect(errors).toEqual([]);
});
