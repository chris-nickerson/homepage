import assert from "node:assert/strict";
import test from "node:test";
import { Group, Mesh, Vector3 } from "three";
import { createAirframe } from "../src/simulation/aircraft/airframe";
import { PropellerMotion } from "../src/simulation/aircraft/aircraft-motion";

const cruise = {
  steer: 0,
  bank: 0,
  stickPitch: 0,
  power: 0.65,
  speed: 53,
  loadFactor: 1,
  onWater: false,
  night: false,
  time: 0,
};

test("a right roll lifts the right aileron before the bank changes", () => {
  const airframe = createAirframe("test");
  const wing = airframe.wing(21, 3, 0, 0, airframe.cream, {
    braced: false,
    flaps: [21, 29],
    lightTips: true,
  });
  const tail = new Group();
  const rudder = new Group();
  const plane = airframe.finish(tail, [rudder], new Vector3());
  const hinges = plane.root.children.filter((c) => c.name === "Aileron");
  const flaps = plane.root.children.filter((c) => c.name === "Flap");
  assert.equal(hinges.length, 2);
  assert.equal(flaps.length, 2);
  plane.update(0.1, { ...cruise, steer: 1, stickPitch: 1, loadFactor: 2 });
  for (const hinge of hinges)
    assert.ok(hinge.rotation.x * hinge.position.x < 0);
  assert.ok(tail.rotation.x < 0 && rudder.rotation.y > 0);
  assert.ok(wing.morphTargetInfluences![0] > 0);
  assert.ok(flaps.every((f) => f.rotation.x === 0));
  plane.update(1, { ...cruise, speed: 32, power: 0.2 });
  assert.ok(flaps.every((f) => f.rotation.x > 0.35));
  plane.update(1, { ...cruise, onWater: true, steer: -1 });
  assert.ok(hinges.every((h) => Math.abs(h.rotation.x) < 0.01));
  assert.ok(rudder.rotation.y < -0.3);
});

test("propellers coast to a stop independently of display refresh rate", () => {
  const idle = { ...cruise, onWater: true, power: 0, speed: 0 };
  function coast(hz: number) {
    const shaft = new PropellerMotion("survey", 0);
    shaft.update(0, cruise);
    const initial = shaft.speed;
    for (let i = 0; i < hz; i++) shaft.update(1 / hz, idle);
    assert.ok(shaft.speed > 0 && shaft.speed < initial);
    return shaft;
  }
  const slow = coast(30);
  const fast = coast(144);
  assert.ok(Math.abs(slow.angle - fast.angle) < 1e-8);
  assert.ok(Math.abs(slow.speed - fast.speed) < 1e-8);
  for (let i = 0; i < 120; i++) slow.update(1 / 30, idle);
  assert.equal(slow.speed, 0);
  const stopped = slow.angle;
  slow.update(1 / 30, idle);
  assert.equal(slow.angle, stopped);
  slow.update(1 / 30, cruise);
  assert.ok(slow.speed > 0 && slow.speed < 100);
});

test("an aircraft cannot be finished without its wingtip lights", () => {
  const airframe = createAirframe("test");
  assert.throws(
    () => airframe.finish(new Group(), [], new Vector3()),
    /two wingtip lights/,
  );
});

test("the night lights follow the flexing tips and hold their phase on pause", () => {
  const airframe = createAirframe("test");
  airframe.wing(22, 3.3, 2.12, -1.1, undefined, {
    braced: true,
    lightTips: true,
  });
  const plane = airframe.finish(new Group(), [], new Vector3(0, 1, 2));
  const lamps = plane.root.getObjectByName("Navigation lights");
  assert.ok(lamps instanceof Mesh);
  assert.equal(lamps.visible, false);
  const night = { ...cruise, loadFactor: 2, night: true, time: 0.75 };
  plane.update(0.25, night);
  assert.equal(lamps.visible, true);
  const { lamps: positions, time } = lamps.material.uniforms;
  const [left, right] = positions.value;
  assert.equal(left.x, -11);
  assert.equal(right.x, 11);
  assert.ok(left.y > 2.12 + 11 * 0.014);
  assert.equal(right.y, left.y);
  assert.equal(time.value, 0.75);
  const paused = right.clone();
  plane.update(0, night);
  assert.ok(right.equals(paused));
  assert.equal(time.value, 0.75);
  plane.update(0, cruise);
  assert.equal(lamps.visible, false);
});
