import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { WORLD_SIZE } from "../src/simulation/inlet/terrain";
import { canopyFootprints } from "../src/simulation/land/canopy";

test("a tree's ground shadow extends away from the sun with no wrap at the map edge", () => {
  const tree = { x: -WORLD_SIZE / 2 + 12, z: 0, h: 55, r: 7 };
  const awayFromEdge = canopyFootprints(
    [tree],
    new T.Vector3(-1, 0.2, 0).normalize(),
  );
  const acrossEdge = canopyFootprints(
    [tree],
    new T.Vector3(1, 0.2, 0).normalize(),
  );
  const { width, height } = awayFromEdge.image;
  const row = (height / 2) * width;
  assert.ok(awayFromEdge.image.data[row + 5] > 0);
  assert.equal(acrossEdge.image.data[row + 5], 0);
  assert.equal(acrossEdge.image.data[row - 1], 0);
});
