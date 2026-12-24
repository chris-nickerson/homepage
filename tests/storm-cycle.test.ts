import test from "node:test";
import assert from "node:assert/strict";
import {
  FLASH_INTERVAL,
  flashLight,
  StormCycle,
} from "../src/simulation/sky/storm-cycle";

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
  const weather = () => ({
    cover: storm.cover,
    rain: storm.rain,
    wet: storm.wet,
    discharge: storm.discharge,
  });
  let previous = weather();
  for (let i = 0; i < 60 * 60; i++) {
    if (i % 400 === 0) storm.call();
    if (i % 400 === 230) storm.dismiss();
    storm.step(DT);
    const now = weather();
    for (const key of ["cover", "rain", "wet", "discharge"] as const)
      assert.ok(
        Math.abs(now[key] - previous[key]) < 0.01,
        `${key} went from ${previous[key]} to ${now[key]}`,
      );
    previous = now;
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
