import test from "node:test";
import assert from "node:assert/strict";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { drainage, traceStreams } from "../src/simulation/land/cascades";

test("every hillside drains to the water, and no water is lost on the way", () => {
  const n = 64;
  const heights = Float32Array.from({ length: n * n }, (_, i) =>
    terrainHeight(
      ((i % n) / (n - 1) - 0.5) * 9000,
      (Math.floor(i / n) / (n - 1) - 0.5) * 9000,
    ),
  );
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
  for (const cells of streams)
    for (let k = 1; k < cells.length; k++) {
      assert.equal(network.receiver[cells[k - 1]], cells[k]);
      assert.ok(network.area[cells[k]] > network.area[cells[k - 1]]);
    }
});
