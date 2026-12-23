import test from "node:test";
import assert from "node:assert/strict";
import { terrainHeight } from "../src/simulation/inlet/terrain";

test("the guided landing lanes clear the terrain and pier, and park beside a boarding deck", async () => {
  const { Scene, Raycaster, Vector3 } = await import("three");
  const { createBuildings } = await import("../src/simulation/land/buildings");
  const { places } = await import("../src/simulation/inlet/places");
  const scene = new Scene();
  const { roots } = createBuildings(scene);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));

  for (const [id, place] of Object.entries(places)) {
    const { x, z } = place.berth;
    const shore = Math.sign(place.x - x);
    function dockTop(dx: number, dz: number) {
      ray.ray.origin.set(x + dx, 100, z + dz);
      return ray.intersectObject(roots[id])[0]?.point.y ?? -Infinity;
    }
    // The scaled biplane has a 44 m wingspan and a 10.9 m outer float width.
    for (let dz = -14; dz <= 204; dz += 3) {
      for (let dx = -22; dx <= 22; dx += 2)
        assert.ok(
          terrainHeight(x + dx, z + dz) < -1,
          id + " crosses the shore",
        );
      for (const dx of [-5.5, -4.3, 0, 4.3, 5.5])
        assert.ok(dockTop(dx, dz) < 0, id + " pier overlaps the floats");
      for (let dx = 7; dx <= 22; dx++)
        assert.ok(
          dockTop(dx * shore, dz) < 4.4,
          id + " pier reaches the lower wing",
        );
    }
    for (const dz of [-8, 0, 8]) {
      const deck = dockTop(shore * 9, dz);
      assert.ok(
        deck > 0.5 && deck < 2,
        id + " has no boarding deck beside the floats",
      );
    }
  }
});
