import * as T from "three";

/** Smooth-shaded geometry from flat position and texture-coordinate arrays. */
export function surface(
  position: ArrayLike<number>,
  uv: ArrayLike<number>,
  index: number[],
) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export type Station = [
  z: number,
  halfWidth: number,
  halfHeight: number,
  centerY: number,
];

/** Lofts the body through transverse sections. UVs give longitudinal position and
 * height relative to the section centre, from −1 at the belly to 1 at the crown. */
export function hullGeometry(stations: Station[], fullness: number) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const section = new T.CatmullRomCurve3(
    stations.map(([z, w, h]) => new T.Vector3(w, h, z)),
  );
  const spine = new T.CatmullRomCurve3(
    stations.map(([z, , , y]) => new T.Vector3(0, y, z)),
  );
  const rows = (stations.length - 1) * 6,
    sides = 48;
  for (let row = 0; row <= rows; row++) {
    const p = section.getPoint(row / rows),
      center = spine.getPoint(row / rows);
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2,
        x = Math.sin(angle),
        y = Math.cos(angle);
      const height = Math.sign(y) * Math.abs(y) ** fullness;
      positions.push(
        Math.max(0.001, p.x) * Math.sign(x) * Math.abs(x) ** fullness,
        center.y + height * Math.max(0.001, p.y),
        p.z,
      );
      uv.push(p.z, height);
      if (row < rows && i < sides) {
        const a = row * (sides + 1) + i,
          b = a + sides + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  return surface(positions, uv, indices);
}

/** The simple shapes an aircraft is assembled from. Each is added to `root` unless given a parent. */
export function createShapes(root: T.Group) {
  function mesh(
    g: T.BufferGeometry,
    m: T.Material,
    x = 0,
    y = 0,
    z = 0,
    parent: T.Object3D = root,
  ) {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  function rod(a: number[], b: number[], r: number, m: T.Material) {
    const p = new T.Vector3(...a),
      q = new T.Vector3(...b),
      d = q.clone().sub(p);
    const o = mesh(new T.CylinderGeometry(r, r, d.length(), 8), m);
    o.position.copy(p.add(q).multiplyScalar(0.5));
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return o;
  }
  function tube(
    points: T.Vector3[],
    radius: number,
    m: T.Material,
    closed = false,
  ) {
    return mesh(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points, closed),
        Math.max(16, points.length * 3),
        radius,
        6,
        closed,
      ),
      m,
    );
  }
  function ellipsoid(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    m: T.Material,
    parent: T.Object3D = root,
  ) {
    const small = Math.max(sx, sy, sz) < 0.15;
    const o = mesh(
      new T.SphereGeometry(1, small ? 8 : 20, small ? 6 : 12),
      m,
      x,
      y,
      z,
      parent,
    );
    o.scale.set(sx, sy, sz);
    return o;
  }
  return { mesh, rod, tube, ellipsoid };
}
export type Shapes = ReturnType<typeof createShapes>;
