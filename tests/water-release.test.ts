import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, Scene, Vector3 } from "three";
import { Flight } from "../src/simulation/flight/flight";
import { groves } from "../src/simulation/inlet/groves";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { seededRandom } from "../src/simulation/math";
import {
  DROPS_PER_SECOND,
  predictWaterImpact,
  WaterRelease,
} from "../src/simulation/release/water-release";

const dt = 1 / 60;

function expectIdle(effect: WaterRelease, tick: () => void) {
  const { geometry } = effect.mesh;
  const buffer = geometry.getAttribute("position") as BufferAttribute;
  const { version } = buffer;
  for (let i = 0; i < 120; i++) tick();
  assert.equal(buffer.version, version);
  assert.equal(effect.mesh.visible, false);
  assert.equal(geometry.drawRange.count, 0);
}

test("water clears mid-drop and reuses the same buffer for the next pass", () => {
  const f = new Flight();
  f.position.set(0, 30, 0);
  let impacts = 0;
  const water = new WaterRelease(new Scene(), () => impacts++);
  const tick = () => water.update(dt, f.wind);
  const { geometry } = water.mesh;
  const buffer = geometry.getAttribute("position");
  expectIdle(water, tick);
  water.emit(1, f);
  tick();
  assert.equal(geometry.drawRange.count, DROPS_PER_SECOND);
  water.clear();
  expectIdle(water, tick);
  for (const count of [4, 18]) {
    water.emit(count / DROPS_PER_SECOND, f);
    tick();
    assert.ok(water.mesh.visible);
    assert.equal(geometry.drawRange.count, count);
    assert.equal(geometry.getAttribute("position"), buffer);
    for (let i = 0; i < 240; i++) tick();
    expectIdle(water, tick);
  }
  assert.equal(impacts, 22);
});

test("a continuous low pass only draws drops still in the air", () => {
  const f = new Flight();
  f.position.set(0, 12, 0);
  let impacts = 0;
  const water = new WaterRelease(new Scene(), () => impacts++);
  const tick = () => water.update(dt, f.wind);
  const capacity = water.mesh.geometry.getAttribute("position").count;
  for (let i = 0; i < 2 * capacity; i++) {
    water.emit(1 / DROPS_PER_SECOND, f);
    tick();
  }
  assert.equal(water.mesh.geometry.drawRange.count, 2 * capacity - impacts);
  for (let i = 0; i < 240; i++) tick();
  assert.equal(impacts, 2 * capacity);
  expectIdle(water, tick);
});

test("a sustained release at the flight ceiling reaches the inlet in full", () => {
  const f = new Flight();
  f.position.set(0, 2700, 0);
  f.velocity.set(0, 0, -50);
  f.wind.set(0, 0, 0);
  const aim = predictWaterImpact(f.position, f.velocity, f.wind);
  assert.equal(aim.y, 2);
  let impacts = 0;
  const water = new WaterRelease(new Scene(), () => impacts++);
  const tick = () => water.update(dt, f.wind);
  const seconds = 16;
  for (let i = 0; i < seconds * 60; i++) {
    water.emit(dt, f);
    tick();
  }
  assert.equal(impacts, 0);
  assert.equal(water.mesh.geometry.drawRange.count, seconds * DROPS_PER_SECOND);
  for (let i = 0; i < 25 * 60; i++) tick();
  assert.equal(impacts, seconds * DROPS_PER_SECOND);
  expectIdle(water, tick);
});

test("ballistic aiming reaches terrain and changes with wind and height", () => {
  const p = new Vector3(-900, 230, 3000),
    v = new Vector3(0, 0, -53);
  const calm = predictWaterImpact(p, v, new Vector3());
  const cross = predictWaterImpact(p, v, new Vector3(15, 0, 0));
  assert.ok(cross.x > calm.x + 10);
  assert.ok(calm.z < p.z - 50);
  assert.ok(Math.abs(calm.y - terrainHeight(calm.x, calm.z) - 2) < 0.01);
  const high = predictWaterImpact(
    p.clone().add(new Vector3(0, 150, 0)),
    v,
    new Vector3(),
  );
  assert.ok(high.z < calm.z);
});

test("released water lands where the aiming mark predicts", (t) => {
  const random = seededRandom(7);
  t.mock.method(Math, "random", random);
  const wind = new Vector3(6, 0, -3),
    f = new Flight();
  f.position.set(groves[0].x, 260, groves[0].z + 420);
  f.velocity.set(4, -1, -53);
  const predicted = predictWaterImpact(f.position, f.velocity, wind);
  const landed: [number, number][] = [];
  const water = new WaterRelease(new Scene(), (x, z) => landed.push([x, z]));
  for (let i = 0; i < 60; i++) water.emit(1 / 60, f);
  for (let i = 0; i < 60 * 25; i++) water.update(1 / 60, wind);
  assert.equal(landed.length, 230);
  const mean = (axis: 0 | 1) =>
    landed.reduce((sum, p) => sum + p[axis], 0) / landed.length;
  assert.ok(
    Math.abs(mean(0) - predicted.x) < 2,
    `x off by ${mean(0) - predicted.x}`,
  );
  assert.ok(
    Math.abs(mean(1) - predicted.z) < 2,
    `z off by ${mean(1) - predicted.z}`,
  );
  assert.ok(
    Math.hypot(predicted.x - f.position.x, predicted.z - f.position.z) > 100,
    "the water must travel, or agreement proves nothing",
  );
});
