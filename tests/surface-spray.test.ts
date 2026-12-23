import test from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import { SurfaceSpray } from "../src/simulation/aircraft/surface-spray";
import { Flight } from "../src/simulation/flight/flight";
import { expectIdle } from "./support";

const dt = 1 / 60;

test("float spray settles at rest and restarts on contact after a clear", () => {
  const f = new Flight();
  const spray = new SurfaceSpray(new Scene());
  const update = (onWater: boolean) => {
    f.onWater = onWater;
    spray.update(dt, f);
  };
  const afloat = () => update(true);
  const { geometry } = spray.mesh;
  const buffer = geometry.getAttribute("position");
  expectIdle(spray.mesh, () => update(false));
  f.touchdownSink = 4;
  afloat();
  assert.ok(spray.mesh.visible);
  const impact = geometry.drawRange.count;
  for (let i = 0; i < 240; i++) afloat();
  spray.clear();
  expectIdle(spray.mesh, () => update(false));
  f.touchdownSink = 1;
  f.speed = 0;
  afloat();
  assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count < impact);
  assert.equal(geometry.getAttribute("position"), buffer);
  for (let i = 0; i < 120; i++) afloat();
  expectIdle(spray.mesh, afloat);
  f.speed = 20;
  afloat();
  assert.ok(spray.mesh.visible);
});
