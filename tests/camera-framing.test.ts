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

test("the map keeps a high aircraft and its ground ring clear of the watershed panel", () => {
  for (const [width, height, left, bottom] of [
    [320, 568, 0, 228],
    [390, 844, 0, 545],
    [568, 320, 0, 112],
    [667, 282, 0, 113],
    [844, 390, 0, 228],
    [561, 501, 426, 501],
    [800, 600, 426, 600],
    [961, 450, 565, 450],
    [1024, 768, 445, 768],
    [1025, 1025, 445, 1025],
    [1440, 900, 445, 900],
  ]) {
    const camera = new PerspectiveCamera(
      width < 600 ? 62 : 49,
      width / height,
      8,
      35000,
    );
    const framing = new CameraFraming(camera);
    const summit = terrainHeight(2876, -3946);
    for (const position of [
      new Vector3(30, 108, 2750),
      new Vector3(2876, summit + 20, -3946),
      new Vector3(0, 2700, 0),
      new Vector3(0, summit + 20, 0),
    ]) {
      framing.follow(position, {
        ...chase,
        width,
        height,
        mapMix: 1,
        heading: 0,
        ease: 1,
      });
      camera.updateMatrixWorld();
      const ground = Math.max(0, terrainHeight(position.x, position.z));
      for (const point of [position, position.clone().setY(ground + 15)]) {
        const projected = point.clone().project(camera);
        const x = ((1 + projected.x) * width) / 2;
        const y = ((1 - projected.y) * height) / 2;
        assert.ok(
          x > left && x < width && y > 0 && y < bottom,
          `${width}×${height} at ${point.y} m projects to ${x}, ${y}`,
        );
      }
    }
  }
});

test("opening and closing the map keeps a turning southbound jet in view", () => {
  const width = 768,
    height = 1024;
  const dt = 1 / 60;
  const camera = new PerspectiveCamera(49, width / height, 8, 35000);
  const framing = new CameraFraming(camera);
  const position = new Vector3(30, 108, 2750);
  let mapMix = 0;
  for (let frame = 0; frame < 480; frame++) {
    const open = frame > 0 && frame < 220;
    mapMix += (Number(open) - mapMix) * dt * 1.8;
    const previous = camera.quaternion.clone();
    framing.follow(position, {
      ...chase,
      width,
      height,
      heading: Math.PI - 0.5 * Math.sin(frame * dt),
      ease: frame ? 1 - Math.exp(-dt * 5) : 1,
      mapMix,
    });
    camera.updateMatrixWorld();
    const center = position.clone().project(camera);
    assert.ok(Math.abs(center.x) < 0.95 && Math.abs(center.y) < 0.95);
    if (frame) assert.ok(previous.angleTo(camera.quaternion) < 0.15);
  }
});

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
