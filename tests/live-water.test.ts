import test from "node:test";
import assert from "node:assert/strict";
import {
  dispersionKernel,
  kernelResponse,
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
