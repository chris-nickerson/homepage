import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { seededRandom } from "../src/simulation/math";
import { Leader, Lightning } from "../src/simulation/sky/lightning";
import { FLASH_INTERVAL } from "../src/simulation/sky/storm-cycle";

const DT = 1 / 60;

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
