import test from "node:test";
import assert from "node:assert/strict";
import { Raycaster, Vector3 } from "three";
import { inletSun, sunlightVisibility } from "../src/simulation/inlet/light";
import { WATER_SIZE, WORLD_SIZE } from "../src/simulation/inlet/terrain";
import { createHeadwall } from "../src/simulation/land/headwall";
import { gridHeight, omitLakeBed } from "../src/simulation/land/height-grid";

test("the distant headwall dims the sun on low passes up the inlet", () => {
  const camera = new Vector3(300, 120, -5000);
  for (const low of [true, false]) {
    const wall = createHeadwall({ value: 0 }, low);
    const height = gridHeight(wall.geometry, -Infinity);
    const hit = new Raycaster(camera, inletSun).intersectObject(wall)[0];
    assert.ok(hit);
    assert.ok(Math.abs(height(hit.point.x, hit.point.z) - hit.point.y) < 0.1);
    assert.equal(height(0, -7000), -Infinity);
    assert.ok(sunlightVisibility(camera, height, 21000) < 0.5);
    assert.equal(
      sunlightVisibility(new Vector3(30, 108, 2750), height, 21000),
      1,
    );
  }
});

test("the headwall goes dark with the rest of the inlet", () => {
  const night = { value: 0 };
  const { uniforms } = createHeadwall(night, true).material;
  night.value = 1;
  assert.equal(uniforms.uNight.value, 1);
});

test("the headwall leaves out what the water hides", () => {
  const { geometry } = createHeadwall({ value: 0 }, true);
  const drawn = geometry.getIndex()!.count;
  omitLakeBed(geometry, WATER_SIZE);
  assert.equal(geometry.getIndex()!.count, drawn);
});

test("sunbeams fade through a crest and clear the far side", () => {
  const camera = new Vector3(0, 90, 0);
  const edge = WORLD_SIZE / 2;
  const ridge = (height: number) => (_x: number, z: number) =>
    z > -1400 && z < -900 ? height + (z * inletSun.y) / inletSun.z : 0;
  assert.equal(sunlightVisibility(camera, ridge(0), edge), 1);
  assert.ok(Math.abs(sunlightVisibility(camera, ridge(90), edge) - 0.5) < 1e-6);
  assert.equal(sunlightVisibility(camera, ridge(180), edge), 0);
  camera.z = -1450;
  assert.equal(sunlightVisibility(camera, ridge(180), edge), 1);
});
