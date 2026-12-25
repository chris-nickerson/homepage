import test from "node:test";
import assert from "node:assert/strict";
import { createAnnouncements } from "../src/page/announcements";
import { Flight } from "../src/simulation/flight/flight";
import { RainRun } from "../src/simulation/release/rain-run";
import { groves } from "../src/simulation/inlet/groves";
import { StormCycle } from "../src/simulation/sky/storm-cycle";

function visit() {
  const said: string[] = [];
  const flight = new Flight();
  const rainRun = new RainRun();
  const cycle = new StormCycle(1);
  const sim = {
    flight,
    rainRun,
    world: { storm: { cycle } },
    paused: false,
    landed: false,
  };
  const announcements = createAnnouncements((text) => said.push(text), {
    groveReached: () => said.push("chime"),
  });
  return {
    sim,
    announcements,
    /** What two redraws in a row say. */
    redraw() {
      announcements.update(sim);
      announcements.update(sim);
      return said.splice(0);
    },
  };
}

test("each grove is announced once a run, and again in a fresh run", () => {
  const { sim, redraw } = visit();
  const run = sim.rainRun;
  const water = (index: number) =>
    run.deposit(groves[index].x, groves[index].z, 180);
  for (let attempt = 0; attempt < 2; attempt++) {
    run.start(sim.flight, 0, true);
    assert.deepEqual(redraw(), []);
    water(0);
    assert.deepEqual(redraw(), ["chime", "The south meadow is taking root."]);
  }
  run.start(sim.flight, 1, false);
  assert.deepEqual(redraw(), []);
  water(1);
  assert.deepEqual(redraw(), ["chime", "The willow bank is taking root."]);
});

test("the opening storm passes in silence, and a called one is announced", () => {
  const { sim, announcements, redraw } = visit();
  const { cycle } = sim.world.storm;
  cycle.arriveAtTheEnd(false);
  assert.deepEqual(redraw(), []);
  cycle.call();
  announcements.stormToggled(sim);
  assert.deepEqual(redraw(), ["Rain’s on the way."]);
  sim.paused = true;
  cycle.dismiss();
  announcements.stormToggled(sim);
  assert.deepEqual(redraw(), ["Resume the simulation to clear the sky."]);
  sim.paused = false;
  assert.deepEqual(redraw(), []);
});

test("a landing has the last word when the weather changes with it", () => {
  const { sim, announcements, redraw } = visit();
  sim.world.storm.cycle.call();
  announcements.stormToggled(sim);
  sim.landed = true;
  sim.flight.landingCount = 1;
  assert.deepEqual(redraw(), [
    "Rain’s on the way.",
    "Soft landing · 0.0 m/s at touchdown",
  ]);
});
