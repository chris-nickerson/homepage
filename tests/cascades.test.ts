import test from "node:test";
import assert from "node:assert/strict";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import {
  CELLS,
  drainage,
  EXTENT,
  traceStreams,
} from "../src/simulation/land/cascades";
import { gridPoint } from "../src/simulation/math";

test("every hillside drains to the water, and no water is lost on the way", () => {
  const n = CELLS;
  const heights = Float32Array.from({ length: n * n }, (_, i) => {
    const { x, z } = gridPoint(i, n, EXTENT);
    return terrainHeight(x, z);
  });
  const network = drainage(heights, n);
  let collected = 0;
  for (let i = 0; i < n * n; i++) {
    let at = i,
      steps = 0;
    while (network.receiver[at] >= 0) {
      at = network.receiver[at];
      assert.ok(++steps < n * n, "the drainage has a loop");
    }
    const [x, z] = [at % n, Math.floor(at / n)];
    assert.ok(
      heights[at] <= 0 || x % (n - 1) === 0 || z % (n - 1) === 0,
      "water ends in the inlet or leaves the map",
    );
    if (heights[i] <= 0) assert.equal(at, i, "the inlet drains nowhere");
    if (network.receiver[i] === -1) collected += network.area[i];
  }
  assert.equal(collected, n * n);
  const streams = traceStreams(network, n);
  assert.ok(streams.length > 5);
  const drawn = new Set<number>();
  for (const cells of streams) {
    for (let k = 1; k < cells.length; k++) {
      assert.equal(network.receiver[cells[k - 1]], cells[k]);
      assert.ok(network.area[cells[k]] > network.area[cells[k - 1]]);
    }
    const end = cells.at(-1)!;
    assert.ok(
      network.receiver[end] === -1 || drawn.has(end),
      "a stream reaches the water or joins one that is drawn",
    );
    for (const cell of cells) drawn.add(cell);
  }
});

test("water behind a ridge leaves by its one low pass", () => {
  // A hollow at 20 m inside a ridge at 100 m, with the inlet all around.
  const n = 9;
  const ridge = Array.from({ length: n * n }, (_, i) => {
    const x = i % n,
      z = Math.floor(i / n);
    const edge = Math.min(x, z, n - 1 - x, n - 1 - z);
    return edge === 0 ? 0 : edge === 1 ? 100 : 20;
  });
  const hollow = ridge.flatMap((height, i) => (height === 20 ? [i] : []));
  // One pass in the middle of each side.
  for (const pass of [13, 37, 43, 67]) {
    const heights = Float32Array.from(ridge);
    heights[pass] = 40;
    const { receiver } = drainage(heights, n);
    for (const start of hollow) {
      let at = start;
      while (heights[at] === 20) at = receiver[at];
      assert.equal(at, pass, `cell ${start} leaves by the pass`);
    }
  }
});
