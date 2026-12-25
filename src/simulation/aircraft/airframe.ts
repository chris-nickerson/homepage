import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FLOAT_OFFSET } from "../flight/float-contact";
import { smoothstep } from "../math";
import { AirframeMotion, type AircraftState } from "./aircraft-motion";
import { addFloats } from "./floats";
import { createMaterials } from "./materials";
import { navigationLights } from "./navigation-lights";
import { createPropeller, type PropellerPlan } from "./propeller";
import { createShapes, surface } from "./shapes";

/** Metres to one model unit. */
export const AIRFRAME_SCALE = 2;
/** The bar that the water leaves from, in model units. Its nozzles hang down to `nozzleY`. */
export const SPRAY_BAR = { halfSpan: 5, y: -0.8, nozzleY: -1.1, z: 1 };

/** What the aircraft are built with: shapes, materials, and the parts that move in flight. `finish`
 * merges the still parts and returns the plane with its `update`. */
export function createAirframe(name: string) {
  const root = new T.Group();
  root.name = name;
  const shapes = createShapes(root);
  const materials = createMaterials();
  const { mesh, rod } = shapes;
  const { metal, brass, fabric } = materials;
  const motion = new AirframeMotion();
  const controls: { hinge: T.Group; side: number }[] = [];
  const flexible: T.Mesh[] = [];
  const lights: { position: T.Vector3; y: number; bend: number }[] = [];
  const bend = (braced: boolean) => (braced ? 0.058 : 0.16);

  function wingtipLight(position: T.Vector3, braced?: boolean) {
    lights.push({
      position,
      y: position.y,
      bend: braced === undefined ? 0 : bend(braced),
    });
  }
  function flexWing(part: T.Mesh, span: number, x: number, braced: boolean) {
    const geometry = part.geometry;
    const { position, normal } = geometry.attributes;
    const delta = new T.BufferAttribute(
      new Float32Array(position.count * 3),
      3,
    );
    const tilt = new T.BufferAttribute(new Float32Array(position.count * 3), 3);
    const half = span / 2;
    const reach = half * (braced ? 0.28 : 0.65);
    const tip = bend(braced);
    for (let i = 0; i < position.count; i++) {
      const station = position.getX(i) + x;
      const t = Math.max(0, 1 - (half - Math.abs(station)) / reach);
      delta.setY(i, tip * t * t);
      tilt.setX(
        i,
        (-Math.sign(station) * 2 * tip * t * normal.getY(i)) / reach,
      );
    }
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [delta];
    geometry.morphAttributes.normal = [tilt];
    part.updateMorphTargets();
    flexible.push(part);
  }

  function wing(
    span: number,
    chord: number,
    y: number,
    z: number,
    mat: T.Material = fabric,
    {
      braced,
      flaps,
      lightTips,
    }: { braced: boolean; flaps?: [number, number]; lightTips?: boolean } = {
      braced: true,
    },
  ) {
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [],
      nx = span > 10 ? 72 : 32,
      np = span > 10 ? 40 : 24;
    for (let i = 0; i <= nx; i++) {
      const x = (i / nx - 0.5) * span,
        tip = smoothstep(span * 0.38, span * 0.5, Math.abs(x));
      const c = chord * Math.sqrt(Math.max(0.012, 1 - tip * tip));
      const base = y + Math.abs(x) * 0.014;
      const center = z + tip * 0.15;
      if (lightTips && (i === 0 || i === nx))
        wingtipLight(new T.Vector3(x, base, center), braced);
      for (let j = 0; j <= np; j++) {
        const a = (j / np) * Math.PI * 2,
          t = (1 - Math.cos(a)) * 0.5;
        const thick =
          5 *
          0.1 *
          c *
          (0.2969 * Math.sqrt(t) -
            0.126 * t -
            0.3516 * t * t +
            0.2843 * t * t * t -
            0.1036 * t * t * t * t);
        const camber = 0.032 * c * Math.sin(Math.PI * t);
        pos.push(
          x,
          base + Math.sign(Math.sin(a)) * thick + camber,
          center + (t - 0.5) * c,
        );
        uv.push(x, t);
      }
    }
    const panels: {
      start: number;
      end: number;
      side: number;
      indices: number[];
    }[] = [];
    if (span > 10) {
      const [start, end] = [9, 20];
      panels.push(
        { start, end, side: -1, indices: [] },
        { start: nx - end, end: nx - start, side: 1, indices: [] },
      );
    }
    if (flaps) {
      const [start, end] = flaps;
      panels.push(
        { start, end, side: 0, indices: [] },
        { start: nx - end, end: nx - start, side: 0, indices: [] },
      );
    }
    const hinge = 13;
    const depth = np - 2 * hinge;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < np; j++) {
        const a = i * (np + 1) + j,
          b = a + np + 1;
        const control = panels.find(
          (c) => i >= c.start && i < c.end && j >= hinge && j < np - hinge,
        );
        (control ? control.indices : idx).push(a, a + 1, b, b, a + 1, b + 1);
      }
    for (const i of [0, nx])
      for (let j = 1; j < np - 1; j++) {
        const a = i * (np + 1);
        if (i === 0) idx.push(a, a + j + 1, a + j);
        else idx.push(a, a + j, a + j + 1);
      }
    const g = surface(pos, uv, idx);
    for (const control of panels) {
      for (let i = control.start; i < control.end; i++) {
        const a = i * (np + 1) + hinge,
          b = a + np + 1;
        control.indices.push(a, b, a + depth, b, b + depth, a + depth);
        idx.push(a, a + depth, b, b, a + depth, b + depth);
      }
      for (const i of [control.start, control.end]) {
        const a = i * (np + 1) + hinge;
        for (let j = 1; j < depth - 1; j++) {
          if (i === control.start) control.indices.push(a, a + j + 1, a + j);
          else control.indices.push(a, a + j, a + j + 1);
        }
      }
      const group = new T.Group();
      const centerX = ((control.start + control.end) / (2 * nx) - 0.5) * span;
      const t = (1 - Math.cos((hinge / np) * Math.PI * 2)) * 0.5;
      group.position.set(
        centerX,
        y + Math.abs(centerX) * 0.014 + 0.032 * chord * Math.sin(Math.PI * t),
        z + (t - 0.5) * chord,
      );
      group.name = control.side ? "Aileron" : "Flap";
      root.add(group);
      const first = control.start * (np + 1),
        last = (control.end + 1) * (np + 1);
      const panel = surface(
        pos.slice(3 * first, 3 * last),
        uv.slice(2 * first, 2 * last),
        control.indices.map((i) => i - first),
      );
      panel.translate(
        -group.position.x,
        -group.position.y,
        -group.position.z + 0.012,
      );
      const moving = mesh(panel, mat, 0, 0, 0, group);
      flexWing(moving, span, centerX, braced);
      controls.push({ hinge: group, side: control.side });
    }
    g.setIndex(idx);
    const fixed = mesh(g, mat);
    if (panels.length) flexWing(fixed, span, 0, braced);
    return fixed;
  }
  const propellers: ReturnType<typeof createPropeller>[] = [];
  function addPropeller(plan: PropellerPlan) {
    const propeller = createPropeller(shapes, materials, plan);
    root.add(propeller.hub);
    propellers.push(propeller);
  }
  function addSprayBar() {
    const { halfSpan, y, nozzleY, z } = SPRAY_BAR;
    rod([-halfSpan, y, z], [halfSpan, y, z], 0.055, metal);
    for (let x = -halfSpan; x <= halfSpan; x++)
      rod([x, y, z], [x, nozzleY, z], 0.055, brass);
  }
  function finish(elevator: T.Group, rudders: T.Group[], beacon: T.Vector3) {
    const batches = new Map<T.Material, T.BufferGeometry[]>();
    for (const child of [...root.children]) {
      if (!(child instanceof T.Mesh)) continue;
      const material = child.material as T.Material;
      if (
        material.transparent ||
        child.morphTargetInfluences ||
        lights.some((light) => light.position === child.position)
      )
        continue;
      child.updateMatrix();
      const g = (
        child.geometry.index
          ? child.geometry.toNonIndexed()
          : child.geometry.clone()
      ).applyMatrix4(child.matrix);
      if (!batches.has(material)) batches.set(material, []);
      batches.get(material)!.push(g);
      root.remove(child);
      child.geometry.dispose();
    }
    for (const [material, geometries] of batches) {
      const g = mergeGeometries(geometries);
      mesh(g, material);
      geometries.forEach((g) => g.dispose());
    }
    root.scale.setScalar(AIRFRAME_SCALE);
    if (lights.length !== 2)
      throw new Error(`${name} needs two wingtip lights, not ${lights.length}`);
    const lamps = navigationLights(
      lights.map((light) => light.position),
      beacon,
    );
    root.add(lamps);
    function update(dt: number, state: AircraftState) {
      motion.update(dt, state);
      for (const propeller of propellers) propeller.update(dt, state);
      for (const part of flexible) part.morphTargetInfluences![0] = motion.flex;
      for (const light of lights)
        light.position.y = light.y + light.bend * motion.flex;
      lamps.visible = state.night;
      lamps.material.uniforms.time.value = state.time;
      for (const { hinge, side } of controls) {
        const angle = -side * motion.aileron;
        hinge.rotation.x = side
          ? Math.min(0, angle) + Math.max(0, angle) * 0.68
          : motion.flap;
      }
      elevator.rotation.x = motion.elevator;
      for (const rudder of rudders) rudder.rotation.y = motion.rudder;
    }
    return { root, propeller: propellers.at(0)?.hub, update, motion };
  }
  return {
    root,
    ...shapes,
    ...materials,
    wing,
    wingtipLight,
    addFloats: () =>
      addFloats(shapes, materials, FLOAT_OFFSET / AIRFRAME_SCALE),
    addSprayBar,
    addPropeller,
    finish,
  };
}
export type Airframe = ReturnType<typeof createAirframe>;
