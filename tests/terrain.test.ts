import test from "node:test";
import assert from "node:assert/strict";
import { terrainHeight } from "../src/simulation/inlet/terrain";

test("detail boundaries interpolate the actual terrain mesh orientation and triangle diagonal", async () => {
  const {
    PlaneGeometry,
    Raycaster,
    Vector3,
    Mesh,
    MeshBasicMaterial,
    DoubleSide,
  } = await import("three");
  const { terrainMeshHeight, WORLD_SIZE } = await import(
    "../src/simulation/inlet/terrain"
  );
  const n = 16,
    g = new PlaneGeometry(WORLD_SIZE, WORLD_SIZE, n, n);
  g.rotateX(-Math.PI / 2);
  const positions = g.getAttribute("position");
  for (let i = 0; i < positions.count; i++)
    positions.setY(i, terrainHeight(positions.getX(i), positions.getZ(i)));
  const mesh = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
  mesh.updateMatrixWorld();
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
    const sample = terrainMeshHeight(x, z, n, (i) => positions.getY(i));
    assert.ok(hit);
    assert.ok(
      Math.abs(hit.point.y - sample) < 0.001,
      `${x},${z}: triangle ${hit.point.y}, sample ${sample}`,
    );
  }
});
