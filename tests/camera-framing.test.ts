import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Arrival } from "../src/simulation/flight/arrival";
import {
  CameraFraming,
  createLens,
} from "../src/simulation/view/camera-framing";
import { Flight } from "../src/simulation/flight/flight";
import { LookAround } from "../src/simulation/view/look-around";
import { floorHeight, places } from "../src/simulation/inlet/places";
import { terrainHeight } from "../src/simulation/inlet/terrain";

const chase = {
  course: 0,
  assisted: false,
  jet: true,
  tilt: 0,
  surfaceMix: 0,
  mapMix: 0,
  rainRunActive: false,
};

/** The camera as the page sets it up for a window of this size, in level flight. */
function view(width: number, height: number) {
  const camera = createLens(width / height);
  const framing = new CameraFraming(camera);
  framing.lens(width, 0, 0, 0, 0, true);
  return { camera, framing };
}

test("the opening glide keeps both Survey wingtips in view and settles into cruise", () => {
  const position = new Vector3(30, 108, 2750);
  const tips = [-22, 22].map((x) => new Vector3(x, 4.55, -1.9).add(position));
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [600, 1300],
    [1440, 900],
  ]) {
    const { camera, framing } = view(width, height);
    const options = {
      ...chase,
      assisted: true,
      jet: false,
      heading: 0,
      width,
      height,
      ease: 1,
    };
    framing.follow(position, options);
    const cruise = camera.position.clone();
    const previous = new Vector3();
    for (let frame = 0; frame <= 15 * 60; frame++) {
      framing.follow(position, { ...options, inletTime: frame / 60 });
      camera.updateMatrixWorld();
      for (const tip of tips) {
        const { x, y, z } = tip.clone().project(camera);
        assert.ok(
          Math.abs(x) < 0.97 && Math.abs(y) < 0.97 && Math.abs(z) < 1,
          `${width}×${height}, frame ${frame}, wingtip at ${x}, ${y}, ${z}`,
        );
      }
      if (frame === 0 && (width === 390 || width === 1440))
        assert.ok(
          camera.position.distanceTo(position) <
            0.85 * cruise.distanceTo(position),
        );
      if (frame) assert.ok(previous.distanceTo(camera.position) < 0.2);
      previous.copy(camera.position);
    }
    assert.ok(camera.position.distanceTo(cruise) < 0.001);
  }
});

test("the landing pan keeps both wingtips clear of the story text on either shore", () => {
  for (const [width, height, textRight, textTop] of [
    [320, 568, 297, 330],
    [375, 667, 313, 416],
    [390, 844, 298, 520],
    [568, 320, 245, 110],
    [667, 282, 252, 75],
    [720, 540, 285, 220],
    [800, 800, 316, 490],
    [844, 390, 305, 130],
    [1024, 768, 340, 435],
    [1440, 900, 380, 525],
  ]) {
    for (const id of ["memory", "workshop", "dock"] as const) {
      const { camera, framing } = view(width, height);
      const flight = new Flight();
      const arrival = new Arrival(id, flight);
      const { x, z } = places[id];
      const landmark = new Vector3(x, floorHeight(places[id]), z);
      for (let frame = 0; frame < 20 * 60; frame++) {
        arrival.step(1 / 60, flight);
        framing.arrival(flight.position, {
          arrival,
          landmark,
          width,
          height,
          orbit: 0,
          tilt: 0,
          ease: frame ? 1 - Math.exp(-0.8 / 60) : 1,
        });
        if (arrival.stage === "approach") continue;
        camera.updateMatrixWorld();
        for (const side of [-22, 22]) {
          const tip = new Vector3(side, 4.55, -1.9)
            .applyQuaternion(flight.quaternion)
            .add(flight.position)
            .project(camera);
          const left = ((1 + tip.x) * width) / 2;
          const top = ((1 - tip.y) * height) / 2;
          assert.ok(
            Math.abs(tip.x) < 1 &&
              Math.abs(tip.y) < 1 &&
              (left > textRight || top < textTop),
            `${id} at ${width}×${height}, frame ${frame}, wingtip at ${left}, ${top}`,
          );
        }
      }
    }
  }
});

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
    const { camera, framing } = view(width, height);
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
  const { camera, framing } = view(width, height);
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

test("only a turn that the aircraft does not make moves the view relative to it", () => {
  const width = 1440,
    height = 900;
  const dt = 1 / 60;
  const { camera, framing } = view(width, height);
  const position = new Vector3(30, 108, 2750);
  let mapMix = 0,
    orbit = 0;
  /** The fastest turn in a second of banking left and right, of the camera and relative to the aircraft. */
  const fastest = (each = () => {}) => {
    const most = { camera: 0, relative: 0 };
    for (let t = 0; t < 1; t += dt) {
      const from = {
        camera: camera.quaternion.clone(),
        relative: framing.relative,
      };
      each();
      const swing = Math.sin(t * 6),
        course = 3 + swing * 0.2;
      framing.lens(width, dt, 100, swing, 1, false);
      framing.follow(position, {
        ...chase,
        width,
        height,
        heading: course + orbit,
        course,
        mapMix,
        ease: 1 - Math.exp(-dt * 5),
      });
      most.camera = Math.max(
        most.camera,
        from.camera.angleTo(camera.quaternion) / dt,
      );
      most.relative = Math.max(
        most.relative,
        from.relative.angleTo(framing.relative) / dt,
      );
    }
    return most;
  };
  framing.follow(position, {
    ...chase,
    width,
    height,
    heading: 3,
    course: 3,
    ease: 1,
  });
  const flying = fastest();
  assert.ok(flying.camera > 0.5);
  assert.ok(flying.relative < 1e-5, `${flying.relative}`);
  assert.ok(fastest(() => (orbit += dt)).relative > 0.6);
  assert.ok(fastest(() => (mapMix += (1 - mapMix) * dt * 1.8)).relative > 1);
});

test("resetting from a head-on view swings around a fast jet without cutting across it", () => {
  const width = 390,
    height = 844;
  const dt = 1 / 60;
  const { camera, framing } = view(width, height);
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
  const { camera, framing } = view(width, height);
  const position = new Vector3(3400, terrainHeight(3400, -4700) + 44, -4700);
  framing.follow(position, { ...chase, width, height, heading: 0.7, ease: 1 });
  camera.updateMatrixWorld();
  const { x, y, z } = camera.position;
  assert.ok(y > position.y + 100);
  assert.ok(y >= terrainHeight(x, z) + 24.99);
  assert.ok(Math.abs(position.clone().project(camera).y) < 0.3);
});
