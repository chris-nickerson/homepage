import test from "node:test";
import assert from "node:assert/strict";
import { GRID, Watershed } from "../src/simulation/land/watershed";

test("surface flux and infiltration conserve water including sea discharge and evaporation", () => {
  const w = new Watershed();
  w.dirty = false;
  w.deposit(-1400, 500, 100);
  w.deposit(1500, -900, 80);
  for (let step = 0; step < 300; step++) w.step(0.2);
  const sum = (a: Float32Array) => a.reduce((total, v) => total + v, 0);
  const accounted =
    sum(w.surface) + sum(w.moisture) + w.seaDischarge + w.evaporated;
  assert.ok(
    Math.abs(accounted - w.delivered) < 0.002,
    `${accounted} / ${w.delivered}`,
  );
  assert.ok(w.moisture.some((v) => v > 0));
  assert.ok(w.vegetation.some((v) => v > 0));
  assert.ok(w.dirty, "the land is told to show the change");
  assert.ok(w.surface.every((v) => v >= 0));
});

test("water follows a slope and does not climb it", () => {
  const w = new Watershed();
  for (let z = 0; z < GRID; z++)
    for (let x = 0; x < GRID; x++) w.heights[z * GRID + x] = 100 + x * 10;
  const i = 64 * GRID + 64;
  w.surface[i] = 5;
  w.step(0.2);
  assert.ok(w.surface[i - 1] > 0);
  assert.equal(w.surface[i + 1], 0);
});

test("water at the grid perimeter can infiltrate land and discharge into the sea without wrapping rows", () => {
  const w = new Watershed();
  w.heights.fill(100);
  const coast = GRID;
  w.heights[coast + 1] = -1;
  w.surface[coast] = 10;
  w.step(0.2);
  assert.ok(w.moisture[coast] > 0);
  assert.ok(w.surface[coast + 1] > 0);
  assert.equal(w.surface[coast - 1], 0);
  w.step(0.2);
  assert.ok(w.seaDischarge > 0);
});

test("persistence rejects corrupt and oversized values, roundtrips valid moisture", () => {
  const w = new Watershed();
  w.deposit(-1300, 500, 100);
  for (let i = 0; i < 30; i++) w.step(0.2);
  const restored = new Watershed();
  assert.equal(
    restored.restore(JSON.parse(JSON.stringify(w.snapshot()))),
    "restored",
  );
  assert.equal(restored.delivered, w.delivered);
  assert.equal(restored.wateredCells, w.wateredCells);
  assert.ok(restored.wateredCells > 0);
  restored.moisture.forEach((moisture, i) =>
    assert.equal(restored.vegetation[i] > 0, moisture > 0),
  );
  // Each save is wrong in one way only, so no check can stand in for another.
  const valid = w.snapshot();
  const { moisture } = valid;
  for (const wrong of [
    { version: 0 },
    { version: 1.5 },
    { delivered: NaN },
    { delivered: -1 },
    { moisture: moisture.slice(1) },
    { moisture: [...moisture, 0] },
    ...[NaN, -1, 1e9].map((value) => ({ moisture: moisture.with(0, value) })),
  ])
    assert.equal(restored.restore({ ...valid, ...wrong }), "unreadable");
  assert.equal(restored.restore({ ...valid, version: 2 }), "newer");
});

test("coastal flow is symmetric across the sea cell regardless of scan direction", () => {
  const water = new Watershed();
  water.heights.fill(1000);
  const center = GRID * 64 + 64;
  water.heights[center] = -1;
  water.surface[center] = 4;
  for (const side of [-1, 1]) {
    water.heights[center + side] = 10;
    water.surface[center + side] = 20;
    water.heights[center + 2 * side] = 1;
  }
  water.step(0.2);
  assert.ok(water.surface[center - 2] > 0);
  assert.equal(water.surface[center - 2], water.surface[center + 2]);
});

test("rain tops up watered ground without counting as water the pilot released", () => {
  const watershed = new Watershed();
  watershed.rain(1);
  assert.ok(watershed.surface.every((v) => v === 0));
  watershed.deposit(-1400, 500, 100);
  for (let i = 0; i < 50; i++) watershed.step(0.2);
  const delivered = watershed.delivered;
  const total = () => watershed.surface.reduce((sum, v) => sum + v, 0);
  const before = total();
  watershed.rain(0.01);
  assert.ok(total() > before);
  assert.equal(watershed.delivered, delivered);
});
