import * as T from "three";
import type { BuildingKit } from "./building-kit";

/** A window in its frame. `side` is the wall it is set in: left, front or right. */
function sash(
  { box, roof, glass, frame }: BuildingKit,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  side: -1 | 0 | 1,
) {
  function trim(
    width: number,
    height: number,
    material: T.MeshStandardMaterial,
    offset: number,
    lift = 0,
  ) {
    box(
      width,
      height,
      0.42,
      material,
      x + side * offset,
      y + lift,
      z + (side === 0 ? offset : 0),
      (side * Math.PI) / 2,
    );
  }
  trim(w + 1.3, h + 1.3, roof, 0.16);
  trim(w, h, glass, 0.46);
  trim(0.42, h, roof, 0.66);
  trim(w, 0.4, roof, 0.66, h * 0.08);
  trim(w + 1.75, 0.48, frame, 0.6, -h / 2 - 0.41);
  trim(w + 1.75, 0.42, frame, 0.6, h / 2 + 0.41);
}

/** The roof and the gable walls under it. `rise` is how far the ridge stands above the eaves. */
function cabinRoof(
  { part, box, wall, roof, frame }: BuildingKit,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  pitch: number,
  rise: number,
) {
  const ridge = h + 3 + rise;
  const front = z + d / 2;
  const overhang = w / 2 + 1.8;
  const slope = overhang / Math.cos(pitch);
  const roofY = ridge - (overhang * Math.tan(pitch)) / 2;
  box(1.2, 0.75, d + 4.4, roof, x, ridge + 0.38, z);
  for (const side of [-1, 1]) {
    const roofX = x + (side * overhang) / 2;
    const angle = -side * pitch;
    part(
      new T.BoxGeometry(slope, 1, d + 4),
      roof,
      roofX,
      roofY,
      z,
      0,
      0,
      angle,
    );
    for (let dz = 2 - d / 2; dz < d / 2; dz += 4)
      part(
        new T.BoxGeometry(slope, 0.24, 0.28),
        roof,
        roofX,
        roofY + 0.6,
        z + dz,
        0,
        0,
        angle,
      );
    part(
      new T.BoxGeometry(slope, 1.15, 0.95),
      frame,
      roofX,
      roofY - 0.56,
      front + 0.86,
      0,
      0,
      angle,
    );
    box(1, 0.9, d + 3, roof, x + side * (overhang - 0.48), h + 2.2, z);
  }
  for (const side of [-1, 1]) {
    const g = new T.BufferGeometry();
    g.setAttribute(
      "position",
      new T.Float32BufferAttribute(
        [-w / 2, h + 3, 0, w / 2, h + 3, 0, 0, h + 3 + rise, 0],
        3,
      ),
    );
    g.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    g.setIndex(side === 1 ? [0, 1, 2] : [2, 1, 0]);
    g.computeVertexNormals();
    part(g, wall, x, 0, z + (side * d) / 2);
  }
}

function cabinDoor(
  { box, wood, roof, frame, glass }: BuildingKit,
  x: number,
  front: number,
  h: number,
) {
  const doorHeight = h * 0.72;
  box(6, doorHeight + 0.6, 0.8, frame, x, doorHeight / 2 + 3.25, front + 0.3);
  box(4.9, doorHeight, 0.6, roof, x, doorHeight / 2 + 3, front + 0.8);
  box(
    3.28,
    doorHeight * 0.36,
    0.32,
    glass,
    x,
    doorHeight * 0.66 + 3,
    front + 1.05,
  );
  box(
    0.28,
    doorHeight * 0.4,
    0.4,
    roof,
    x,
    doorHeight * 0.66 + 3,
    front + 1.18,
  );
  box(5.6, 0.55, 2.2, wood, x, 2.92, front + 2.2);
}

/** A cabin on stilts, with its front towards +z. A boat shed has narrower windows, and leaves its
 * front clear for wider doors. */
export function buildCabin(
  kit: BuildingKit,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  boatShed = false,
) {
  const { part, box, beam, ground, wood, wall, roof, frame, glass } = kit;
  box(w, h, d, wall, x, h / 2 + 3, z);
  box(w + 4, 2, d + 4, wood, x, 2, z);
  const pitch = 0.47;
  const rise = Math.tan(pitch) * w * 0.5;
  const ridge = h + 3 + rise;
  const front = z + d / 2;
  cabinRoof(kit, x, z, w, d, h, pitch, rise);
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const px = x + a * w * 0.44,
        pz = z + b * d * 0.43;
      beam([px, ground(px, pz) - 1, pz], [px, 3, pz], 0.7, wood);
    }
  const wy = h * 0.55 + 3;
  const wh = h * 0.44;
  for (const side of [-1, 1] as const) {
    sash(
      kit,
      x + side * w * (boatShed ? 0.37 : 0.3),
      wy,
      front,
      w * (boatShed ? 0.115 : 0.17),
      wh,
      0,
    );
    for (const row of [-1, 0, 1])
      sash(kit, x + side * w * 0.5, wy, z + row * d * 0.29, d * 0.19, wh, side);
    box(0.9, h, 0.95, frame, x + (side * (w - 0.55)) / 2, 3 + h / 2, front);
    box(0.9, h, 0.95, frame, x + (side * (w - 0.55)) / 2, 3 + h / 2, z - d / 2);
  }
  const eye = ridge - rise * 0.62;
  const radius = Math.min(2.45, rise * 0.295);
  part(
    new T.CylinderGeometry(radius, radius, 0.85, 16),
    roof,
    x,
    eye,
    front + 0.35,
    Math.PI / 2,
  );
  part(
    new T.CylinderGeometry(radius * 0.6, radius * 0.6, 0.22, 16),
    glass,
    x,
    eye,
    front + 0.83,
    Math.PI / 2,
  );
  if (!boatShed) cabinDoor(kit, x, front, h);
}
