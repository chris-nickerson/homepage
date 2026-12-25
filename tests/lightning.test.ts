import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { seededRandom } from "../src/simulation/math";
import { flashLight, Leader, Lightning } from "../src/simulation/sky/lightning";

const DT = 1 / 60;

test("strikes are at least 2.4 seconds apart, and each flash only fades", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const lightning = new Lightning(new T.Scene(), null, seed, terrainHeight);
    const random = seededRandom(seed);
    const origin = new T.Vector3();
    let last = -Infinity,
      strokes = 0,
      flashes = 0,
      before = 0,
      rising = false,
      striking = false;
    for (let t = 0; t < 40; ) {
      // The next strike is always asked for at once, so only the limit holds it back.
      if (!striking) {
        striking = true;
        origin.set(900 * random(), 1340, 900 * random());
        lightning.strike(origin, strokes % 3 === 2, () => {
          striking = false;
          strokes++;
        });
      }
      // A frame carries one to six ticks of flight, and only the last of them is seen.
      const ticks = 1 + Math.floor(random() * 6);
      for (let i = 0; i < ticks; i++) lightning.step(DT);
      t += ticks * DT;
      lightning.show(0.2);
      const { flash } = lightning;
      assert.ok(flash <= 0.2 + 1e-9);
      if (flash > before && !rising) {
        assert.ok(t - last >= 2.4, `${t - last} s apart`);
        last = t;
        flashes++;
      }
      rising = flash > before;
      before = flash;
    }
    assert.ok(flashes > 8, `${flashes} flashes`);
    assert.ok(strokes - flashes <= 1, `${strokes} strokes`);
  }
});

test("each strike brightens once and then only fades", () => {
  let falling = false,
    before = 0;
  for (let age = 0; age < 2; age += 0.002) {
    const light = flashLight(age);
    if (light < before) falling = true;
    else if (falling) assert.ok(light <= before);
    before = light;
  }
});

/** Steps until a stroke lands. */
function strike(lightning: Lightning) {
  let struck = false;
  lightning.strike(new T.Vector3(300, 1340, 300), false, () => {
    struck = true;
  });
  while (!struck) lightning.step(DT);
}

test("a flash dimmed while it is rising does not rise again", () => {
  const lightning = new Lightning(new T.Scene(), null, 1, terrainHeight);
  strike(lightning);
  lightning.step(DT);
  lightning.show(1);
  assert.ok(lightning.brightening);
  // On a fast display a frame can pass without a tick while the map opens.
  lightning.show(0.85);
  const dimmed = lightning.flash;
  lightning.step(DT);
  lightning.show(0.8);
  assert.ok(lightning.flash <= dimmed);
  assert.ok(!lightning.brightening);
});

test("a flash dims as the view turns away, and does not return with the view", () => {
  const lightning = new Lightning(new T.Scene(), null, 1, terrainHeight);
  /** The light of a frame drawn while the view turns at `speed`, in radians a second. */
  const seen = (speed: number) => {
    lightning.turn(speed);
    lightning.show(1);
    return lightning.flash;
  };
  strike(lightning);
  lightning.step(DT);
  lightning.step(DT);
  const full = seen(0);
  assert.ok(full > 0.5);
  assert.equal(seen(0.2), full, "a slow look takes nothing");
  const dimmed = seen(0.3);
  assert.ok(dimmed > 0 && dimmed < full * 0.6);
  assert.equal(seen(0), dimmed);
  assert.equal(seen(0.4), 0);
  assert.equal(seen(0), 0);
  assert.ok(!lightning.lit, "the bolt goes with its light");
  strike(lightning);
  lightning.step(DT);
  lightning.step(DT);
  assert.equal(seen(0), full, "the next stroke shows in full");
});

test("a bolt is nearly out before a gentle turn carries it far", () => {
  const lightning = new Lightning(new T.Scene(), null, 1, terrainHeight);
  // The fastest turn that takes no light from a strike. While it glows, the bolt lights each part of the
  // view that it crosses, and may light it a second time.
  const speed = 0.2;
  strike(lightning);
  const glow = () => {
    lightning.turn(speed);
    lightning.show(1);
    return lightning["uniforms"].uStroke.value.clone();
  };
  const struck = glow();
  for (let turned = 0; turned < 0.06; turned += speed * DT) lightning.step(DT);
  const left = glow();
  assert.ok(lightning.flash > 0, "the turn has not put the strike out");
  assert.ok(left.x < struck.x / 10, "the main channel");
  assert.ok(left.y < struck.y / 10, "its branches");
});

test("a flash that has been hidden stays dark until the next stroke", () => {
  const lightning = new Lightning(new T.Scene(), null, 1, terrainHeight);
  strike(lightning);
  lightning.step(DT);
  lightning.step(DT);
  lightning.show(1);
  assert.ok(lightning.flash > 0.5);
  lightning.show(0.2);
  const dimmed = lightning.flash;
  assert.ok(dimmed > 0 && dimmed < 0.2);
  lightning.show(1);
  assert.equal(lightning.flash, dimmed);
  lightning.show(0);
  lightning.show(1);
  assert.equal(lightning.flash, 0);
  strike(lightning);
  lightning.step(DT);
  lightning.step(DT);
  lightning.show(1);
  assert.ok(lightning.flash > 0.5, "the next stroke shows in full");
  assert.ok(lightning.lit);
  lightning.show(1, false);
  lightning.show(1);
  assert.ok(!lightning.lit, "a channel that left the view does not return");
  assert.ok(lightning.flash > 0.5, "its light on the cloud goes on");
  lightning.cut();
  lightning.show(1);
  assert.equal(lightning.flash, 0);
  assert.ok(!lightning.lit, "no channel is left hanging over the new place");
});

test("a leader reaches the ground along one connected channel", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const leader = new Leader(
      new T.Vector3(300, 1400, -500),
      terrainHeight,
      seededRandom(seed),
      false,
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
