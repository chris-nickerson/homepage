import test from "node:test";
import assert from "node:assert/strict";
import { Flight } from "../src/simulation/flight/flight";
import { groves } from "../src/simulation/inlet/groves";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { RainRun } from "../src/simulation/release/rain-run";
import { predictWaterImpact } from "../src/simulation/release/water-release";

test("a rain run only counts water that lands in the active grove", () => {
  const run = new RainRun(),
    f = new Flight();
  run.start(f, 0, true);
  run.deposit(0, 0, 1000);
  assert.equal(run.progress, 0);
  run.deposit(groves[1].x, groves[1].z, 1000);
  assert.equal(run.progress, 0);
  run.deposit(groves[0].x, groves[0].z, 90);
  assert.equal(run.progress, 0.5);
  run.start(f, 0, false);
  assert.equal(run.progress, 0.5, "retry retains useful water");
  run.deposit(groves[0].x, groves[0].z, 90);
  assert.equal(run.complete, true);
  run.stop();
  run.deposit(groves[0].x, groves[0].z, 900);
  assert.equal(run.delivered[0], 180);
  run.start(f, 0, true);
  assert.equal(run.progress, 0);
});

test("every rain approach is clear of terrain and offers a usable water window", () => {
  for (let i = 0; i < groves.length; i++) {
    const f = new Flight(),
      run = new RainRun();
    run.start(f, i, true);
    let aimed = 0;
    for (let j = 0; j < 30 * 60; j++) {
      f.step(1 / 60, { roll: 0, pitch: 0, throttle: 0 });
      run.update(f, predictWaterImpact);
      if (run.aimed) aimed++;
      assert.ok(f.position.y > terrainHeight(f.position.x, f.position.z));
    }
    assert.ok(
      aimed > 100,
      `grove ${i} needs over 1.6 s of release opportunity, got ${aimed / 60}`,
    );
    assert.equal(run.missed, true);
    const landing = predictWaterImpact(f.position, f.velocity, f.wind);
    assert.deepEqual(run.mark.toArray(), [landing.x, landing.y + 2, landing.z]);
  }
});
