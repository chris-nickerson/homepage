import { expect, test, type Page } from "@playwright/test";
import { collectErrors, ready, stats, visit } from "./support";

async function expectSteering(page: Page, key: string, after: string) {
  await expect(page.locator("#scene"), after).toBeFocused();
  const { bank } = await stats(page);
  // A right bank is negative.
  const side = key === "d" ? -1 : 1;
  await page.keyboard.down(key);
  await expect
    .poll(async () => ((await stats(page)).bank - bank) * side, {
      message: `${key} banks the aircraft after ${after}`,
    })
    .toBeGreaterThan(0.05);
  await page.keyboard.up(key);
}

test("the keys go on flying the aircraft after a control is clicked", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("./?seed=42");
  await ready(page);
  await page.getByRole("button", { name: "Go flying", exact: true }).click();

  let key = "d";
  const steers = async (after: string) => {
    await expectSteering(page, key, after);
    key = key === "d" ? "a" : "d";
  };
  await page.locator("#sound").click();
  await steers("turning the sound on");
  await page.locator("#storm").click();
  await steers("calling the rain");
  await page.locator("#pause").click();
  await page.locator("#pause").click();
  await steers("pausing and resuming");
  await page.locator("#view").click();
  await page.locator("#view").click();
  await steers("closing the map");
  await page.locator("#postcard-camera").click();
  await page.getByRole("button", { name: "Close postcard" }).click();
  await steers("closing the postcard");
  await page.locator("#postcard-camera").click();
  await page.keyboard.press("Escape");
  await steers("dismissing the postcard with Escape");
  expect(errors).toEqual([]);
});

test("leaving the window lets go of the stick and the water", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.getByRole("button", { name: "Go flying", exact: true }).click();
  const water = page.locator("#water");
  await water.click();
  await expect(water).toHaveAttribute("aria-pressed", "true");
  const bank = async () => (await stats(page)).bank;
  await page.keyboard.down("d");
  await expect.poll(bank).toBeLessThan(-0.3);
  // The key comes up in another window, so this page never hears it.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(bank).toBeGreaterThan(-0.05);
  await expect(water).toHaveAttribute("aria-pressed", "false");
});

test("a control worked from the keyboard keeps its focus", async ({ page }) => {
  await page.goto("./?seed=42");
  await ready(page);
  for (const id of ["#sound", "#storm", "#night-flight", "#pause"]) {
    await page.locator(id).press("Enter");
    await expect(page.locator(id)).toBeFocused();
  }
});

test("an arrow key leaves an open map and the automatic flight alone", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  const view = page.locator("#view");
  await view.click();
  await page.keyboard.press("ArrowUp");
  await expect(view).toHaveAccessibleName("Back to flight");
  expect((await stats(page)).assisted).toBe(true);
  await view.click();
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await stats(page)).assisted).toBe(false);
});

test("a button that goes away hands focus to the flight", async ({ page }) => {
  await page.goto("./?seed=42");
  await ready(page);
  const scene = page.locator("#scene");
  await page.getByRole("button", { name: "Go flying", exact: true }).click();
  // Flyby is hidden while a sheet holds the flight.
  await page.locator("#flyby").press("c");
  await expect(page.locator("#postcard")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#postcard")).toBeHidden();
  await expect(scene).toBeFocused();

  await page.locator("#autopilot").press("Enter");
  await expect(page.locator("#autopilot")).toBeHidden();
  await expect(scene).toBeFocused();

  await visit(page, "dock");
  const leave = page.locator("#leave-place");
  await expect(leave).toBeVisible({ timeout: 60_000 });
  await leave.press("Enter");
  await expect(leave).toBeHidden();
  await expect(scene).toBeFocused();
});

test("a steering key let go while Command is down stops steering", async ({
  page,
}) => {
  await page.goto("./?seed=42");
  await ready(page);
  await page.getByRole("button", { name: "Go flying", exact: true }).click();
  const bank = async () => (await stats(page)).bank;
  await page.keyboard.down("d");
  await expect.poll(bank).toBeLessThan(-0.3);
  // macOS sends no keyup for a key released while Command is held.
  await page.keyboard.down("Meta");
  await page.keyboard.up("Meta");
  await expect.poll(bank).toBeGreaterThan(-0.05);
});

test("only a press on the backdrop closes a sheet", async ({ page }) => {
  await page.goto("./?seed=42&fallback");
  await page.getByRole("button", { name: "Meet Chris" }).click();
  const sheet = page.locator("#places");
  await expect(sheet).toBeVisible();
  const box = (await page.locator("#places-heading").boundingBox())!;
  const outside = { x: 5, y: 5 };
  // Selecting text can end past the edge of the sheet.
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(outside.x, outside.y, { steps: 4 });
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  await page.mouse.click(outside.x, outside.y);
  await expect(sheet).toBeHidden();
});
