import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { stormUniforms } from "../src/simulation/glsl";
import { WATER_SIZE } from "../src/simulation/inlet/terrain";
import { createCloseGround } from "../src/simulation/land/close-ground";
import { createGround } from "../src/simulation/land/ground";
import { createHeadwall } from "../src/simulation/land/headwall";
import { omitLakeBed, terrainTiles } from "../src/simulation/land/height-grid";
import { Watershed } from "../src/simulation/land/watershed";

test("lake bed culling keeps the shoreline and leaves neighbouring tiles intact", () => {
  const grid = new T.PlaneGeometry(4, 2, 2, 1);
  grid.rotateX(-Math.PI / 2);
  grid.translate(0, -38, 0);
  const [left, right] = terrainTiles(grid, new T.MeshBasicMaterial(), 1)
    .children as T.Mesh[];
  const indices = right.geometry.getIndex()!;
  assert.equal(left.geometry.getIndex(), indices);
  const positions = left.geometry.getAttribute("position");
  positions.setY(0, -1);
  omitLakeBed(left.geometry, 10);
  assert.deepEqual([...left.geometry.getIndex()!.array], [0, 2, 1]);
  assert.equal(positions.getY(3), -38);
  assert.equal(right.geometry.getIndex(), indices);
  assert.deepEqual([...indices.array], [0, 2, 1, 2, 3, 1]);
  omitLakeBed(right.geometry, 3);
  assert.equal(right.geometry.getIndex(), indices);
  omitLakeBed(right.geometry, 10);
  assert.equal(right.geometry.getIndex()!.count, 0);
});

test("the inlet's land leaves out what the water hides", async () => {
  const scene = new T.Scene();
  const night = { value: 0 };
  scene.add(createHeadwall(night, true));
  const ground = await createGround(
    scene,
    {
      low: true,
      watershed: new Watershed(),
      landscape: new T.Texture(),
      storm: stormUniforms(),
      night,
      time: { value: 0 },
    },
    async () => {},
  );
  createCloseGround(scene, true, ground).focus(0, 1800);
  scene.traverse((object) => {
    if (!(object instanceof T.Mesh) || !object.geometry.index) return;
    const drawn = object.geometry.index.count;
    omitLakeBed(object.geometry, WATER_SIZE);
    assert.equal(object.geometry.index.count, drawn);
  });
});

test("spatial terrain tiles preserve every source triangle and border normal, including partial tiles", () => {
  const source = new T.PlaneGeometry(37, 23, 7, 5);
  source.rotateX(-Math.PI / 2);
  const positions = source.getAttribute("position");
  for (let i = 0; i < positions.count; i++)
    positions.setY(
      i,
      Math.sin(positions.getX(i)) * Math.cos(positions.getZ(i)) * 4,
    );
  source.computeVertexNormals();
  const group = terrainTiles(source, new T.MeshBasicMaterial(), 3);
  const triangles = (geometry: T.BufferGeometry) => {
    const result: string[] = [],
      index = geometry.index!;
    const p = geometry.getAttribute("position"),
      n = geometry.getAttribute("normal");
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [];
      for (let j = 0; j < 3; j++) {
        const k = index.getX(i + j);
        triangle.push(
          [
            p.getX(k),
            p.getY(k),
            p.getZ(k),
            n.getX(k),
            n.getY(k),
            n.getZ(k),
          ].join(","),
        );
      }
      result.push(triangle.join("|"));
    }
    return result;
  };
  assert.deepEqual(
    group.children
      .flatMap((mesh) => triangles((mesh as T.Mesh).geometry))
      .sort(),
    triangles(source).sort(),
  );
  for (const child of group.children) {
    const mesh = child as T.Mesh,
      sphere = mesh.geometry.boundingSphere!;
    const points = mesh.geometry.getAttribute("position");
    for (let i = 0; i < points.count; i++)
      assert.ok(
        sphere.center.distanceTo(
          new T.Vector3().fromBufferAttribute(points, i),
        ) <=
          sphere.radius + 1e-6,
        "culling bounds must contain every vertex",
      );
  }
});
