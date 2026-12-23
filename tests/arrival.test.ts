import test from "node:test";
import assert from "node:assert/strict";
import { Flight } from "../src/simulation/flight/flight";

test("guided arrivals reach water safely and settle onto their float displacement", async () => {
  const { Arrival } = await import("../src/simulation/flight/arrival");
  for (const id of ["memory", "workshop", "dock"] as const) {
    const f = new Flight(),
      a = new Arrival(id, f);
    let landed = false,
      afloat = 0;
    for (let i = 0; i < 60 * 100; i++) {
      a.step(1 / 60, f);
      assert.ok(f.position.toArray().every(Number.isFinite));
      assert.ok(f.position.y > 5.5);
      if (a.stage !== "approach" && !landed) {
        assert.ok(
          a.elapsed < 6,
          `${id}: guided touchdown must not make visitors wait`,
        );
        assert.ok(
          f.velocity.y > -2,
          `${id}: shortened approach must retain a gentle flare`,
        );
        landed = true;
      }
      if (landed) afloat += 1 / 60;
    }
    assert.ok(landed, `${id} did not land`);
    assert.ok(
      Math.abs(f.waterTime - afloat) < 0.1,
      `${id}: the touchdown splash must end`,
    );
    assert.ok(Math.abs(f.position.y - 6.6) < 0.3);
    assert.ok(f.speed < 0.5);
    assert.equal(a.stage, "moored");
    assert.equal(f.throttle, 0);
  }
});
