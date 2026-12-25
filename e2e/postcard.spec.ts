import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { collectErrors, ready, stats } from "./support";

test("opening a postcard during a fly-in keeps the captured flight paused", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.locator('[data-visit="dock"]').press("Enter");
  await expect(page.locator("#travel-veil")).toHaveClass(/cover/);
  await page.keyboard.press("c");
  await expect(page.locator("#postcard")).toBeVisible();
  const { elapsed } = await stats(page);
  await page.clock.runFor(600);
  await expect(page.locator("#travel-veil")).not.toHaveClass(/cover/);
  expect(await stats(page)).toMatchObject({
    paused: true,
    arrival: null,
    elapsed,
  });
  await page.keyboard.press("Escape");
  await page.clock.runFor(100);
  await expect.poll(async () => (await stats(page)).paused).toBe(false);
});

test("a saved postcard contains the flight and closing it leaves the pilot’s pause choice alone", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("./?seed=42");
  await ready(page);
  const camera = page.getByRole("button", { name: "Take a postcard" });
  const print = page.locator("#postcard-print");
  await page.keyboard.press("c");
  await expect(print).toBeInViewport({ ratio: 1 });
  await expect(print).toHaveAccessibleName(/Survey Biplane.*Twilight/);
  expect((await stats(page)).paused).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await stats(page)).paused).toBe(false);

  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#night-flight").click();
  await camera.click();
  await expect(print).toBeInViewport({ ratio: 1 });
  await expect(print).toHaveAccessibleName(/Survey Biplane.*Night flight/);
  const save = page.getByRole("link", { name: "Save postcard" });
  await expect(save).toBeInViewport({ ratio: 1 });
  const pending = page.waitForEvent("download");
  await save.click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.jpg$/);
  const jpeg = await readFile(await download.path());
  expect([...jpeg.subarray(0, 3)]).toEqual([255, 216, 255]);
  const scene = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/jpeg;base64," + data;
    await image.decode();
    const ctx = new OffscreenCanvas(32, 32).getContext("2d")!;
    ctx.drawImage(image, 0, 0, 32, 32);
    const pixels = ctx.getImageData(6, 6, 20, 20).data;
    const light = pixels.filter((_, i) => i % 4 === 1);
    return {
      portrait: image.width < image.height,
      contrast: Math.max(...light) - Math.min(...light),
    };
  }, jpeg.toString("base64"));
  expect(scene.portrait).toBe(true);
  expect(
    scene.contrast,
    "a cleared WebGL buffer is flat black",
  ).toBeGreaterThan(10);
  await page.getByRole("button", { name: "Close postcard" }).click();
  expect((await stats(page)).paused).toBe(true);
  await page.goto("./?fallback");
  await expect(camera).toBeDisabled();
  expect(errors).toEqual([]);
});
