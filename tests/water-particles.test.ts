import assert from "node:assert/strict";
import test from "node:test";
import { BufferAttribute, Scene } from "three";
import { Flight } from "../src/flight";
import { WaterRelease, DROPS_PER_SECOND } from "../src/water-release";
import { SurfaceSpray } from "../src/surface-spray";

const dt = 1 / 60;

function expectIdle(effect: WaterRelease | SurfaceSpray, tick: () => void) {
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

test("float spray settles at rest and restarts on contact after a clear", () => {
  const f = new Flight();
  const spray = new SurfaceSpray(new Scene());
  const afloat = () => spray.update(dt, f, true);
  const { geometry } = spray.mesh;
  const buffer = geometry.getAttribute("position");
  expectIdle(spray, () => spray.update(dt, f, false));
  f.touchdownSink = 4;
  afloat();
  assert.ok(spray.mesh.visible);
  const impact = geometry.drawRange.count;
  for (let i = 0; i < 240; i++) afloat();
  spray.clear();
  expectIdle(spray, () => spray.update(dt, f, false));
  f.touchdownSink = 1;
  f.speed = 0;
  afloat();
  assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count < impact);
  assert.equal(geometry.getAttribute("position"), buffer);
  for (let i = 0; i < 120; i++) afloat();
  expectIdle(spray, afloat);
  f.speed = 20;
  afloat();
  assert.ok(spray.mesh.visible);
});

test("continuous release wraps the water buffer without losing or replaying low drops", () => {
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
  for (let i = 0; i < 240; i++) tick();
  assert.equal(impacts, 2 * capacity);
  expectIdle(water, tick);
});
