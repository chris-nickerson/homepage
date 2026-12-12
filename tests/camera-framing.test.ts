import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { CameraFraming } from "../src/camera-framing";
import { LookAround } from "../src/look-around";
import { terrainHeight } from "../src/terrain";

const chase = {
  assisted: false,
  jet: true,
  tilt: 0,
  surfaceMix: 0,
  mapMix: 0,
  rainRunActive: false,
};

test("resetting from a head-on view swings around a fast jet without cutting across it", () => {
  const width = 390,
    height = 844;
  const dt = 1 / 60;
  const camera = new PerspectiveCamera(62, width / height, 8, 20000);
  const framing = new CameraFraming(camera);
  const look = new LookAround();
  const position = new Vector3(0, 800, 1000);
  look.drag(Math.PI - 0.05, 0, 1);
  look.update(0, true, true);
  const frame = (ease: number) => {
    framing.follow(position, {
      ...chase,
      width,
      height,
      heading: look.yaw,
      ease,
    });
    camera.updateMatrixWorld();
  };
  frame(1);
  const radius = camera.position.distanceTo(position);
  look.reset();
  for (let i = 0; i < 120; i++) {
    position.z -= 163 * dt;
    look.update(dt, false, false);
    frame(1 - Math.exp(-dt * 5));
    const center = position.clone().project(camera);
    assert.ok(Math.abs(center.x) < 0.1 && Math.abs(center.y) < 0.1);
    assert.ok(Math.abs(camera.position.distanceTo(position) - radius) < 0.01);
  }
  assert.ok(camera.position.z > position.z);
});

test("the chase camera clears a steep ridge while keeping the aircraft in frame", () => {
  const width = 1440,
    height = 900;
  const camera = new PerspectiveCamera(49, width / height, 8, 20000);
  const framing = new CameraFraming(camera);
  const position = new Vector3(3400, terrainHeight(3400, -4700) + 44, -4700);
  framing.follow(position, { ...chase, width, height, heading: 0.7, ease: 1 });
  camera.updateMatrixWorld();
  const { x, y, z } = camera.position;
  assert.ok(y > position.y + 100);
  assert.ok(y >= terrainHeight(x, z) + 24.99);
  assert.ok(Math.abs(position.clone().project(camera).y) < 0.3);
});
