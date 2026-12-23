import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Flight } from "../src/simulation/flight/flight";
import { landscapeMap } from "../src/simulation/land/landscape";

const sun = new Vector3(-0.78, 0.38, -0.36).normalize();

test("the same terrain shelters the landing water and produces rising air on its windward slope", () => {
  const { wind } = landscapeMap(sun, 42);
  assert.ok(wind.exposure(-180, 1700) < 0.1);
  assert.ok(wind.exposure(350, 1700) > 0.9);
  const f = new Flight();
  f.valley = wind;
  f.position.set(1720, 150, 1750);
  f.sampleWind();
  assert.ok(f.wind.y > 1.25);
  assert.equal(f.wind.y, wind.lift(1720, 150, 1750));
  f.position.y = 900;
  f.sampleWind();
  assert.equal(f.wind.y, 0);
});
