import test from "node:test";
import assert from "node:assert/strict";
import { Mesh, Scene, Vector3 } from "three";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import {
  CELLS,
  createCascades,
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

test("in dry weather, each stream runs down to the water without a break", async () => {
  const scene = new Scene();
  const cascades = await createCascades(
    scene,
    terrainHeight,
    { uFlash: { value: 0 }, uStorm: { value: 0 } },
    async () => {},
  );
  const drawn = () =>
    scene.children.filter((mesh): mesh is Mesh => mesh.visible);
  cascades.update(0, 1, 0, 0);
  const [falls, ...others] = drawn();
  assert.equal(others.length, 0, "a storm draws the falls and streams as one");
  cascades.update(0, 0.03, 0, 0);
  assert.ok(falls.visible, "the falls are drawn until they run dry");
  cascades.update(0, 0, 0, 0);
  const [dry, ...rest] = drawn();
  assert.equal(rest.length, 0);
  assert.notEqual(dry, falls, "the falls stop when the water has gone");
  const position = dry.geometry.getAttribute("position");
  const rows = Array.from(dry.geometry.getIndex()!.array);
  const at = (row: number) => new Vector3().fromBufferAttribute(position, row);
  // Two triangles join each row of two vertices to the next.
  const streams: Vector3[][] = [];
  for (let i = 0; i < rows.length; i += 6) {
    const from = at(rows[i]);
    if (!streams.at(-1)?.at(-1)?.equals(from)) streams.push([from]);
    streams.at(-1)!.push(at(rows[i + 1]));
  }
  assert.equal(streams.length, 5);
  for (const stream of streams) {
    const from = `the stream from ${stream[0].x}, ${stream[0].z}`;
    // It lies on the ground, which has bumps between the cells of the network. Half the width of the
    // narrowest stream, 3.5 m, is still a bump. Most other falls climb more than that.
    let lowest = Infinity,
      length = 0;
    for (const [k, point] of stream.entries()) {
      lowest = Math.min(lowest, point.y);
      assert.ok(point.y < lowest + 3.5, `${from} climbs`);
      if (k) length += point.distanceTo(stream[k - 1]);
    }
    assert.ok(length > 300, `${from} is only ${length} m long`);
    const end = stream.at(-1)!;
    assert.ok(terrainHeight(end.x, end.z) <= 0, `${from} stops on land`);
  }
});
