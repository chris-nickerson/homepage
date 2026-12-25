import test from "node:test";
import assert from "node:assert/strict";
import { MathUtils, Vector3 } from "three";
import { Flight } from "../src/simulation/flight/flight";
import { Arrival } from "../src/simulation/flight/arrival";
import { FlightPresentation } from "../src/simulation/flight/flight-presentation";
import { floorHeight, places } from "../src/simulation/inlet/places";
import { terrainHeight } from "../src/simulation/inlet/terrain";
import { createLens } from "../src/simulation/view/camera-framing";
import { FlightCamera } from "../src/simulation/view/flight-camera";

/** A flight as the page's camera sees it, in a window of this size. */
function stage(width = 1280, height = 800) {
  const flight = new Flight();
  const presentation = new FlightPresentation();
  presentation.reset(flight);
  const camera = createLens(width / height);
  const view = new FlightCamera(camera);
  const anywhere = { position: new Vector3() };
  const shot = {
    flight,
    presentation,
    landmarks: { memory: anywhere, workshop: anywhere, dock: anywhere },
    rainRun: { active: false, complete: false },
    map: false,
    paused: false,
    canPass: false,
    elapsed: 0,
    sincePetals: Infinity,
    width,
    height,
  };
  return { flight, presentation, camera, view, shot };
}

/** Pauses the flight and returns a hand on it, which turns and tilts the view by degrees. */
function pauseAndHold({ view, shot }: ReturnType<typeof stage>) {
  shot.paused = true;
  const host = Object.assign(new EventTarget(), {
    clientWidth: shot.width,
    clientHeight: shot.height,
    focus() {},
    setPointerCapture() {},
  });
  view.look.listen(
    host as unknown as HTMLElement,
    new AbortController().signal,
    () => shot.paused,
    () => view.update(0, shot),
  );
  let clientX = 0,
    clientY = 0;
  const send = (type: string) =>
    host.dispatchEvent(
      Object.assign(new Event(type), {
        button: 0,
        pointerId: 1,
        clientX,
        clientY,
      }),
    );
  send("pointerdown");
  return (turn: number, tilt: number) => {
    clientX += (MathUtils.degToRad(turn) / 3.2) * shot.width;
    clientY += (MathUtils.degToRad(tilt) / 1.05) * shot.height;
    send("pointermove");
  };
}

/** Paused views that a hand could make jump. */
const unsettled = {
  "a turn beside a ridge": () => {
    const scene = stage();
    scene.presentation.position.set(-2000, 194, -1500);
    scene.view.update(undefined, scene.shot);
    scene.presentation.heading += 0.3;
    scene.view.update(1 / 60, scene.shot);
    return scene;
  },
  "a climb as it swings back from a tilt": () => {
    const scene = stage();
    const { flight, view, shot } = scene;
    flight.assisted = false;
    flight.velocity.y = 30;
    view.look.drag(0, 0.3, 1);
    view.update(undefined, shot);
    view.reset();
    view.update(1 / 60, shot);
    return scene;
  },
  "the frame of a switch to manual flight": () => {
    const scene = stage();
    scene.view.update(undefined, scene.shot);
    scene.flight.assisted = false;
    return scene;
  },
  "a guided arrival": () => {
    const scene = stage(390, 844);
    const { flight, presentation, view } = scene;
    const arrival = new Arrival("dock", flight);
    presentation.position.copy(arrival.target);
    const { x, z } = places.dock;
    const dock = { position: new Vector3(x, floorHeight(places.dock), z) };
    const landmarks = { ...scene.shot.landmarks, dock };
    const shot = { ...scene.shot, arrival, landmarks };
    view.update(undefined, shot);
    arrival.stage = "moored";
    view.update(1 / 60, shot);
    return { ...scene, shot };
  },
};

for (const [name, open] of Object.entries(unsettled)) {
  test(`a hand turns a view paused in ${name} only as far as it goes`, () => {
    const scene = open();
    const { camera } = scene;
    const turnBy = pauseAndHold(scene);
    for (let step = 0; step < 40; step++) {
      const before = camera.quaternion.clone();
      turnBy(0.5, 0);
      const turned = MathUtils.radToDeg(camera.quaternion.angleTo(before));
      assert.ok(turned > 0.3 && turned < 1, `step ${step}: ${turned}°`);
    }
  });

  test(`a hand takes a view paused in ${name} right round and back to where it was`, () => {
    const scene = open();
    const { camera } = scene;
    const position = camera.position.clone(),
      rotation = camera.quaternion.clone();
    const turnBy = pauseAndHold(scene);
    const sweep = (steps: number, way: number) => {
      for (let step = 0; step < steps; step++) {
        turnBy(4 * way, 0.2 * way);
        const { x, y, z } = camera.position;
        assert.ok(y > terrainHeight(x, z) + 8.9, "the view is above ground");
      }
    };
    sweep(45, 1);
    assert.ok(camera.position.distanceTo(position) > 50);
    sweep(45, 1);
    sweep(90, -1);
    assert.ok(camera.position.distanceTo(position) < 1e-6);
    assert.ok(camera.quaternion.angleTo(rotation) < 1e-6);
  });
}

test("a hand that turns a half-closed map past half a circle brings it back", () => {
  const scene = stage();
  const { camera, view, shot } = scene;
  view.settleMap(true);
  view.update(undefined, { ...shot, map: true });
  for (let frame = 0; frame < 30; frame++) view.update(1 / 60, shot);
  const rotation = camera.quaternion.clone();
  const turnBy = pauseAndHold(scene);
  for (const turn of [181, -91, -90]) turnBy(turn, 0);
  assert.ok(camera.quaternion.angleTo(rotation) < 1e-6);
});

test("a hand turns a settled view beside a ridge to where it would settle", () => {
  const scene = stage();
  const { camera, view, shot } = scene;
  scene.presentation.position.set(-2000, 194, -1500);
  scene.presentation.heading = 1;
  view.update(undefined, shot);
  const turnBy = pauseAndHold(scene);
  for (let step = 0; step < 90; step++) {
    turnBy(4, 0);
    const position = camera.position.clone();
    view.update(undefined, shot);
    assert.ok(camera.position.distanceTo(position) < 1e-6, `step ${step}`);
  }
});

test("clearing the flowers under a hand leaves a paused view where it is", () => {
  const scene = stage();
  const { camera, view, shot } = scene;
  scene.flight.aircraftId = "kestrel";
  view.update(undefined, shot);
  for (let frame = 0; frame < 60; frame++)
    view.update(1 / 60, { ...shot, sincePetals: 0 });
  const turnBy = pauseAndHold(scene);
  turnBy(1, 0);
  const rotation = camera.quaternion.clone();
  view.leaveFlowers();
  view.update(0, shot);
  assert.ok(camera.quaternion.angleTo(rotation) < 1e-6);
  turnBy(1, 0);
  assert.ok(camera.quaternion.angleTo(rotation) < MathUtils.degToRad(2));
});

test("a hand cannot tilt a paused view past its limits", () => {
  const scene = stage();
  const { look } = scene.view;
  look.drag(0, 0.6, 1);
  scene.view.update(1 / 60, scene.shot);
  const turnBy = pauseAndHold(scene);
  turnBy(0, -60);
  assert.equal(look.tilt, -0.12);
  turnBy(0, 60);
  assert.equal(look.tilt, 0.65);
});

test("opening and closing the map over a paused flight turns the view no further to the flowers", () => {
  const { flight, camera, view, shot } = stage();
  flight.aircraftId = "kestrel";
  shot.sincePetals = 0;
  view.update(undefined, shot);
  // Petals are falling, so the view has begun to turn to them.
  for (let frame = 0; frame < 12; frame++) view.update(1 / 60, shot);
  assert.ok(view.flowerView > 0.3 && view.flowerView < 0.5);
  const paused = { ...shot, paused: true };
  // Any jump settles the easing, so settle it before the map does.
  view.update(undefined, paused);
  const position = camera.position.clone(),
    rotation = camera.quaternion.clone();
  for (const map of [true, false]) {
    view.settleMap(map);
    view.update(undefined, { ...paused, map });
  }
  assert.ok(camera.position.distanceTo(position) < 1e-6);
  assert.ok(camera.quaternion.angleTo(rotation) < 1e-6);
});
