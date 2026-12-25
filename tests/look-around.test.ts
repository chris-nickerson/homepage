import test from "node:test";
import assert from "node:assert/strict";
import { LookAround } from "../src/simulation/view/look-around";

function settle(look: LookAround, seconds: number, still = false) {
  for (let t = 0; t < seconds; t += 1 / 60) look.update(1 / 60, still, false);
}

test("a fling coasts on after the drag and comes to rest", () => {
  const look = new LookAround();
  look.drag(0.2, 0, 0.016);
  settle(look, 3);
  const rest = look.yaw;
  assert.ok(rest > 0.3, `coasted to ${rest}`);
  settle(look, 3);
  assert.ok(Math.abs(look.yaw - rest) < 1e-6, "the fling has stopped");
});

test("the view is moving from a drag until it has settled", () => {
  for (const [yaw, tilt] of [
    [0.1, 0],
    [0, -0.1],
  ]) {
    const look = new LookAround();
    assert.ok(!look.moving);
    look.drag(yaw, tilt, 1);
    look.update(1 / 60, false, false);
    assert.ok(look.moving);
    settle(look, 1);
    assert.ok(!look.moving);
  }
});

test("a still frame does not coast", () => {
  const look = new LookAround();
  look.drag(0.2, 0, 0.016);
  settle(look, 3, true);
  assert.ok(Math.abs(look.yaw - 0.2) < 1e-6);
});

test("an equal release speed gives the same orbit at any display rate", () => {
  function coast(hz: number) {
    const look = new LookAround();
    look.drag(0.4 - 1 / hz, 0, 1);
    look.drag(1 / hz, 0, 1 / hz);
    look.update(0, true, true);
    for (let frame = 0; frame < hz / 6; frame++)
      look.update(1 / hz, false, false);
    return look.yaw;
  }
  const expected = coast(60);
  assert.ok(expected > 0.45 && expected < 0.5);
  for (const hz of [24, 30, 90, 120, 144])
    assert.ok(Math.abs(coast(hz) - expected) < 1e-10, `${hz} Hz`);
});

test("tilt stops above and below the aircraft", () => {
  const look = new LookAround();
  look.drag(0, 5, 1);
  look.update(0, true, true);
  assert.equal(look.tilt, 0.65);
  look.drag(0, -5, 1);
  look.update(0, true, true);
  assert.equal(look.tilt, -0.12);
});

test("reset swings back the short way, however many turns the view has made", () => {
  const look = new LookAround();
  look.drag(4 * Math.PI + 0.5, 0.3, 1);
  look.update(0, true, true);
  assert.equal(look.turned, true);
  look.reset();
  look.update(0, true, true);
  assert.ok(Math.abs(look.yaw - 4 * Math.PI) < 1e-9);
  assert.equal(look.tilt, 0);
  assert.equal(look.turned, false);
});

test("a new leg faces forward on its first frame", () => {
  const look = new LookAround();
  look.drag(1, 0.4, 0.016);
  look.update(0, false, true);
  assert.notDeepEqual([look.yaw, look.tilt], [0, 0]);
  look.clear();
  look.update(0, false, true);
  assert.deepEqual([look.yaw, look.tilt], [0, 0]);
  settle(look, 1);
  assert.equal(look.yaw, 0, "no fling survives the cut");
});
