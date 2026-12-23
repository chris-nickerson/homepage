import test from "node:test";
import assert from "node:assert/strict";
import { Group, Mesh, Raycaster, Scene, Vector3 } from "three";
import { inletSun, sunlightVisibility } from "../src/simulation/inlet/light";
import { createHeadwall } from "../src/simulation/land/headwall";
import { gridHeight } from "../src/simulation/land/height-grid";
import { WingVapor } from "../src/simulation/aircraft/wing-vapor";

test("the distant headwall dims the sun on low passes up the inlet", () => {
  const camera = new Vector3(300, 120, -5000);
  for (const low of [true, false]) {
    const wall = createHeadwall(inletSun, low);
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

test("sunbeams fade through a crest and clear the far side", () => {
  const camera = new Vector3(0, 90, 0);
  const ridge = (height: number) => (_x: number, z: number) =>
    z > -1400 && z < -900 ? height + (z * inletSun.y) / inletSun.z : 0;
  assert.equal(sunlightVisibility(camera, ridge(0)), 1);
  assert.ok(Math.abs(sunlightVisibility(camera, ridge(90)) - 0.5) < 1e-6);
  assert.equal(sunlightVisibility(camera, ridge(180)), 0);
  camera.z = -1450;
  assert.equal(sunlightVisibility(camera, ridge(180)), 1);
});

test("each length of vapor keeps the color and intensity it had at release", () => {
  const scene = new Scene();
  const trail = new WingVapor(scene);
  const mesh = scene.children[0] as Mesh;
  const jet = new Group();
  const wind = new Vector3(2, 0, -3);
  trail.update(jet, 0, 1, false, 1, wind);
  jet.position.z -= 4;
  trail.update(jet, 0.04, 0, false, 0, wind);
  const wake = mesh.geometry.getAttribute("emission");
  assert.ok(mesh.visible);
  assert.equal(wake.getZ(0), 0);
  assert.equal(wake.getZ(4), 1);
  assert.ok(wake.getY(4) > wake.getY(0));
  trail.clear();
  trail.update(jet, 1, 0, true, 0, wind);
  assert.equal(mesh.visible, false);
  assert.equal(mesh.geometry.drawRange.count, 0);
});
