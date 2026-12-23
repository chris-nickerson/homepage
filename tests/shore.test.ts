import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { shoreline } from "../src/simulation/land/shore";

test("shore foam follows a crossing at any corner and skips fully dry or submerged cells", () => {
  const grid = new T.PlaneGeometry(10, 10);
  grid.rotateX(-Math.PI / 2);
  const heights = grid.getAttribute("position");
  for (let mask = 0; mask < 16; mask++) {
    for (let i = 0; i < 4; i++) heights.setY(i, mask & (1 << i) ? 1 : -1);
    const coast = shoreline(
      grid,
      { value: new T.Vector2() },
      { value: 0 },
      { value: 0 },
    );
    const expected =
      mask === 0 || mask === 15 ? 0 : mask === 6 || mask === 9 ? 12 : 6;
    assert.equal(coast.geometry.index!.count, expected);
  }
});
