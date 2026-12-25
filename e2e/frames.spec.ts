import { expect, test, type Page } from "@playwright/test";
import { startProbe } from "./support";

test.use({ viewport: { width: 1440, height: 900 } });

/** Starts a probe with `step(hz)`: one display frame at that rate, on a clock the test owns. */
async function startStepper(page: Page) {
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

test("the aircraft moves on every displayed frame at 60, 120 and 144 Hz", async ({
  page,
}) => {
  const stepper = await startStepper(page);
  const stationary = await stepper.evaluate(({ sim, step }) => {
    const frames: Record<number, number> = {};
    for (const hz of [60, 120, 144]) {
      // Settle on the new rate first; the measurement is of steady flight.
      step(hz);
      let previous = sim["aircraft"].root.position.clone();
      frames[hz] = 0;
      for (let i = 0; i < 240; i++) {
        step(hz);
        const position = sim["aircraft"].root.position;
        // NaN fails this test too: a pose that cannot be drawn is not motion.
        if (!(position.distanceTo(previous) >= 1e-7)) frames[hz]++;
        previous = position.clone();
      }
    }
    return frames;
  });
  expect(stationary, "frames that repeat the previous pose").toEqual({
    60: 0,
    120: 0,
    144: 0,
  });
  const inlet = await stepper.evaluate(({ sim }) => ({
    wind: sim.flight.valley === sim.world.wind,
    ground: sim.flight.surfaceHeight === sim.world.surfaceHeight,
  }));
  expect(inlet, "the flight has the inlet's wind and drawn ground").toEqual({
    wind: true,
    ground: true,
  });
});

test("a tab hidden during startup comes back to one frame loop", async ({
  page,
}) => {
  const probe = await startProbe(page);
  const frames = await probe.evaluate(async (sim) => {
    let count = 0;
    sim["animate"] = () => count++;
    // Startup queues the first frame, and a hidden tab holds it until the visitor returns.
    sim["frame"] = requestAnimationFrame(sim["animate"]);
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return count;
  });
  expect(frames, "draws in the first frame back").toBe(1);
});

test("the first approach in a newly chosen aircraft compiles no program", async ({
  page,
}) => {
  const stepper = await startStepper(page);
  const programs = await stepper.evaluate(({ sim, step }) => {
    sim.selectAircraft("marlin");
    sim.practiceLanding("dock");
    // Close to the water its reflection is in view, so every material is drawn.
    return [60, 40, 15].map((height) => {
      for (let i = 0; i < 10; i++) {
        sim.flight.position.y = height;
        sim["resetPresentation"]();
        step(60);
      }
      return sim.renderer.info.programs!.length;
    });
  });
  expect(programs, "programs at 60, 40 and 15 m").toEqual(
    programs.map(() => programs[0]),
  );
});

test("instruments keep time and engine pitch follows the pass through camera cuts", async ({
  page,
}) => {
  const stepper = await startStepper(page);
  const result = await stepper.evaluate(({ sim, step }) => {
    sim["render"] = () => {};
    sim.setPilot(true);
    let ticks = 0;
    sim.onInstruments = () => ticks++;
    for (let i = 0; i < 60 * 20; i++) step(60);
    const cadence = ticks;
    sim.toggleFlyby();
    const inbound = sim.flightSound().closingSpeed;
    for (let i = 0; i < 60 * 3; i++) step(60);
    const outbound = sim.flightSound().closingSpeed;
    sim.resetView();
    const chase = sim.flightSound().closingSpeed;
    sim.setMap(true);
    step(60);
    sim.flight.setThrottle(1);
    return {
      cadence,
      inbound,
      outbound,
      chase,
      map: sim.flightSound().closingSpeed,
      power: sim.flightSound().power,
    };
  });
  expect(Math.abs(result.cadence - 600)).toBeLessThanOrEqual(1);
  expect(result.inbound).toBeGreaterThan(20);
  expect(result.outbound).toBeLessThan(-10);
  expect(result.chase).toBe(0);
  expect(result.map).toBe(0);
  expect(result.power, "the engine lags behind the throttle").toBeLessThan(1);
});

test("a cut draws the aircraft at its new place on the first frame", async ({
  page,
}) => {
  const stepper = await startStepper(page);
  const cuts = await stepper.evaluate(({ sim, step }) => {
    const gap = () =>
      sim["aircraft"].root.position.distanceTo(sim.flight.position);
    sim.startRainRun(0, true);
    step(60);
    sim.flight.position.x = 6801;
    // Two physics ticks, so the frame crosses the edge of the world and then draws.
    step(30);
    const boundary = {
      assisted: sim.flight.assisted,
      rainRun: sim.rainRun.active,
      accumulator: sim["accumulator"],
      gap: gap(),
    };
    sim.visit("dock");
    const visit = gap();
    sim.depart();
    const departure = gap();

    sim.setPaused(true);
    const before = sim["aircraft"].root.position.toArray();
    sim.view.look.drag(0.7, 0.2, 1);
    sim["updateCamera"](0, true);
    const orbited = sim["aircraft"].root.position.toArray();
    sim.setMap(true);
    const mapped = sim["aircraft"].root.position.toArray();
    return { boundary, visit, departure, before, orbited, mapped };
  });
  expect(cuts.boundary, "the edge of the world ends the rain run").toEqual({
    assisted: true,
    rainRun: false,
    accumulator: 0,
    gap: 0,
  });
  expect(cuts.visit).toBe(0);
  expect(cuts.departure).toBe(0);
  expect(cuts.orbited, "orbiting leaves a paused aircraft").toEqual(
    cuts.before,
  );
  expect(cuts.mapped, "the map leaves a paused aircraft").toEqual(cuts.before);
});

test("resolution changes preserve the paused lens and draw the first resized frame", async ({
  page,
}) => {
  const stepper = await startStepper(page);
  const result = await stepper.evaluate(({ sim, step }) => {
    sim.setPilot(true);
    sim.toggleFlyby();
    sim.setPaused(true);
    const lens = sim["camera"].fov;
    sim.setQuality("low");
    const pausedLens = sim["camera"].fov;
    sim.setQuality("auto");
    sim.setPaused(false);
    const initial = sim.renderer.getPixelRatio();
    sim["adaptiveQuality"].nextRatio = () => initial * 0.8;
    step(60);
    const gl = sim.renderer.getContext();
    const pixel = new Uint8Array(4);
    gl.readPixels(100, 100, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return {
      lens,
      pausedLens,
      initial,
      ratio: sim.renderer.getPixelRatio(),
      color: pixel[0] + pixel[1] + pixel[2],
    };
  });
  expect(result.pausedLens).toBe(result.lens);
  expect(result.ratio).toBeLessThan(result.initial);
  expect(result.color).toBeGreaterThan(0);
});

test("GPU timings are measured, slow ones lower the pixel ratio, and it can rise again", async ({
  page,
}) => {
  const stepper = await startStepper(page);
  const gpu = await stepper.evaluate(async ({ sim, step }) => {
    const gl = sim.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    // Query results only become available between tasks, so let the page breathe between frames.
    for (let i = 0; i < 30; i++) {
      step(60);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return {
      renderer: info
        ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
        : "",
      timerQueries: !!gl.getExtension("EXT_disjoint_timer_query_webgl2"),
      measured: sim["renderMetrics"].gpu(),
    };
  });
  expect(gpu.renderer, "the browser names its GPU").not.toBe("");
  expect(gpu.renderer, "the suite needs a hardware GPU").not.toMatch(
    /SwiftShader|llvmpipe|softpipe|Microsoft Basic Render|software/i,
  );
  // Where the context offers timer queries they must report; without them adaptive quality uses frame times alone.
  expect(gpu.measured !== null, "timer queries report GPU time").toBe(
    gpu.timerQueries,
  );

  const ratios = await stepper.evaluate(({ sim, step }) => {
    // Frames cost nothing here; the injected timings decide.
    sim["render"] = () => {};
    const base = sim.renderer.getPixelRatio();
    sim["renderMetrics"].gpu = () => ({ medianMs: 30, p95Ms: 32 });
    for (let i = 0; i < 9 * 60; i++) step(60);
    const lowered = sim.renderer.getPixelRatio();
    sim["adaptiveQuality"].nextRatio = (_, base) => base;
    step(60);
    return { base, lowered, raised: sim.renderer.getPixelRatio() };
  });
  expect(ratios.lowered).toBeLessThan(ratios.base);
  expect(ratios.raised).toBe(ratios.base);
});
