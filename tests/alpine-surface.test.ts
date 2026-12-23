import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { cirqueShelter } from "../src/simulation/land/alpine-surface";

test("snow shelter locates hollows and exposed ridges at their world coordinates", () => {
  const terrain = new T.PlaneGeometry(1600, 1600, 16, 16);
  terrain.rotateX(-Math.PI / 2);
  const vertices = terrain.getAttribute("position");
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      z = vertices.getZ(i);
    if (x === 0 && Math.abs(z) === 300) vertices.setY(i, z);
  }
  const shelter = cirqueShelter(vertices, 17, 1600);
  const sample = (x: number, z: number) =>
    shelter.image.data[(z / 100 + 8) * 17 + x / 100 + 8];
  assert.ok(sample(0, -300) > sample(300, 0) + 100);
  assert.ok(sample(0, 300) < sample(300, 0) - 100);
});
