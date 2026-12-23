import test from "node:test";
import assert from "node:assert/strict";
import { Group, Mesh, Scene, Vector3 } from "three";
import { WingVapor } from "../src/simulation/aircraft/wing-vapor";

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
