import * as T from "three";
import { clamp } from "../math";

/** Returns a function that gives the height at a point on a grid's triangles, as they are drawn. The
 * grid lies in XZ, with rows running from -Z to +Z. Beyond its edges the height is `outside`, or that of
 * the nearest edge. */
export function gridHeight(geometry: T.PlaneGeometry, outside?: number) {
  const { width, height, widthSegments, heightSegments } = geometry.parameters;
  const points = geometry.getAttribute("position");
  const centerX = points.getX(0) + width / 2;
  const centerZ = points.getZ(0) + height / 2;
  return (x: number, z: number) => {
    x -= centerX;
    z -= centerZ;
    if (
      outside !== undefined &&
      (Math.abs(x) > width / 2 || Math.abs(z) > height / 2)
    )
      return outside;
    const u = clamp(
      (x + width / 2) / (width / widthSegments),
      0,
      widthSegments - 0.000001,
    );
    const v = clamp(
      (z + height / 2) / (height / heightSegments),
      0,
      heightSegments - 0.000001,
    );
    const ix = Math.floor(u),
      iz = Math.floor(v),
      fx = u - ix,
      fz = v - iz;
    const k = iz * (widthSegments + 1) + ix;
    const a = points.getY(k),
      b = points.getY(k + widthSegments + 1),
      c = points.getY(k + widthSegments + 2),
      d = points.getY(k + 1);
    return fx + fz < 1
      ? a * (1 - fx - fz) + b * fz + d * fx
      : b * (1 - fx) + d * (1 - fz) + c * (fx + fz - 1);
  };
}

/** Trim an indexed grid inside the square of opaque water, keeping the top
 * 16 m for shallow reflections. Other tiles sharing the index stay intact.
 */
export function omitLakeBed(geometry: T.BufferGeometry, waterSize: number) {
  const reflectionMargin = 16;
  const positions = geometry.getAttribute("position");
  const index = geometry.getIndex()!.array;
  const submerged = (i: number) =>
    positions.getY(i) < -reflectionMargin &&
    Math.abs(positions.getX(i)) < waterSize / 2 &&
    Math.abs(positions.getZ(i)) < waterSize / 2;
  let visible: typeof index | undefined;
  let count = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2];
    if (submerged(a) && submerged(b) && submerged(c)) {
      visible ??= index.slice();
      continue;
    }
    if (visible) {
      visible[count] = a;
      visible[count + 1] = b;
      visible[count + 2] = c;
    }
    count += 3;
  }
  if (visible)
    geometry.setIndex(new T.BufferAttribute(visible.subarray(0, count), 1));
}

/** Split an indexed height grid without changing a single vertex or normal.
 * Border vertices are copied from the parent, preserving continuous lighting.
 * Each tile has its own culling bounds. Equal-size tiles share an index buffer. Dispose their geometries together.
 */
export function terrainTiles(
  source: T.PlaneGeometry,
  material: T.Material,
  tileSegments: number,
) {
  const group = new T.Group();
  const nx = source.parameters.widthSegments!;
  const nz = source.parameters.heightSegments!;
  const indexCache = new Map<string, T.BufferAttribute>();
  const gridIndex = (w: number, h: number) => {
    const key = w + "x" + h;
    let index = indexCache.get(key);
    if (!index) {
      const indices: number[] = [];
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const a = j * (w + 1) + i,
            b = a + w + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      index =
        (w + 1) * (h + 1) > 65535
          ? new T.Uint32BufferAttribute(indices, 1)
          : new T.Uint16BufferAttribute(indices, 1);
      indexCache.set(key, index);
    }
    return index;
  };
  for (let z = 0; z < nz; z += tileSegments) {
    for (let x = 0; x < nx; x += tileSegments) {
      const w = Math.min(tileSegments, nx - x);
      const h = Math.min(tileSegments, nz - z);
      const g = new T.BufferGeometry();
      for (const name of ["position", "normal", "uv"]) {
        const a = source.getAttribute(name);
        const buffer = new Float32Array((w + 1) * (h + 1) * a.itemSize);
        const rowSize = (w + 1) * a.itemSize;
        for (let j = 0; j <= h; j++) {
          const start = ((z + j) * (nx + 1) + x) * a.itemSize;
          buffer.set(a.array.subarray(start, start + rowSize), j * rowSize);
        }
        g.setAttribute(name, new T.BufferAttribute(buffer, a.itemSize));
      }
      g.setIndex(gridIndex(w, h));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  return group;
}
