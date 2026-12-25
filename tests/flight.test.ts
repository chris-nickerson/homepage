import test from "node:test";
import assert from "node:assert/strict";
import { PlaneGeometry } from "three";
import { type AircraftId, fleet } from "../src/fleet";
import { Flight, type FlightInput } from "../src/simulation/flight/flight";
import { FLOAT_HEIGHT } from "../src/simulation/flight/float-contact";
import { places, type PlaceId } from "../src/simulation/inlet/places";
import {
  riverCenter,
  terrainHeight,
  WORLD_SIZE,
} from "../src/simulation/inlet/terrain";
import { inletRoute } from "../src/simulation/inlet/routes";
import { ValleyWind } from "../src/simulation/inlet/valley-wind";
import { groves } from "../src/simulation/inlet/groves";
import { landscapeMap } from "../src/simulation/inlet/landscape";
import { gridPoint } from "../src/simulation/math";
import { gridHeight } from "../src/simulation/land/height-grid";
import { RainRun } from "../src/simulation/release/rain-run";

const ids = Object.keys(fleet) as AircraftId[];
const placeIds = Object.keys(places) as PlaceId[];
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

function approach(heading = 0, sink = -3) {
  const f = new Flight();
  f.assisted = false;
  f.heading = heading;
  f.position.set(0, 15, 0);
  f.velocity.set(Math.sin(heading) * 40, sink, -Math.cos(heading) * 40);
  f.throttle = 0.42;
  return f;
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
    turn.enterInlet(inletRoute(0).start);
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
  const grid = new PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  grid.rotateX(-Math.PI / 2);
  const points = grid.getAttribute("position");
  for (let i = 0; i < points.count; i++)
    points.setY(i, terrainHeight(points.getX(i), points.getZ(i)));
  const meshHeight = gridHeight(grid);
  f.surfaceHeight = meshHeight;
  let peak = 0;
  for (let i = 0; i < 60 * 30; i++) {
    const previous = f.position.y;
    assert.equal(f.step(dt, neutral), undefined);
    const { x, y, z } = f.position;
    peak = Math.max(peak, y);
    assert.ok(y >= Math.max(terrainHeight(x, z), meshHeight(x, z)) + 20);
    assert.ok(previous - y < 1);
  }
  assert.ok(peak > 3300);
  assert.ok(f.position.y < peak - 100);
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
  const { wind } = landscapeMap(42);
  for (const id of ids)
    for (const placeId of placeIds) {
      const place = places[placeId];
      const f = manual(id);
      f.valley = wind;
      f.enterManualApproach(placeId);
      for (let i = 0; i < 60 * 22 && !f.onWater; i++)
        f.step(dt, { ...neutral, pitch: f.position.y > 20 ? -1 : 1 });
      assert.ok(f.onWater && f.touchdownSink < 3, id);
      assert.equal(f.approach, undefined, id);
      fly(f, 7);
      assert.ok(
        Math.hypot(f.position.x - place.berth.x, f.position.z - place.berth.z) <
          450,
        id,
      );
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
    f.enterInlet(inletRoute(0).start);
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
      f.enterInlet(inletRoute(0).start, "turn");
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
  for (const id of ids) {
    const f = manual(id);
    f.wind.set(3, 0, -0.5);
    f.enterManualApproach("memory");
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

test("manual approaches touch the floats from any heading and settle without the altitude bounce", () => {
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const f = approach(heading);
    let touched = false;
    for (let i = 0; i < 60 * 40; i++) {
      f.step(dt, neutral);
      if (f.onWater) touched = true;
      if (touched) {
        assert.equal(f.onWater, true);
        assert.ok(f.position.y < 8);
        assert.ok(f.position.y > 5.4);
        assert.ok(f.velocity.y < 2);
      }
    }
    assert.ok(touched);
    assert.equal(f.landingCount, 1);
    assert.equal(f.throttle, 0);
    assert.ok(f.speed < 0.5);
    assert.ok(Math.abs(f.position.y - 6.6) < 0.15);
  }
});

test("a steep descent is caught without tunnelling or a launch back into the air", () => {
  const f = approach(0, -25);
  f.position.y = 8;
  for (let i = 0; i < 240; i++) {
    f.step(dt, { ...neutral, pitch: -1 });
    assert.ok(f.position.y > 5.4);
  }
  assert.equal(f.onWater, true);
  assert.equal(f.landingCount, 1);
  assert.ok(f.touchdownSink > 15);
  assert.ok(Math.abs(f.position.y - 6.6) < 0.2);
});

test("a takeoff accelerates on water, rotates, and climbs continuously without repositioning", () => {
  const f = approach();
  for (let i = 0; i < 1200; i++) f.step(dt, neutral);
  assert.equal(f.onWater, true);
  f.requestTakeoff();
  let prior = f.position.clone(),
    airborne = false;
  for (let i = 0; i < 1200; i++) {
    f.step(dt, neutral);
    assert.ok(f.position.distanceTo(prior) < 2);
    prior.copy(f.position);
    if (!f.onWater) airborne = true;
    if (airborne)
      assert.equal(
        f.onWater,
        false,
        "takeoff must not fall back onto its floats",
      );
  }
  assert.ok(airborne);
  assert.ok(f.position.y > 40);
  assert.equal(f.landingCount, 1);
});

test("the floats plane as soon as the throttle opens, before the engine has spooled up", () => {
  const slowed = (throttle: number) => {
    const f = approach();
    f.onWater = true;
    f.position.y = 6.6;
    f.velocity.set(0, 0, -20);
    f.setThrottle(throttle);
    f.power = 0;
    f.step(dt, neutral);
    assert.ok(f.power < 0.1);
    return 20 - f.speed;
  };
  assert.ok(slowed(1) < 0.7 * slowed(0.5));
});

test("the engine moves the aircraft, and the throttle sets how steeply it glides", () => {
  const starts: [string, (f: Flight) => void][] = [
    ["in the air", () => {}],
    ["on a practice approach", (f) => f.enterManualApproach("dock")],
    [
      "on the water",
      (f) => {
        f.onWater = true;
        f.position.y = FLOAT_HEIGHT;
        f.velocity.set(0, 0, 0);
      },
    ],
  ];
  for (const [place, enter] of starts) {
    const afterStep = (throttle: number, power: number) => {
      const f = approach();
      enter(f);
      f.setThrottle(throttle);
      f.power = power;
      f.step(dt, neutral);
      return f;
    };
    const closed = afterStep(0, 1);
    const open = afterStep(0.5, 0);
    assert.ok(
      closed.speed > open.speed,
      `${place}, a running engine must push harder than one still spooling up`,
    );
    if (!closed.onWater)
      assert.ok(
        closed.velocity.y < open.velocity.y,
        `${place}, closing the throttle must steepen the glide before the engine slows`,
      );
  }
});

test("a fast takeoff run stays on the water until the engine has spooled up", () => {
  const leavesWater = (power: number) => {
    const f = approach();
    f.onWater = true;
    f.position.y = FLOAT_HEIGHT;
    f.velocity.set(0, 0, -60);
    f.pitch = 0.1;
    f.requestTakeoff();
    f.power = power;
    f.step(dt, neutral);
    return !f.onWater;
  };
  assert.ok(!leavesWater(0), "it lifted off before the engine had spooled up");
  assert.ok(leavesWater(1), "it stayed on the water at full power");
});

test("the throttle keys and an abandoned takeoff follow the throttle, not the engine", () => {
  const afterKey = (key: number, power: number) => {
    const f = approach();
    f.setThrottle(0.5);
    f.power = power;
    f.step(dt, { ...neutral, throttle: key });
    return f.throttle;
  };
  assert.ok(
    afterKey(1, 0) > 0.5,
    "the = key must open the throttle from where it is, not from the engine's power",
  );
  assert.ok(
    afterKey(-1, 1) < 0.5,
    "the - key must close the throttle from where it is, not from the engine's power",
  );
  const f = approach();
  f.onWater = true;
  f.requestTakeoff();
  f.power = 1;
  f.setThrottle(0);
  assert.ok(
    !f.takingOff,
    "closing the throttle must abandon the takeoff before the engine slows",
  );
});

test("water taxi responds to steering and keeps the floats out of a bank", () => {
  const f = approach();
  f.onWater = true;
  f.position.y = 6.6;
  f.throttle = 0.3;
  f.velocity.set(0, 0, -4);
  for (let i = 0; i < 180; i++) f.step(dt, { ...neutral, roll: 1 });
  assert.ok(f.heading > 0.4);
  assert.ok(f.velocity.x > 0);
  let edge = 0;
  for (let x = 0; x < 2000; x += 2)
    if (terrainHeight(x, 0) > -0.4) {
      edge = x;
      break;
    }
  assert.ok(edge > 0);
  f.position.set(edge - 15, 6.6, 0);
  f.heading = Math.PI / 2;
  f.velocity.set(8, 0, 0);
  f.throttle = 0.5;
  for (let i = 0; i < 300; i++) f.step(dt, neutral);
  assert.equal(f.shoreBlocked, true);
  assert.ok(terrainHeight(f.position.x, f.position.z) < 0);
  assert.ok(f.position.y < 7);
});

test("advancing the power past 60% ends a practice approach", () => {
  for (const id of ids) {
    const f = manual(id);
    f.enterManualApproach("dock");
    f.setThrottle(0.6);
    fly(f, 1);
    assert.equal(f.approach, "dock", id);
    f.setThrottle(0.61);
    fly(f, dt);
    assert.equal(f.approach, undefined, id);
  }
});

test("moving to another place ends a practice approach", () => {
  const f = manual("survey");
  f.enterManualApproach("dock");
  f.enterInlet(inletRoute(0).start);
  assert.equal(f.approach, undefined);
  f.enterManualApproach("dock");
  f.enterRun(0, 300, 0);
  assert.equal(f.approach, undefined);
});

test("manual destination approaches leave a clear float-width water run beside the berths", () => {
  for (const id of placeIds) {
    const place = places[id];
    const flight = new Flight();
    flight.enterManualApproach(id);
    assert.equal(flight.assisted, false);
    assert.equal(flight.heading, 0);
    assert.ok(flight.velocity.z < 0 && flight.velocity.y < 0);
    assert.ok(flight.position.y > FLOAT_HEIGHT);
    assert.ok(flight.position.z > place.berth.z);
    for (let z = flight.position.z; z > place.berth.z - 450; z -= 5)
      for (const dx of [-10, 0, 10])
        assert.ok(
          terrainHeight(flight.position.x + dx, z) < -1,
          `${id}: shallow approach at ${z}`,
        );
  }
});

test("automatic flight remains finite and above the shared terrain for ten simulated minutes", () => {
  const f = new Flight();
  f.position.x = -270;
  let previous = f.position.clone();
  for (let i = 0; i < 60 * 600; i++) {
    f.step(dt, neutral);
    assert.ok(
      f.position.distanceTo(previous) < 10,
      "autopilot must not teleport at the end of the valley",
    );
    previous.copy(f.position);
    if (i % 60 === 0) {
      assert.ok(f.position.toArray().every(Number.isFinite));
      assert.ok(
        f.position.y >=
          Math.max(0, terrainHeight(f.position.x, f.position.z)) + 100,
        "the autopilot flies clear of the ground, not along the floor under it",
      );
      assert.ok(f.speed > 15 && f.speed < 150, `${f.speed}`);
    }
  }
});

test("crossing the world boundary, by air or water, cuts back to assisted flight", () => {
  const flying = manual("survey");
  flying.position.x = 6801;
  const taxiing = manual("survey");
  taxiing.position.set(riverCenter(-6800), FLOAT_HEIGHT, -6799.9);
  taxiing.velocity.set(0, 0, -12);
  taxiing.onWater = true;
  for (const f of [flying, taxiing]) {
    assert.equal(f.step(dt, neutral), "boundary-reset");
    assert.ok(f.assisted);
    assert.equal(f.onWater, false);
    assert.equal(f.step(dt, neutral), undefined);
  }
});

test("a run or a boundary cut starts in trim, so the first tick does not jolt the aircraft", () => {
  const { wind } = landscapeMap(42);
  for (const id of ids) {
    const entries = groves.map((_, i) => {
      const f = manual(id);
      f.valley = wind;
      new RainRun().start(f, i, false);
      return f;
    });
    const returned = manual(id);
    returned.valley = wind;
    returned.position.x = 6801;
    returned.step(dt, neutral);
    for (const f of [...entries, returned]) {
      const [first, second] = [0, 1].map(() => {
        const shown = f.quaternion.clone();
        f.step(dt, neutral);
        return shown.angleTo(f.quaternion);
      });
      assert.ok(first < second * 1.5 + 0.001, `${id}: ${first}, ${second}`);
    }
  }
});

test("the autopilot stays clear of the terrain through a full storm", () => {
  const flight = new Flight();
  flight.enterInlet(inletRoute(0).start);
  flight.storm = 1;
  const n = 65;
  flight.valley = new ValleyWind(
    42,
    Float32Array.from({ length: n * n }, (_, i) => {
      const { x, z } = gridPoint(i, n, WORLD_SIZE);
      return terrainHeight(x, z);
    }),
    n,
  );
  let shaken = 0;
  for (let i = 0; i < 60 * 180; i++) {
    flight.step(dt, neutral);
    const { x, y, z } = flight.position;
    assert.ok(Number.isFinite(x + y + z));
    assert.ok(
      y - Math.max(0, terrainHeight(x, z)) > 50,
      `${y} m at ${i * dt}s`,
    );
    shaken = Math.max(shaken, Math.abs(flight.wind.y));
  }
  assert.ok(shaken > 1);
});
