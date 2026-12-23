import test from "node:test";
import assert from "node:assert/strict";
import { Flight, type FlightInput } from "../src/simulation/flight/flight";
import { fleet, type AircraftId } from "../src/fleet";
import { places } from "../src/simulation/inlet/places";
import { landscapeMap } from "../src/simulation/land/landscape";
import {
  riverCenter,
  terrainHeight,
  terrainMeshHeight,
  WORLD_SIZE,
} from "../src/simulation/inlet/terrain";
import { Vector3 } from "three";

const ids = Object.keys(fleet) as AircraftId[];
const dt = 1 / 60;
const neutral = { pitch: 0, roll: 0, throttle: 0 };

function manual(id: AircraftId) {
  const f = new Flight();
  f.aircraftId = id;
  f.assisted = false;
  return f;
}

function fly(f: Flight, seconds: number, stick: Partial<FlightInput> = {}) {
  const input = { ...neutral, ...stick };
  for (let i = 0; i < Math.round(seconds / dt); i++)
    assert.equal(f.step(dt, input), undefined);
}

test("equal stick and power changes produce four distinct aircraft responses", () => {
  const [jet, biplane, courier, twin] = (
    ["kestrel", "survey", "alder", "marlin"] as const
  ).map((id) => {
    const f = manual(id);
    f.setThrottle(1);
    fly(f, 0.3, { roll: 1 });
    assert.ok(f.power > 0.65 && f.power < 1);
    assert.ok(f.heading > 0);
    return -f.bank;
  });
  assert.ok(jet > biplane && biplane > courier && courier > twin);
  const [survey, kestrel, alder, marlin] = (
    ["survey", "kestrel", "alder", "marlin"] as const
  ).map((id) => {
    const f = manual(id);
    f.setThrottle(1);
    fly(f, 20);
    assert.ok(Math.abs(f.position.y - 1080) < 4);
    return f.airspeed;
  });
  assert.ok(kestrel > marlin && marlin > alder && alder > survey);
});

test("climbs trade speed for altitude, and a sustained coordinated bank stays airborne", () => {
  for (const id of ids) {
    const up = manual(id),
      down = manual(id),
      turn = manual(id);
    fly(up, 4, { pitch: 0.85 });
    fly(down, 4, { pitch: -0.85 });
    assert.ok(up.position.y > down.position.y + 50, id);
    assert.ok(up.airspeed < down.airspeed - 10, id);
    turn.enterInlet();
    turn.assisted = false;
    fly(turn, 18, { roll: 1 });
    assert.ok(turn.loadFactor > 1.3, id);
    assert.ok(Math.abs(turn.loadFactor * Math.cos(turn.bank) - 1) < 0.05, id);
    assert.equal(turn.stall, 0, id);
    assert.ok(Math.abs(turn.position.y - 108) < 4 && !turn.onWater, id);
  }
});

test("a moving air mass carries the plane once while keeping its airspeed unchanged", () => {
  const calm = manual("survey"),
    cross = manual("survey");
  cross.wind.set(6, 0, -4);
  cross.velocity.add(cross.wind);
  fly(calm, 3);
  fly(cross, 3);
  const drift = cross.position.clone().sub(calm.position);
  assert.ok(drift.distanceTo(cross.wind.clone().multiplyScalar(3)) < 1e-6);
  assert.ok(Math.abs(calm.airspeed - cross.airspeed) < 1e-6);
  assert.ok(cross.speed > cross.airspeed);
});

test("switching from a fast jet to a floatplane retrims without a speed or altitude jump", () => {
  for (const id of ids.filter((id) => id !== "kestrel")) {
    const f = manual("kestrel");
    f.setThrottle(1);
    fly(f, 12);
    const y = f.position.y,
      velocity = f.velocity.clone();
    f.aircraftId = id;
    assert.deepEqual(f.velocity, velocity);
    fly(f, 3);
    assert.ok(Math.abs(f.position.y - y) < 2, id);
    assert.ok(f.airspeed < velocity.length(), id);
  }
});

test("a high pass clears the summit and the low-detail mesh, then descends smoothly", () => {
  const f = manual("kestrel");
  f.position.set(2870, 2690, -2600);
  f.setThrottle(1);
  const segments = 300;
  f.surfaceHeight = (x, z) =>
    terrainMeshHeight(x, z, segments, (index) =>
      terrainHeight(
        ((index % (segments + 1)) / segments - 0.5) * WORLD_SIZE,
        (Math.floor(index / (segments + 1)) / segments - 0.5) * WORLD_SIZE,
      ),
    );
  let peak = 0;
  for (let i = 0; i < 60 * 30; i++) {
    const previous = f.position.y;
    assert.equal(f.step(dt, neutral), undefined);
    const { x, y, z } = f.position;
    peak = Math.max(peak, y);
    assert.ok(y >= Math.max(terrainHeight(x, z), f.surfaceHeight(x, z)) + 20);
    assert.ok(previous - y < 1);
  }
  assert.ok(peak > 3300);
  assert.ok(f.position.y < peak - 100);
});

test("water taxi across the inlet boundary cuts back to assisted flight", () => {
  const f = manual("survey");
  f.position.set(riverCenter(-6800), 6.6, -6799.9);
  f.velocity.set(0, 0, -12);
  f.onWater = true;
  assert.equal(f.step(dt, neutral), "boundary-reset");
  assert.ok(f.assisted);
  assert.equal(f.onWater, false);
  assert.equal(f.step(dt, neutral), undefined);
});

test("a slow pull can stall, then releasing the stick and adding power restores control", () => {
  for (const id of ids) {
    const f = manual(id);
    f.setThrottle(0);
    let peak = 0;
    for (let i = 0; i < 60 * 24 && peak < 0.24; i++) {
      f.step(dt, { ...neutral, pitch: 1 });
      peak = Math.max(peak, f.stall);
    }
    assert.ok(peak >= 0.24, id);
    f.setThrottle(1);
    fly(f, 9);
    assert.equal(f.stall, 0, id);
    assert.ok(f.airspeed > 35 && Math.abs(f.velocity.y) < 1, id);
  }
});

test("every aircraft can flare, taxi to a story, and lift off in valley wind", () => {
  const { wind } = landscapeMap(
    new Vector3(-0.78, 0.38, -0.36).normalize(),
    42,
  );
  for (const id of ids)
    for (const place of Object.values(places)) {
      const f = manual(id);
      f.valley = wind;
      f.enterManualApproach(place.berth, place.x);
      for (let i = 0; i < 60 * 22 && !f.onWater; i++)
        f.step(dt, { ...neutral, pitch: f.position.y > 20 ? -1 : 1 });
      assert.ok(f.onWater && f.touchdownSink < 3, id);
      fly(f, 7);
      assert.ok(f.position.distanceTo(place.berth) < 450, id);
      assert.ok(f.speed < 12 && f.power < 0.01, id);
      f.requestTakeoff();
      for (let i = 0; i < 60 * 20; i++) {
        const position = f.position.clone();
        f.step(dt, neutral);
        assert.ok(f.position.distanceTo(position) < 4, id);
      }
      assert.ok(f.position.y > 40 && !f.onWater, id);
      assert.equal(f.landingCount, 1, id);
    }
});

test("entering the inlet starts aligned to the airflow, even in a crosswind", () => {
  for (const id of ids) {
    const f = manual(id);
    f.wind.set(3, 0, -1);
    f.enterInlet();
    f.assisted = false;
    assert.equal(f.velocity.x, 3);
    assert.equal(f.velocity.z, -54);
    f.step(dt, neutral);
    assert.ok(Math.abs(f.heading) < 0.0001, id);
  }
});

test("the opening bank starts in trim and crosswind changes drift without changing the turn", () => {
  for (const id of ids) {
    const calm = manual(id),
      windy = manual(id);
    windy.wind.set(3, 0, -1);
    for (const f of [calm, windy]) {
      f.enterInlet(undefined, "turn");
      const initial = f.quaternion.clone();
      assert.ok(Math.abs(f.heading) < 0.0001, id);
      fly(f, dt);
      assert.ok(initial.angleTo(f.quaternion) < 0.01, id);
      fly(f, 1);
    }
    assert.ok(windy.heading < -0.01, id);
    assert.ok(Math.abs(windy.heading - calm.heading) < 1e-6, id);
    assert.ok(
      Math.abs(windy.position.x - calm.position.x - 3 * (1 + dt)) < 1e-6,
      id,
    );
  }
});

test("crosswind approaches and liftoffs keep the nose moving smoothly", () => {
  const place = Object.values(places)[0];
  for (const id of ids) {
    const f = manual(id);
    f.wind.set(3, 0, -0.5);
    f.enterManualApproach(place.berth, place.x);
    const attitude = f.quaternion.clone();
    assert.equal(f.airspeed, f.velocity.distanceTo(f.wind));
    fly(f, dt);
    assert.ok(attitude.angleTo(f.quaternion) < 0.02, id);
    for (let i = 0; i < 25 * 60 && !f.onWater; i++) f.step(dt, neutral);
    assert.ok(f.onWater, id);
    fly(f, 4);
    f.requestTakeoff();
    for (let i = 0; i < 20 * 60 && f.onWater; i++) f.step(dt, neutral);
    assert.ok(!f.onWater, id);
    for (let i = 0; i < 60; i++) {
      attitude.copy(f.quaternion);
      f.step(dt, neutral);
      assert.ok(attitude.angleTo(f.quaternion) < 0.015, id);
    }
    const air = f.velocity.clone().sub(f.wind);
    assert.ok(Math.abs(Math.atan2(air.x, -air.z) - f.heading) < 0.0001, id);
  }
});
