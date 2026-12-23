import assert from "node:assert/strict";
import test from "node:test";
import { Box3, Vector3 } from "three";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { ValleyWind } from "../src/simulation/inlet/valley-wind";
import { Whale } from "../src/simulation/wildlife/whale";

test("the whale surfaces in open water on each route and stays down for a landing plane", () => {
  for (const seed of [42, 43, 44]) {
    const wind = new ValleyWind(
      seed,
      new Float32Array(4),
      new Uint8Array(16),
      2,
    );
    const whale = new Whale(wind, false);
    const overhead = new Vector3(0, 500, 0);
    const pools = new Set<number>();
    for (let time = 0; time < 600; time++) {
      whale.update(time, overhead);
      if (!whale.root.visible) continue;
      const { x, z } = whale.root.position;
      if (pools.has(x) || new Box3().setFromObject(whale.root, true).max.y < 10)
        continue;
      pools.add(x);
      assert.ok(terrainHeight(x, z) < -15);
      for (let dx = -80; dx <= 80; dx += 10)
        for (let dz = -80; dz <= 80; dz += 10)
          assert.ok(terrainHeight(x + dx, z + dz) < 0);
      whale.update(time, new Vector3(x, 8, z));
      assert.equal(whale.root.visible, false);
    }
    assert.ok(pools.size > 1, "the whale breaches again in a different spot");
  }
});
