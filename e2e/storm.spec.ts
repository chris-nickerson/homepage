import { expect, test } from "@playwright/test";
import {
  collectErrors,
  ready,
  rgbDifference,
  sceneSamples,
  startProbe,
  stats,
} from "./support";

test("the page opens as a storm breaks, and says nothing about it", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("./?seed=42");
  await ready(page);
  expect((await stats(page)).storm.rain).toBeGreaterThan(0.5);
  await expect(page.locator("#storm")).toHaveAccessibleName("Call the rain");
  const storm = await sceneSamples(page);
  await expect
    .poll(async () => (await stats(page)).storm.phase, { timeout: 30_000 })
    .toBe("afterglow");
  expect((await stats(page)).storm.strikes).toBe(1);
  expect(rgbDifference(storm, await sceneSamples(page))).toBeGreaterThan(15);
  await expect(page.locator("#toast")).toBeEmpty();
  expect(errors).toEqual([]);
});

test("resizing while a bolt shows keeps the scene on screen", async ({
  page,
}) => {
  const broken: string[] = [];
  page.on("console", (message) => {
    if (/framebuffer/i.test(message.text())) broken.push(message.text());
  });
  await page.goto("./?seed=42");
  await page.waitForFunction(
    () => (window.__AFTER_RAIN__?.stats().storm.strikes ?? 0) > 0,
    undefined,
    { polling: "raf", timeout: 30_000 },
  );
  // The bolt shows from about a quarter of a second after the strike is counted, and lands a third of a
  // second later. A new size then puts it out, so these sizes come while it grows, lands and goes.
  const { width, height } = page.viewportSize()!;
  for (let i = 1; i <= 6; i++) {
    await page.setViewportSize({ width: width - i * 20, height });
    await page.waitForTimeout(150);
  }
  expect(broken).toEqual([]);
  // A scene that is no longer drawn is black. Flashes come and go between two frames, so a comparison
  // with an earlier one would measure the lightning.
  const scene = await sceneSamples(page);
  const brightness =
    scene.reduce((sum, value) => sum + value, 0) / scene.length;
  expect(brightness).toBeGreaterThan(40);
});

test("opening the map over a paused storm leaves the storm as it was", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [before, after] = await probe.evaluate((sim) => {
    const look = () => ({
      sunlight: sim.world.sunlight.intensity,
      bolt: sim.world.storm.lightning.mesh.visible,
    });
    sim.world.storm.toggle();
    for (let i = 0; i < 60 * 120 && !sim.world.storm.lightning.lit; i++)
      sim.world.storm.step(1 / 60);
    sim.setPaused(true);
    const before = look();
    sim.setMap(true);
    sim.setMap(false);
    return [before, look()];
  });
  expect(before.bolt).toBe(true);
  expect(before.sunlight).toBeLessThan(1);
  expect(after).toEqual(before);
});

test("a flash that has been held still, hidden or dimmed never shows again", async ({
  page,
}) => {
  const probe = await startProbe(page);
  /** Every third stroke stays inside the cloud and reaches only 0.47. The others reach 0.76. */
  const BRIGHT = 0.4;
  /** Flies until a stroke is at its brightest, and returns the light the scene is drawn with. */
  const flash = () =>
    probe.evaluate((sim) => {
      const { storm } = sim.world;
      sim.setPaused(false);
      if (!storm.cycle.active) storm.toggle();
      for (let i = 0; i < 60 * 120; i++) {
        storm.step(1 / 60);
        const age = storm.lightning["strokeAge"];
        if (age > 0.03 && age < 0.04) break;
      }
      sim["render"]();
      return storm["inlet"].uniforms.uFlash.value;
    });
  const shown = () =>
    probe.evaluate((sim) => {
      sim.setPaused(false);
      sim["render"]();
      return sim.world.storm["inlet"].uniforms.uFlash.value;
    });

  // The visitor's own pause, then an open sheet.
  for (const pause of ["setPaused", "hold"] as const) {
    expect(await flash()).toBeGreaterThan(BRIGHT);
    const paused = await probe.evaluate((sim, pause) => {
      const light = sim.world.storm["inlet"].uniforms.uFlash;
      sim[pause](true);
      const still = light.value;
      sim.setMap(true);
      sim.setMap(false);
      sim[pause](false);
      return [still, light.value];
    }, pause);
    expect(paused, pause).toEqual([0, 0]);
    expect(await shown(), pause).toBe(0);
  }

  expect(await flash()).toBeGreaterThan(BRIGHT);
  await probe.evaluate((sim) => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, "hidden", {
        value: hidden,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    cancelAnimationFrame(sim["frame"]);
  });
  expect(await shown()).toBe(0);

  // WebKit updates a media query with the next frame.
  const nextFrame = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  const full = await flash();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await nextFrame();
  expect(await shown()).toBeLessThanOrEqual(full * 0.2 + 1e-9);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await nextFrame();
  expect(await shown()).toBeLessThanOrEqual(full * 0.2 + 1e-9);

  expect(await flash()).toBeGreaterThan(BRIGHT);
  await probe.evaluate((sim) => sim.setNight(true));
  expect(await shown()).toBe(0);

  expect(await flash()).toBeGreaterThan(BRIGHT);
  await probe.evaluate((sim) => sim.depart());
  expect(await shown()).toBe(0);

  // This may be a stroke that stays in the cloud, which reaches only 0.47.
  expect(await flash()).toBeGreaterThan(0.4);
  await page.setViewportSize({ width: 700, height: 900 });
  await nextFrame();
  expect(await shown()).toBe(0);
});

test("a bolt that the view has swung away from does not come back", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const swings = await probe.evaluate((sim) => {
    const { storm } = sim.world,
      camera = sim["camera"];
    let reflected = false;
    const reflect = sim.world.reflect;
    sim.world.reflect = () => {
      reflected = true;
      reflect();
    };
    sim.setPaused(false);
    sim["render"]();
    storm.toggle();
    // Frames on which the water would otherwise keep its last reflection.
    sim["frames"] = 1;
    const draw = (turn: number) => {
      reflected = false;
      camera.rotateY(turn);
      storm.step(1 / 60);
      sim["render"]();
      const { lit, mesh } = storm.lightning;
      return { lit, shown: mesh.visible, reflected };
    };
    /** Looks straight at a new bolt, turns away from it and turns back. */
    const swing = (turn: number) => {
      let landed = false;
      storm.onThunder = () => (landed = true);
      while (!landed) storm.step(1 / 60);
      camera.lookAt(storm.lightning.light);
      // The water follows every frame until the flash fades.
      for (let i = 0; i < 5; i++) draw(0);
      return [draw(0), draw(turn), draw(-turn)];
    };
    const halfWidth = Math.atan(1 / camera.projectionMatrix.elements[0]);
    // Just past the side of the view, still in front of the camera, and then right behind it.
    return [swing(halfWidth + 0.1), swing(Math.PI)];
  });
  for (const [struck, away, back] of swings) {
    expect(struck).toEqual({ lit: true, shown: true, reflected: false });
    expect(away).toEqual({ lit: false, shown: false, reflected: true });
    expect(back).toEqual({ lit: false, shown: false, reflected: false });
  }
});

test("dragging the view off a flash and back does not bring its light back", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [still, sideways, up] = await probe.evaluate((sim) => {
    const { storm } = sim.world;
    let now = 1000;
    const frame = () => {
      sim["animate"]((now += 1000 / 60));
      cancelAnimationFrame(sim["frame"]);
    };
    sim.setPaused(false);
    storm.toggle();
    /** The light on the cloud in each frame after a stroke, with the view dragged away and back in 0.2 s. */
    const flash = (yaw: number, tilt: number) => {
      let struck = false;
      // Cloud hides part of the light of a stroke that stays in it, so this waits for one to the ground.
      storm.onThunder = (_distance, _pan, strength) =>
        (struck = strength === 1);
      // Whole frames keep the camera up with the flight, so it isn't turning to catch up as the stroke lands.
      while (!struck) frame();
      return Array.from({ length: 30 }, (_, i) => {
        if (i < 12) {
          const way = i < 6 ? 1 / 6 : -1 / 6;
          sim.view.look.drag(yaw * way, tilt * way, 1 / 60);
        }
        frame();
        return storm["inlet"].uniforms.uFlash.value;
      });
    };
    return [flash(0, 0), flash(1, 0), flash(0, 0.5)];
  });
  expect(Math.max(...still)).toBeGreaterThan(0.5);
  expect(still[12]).toBeGreaterThan(0.05);
  expect(sideways.slice(6)).toEqual(Array(24).fill(0));
  expect(up.slice(6)).toEqual(Array(24).fill(0));
});

test("a stroke stays dark while the view turns quickly, whatever turns it", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [flying, ...moving] = await probe.evaluate((sim) => {
    const { storm } = sim.world;
    let now = 1000;
    /** Draws a frame, and returns how fast the view turned in it, in radians a second. */
    const frame = () => {
      const before = sim["camera"].quaternion.clone();
      sim["animate"]((now += 1000 / 60));
      cancelAnimationFrame(sim["frame"]);
      return before.angleTo(sim["camera"].quaternion) * 60;
    };
    const fly = (frames: number) => {
      for (let i = 0; i < frames; i++) frame();
    };
    /** The most light on the cloud in the quarter of a second after a stroke that lands now. */
    const flash = () => {
      storm.lightning["stroke"]();
      return Math.max(
        ...Array.from({ length: 15 }, () => {
          frame();
          // A second frame at the same instant tells nothing about the turn, and changes nothing.
          sim["animate"](now);
          cancelAnimationFrame(sim["frame"]);
          return storm["inlet"].uniforms.uFlash.value;
        }),
      );
    };
    /** Starts a move, waits until it turns the view quickly, and lands a stroke. */
    const during = (move: () => void) => {
      sim.input.roll = 0;
      fly(240);
      move();
      let speed = 0;
      for (let i = 0; i < 300 && speed < 0.45; i++) speed = frame();
      return { speed, light: flash() };
    };
    sim.setPaused(false);
    sim.selectAircraft("kestrel");
    sim.setPilot(true);
    fly(60);
    const flying = { speed: frame(), light: flash() };
    sim.view.look.drag(3, 0, 1);
    return [
      flying,
      during(() => sim.view.reset()),
      during(() => sim.toggleFlyby()),
      during(() => {
        sim.input.roll = 1;
        fly(120);
        sim.input.roll = -1;
      }),
      during(() => sim.setMap(true)),
    ];
  });
  expect(flying.speed).toBeLessThan(0.2);
  expect(flying.light).toBeGreaterThan(0.3);
  for (const { speed, light } of moving) {
    expect(speed).toBeGreaterThan(0.4);
    expect(light).toBe(0);
  }
});

test("a stroke stays dark while a closing sheet slides the scene back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const probe = await startProbe(page);
  const { slides, sliding, still } = await probe.evaluate((sim) => {
    const { storm } = sim.world,
      scene = document.querySelector<HTMLElement>("#scene")!;
    let now = 1000;
    /** The most light on the cloud in the quarter of a second after a stroke that lands now. */
    const flash = () => {
      storm.lightning["stroke"]();
      return Math.max(
        ...Array.from({ length: 15 }, () => {
          sim["animate"]((now += 1000 / 60));
          cancelAnimationFrame(sim["frame"]);
          return storm["inlet"].uniforms.uFlash.value;
        }),
      );
    };
    // The page slides its own scene, and only once a flight is ready.
    sim["host"] = scene;
    scene.hidden = false;
    document.querySelector("#experience")!.className = "flight-ready";
    document.querySelector<HTMLElement>('[data-open="about"]')!.click();
    for (const slide of scene.getAnimations()) slide.finish();
    document.querySelector<HTMLElement>("#about .close")!.click();
    sim.setPaused(false);
    const slides = scene.getAnimations();
    for (const slide of slides) slide.pause();
    const sliding = flash();
    for (const slide of slides) slide.finish();
    return { slides: slides.length, sliding, still: flash() };
  });
  // Where a closed sheet can't stay on top while it leaves, the scene is back at once.
  const slidesBack = await page.evaluate(() => CSS.supports("overlay", "auto"));
  expect(slides).toBe(slidesBack ? 1 : 0);
  if (slidesBack) expect(sliding).toBe(0);
  expect(still).toBeGreaterThan(0.3);
});

test("pausing and resuming never makes the storm run ahead of the clock", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [flown, passed] = await probe.evaluate((sim) => {
    let now = 1000;
    const frame = (ms: number) => {
      sim["animate"]((now += ms));
      cancelAnimationFrame(sim["frame"]);
    };
    sim.setPaused(false);
    frame(0);
    const { elapsed } = sim.stats();
    // A 240 Hz display, with a pause and a resume between every two frames.
    for (let i = 0; i < 60; i++) {
      sim.setPaused(true);
      sim.setPaused(false);
      frame(1000 / 240);
    }
    return [sim.stats().elapsed - elapsed, (now - 1000) / 1000];
  });
  expect(flown).toBeGreaterThan(passed - 0.05);
  expect(flown).toBeLessThan(passed + 0.02);
});

test("switching tabs quickly never makes the storm run ahead of the clock", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const [flown, passed] = await probe.evaluate((sim) => {
    let now = 1000;
    sim.setPaused(false);
    const { elapsed } = sim.stats();
    // Away and back again after every two frames.
    for (let i = 0; i < 60; i++) {
      for (const hidden of [true, false]) {
        Object.defineProperty(document, "hidden", {
          value: hidden,
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }
      for (let k = 0; k < 2; k++) {
        cancelAnimationFrame(sim["frame"]);
        sim["animate"]((now += 1000 / 120));
      }
    }
    cancelAnimationFrame(sim["frame"]);
    return [sim.stats().elapsed - elapsed, (now - 1000) / 1000];
  });
  expect(flown).toBeGreaterThan(0);
  expect(flown).toBeLessThan(passed + 0.02);
});

test("the water reflects a stroke in the frame that first shows it", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const frames = await probe.evaluate((sim) => {
    const { storm } = sim.world;
    let reflected = false;
    const reflect = sim.world.reflect;
    sim.world.reflect = () => {
      reflected = true;
      reflect();
    };
    sim.setPaused(false);
    sim["render"]();
    storm.toggle();
    let struck = false;
    storm.onThunder = () => {
      struck = true;
    };
    while (!struck) storm.step(1 / 60);
    // Frames on which the water would otherwise keep its last reflection.
    sim["frames"] = 1;
    return [0, 1, 2, 3, 4, 5].map(() => {
      reflected = false;
      sim["render"]();
      storm.step(1 / 60);
      return reflected;
    });
  });
  expect(frames).toEqual([true, true, true, false, false, false]);
});

test("rain gathers when it is called and clears when it is dismissed", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("./?seed=42");
  await ready(page);
  const storm = page.locator("#storm");
  await expect(storm).toHaveAccessibleName("Call the rain");
  await expect
    .poll(async () => (await stats(page)).storm.phase, { timeout: 30_000 })
    .toBe("afterglow");
  const calm = await sceneSamples(page);
  await storm.click();
  await expect(storm).toHaveAccessibleName("Clear the sky");
  await expect
    .poll(async () => (await stats(page)).storm.rain, { timeout: 60_000 })
    .toBeGreaterThan(0.7);
  expect(rgbDifference(calm, await sceneSamples(page))).toBeGreaterThan(20);
  await page.locator("#scene").focus();
  await page.keyboard.press("t");
  await expect(storm).toHaveAccessibleName("Call the rain");
  await expect
    .poll(async () => (await stats(page)).storm.phase, { timeout: 60_000 })
    .toBe("afterglow");
  expect(errors).toEqual([]);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("a storm waits for the visitor to resume", async ({ page }) => {
    await page.goto("./?seed=42");
    await ready(page);
    await page.locator("#storm").click();
    await expect(page.locator("#toast")).toContainText("Resume");
    expect((await stats(page)).storm.cover).toBe(0);
  });
});
