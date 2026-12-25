import { expect, test, type Page } from "@playwright/test";
import { ready, simulationModule, stats } from "./support";

function loseContext(page: Page) {
  return page.evaluate(() =>
    document
      .querySelector<HTMLCanvasElement>("#scene canvas")!
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context")!
      .loseContext(),
  );
}

test("a context lost during startup leaves the chart and the profile", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...options: unknown[]
    ) {
      // A browser may refuse another context after losing one.
      if (type === "webgl2" && "lostAt" in window) return null;
      const gl = getContext.call(
        this,
        type as "webgl2",
        ...options,
      ) as WebGL2RenderingContext | null;
      if (type === "webgl2") {
        this.addEventListener("webglcontextlost", () =>
          Object.assign(window, {
            lostWhileStarting: !window.__AFTER_RAIN__,
            lostAt: performance.now(),
          }),
        );
        setTimeout(() => gl?.getExtension("WEBGL_lose_context")?.loseContext());
      }
      return gl;
    } as typeof getContext;
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./");
  await expect(page.locator("#fallback-note")).toBeVisible();
  await expect(page.locator(".flight-chart")).toBeVisible();
  await expect(page.locator(".loading-screen")).toBeHidden();
  const lost = await page.evaluate(() => {
    const { lostWhileStarting, lostAt } = window as unknown as {
      lostWhileStarting: boolean;
      lostAt: number;
    };
    return { lostWhileStarting, settledMs: performance.now() - lostAt };
  });
  expect(lost.lostWhileStarting).toBe(true);
  expect(
    lost.settledMs,
    "the chart does not wait for the eight-second cap",
  ).toBeLessThan(7000);
  await expect(page.locator("#fallback-note")).toContainText(
    "Flying isn’t available right now.",
  );
  await expect(page.locator("#scene canvas")).toHaveCount(0);
  await expect(page.locator('[data-visit="memory"]')).toBeDisabled();
  expect(errors).toEqual([]);
});

test("losing the context in flight restores the static page and frees the renderer", async ({
  page,
}) => {
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "Go flying", exact: true }).click();
  await page.getByRole("button", { name: "Sound off" }).click();
  await expect(page.locator("#sound")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Night flight", exact: true }).click();
  await page.locator("#water").click();
  await page.locator("#pause").click();
  await expect(page.locator("#water")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#pause")).toHaveAccessibleName(
    "Resume simulation",
  );
  await page.locator("#scene").focus();
  const canvas = await page.evaluateHandle(() => {
    const canvas = document.querySelector("#scene canvas")!;
    return new WeakRef(canvas);
  });
  await loseContext(page);

  await expect(page.locator("#fallback-note")).toBeVisible();
  await expect(page.locator("#fallback")).toBeVisible();
  await expect(page.locator(".loading-screen")).toBeHidden();
  await expect(page.locator(".flight-chart")).toBeVisible();
  await expect(page.locator("#pause")).toHaveAccessibleName("Pause simulation");
  for (const id of ["water", "night-flight"])
    await expect(page.locator(`#${id}`)).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  for (const id of ["pause", "water", "sound", "night-flight", "quality"])
    await expect(page.locator(`#${id}`)).toBeDisabled();
  await expect(page.locator("#sound")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#sound")).toHaveAccessibleName("Sound off");
  await expect(page.locator("#pilot-power")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Get to know me" }),
    "focus moves off the removed scene",
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-visit="memory"]')).toBeDisabled();
  await page.locator('[data-story="memory"]').first().click();
  await expect(page.locator("#story")).toBeVisible();
  await expect(page.locator("#story-visit")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#world-status")).toHaveText("Static view");
  expect((await stats(page)).ready).toBe(false);
  await expect(page.locator("#scene canvas")).toHaveCount(0);

  await expect
    .poll(
      async () => {
        await page.requestGC();
        return canvas.evaluate((ref) => Boolean(ref.deref()));
      },
      { message: "nothing keeps the lost canvas alive" },
    )
    .toBe(false);
  await page.getByRole("button", { name: "About Chris" }).click();
  await expect(
    page.getByRole("heading", { name: "Hi, I’m Chris." }),
  ).toBeVisible();
});

test("an open sheet keeps keyboard focus when the graphics go", async ({
  page,
}) => {
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
  await page.locator('[data-visit="dock"]').focus();
  await loseContext(page);
  await expect(page.locator("#places .close")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#places")).toBeHidden();
});

for (const action of ["fly-in", "departure", "rain run"] as const)
  test(`losing the context during ${action} cancels the pending travel`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("./");
    await ready(page);
    let trigger;
    if (action === "rain run") {
      await page.locator("#help").click();
      await page.locator("#rain-invitation").click();
      trigger = page.locator("#start-run");
    } else {
      await page
        .getByRole("button", { name: "Meet Chris", exact: true })
        .click();
      trigger = page.locator('[data-visit="dock"]');
      if (action === "departure") {
        await trigger.click();
        trigger = page.locator("#leave-place");
      }
    }
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    const now = new Date();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(now.getTime() + 1000));
    // Fallback swaps the hook for a frozen snapshot, so keep hold of the live one.
    const hook = await page.evaluateHandle(() => window.__AFTER_RAIN__!);
    const live = () => hook.evaluate((flight) => flight.stats());
    const before = await live();
    await trigger.evaluate((button: HTMLButtonElement) => {
      button.click();
      document
        .querySelector<HTMLCanvasElement>("#scene canvas")!
        .getContext("webgl2")!
        .getExtension("WEBGL_lose_context")!
        .loseContext();
    });
    await expect(page.locator("#fallback-note")).toBeVisible();
    const stopped = await live();
    expect(stopped.paused).toBe(false);
    // Past the travel veil's delay, the move it scheduled must not run.
    await page.clock.runFor(500);
    await expect(page.locator("#travel-veil")).not.toHaveClass(/cover/);
    const after = await live();
    await hook.dispose();
    expect(after.elapsed).toBe(stopped.elapsed);
    if (action === "rain run") expect(after.rainRun).toBeNull();
    else expect(after.arrival?.place).toBe(before.arrival?.place);
    expect(errors).toEqual([]);
  });

test("a flight that fails to download does not blame the browser", async ({
  page,
}) => {
  await page.route(simulationModule, (route) => route.abort());
  await page.goto("./");
  const note = page.locator("#fallback-note");
  await expect(note).toContainText("Flying isn’t available right now.");
  await expect(note).not.toContainText("WebGL");
});

test("without WebGL the chart and the profile stand in for the flight", async ({
  playwright,
  baseURL,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "WebKit has no launch option that turns WebGL off",
  );
  const browser = await playwright.chromium.launch({
    args: ["--disable-webgl"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await page.goto(baseURL!);
    await expect(page.locator("#fallback-note")).toContainText("WebGL 2");
    await expect(page.locator("#fallback")).toBeVisible();
    await expect(page.locator(".loading-screen")).toBeHidden();
    await expect(page.locator(".flight-chart")).toBeVisible();
    for (const id of ["sound", "pause", "night-flight", "quality"])
      await expect(page.locator(`#${id}`)).toBeDisabled();
    await page.getByRole("button", { name: "About Chris" }).click();
    await expect(
      page.getByRole("heading", { name: "Hi, I’m Chris." }),
    ).toBeVisible();
  } finally {
    await browser.close();
  }
});
