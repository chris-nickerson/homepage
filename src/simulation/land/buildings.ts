import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { places, type Place, type PlaceId } from "../inlet/places";
import { createBuildingKit, type BuildingKit } from "./building-kit";
import { buildCabin } from "./cabin";
import { createNightLights } from "./night-lights";

/** The glasshouse on its own deck, with a plant in each bed. */
function greenhouse(kit: BuildingKit) {
  const { part, box, beam, deck, lamp, wood, roof, frame } = kit;
  const cx = 30.5,
    cz = -12;
  const left = cx - 12.5,
    right = cx + 12.5,
    front = cz + 17,
    back = cz - 17;
  deck(29, 35, cx - 0.5, cz, 4);
  const glazing = new T.MeshPhysicalMaterial({
    color: 0xb1cfc2,
    roughness: 0.18,
    metalness: 0.08,
    transparent: true,
    opacity: 0.42,
    side: T.DoubleSide,
    depthWrite: false,
  });
  kit.glowing.set(glazing, { color: new T.Color(0xe2ae70), intensity: 0.13 });
  for (const x of [left + 5, right - 5]) lamp(x, 13.6, cz + 8.1, 7);
  const green = new T.MeshStandardMaterial({
    color: 0x587e39,
    roughness: 1,
  });
  const shell = new T.BufferGeometry();
  shell.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [
        [left, 4, front],
        [left, 24, cz],
        [left, 4, back],
        [right, 4, front],
        [right, 24, cz],
        [right, 4, back],
      ].flat(),
      3,
    ),
  );
  shell.setAttribute(
    "uv",
    new T.Float32BufferAttribute([0, 0, 0.5, 1, 1, 0, 0, 0, 0.5, 1, 1, 0], 2),
  );
  shell.setIndex([0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5, 0, 2, 1, 3, 4, 5]);
  shell.computeVertexNormals();
  part(shell, glazing, 0, 0, 0);
  for (let x = left + 4; x <= right - 4; x += 5)
    for (const z of [cz - 9, cz, cz + 9]) {
      box(3.5, 1.1, 5, wood, x, 5, z);
      const height = 1.55 + 0.9 * Math.sin(x * 3.11 + z * 0.78);
      const plant = new T.IcosahedronGeometry(1, 0).scale(
        2.1,
        height * 1.8,
        2.25,
      );
      part(plant, green, x, 5.6 + height, z, 0, x + z);
    }

  for (let x = left; x <= right; x += 5) {
    beam([x, 4, front], [x, 24, cz], 0.35, frame);
    beam([x, 24, cz], [x, 4, back], 0.35, frame);
  }
  beam([left, 24, cz], [right, 24, cz], 0.4, frame);
  for (const x of [left, right]) {
    beam([x, 4, cz], [x, 24, cz], 0.35, frame);
    beam([x, 14, cz - 8.5], [x, 14, cz + 8.5], 0.26, frame);
  }
  box(26, 1.4, 35, roof, cx, 4.55, cz);
  for (const z of [cz - 8.5, cz + 8.5])
    beam([left, 14, z], [right, 14, z], 0.22, frame);
}

/** Returns the rotor, which `update` turns. */
function windTurbine({ root, part, ground, wood, frame }: BuildingKit) {
  const cx = -45,
    cz = 20;
  const foot = ground(cx, cz) - 1;
  part(
    new T.CylinderGeometry(0.65, 1.55, 56 - foot, 8),
    frame,
    cx,
    (foot + 56) / 2,
    cz,
  );
  const hub = new T.CylinderGeometry(1.7, 1.3, 4.6, 10);
  const spinner = new T.CylinderGeometry(0.87, 1.7, 2, 10);
  part(hub, frame, cx, 56, cz, Math.PI / 2);
  part(spinner, wood, cx, 56, cz + 3.2, Math.PI / 2);
  const rotor = new T.Group();
  rotor.position.set(cx, 56, cz + 2.7);
  root.add(rotor);
  const blade = new T.Shape();
  blade.moveTo(-0.55, 0);
  blade.lineTo(-1.65, 6);
  blade.lineTo(0.75, 19);
  blade.lineTo(1.36, 18.8);
  blade.lineTo(0.5, 0);
  const foil = new T.ExtrudeGeometry(blade, {
    depth: 0.38,
    bevelEnabled: false,
  });
  rotor.add(
    new T.Mesh(
      mergeGeometries(
        [0, 1, 2].map((i) => foil.clone().rotateZ((i * Math.PI * 2) / 3)),
      ),
      frame,
    ),
  );
  return rotor;
}

function buildMemory(kit: BuildingKit) {
  buildCabin(kit, -8, -8, 42, 30, 15);
  buildCabin(kit, -30, -43, 24, 22, 12);
  greenhouse(kit);
  const rotor = windTurbine(kit);
  terrace(kit, 14, 22);
  berth(kit, 24.5);
  return rotor;
}

function waterTank({ part, deck, roof, frame }: BuildingKit) {
  const cx = -31,
    cz = -15;
  deck(14, 14, cx, cz, 2.5);
  part(new T.CylinderGeometry(5, 5, 9, 24), roof, cx, 7, cz);
  part(new T.ConeGeometry(5.3, 2.2, 24), frame, cx, 12.6, cz);
  for (const y of [3.5, 7.2, 10.8])
    part(new T.CylinderGeometry(5.1, 5.1, 0.26, 24), frame, cx, y, cz);
}

/** A boat shed behind a gantry, with a water tank and a row of drums. */
function buildWorkshop(kit: BuildingKit) {
  const { part, box, beam, deck, lamp, wood, wall, roof, frame, bulb } = kit;
  buildCabin(kit, 0, 0, 46, 40, 17, true);
  buildCabin(kit, 8, -39, 22, 25, 12);
  deck(70, 58, 2, 8, 2.5);
  const gantryZ = 35;
  for (const x of [-29, 29])
    beam([x, 2, gantryZ], [x, 29, gantryZ], 0.8, frame);
  beam([-29, 29, gantryZ], [29, 29, gantryZ], 0.85, frame);
  for (const x of [-22, 22]) lamp(x, 28, gantryZ, 9);
  beam([10, 29, gantryZ], [10, 12, gantryZ], 0.3, wood);

  waterTank(kit);

  box(22, 13, 0.65, roof, 0, 9, 21);
  for (const x of [-8, -4, 0, 4, 8]) box(0.39, 12.8, 0.42, wood, x, 9, 21.5);
  box(21.8, 0.6, 0.65, wood, 0, 9, 21.65);
  for (const x of [-22, 22]) {
    beam([Math.sign(x) * 29, 21, gantryZ], [x, 29, gantryZ], 0.56, wood);
    box(2.8, 0.7, 1.4, roof, x, 28.7, gantryZ);
    box(1.7, 0.8, 1.1, bulb, x, 28, gantryZ);
  }
  box(3.8, 2.4, 2.8, roof, 10, 29, gantryZ);
  for (const x of [-11.5, 11.5]) box(1.2, 14, 1.3, frame, x, 9.5, 21.5);
  box(24, 1.2, 1.5, frame, 0, 16.5, 21.5);
  part(
    new T.TorusGeometry(1.0, 0.25, 6, 14, Math.PI * 1.65),
    frame,
    10.6,
    11.4,
    gantryZ,
  );

  for (let j = 0; j < 3; j++) {
    const x = 17 + j * 5;
    part(new T.CylinderGeometry(1.65, 1.65, 4.5, 14), wall, x, 4.9, 26);
    for (const y of [3.7, 6.2])
      part(new T.CylinderGeometry(1.72, 1.72, 0.3, 14), frame, x, y, 26);
  }

  railing(kit, 36.5, 32);
  lampPosts(kit, [-22, 22], 23.5);
  berth(kit, 33);
}

/** The middle of the lighthouse, in metres from the origin of the `dock` place. */
export const lighthouseCenter = { x: -22, z: -27 };

function lighthouse(kit: BuildingKit) {
  const { part, box, beam, ground, deck, lamp } = kit;
  const { wood, roof, frame, glass, lantern, bulb } = kit;
  const { x: cx, z: cz } = lighthouseCenter;
  const foundation = new T.MeshStandardMaterial({
    color: 0x777a6d,
    roughness: 0.97,
  });
  const footing =
    Math.min(
      ground(cx - 10, cz),
      ground(cx, cz - 10),
      ground(cx, cz + 10),
      ground(cx + 10, cz),
      0,
    ) - 2;
  part(
    new T.CylinderGeometry(8.9, 10, 1 - footing, 20),
    foundation,
    cx,
    (1 + footing) / 2,
    cz,
  );
  part(new T.CylinderGeometry(6, 8, 40, 16), frame, cx, 20, cz);
  part(new T.CylinderGeometry(7.5, 7.5, 4, 16), roof, cx, 41, cz);
  part(new T.CylinderGeometry(5.5, 5.5, 7, 16), lantern, cx, 46, cz);
  part(new T.ConeGeometry(8, 5, 16), wood, cx, 52, cz);
  beam([cx, 54, cz], [cx, 58, cz], 0.22, roof);
  part(new T.CylinderGeometry(8.25, 8.25, 0.72, 16), roof, cx, 49.6, cz);
  part(new T.CylinderGeometry(8.25, 8.25, 0.85, 16), roof, cx, 43, cz);
  for (const y of [14, 33]) {
    const r = 8 - y * 0.05;
    box(0.9, 4.4, 2.6, roof, cx - r, y, cz);
    box(0.35, 3.25, 1.55, glass, cx - r - 0.46, y, cz);
  }
  deck(8, 23, cx, cz + 19, 2.5);
  box(5, 7, 1.25, roof, cx, 6, cz + 7.65);
  box(3, 2, 0.45, glass, cx, 7, cz + 8.44);
  part(new T.CylinderGeometry(6.95, 7.2, 5, 16), roof, cx, 25, cz);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6,
      b = ((i + 1) * Math.PI) / 6;
    const x = cx + Math.cos(a) * 7,
      z = cz + Math.sin(a) * 7;
    beam([x, 43, z], [x, 45.5, z], 0.18, frame);
    beam(
      [x, 45.5, z],
      [cx + Math.cos(b) * 7, 45.5, cz + Math.sin(b) * 7],
      0.18,
      frame,
    );
    if (i % 2 === 0)
      beam(
        [cx + Math.cos(a) * 5.6, 43, cz + Math.sin(a) * 5.6],
        [cx + Math.cos(a) * 5.6, 49, cz + Math.sin(a) * 5.6],
        0.25,
        roof,
      );
  }
  part(new T.CylinderGeometry(5.58, 5.58, 1.4, 16), bulb, cx, 46.5, cz);
  lamp(cx, 46.5, cz, 19, "beacon");
}

function buildDock(kit: BuildingKit) {
  buildCabin(kit, 0, -8, 25, 23, 13);
  buildCabin(kit, -4, -34, 14, 18, 9);
  lighthouse(kit);
  terrace(kit, 4.5, 8);
  berth(kit, 24.5);
}

/** The deck in front of the cabins, with its railing and lamps, two benches and a stack of logs. */
function terrace(kit: BuildingKit, logsX: number, lampX: number) {
  const { part, box, deck, wood, roof } = kit;
  deck(49, 27, 0, 17, 2.5);
  for (const x of [-15, -6]) {
    box(7, 0.5, 2.4, wood, x, 4.8, 15);
    box(7, 2, 0.4, wood, x, 6.1, 14);
    for (const side of [-1, 1]) box(0.5, 2.7, 2, roof, x + side * 2.6, 3.6, 15);
  }
  for (let j = 0; j < 9; j++)
    part(
      new T.CylinderGeometry(0.55, 0.55, 3.8, 8),
      wood,
      logsX + (j % 3) * 1.2,
      3 + Math.floor(j / 3) * 1.1,
      17,
      Math.PI / 2,
    );
  railing(kit, 30, 24);
  lampPosts(kit, [-22, lampX], 16);
}

function railing(
  { box, wood, frame }: BuildingKit,
  z: number,
  halfSpan: number,
) {
  for (const x of [-halfSpan, -halfSpan / 2, 0, halfSpan / 2, halfSpan])
    box(1, 4.4, 1, wood, x, 3, z);
  box(halfSpan * 2 + 0.9, 0.35, 0.47, wood, 0, 3.45, z);
  box(halfSpan * 2 + 0.9, 0.35, 0.47, frame, 0, 5.05, z);
}

/** Which way along x the shore lies from the berth. */
const shoreSide = (place: Place) => Math.sign(place.x - place.berth.x);

/** Lamp posts along the porch. The one nearer the water lights the shore. */
function lampPosts(
  { place, box, beam, lamp, roof, bulb }: BuildingKit,
  posts: number[],
  z: number,
) {
  for (const x of posts) {
    beam([x, 1, z], [x, 7, z], 0.16, roof);
    box(0.8, 1.3, 0.8, bulb, x, 7, z);
    lamp(x, 7, z, 6.3, Math.sign(x) === -shoreSide(place) ? "shore" : "lamp");
    box(1.4, 0.2, 1.4, roof, x, 7.8, z);
  }
}

/** The floating dock where an aircraft ties up, and the gangway down to it from the porch, which
 * starts `gangwayX` to the side of the place. */
function berth(kit: BuildingKit, gangwayX: number) {
  const { place, root, part, box, lamp, wood, roof, frame } = kit;
  const shore = shoreSide(place);
  const deckY = 1.15 - root.position.y;
  const faceX = place.berth.x - place.x + shore * 7.3;
  const dockZ = place.berth.z - place.z;
  const dockWidth = 8,
    dockLength = 31;
  const dockX = faceX + (shore * dockWidth) / 2;
  for (const end of [-1, 1])
    lamp(dockX + shore * 3.3, deckY + 0.47, dockZ + end * 14.4, 5.7, "marker");
  box(dockWidth, 1.1, dockLength, roof, dockX, deckY - 0.85, dockZ);
  for (let i = 0; i < 32; i++)
    box(
      dockWidth,
      0.5,
      dockLength / 32 - 0.035,
      wood,
      dockX,
      deckY,
      dockZ + ((i - 15.5) * dockLength) / 32,
    );
  for (const dz of [-11, 0, 11]) {
    part(
      new T.CylinderGeometry(0.45, 0.45, 1.2, 12),
      roof,
      faceX - shore * 0.35,
      deckY - 0.43,
      dockZ + dz,
    );
    const cleatX = faceX + shore * 0.9;
    box(0.4, 0.45, 0.65, frame, cleatX, deckY + 0.45, dockZ + dz);
    box(0.46, 0.3, 1.65, frame, cleatX, deckY + 0.78, dockZ + dz);
  }
  gangway(
    kit,
    new T.Vector3(-shore * gangwayX, 2.25, 28),
    new T.Vector3(faceX + shore * dockWidth, deckY, dockZ),
  );
}

function gangway(
  { box, beam, ground, lamp, wood, frame }: BuildingKit,
  start: T.Vector3,
  end: T.Vector3,
) {
  const run = end.x - start.x;
  const count = Math.ceil(Math.abs(run) / 1.5);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    box(
      Math.abs(run) / count - 0.03,
      0.55,
      5.4,
      wood,
      start.x + run * t,
      start.y + (end.y - start.y) * t,
      start.z + (end.z - start.z) * t,
    );
  }
  for (const dz of [-2.35, 2.35]) {
    const z = start.z + dz;
    beam([start.x, start.y - 0.38, z], [end.x, end.y - 0.38, z], 0.35, wood);
    const bays = Math.ceil(Math.abs(run) / 11);
    for (let i = 0; i <= bays; i++) {
      const t = i / bays,
        x = start.x + run * t,
        y = start.y + (end.y - start.y) * t;
      const bed = ground(x, z);
      beam([x, Math.min(y - 1, bed - 1), z], [x, y + 1.9, z], 0.32, wood);
      if (dz < 0 && (i % 2 === 0 || i === bays)) lamp(x, y + 2.22, z, 5.3);
    }
    beam([start.x, start.y + 1.9, z], [end.x, end.y + 1.9, z], 0.17, frame);
  }
}

/** The cabins, docks and masts of each place, lit from inside at night. */
export function createBuildings(scene: T.Scene) {
  const lighting = createNightLights(scene);
  function raise<Built>(place: Place, build: (kit: BuildingKit) => Built) {
    const kit = createBuildingKit(scene, place, lighting);
    const built = build(kit);
    kit.finish();
    return { root: kit.root, built };
  }
  const memory = raise(places.memory, buildMemory);
  const workshop = raise(places.workshop, buildWorkshop);
  const dock = raise(places.dock, buildDock);
  lighting.finish();
  const rotor = memory.built;
  const roots: Record<PlaceId, T.Group> = {
    memory: memory.root,
    workshop: workshop.root,
    dock: dock.root,
  };
  return {
    roots,
    setNight: lighting.setNight,
    update: (time: number, aircraft: T.Vector3) => {
      rotor.rotation.z = time * 0.65;
      lighting.update(time, aircraft);
    },
  };
}
