import test from "node:test";
import assert from "node:assert/strict";
import { groves } from "../src/simulation/inlet/groves";
import { terrainHeight, WORLD_SIZE } from "../src/simulation/inlet/terrain";
import { canPlantTree, landscapeMap } from "../src/simulation/inlet/landscape";
import { seededRandom } from "../src/simulation/math";

/** Close to 0, which would plant on bare ground too. */
const ROLL = 0.001;

test("trees cover the hillsides and leave the cliffs bare", () => {
  const random = seededRandom(937);
  const hillside: boolean[] = [];
  const cliff: boolean[] = [];
  for (let i = 0; i < 20000; i++) {
    const x = (random() - 0.5) * 11500;
    const z = (random() - 0.5) * 12500;
    const y = terrainHeight(x, z);
    if (y < 40 || y > 500) continue;
    const slope =
      Math.hypot(
        terrainHeight(x + 6, z) - terrainHeight(x - 6, z),
        terrainHeight(x, z + 6) - terrainHeight(x, z - 6),
      ) / 12;
    if (slope > 0.4 && slope < 0.5) hillside.push(canPlantTree(x, z, y, ROLL));
    if (slope > 1.3) cliff.push(canPlantTree(x, z, y, ROLL));
  }
  assert.ok(cliff.length > 100);
  assert.ok(!cliff.includes(true));
  assert.ok(hillside.filter(Boolean).length > 0.75 * hillside.length);
});

test("no tree stands in a grove, above the tree line or at the water's edge", () => {
  for (const { x, z, radius } of groves)
    for (let angle = 0; angle < 6; angle++)
      for (const r of [0, 0.5 * radius, 0.9 * radius]) {
        const px = x + r * Math.cos(angle);
        const pz = z + r * Math.sin(angle);
        assert.equal(canPlantTree(px, pz, terrainHeight(px, pz), ROLL), false);
      }
  const random = seededRandom(938);
  let shore = 0;
  let heights = 0;
  for (let i = 0; i < 20000; i++) {
    const x = (random() - 0.5) * 11500;
    const z = (random() - 0.5) * 12500;
    const y = terrainHeight(x, z);
    if (y >= 6 && y <= 1040) continue;
    if (y < 6) shore++;
    else heights++;
    assert.equal(canPlantTree(x, z, y, ROLL), false);
  }
  assert.ok(shore > 100 && heights > 100);
});

test("the map carries shade, forest cover, height and wind exposure", () => {
  const { map, wind } = landscapeMap(42);
  const alpha = map.image.data!.filter((_, i) => i % 4 === 3);
  const wrong = alpha.findIndex((value, i) => value !== wind.exposed[i]);
  assert.equal(wrong, -1, "the first cell that differs");
  const size = map.image.width;
  const cell = (metres: number) =>
    Math.round((metres / WORLD_SIZE + 0.5) * (size - 1));
  const at = (x: number, z: number) => {
    const i = 4 * (cell(z) * size + cell(x));
    return [...map.image.data!.subarray(i, i + 3)];
  };
  // A wooded hillside that faces away from the sun, and open water in the middle of the inlet.
  assert.ok(at(-2000, 4650).every((value) => value > 200));
  assert.ok(at(0, 0).every((value) => value < 50));
  // A sunny wood partway up a slope, where the three differ.
  const [shade, forest, height] = at(1575, 5008);
  assert.ok(shade < 50 && forest > 200 && height > 100 && height < 200);
  assert.ok(map.version > 0, "the map is never sent to the graphics card");
});
