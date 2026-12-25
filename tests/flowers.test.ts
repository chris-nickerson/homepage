import assert from "node:assert/strict";
import test from "node:test";
import { Scene, Vector3, Mesh, InstancedBufferGeometry } from "three";
import { Flight } from "../src/simulation/flight/flight";
import {
  FlowerRelease,
  FLOWERS_PER_SECOND,
  predictFlowerImpact,
} from "../src/simulation/release/flowers";
import { inletRoute } from "../src/simulation/inlet/routes";
import { terrainHeight } from "../src/simulation/inlet/terrain";

const dt = 1 / 60;

function flowerRelease({
  scene = new Scene(),
  onImpact = (_x: number, _z: number) => {},
  heightAt = terrainHeight,
  waterLevel = 0.2,
} = {}) {
  return new FlowerRelease(scene, onImpact, heightAt, waterLevel);
}

test("a flower pass descending from a high summit reaches the inlet", () => {
  const f = new Flight();
  f.aircraftId = "kestrel";
  f.position.set(1756, 3271, -4071);
  f.velocity.set(-177, -27, -20);
  f.heading = Math.atan2(f.velocity.x, -f.velocity.z);
  f.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -f.heading);
  const guide = predictFlowerImpact(f.position, f.velocity, f.wind);
  assert.equal(guide.y, 0);
  const flowers = flowerRelease();
  for (let i = 0; i < 60; i++) {
    flowers.emit(dt, f);
    flowers.update(dt, f.wind, 0);
  }
  for (let i = 0; i < 600; i++) flowers.update(dt, f.wind, 0);
  assert.equal(flowers.bloomCount, FLOWERS_PER_SECOND * 2);
});

test("the flower guide tracks both streams in crosswind over water and land", () => {
  for (const start of [
    [30, 108, 2750],
    [-900, 260, 2820],
  ]) {
    const f = new Flight();
    f.enterInlet(start);
    f.wind.set(6, 0, -3);
    const center = new Vector3();
    let impacts = 0;
    const flowers = flowerRelease({
      onImpact: (x, z) => {
        center.x += x;
        center.z += z;
        impacts++;
      },
    });
    const guide = predictFlowerImpact(f.position, f.velocity, f.wind);
    assert.ok(guide.z < f.position.z - 50);
    assert.ok(guide.x > f.position.x + 6);
    assert.equal(guide.y, Math.max(0, terrainHeight(guide.x, guide.z)));

    for (let i = 0; i < 60; i++) {
      flowers.emit(dt, f);
      flowers.update(dt, f.wind, 0);
    }
    assert.equal(impacts, 0);
    for (let i = 0; i < 180; i++) flowers.update(dt, f.wind, 0);
    assert.equal(impacts, FLOWERS_PER_SECOND);
    assert.equal(flowers.bloomCount, impacts * 2);
    center.divideScalar(impacts);
    assert.ok(Math.hypot(center.x - guide.x, center.z - guide.z) < 2);
  }
});

test("a brief tap plants lilies and night mode lights them even while paused", () => {
  const scene = new Scene(),
    f = new Flight();
  const flowers = flowerRelease({
    scene,
    heightAt: () => -9,
    waterLevel: 0.6,
  });
  f.enterInlet(inletRoute(0).start);
  for (let tap = 1; tap <= 2; tap++) {
    flowers.emit(dt, f);
    for (let i = 0; i < 200; i++) flowers.update(dt, f.wind, 0);
    assert.equal(flowers.bloomCount, 2 * tap);
  }
  const ripple = scene.getObjectByName("Lily ripples")!;
  assert.equal(ripple.visible, false);
  flowers.update(0, f.wind, 1);
  assert.equal(ripple.visible, true);
  flowers.update(0, f.wind, 0);
  assert.equal(ripple.visible, false);
});

test("retry discards falling petals but preserves the planted garden until reset", () => {
  const scene = new Scene();
  const flowers = flowerRelease({ scene });
  const f = new Flight();
  f.enterInlet(inletRoute(0).start);
  for (let i = 0; i < 120; i++) {
    flowers.emit(dt, f);
    flowers.update(dt, f.wind, 0);
  }
  const planted = flowers.bloomCount;
  assert.ok(planted > 0);
  flowers.clearFalling();
  for (let i = 0; i < 120; i++) flowers.update(dt, f.wind, 1);
  assert.equal(flowers.bloomCount, planted);
  assert.ok(scene.children.some((child) => child.visible));
  flowers.clear();
  flowers.update(0, f.wind, 1);
  assert.equal(flowers.bloomCount, 0);
  assert.ok(scene.children.every((child) => !child.visible));
});

test("the garden reuses bounded patches rooted on the rendered hillside", () => {
  const scene = new Scene(),
    f = new Flight();
  let baseHeight = 160;
  const height = (x: number) => baseHeight + x * 0.17;
  const flowers = flowerRelease({ scene, heightAt: height });
  f.enterInlet([0, 180, 2750]);
  const meshCount = scene.children.length;
  for (let i = 0; i < 60 * 45; i++) {
    f.position.z -= 0.9;
    flowers.emit(dt, f);
    flowers.update(dt, f.wind, 0);
  }
  assert.equal(scene.children.length, meshCount);
  baseHeight += 12;
  flowers.refreshGround();
  const patches = scene.children.filter(
    (child): child is Mesh<InstancedBufferGeometry> =>
      child instanceof Mesh && child.frustumCulled && child.visible,
  );
  let drawn = 0;
  for (const { geometry } of patches) {
    const roots = geometry.getAttribute("planted");
    drawn += geometry.instanceCount;
    for (let i = 0; i < geometry.instanceCount; i++) {
      const root = new Vector3().fromBufferAttribute(roots, i);
      assert.ok(Math.abs(root.y - height(root.x)) < 0.001);
      assert.ok(geometry.boundingSphere!.containsPoint(root));
    }
  }
  assert.ok(drawn > 0 && drawn < flowers.bloomCount);
});
