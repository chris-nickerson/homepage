import test from "node:test";
import assert from "node:assert/strict";
import {
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Raycaster,
  Vector3,
} from "three";
import { terrainHeight, WORLD_SIZE } from "../src/simulation/inlet/terrain";
import { gridHeight } from "../src/simulation/land/height-grid";

test("detail boundaries interpolate the actual terrain mesh orientation and triangle diagonal", () => {
  const n = 16,
    g = new PlaneGeometry(WORLD_SIZE, WORLD_SIZE, n, n);
  g.rotateX(-Math.PI / 2);
  const positions = g.getAttribute("position");
  for (let i = 0; i < positions.count; i++)
    positions.setY(i, terrainHeight(positions.getX(i), positions.getZ(i)));
  const mesh = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
  mesh.updateMatrixWorld();
  const height = gridHeight(g);
  for (const [x, z] of [
    [130, 2300],
    [-950, 1833],
    [1117, -2673],
    [-700, -1300],
  ]) {
    const hit = new Raycaster(
      new Vector3(x, 5000, z),
      new Vector3(0, -1, 0),
    ).intersectObject(mesh)[0];
    const sample = height(x, z);
    assert.ok(hit);
    assert.ok(
      Math.abs(hit.point.y - sample) < 0.001,
      `${x},${z}: triangle ${hit.point.y}, sample ${sample}`,
    );
  }
});
