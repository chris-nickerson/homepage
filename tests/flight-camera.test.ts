import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Flight } from "../src/simulation/flight/flight";
import { FlightPresentation } from "../src/simulation/flight/flight-presentation";
import { createLens } from "../src/simulation/view/camera-framing";
import { FlightCamera } from "../src/simulation/view/flight-camera";

test("opening and closing the map over a paused flight turns the view no further to the flowers", () => {
  const flight = new Flight();
  flight.aircraftId = "kestrel";
  const presentation = new FlightPresentation();
  presentation.reset(flight);
  const camera = createLens(1.6);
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
    sincePetals: 0,
    width: 1280,
    height: 800,
  };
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
