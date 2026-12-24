import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { Flight } from "../src/simulation/flight/flight";
import { pressWake } from "../src/simulation/aircraft/wake";
import {
  dispersionKernel,
  kernelResponse,
  LiveWater,
} from "../src/simulation/water/live-water";

const DT = 1 / 60;

test("the wave kernel ignores still water and makes long waves outrun short ones", () => {
  const kernel = dispersionKernel();
  assert.ok(Math.abs(kernelResponse(kernel, 0)) < 1e-9);
  // Waves three to eight cells long travel within a fifth of their true speed, sqrt(g / k).
  for (const k of [0.8, 1.2, 1.5, 2]) {
    const ratio = Math.sqrt(kernelResponse(kernel, k) / k);
    assert.ok(Math.abs(ratio - 1) < 0.2, `k=${k}: ${ratio}`);
  }
  let speed = Infinity;
  for (const k of [0.8, 1.2, 1.6, 2, 2.4]) {
    const next = Math.sqrt(kernelResponse(kernel, k)) / k;
    assert.ok(next < speed);
    speed = next;
  }
  // The solver is stable while w * dt stays under 2 for the shortest wave.
  assert.ok(
    Math.sqrt((9.81 / 0.8) * kernelResponse(kernel, Math.PI) * Math.SQRT2) *
      DT <
      2,
  );
});

test("the water keeps every press of the floats and the whale in the longest frame", () => {
  const water = new LiveWater(true, new T.Texture());
  let made = 0;
  const press = water.press.bind(water);
  water.press = (...args) => {
    made++;
    press(...args);
  };
  const flight = new Flight();
  flight.onWater = true;
  flight.speed = 14;
  // The whale presses once a tick, and `simulation.ts` runs at most six ticks before a frame.
  for (let tick = 0; tick < 6; tick++) {
    pressWake(flight, water);
    water.press(0, 0, 1, 0);
    water.tick();
  }
  let kept = 0;
  const { uniforms } = water["material"];
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    render: () => (kept = Math.max(kept, uniforms.uCount.value)),
  } as unknown as T.WebGLRenderer;
  water.update(renderer, 0, 0, 0);
  assert.equal(kept, made);
});
