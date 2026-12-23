import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { drainage, traceStreams } from "../src/simulation/land/cascades";
import { Flight } from "../src/simulation/flight/flight";
import { Watershed } from "../src/simulation/land/hydrology";
import { Leader, Lightning } from "../src/simulation/sky/lightning";
import {
  dispersionKernel,
  kernelResponse,
} from "../src/simulation/water/live-water";
import {
  FLASH_INTERVAL,
  flashLight,
  StormCycle,
} from "../src/simulation/sky/storm-cycle";
import { terrainHeight, WORLD_SIZE } from "../src/simulation/inlet/terrain";
import { seededRandom } from "../src/simulation/math";
import { ValleyWind } from "../src/simulation/inlet/valley-wind";

const DT = 1 / 60;

test("a storm gathers, rains, breaks and leaves the land wet before it clears", () => {
  const storm = new StormCycle(4);
  assert.equal(storm.step(DT), false);
  storm.call();
  const phases = [storm.phase];
  let wetAtBreak = 0;
  for (let t = 0; t < 600 && storm.phase !== "clear"; t += DT) {
    storm.step(DT);
    for (const v of [storm.cover, storm.rain, storm.wet, storm.discharge])
      assert.ok(v >= 0 && v <= 1);
    if (storm.phase === phases.at(-1)) continue;
    phases.push(storm.phase);
    if (storm.phase === "afterglow") {
      wetAtBreak = storm.wet;
      assert.ok(storm.rain < 0.1, "the rain has stopped");
      assert.ok(storm.discharge > 0.3, "the falls outlast the rain");
    }
  }
  assert.deepEqual(phases, [
    "gathering",
    "downpour",
    "breaking",
    "afterglow",
    "clear",
  ]);
  assert.ok(wetAtBreak > 0.5);
});

test("the page opens at the end of a storm: one strike, then the sun within ten seconds", () => {
  const storm = new StormCycle(42);
  storm.arriveAtTheEnd();
  assert.equal(storm.active, false, "the button offers to call the rain");
  let strikes = 0,
    clearAt = 0;
  for (let t = 0; t < 14; t += DT) {
    if (storm.step(DT)) {
      strikes++;
      assert.ok(t > 1 && t < 2.6);
    }
    if (t < 2.5) assert.ok(storm.cover > 0.95 && storm.rain > 0.9);
    if (!clearAt && storm.cover < 0.35) clearAt = t;
  }
  assert.equal(strikes, 1);
  assert.ok(clearAt > 4 && clearAt < 10, `${clearAt} s`);
  assert.ok(storm.wet > 0.6 && storm.discharge > 0.6);

  const still = new StormCycle(42);
  still.arriveAtTheEnd(true);
  assert.equal(still.cover, 0);
  assert.ok(still.afterglow > 0.9);
});

test("calling and dismissing a storm never makes the weather jump", () => {
  const storm = new StormCycle(2);
  let previous = 0;
  for (let i = 0; i < 60 * 60; i++) {
    if (i % 400 === 0) storm.call();
    if (i % 400 === 230) storm.dismiss();
    storm.step(DT);
    assert.ok(Math.abs(storm.cover - previous) < 0.01);
    previous = storm.cover;
  }
});

test("lightning cannot flash fast enough to trigger photosensitive seizures", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const storm = new StormCycle(seed);
    storm.call();
    let last = -Infinity,
      strikes = 0;
    for (let t = 0; t < 120; t += DT)
      if (storm.step(DT)) {
        assert.ok(t - last > FLASH_INTERVAL - 2 * DT, `${t - last} s apart`);
        last = t;
        strikes++;
      }
    assert.ok(strikes >= 3, `seed ${seed} made ${strikes} strikes`);
  }
  // Each strike brightens once and then only fades.
  let falling = false,
    before = 0;
  for (let age = 0; age < 2; age += 0.002) {
    const light = flashLight(age);
    if (light < before) falling = true;
    else if (falling) assert.ok(light <= before);
    before = light;
  }
});

test("flashes keep their distance however quickly the leaders form, and only fade", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const lightning = new Lightning(new T.Scene(), null, seed, terrainHeight);
    lightning.brightness = 0.2;
    const random = seededRandom(seed);
    const origin = new T.Vector3();
    let last = -Infinity,
      next = 0,
      flashes = 0,
      before = 0,
      rises = 0,
      rising = false;
    // Declared outside the loop: a stroke's callback would otherwise see the time it was requested.
    let t = 0;
    for (; t < 40; t += DT) {
      if (t >= next) {
        origin.set(900 * random(), 1340, 900 * random());
        lightning.strike(origin, flashes % 3 === 2, () => {
          assert.ok(t - last > FLASH_INTERVAL - 2 * DT, `${t - last} s apart`);
          last = t;
          flashes++;
        });
        next = t + FLASH_INTERVAL;
      }
      lightning.step(DT);
      assert.ok(lightning.flash <= 0.2 + 1e-9);
      if (lightning.flash > before && !rising) rises++;
      rising = lightning.flash > before;
      before = lightning.flash;
    }
    assert.ok(flashes > 8);
    assert.ok(Math.abs(rises - flashes) <= 1, `${rises} rises`);
  }
});

test("a leader reaches the ground along one connected channel", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const leader = new Leader(
      new T.Vector3(300, 1400, -500),
      terrainHeight,
      seededRandom(seed),
    );
    while (!leader.advance(24));
    assert.ok(leader.ground > 0, `seed ${seed} never landed`);
    leader.parent.forEach((parent, i) => assert.ok(parent < i));
    const current = leader.current();
    let node = leader.ground;
    while (leader.parent[node] >= 0) {
      assert.equal(current[node], 1);
      node = leader.parent[node];
    }
    assert.equal(node, 0, "the channel leads back to the cloud");
    assert.ok(leader.x.length > leader.ground / 2);
  }
});

test("a crawler spreads under the cloud and never comes down", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const origin = new T.Vector3(300, 1070, -500);
    const leader = new Leader(origin, terrainHeight, seededRandom(seed), true);
    while (!leader.advance(24));
    assert.equal(leader.ground, -1);
    assert.ok(leader.y.every((y) => Math.abs(y - origin.y) < 260));
    const span = Math.max(...leader.x) - Math.min(...leader.x);
    assert.ok(span > 300, `seed ${seed} spans ${span} m`);
  }
});

test("every hillside drains to the water, and no water is lost on the way", () => {
  const n = 64;
  const heights = Float32Array.from({ length: n * n }, (_, i) =>
    terrainHeight(
      ((i % n) / (n - 1) - 0.5) * 9000,
      (Math.floor(i / n) / (n - 1) - 0.5) * 9000,
    ),
  );
  const network = drainage(heights, n);
  let collected = 0;
  for (let i = 0; i < n * n; i++) {
    let at = i,
      steps = 0;
    while (network.receiver[at] >= 0) {
      at = network.receiver[at];
      assert.ok(++steps < n * n, "the drainage has a loop");
    }
    const [x, z] = [at % n, Math.floor(at / n)];
    assert.ok(
      heights[at] <= 0 || x % (n - 1) === 0 || z % (n - 1) === 0,
      "water ends in the inlet or leaves the map",
    );
    if (heights[i] <= 0) assert.equal(at, i, "the inlet drains nowhere");
    if (network.receiver[i] === -1) collected += network.area[i];
  }
  assert.equal(collected, n * n);
  const streams = traceStreams(network, n);
  assert.ok(streams.length > 5);
  for (const cells of streams)
    for (let k = 1; k < cells.length; k++) {
      assert.equal(network.receiver[cells[k - 1]], cells[k]);
      assert.ok(network.area[cells[k]] > network.area[cells[k - 1]]);
    }
});

test("the wave kernel ignores still water and makes long waves outrun short ones", () => {
  const kernel = dispersionKernel();
  assert.ok(Math.abs(kernelResponse(kernel, 0)) < 1e-9);
  // Waves three to eight cells long travel within a fifth of their true speed, sqrt(g / k).
  for (const k of [0.8, 1.2, 1.5, 2]) {
    const ratio = Math.sqrt(kernelResponse(kernel, k) / k);
    assert.ok(Math.abs(ratio - 1) < 0.2, `k=${k}: ${ratio}`);
  }
  let speed = Infinity;
  for (const k of [0.8, 1.2, 1.6, 2, 2.4]) {
    const next = Math.sqrt(kernelResponse(kernel, k)) / k;
    assert.ok(next < speed);
    speed = next;
  }
  // The solver is stable while w * dt stays under 2 for the shortest wave.
  assert.ok(
    Math.sqrt((9.81 / 0.8) * kernelResponse(kernel, Math.PI) * Math.SQRT2) *
      DT <
      2,
  );
});

test("rain tops up watered ground without counting as water the pilot released", () => {
  const watershed = new Watershed();
  watershed.rain(1);
  assert.ok(watershed.surface.every((v) => v === 0));
  watershed.deposit(-1400, 500, 100);
  for (let i = 0; i < 50; i++) watershed.step(0.2);
  const delivered = watershed.delivered;
  const total = () => watershed.surface.reduce((sum, v) => sum + v, 0);
  const before = total();
  watershed.rain(0.01);
  assert.ok(total() > before);
  assert.equal(watershed.delivered, delivered);
});

test("the autopilot stays clear of the terrain through a full storm", () => {
  const flight = new Flight();
  flight.enterInlet();
  flight.storm = 1;
  const n = 65;
  flight.valley = new ValleyWind(
    42,
    Float32Array.from({ length: n * n }, (_, i) =>
      terrainHeight(
        ((i % n) / (n - 1) - 0.5) * WORLD_SIZE,
        (Math.floor(i / n) / (n - 1) - 0.5) * WORLD_SIZE,
      ),
    ),
    new Uint8Array(n * n * 4),
    n,
  );
  let shaken = 0;
  const input = { roll: 0, pitch: 0, throttle: 0 } as Parameters<
    Flight["step"]
  >[1];
  for (let i = 0; i < 60 * 180; i++) {
    flight.step(DT, input);
    const { x, y, z } = flight.position;
    assert.ok(Number.isFinite(x + y + z));
    assert.ok(
      y - Math.max(0, terrainHeight(x, z)) > 50,
      `${y} m at ${i * DT}s`,
    );
    shaken = Math.max(shaken, Math.abs(flight.wind.y));
  }
  assert.ok(shaken > 1);
});
