import test from "node:test";
import assert from "node:assert/strict";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { canPlantTree, forestCover } from "../src/simulation/inlet/landscape";
import { seededRandom } from "../src/simulation/math";

test("skipping slope probes preserves seeded tree placement and clearing edges", () => {
  const random = seededRandom(937);
  for (let i = 0; i < 5000; i++) {
    const x = i % 2 ? -900 + random() * 170 : (random() - 0.5) * 11500;
    const z = i % 2 ? 2400 : (random() - 0.5) * 12500;
    const y = terrainHeight(x, z);
    const roll = random();
    const slope =
      Math.abs(terrainHeight(x + 12, z) - y) +
      Math.abs(terrainHeight(x, z + 12) - y);
    assert.equal(
      canPlantTree(x, z, y, roll),
      roll <= forestCover(x, z, y, slope / 17),
    );
  }
});
