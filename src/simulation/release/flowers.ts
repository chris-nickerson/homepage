import * as T from "three";
import type { Flight } from "../flight/flight";
import { KESTREL_VENT as VENT } from "../aircraft/kestrel";
import { bloom, fallingPetals, pollen } from "./flower-shapes";
import { BLOSSOM, flowerMaterials, RIPPLE_DURATION } from "./flower-materials";
import { terrainHeight } from "../inlet/terrain";
import { seededRandom, TICK } from "../math";

/** Flower drops per second. Each impact plants a pair of blossoms. */
export const FLOWERS_PER_SECOND = 26;
const MAX_FALL = 10;
const PATCH_SIZE = 256;
const PATCHES = 8;
const MAX_CANOPY_HEIGHT = 25;
const palette = [
  0xff234d, 0xff527f, 0xff9992, 0xff6327, 0xffad23, 0xffe9ba, 0xff4783,
  0xc17eff,
].map((hex) => new T.Color(hex));

function launch(velocity: T.Vector3) {
  return new T.Vector3(0.88 * velocity.x, -9, 0.88 * velocity.z);
}

function fall(p: T.Vector3, v: T.Vector3, wind: T.Vector3, dt: number) {
  p.x += (v.x + wind.x) * dt;
  p.z += (v.z + wind.z) * dt;
  v.y -= 96 * dt;
  p.y += v.y * dt;
}

/** Where the centre of a release would land. */
export function predictFlowerImpact(
  position: T.Vector3,
  velocity: T.Vector3,
  wind: T.Vector3,
) {
  const p = position.clone();
  p.y += VENT.y;
  p.z += VENT.z;
  const v = launch(velocity);
  for (let i = 0; i < MAX_FALL / TICK; i++) {
    fall(p, v, wind, TICK);
    const y = Math.max(0, terrainHeight(p.x, p.z));
    if (p.y <= y) {
      p.y = y;
      break;
    }
  }
  return p;
}

class Instances {
  readonly planted: T.InstancedBufferAttribute;
  readonly tint: T.InstancedBufferAttribute;
  constructor(count: number) {
    const attribute = () =>
      new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(
        T.DynamicDrawUsage,
      );
    this.planted = attribute();
    this.tint = attribute();
  }

  mesh(
    scene: T.Scene,
    shape: T.BufferGeometry,
    material: T.ShaderMaterial,
    name: string,
  ) {
    const geometry = new T.InstancedBufferGeometry();
    geometry.index = shape.index;
    geometry.attributes = {
      ...shape.attributes,
      planted: this.planted,
      tint: this.tint,
    };
    geometry.instanceCount = 0;
    const mesh = new T.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  }

  set(i: number, p: T.Vector3, birth: number, color: T.Color, size: number) {
    this.planted.setXYZW(i, p.x, p.y, p.z, birth);
    this.tint.setXYZW(i, color.r, color.g, color.b, size);
    this.planted.needsUpdate = this.tint.needsUpdate = true;
  }
}

interface Seed {
  position: T.Vector3;
  velocity: T.Vector3;
  birth: number;
  signedRadius: number;
  color: T.Color;
}

export class FlowerRelease {
  private readonly materials;
  private readonly air = new Instances(MAX_FALL * FLOWERS_PER_SECOND);
  private readonly petals;
  private readonly sparks;
  private readonly seeds: Seed[] = [];
  private readonly patches;
  private readonly random = seededRandom(8421);
  private readonly root = new T.Vector3();
  private nextSeedIn = 0;
  private emitting = false;
  private sequence = 0;
  /** All blossoms planted since clear(), including those outside the rendered patches. */
  bloomCount = 0;
  get falling() {
    return this.seeds.length > 0;
  }

  constructor(
    scene: T.Scene,
    private readonly onImpact: (x: number, z: number) => void,
    private readonly heightAt: (x: number, z: number) => number,
    private readonly waterLevel: number,
  ) {
    this.materials = flowerMaterials(waterLevel);
    this.petals = this.air.mesh(
      scene,
      fallingPetals(),
      this.materials.petals,
      "Falling petals",
    );
    this.sparks = this.air.mesh(
      scene,
      pollen(),
      this.materials.pollen,
      "Pollen",
    );
    const flower = bloom(),
      ripple = new T.PlaneGeometry(2, 2);
    this.patches = Array.from({ length: PATCHES }, () => {
      const instances = new Instances(PATCH_SIZE);
      const mesh = instances.mesh(
        scene,
        flower,
        this.materials.flowers,
        "Wildflowers and water lilies",
      );
      mesh.frustumCulled = true;
      mesh.geometry.boundingSphere = new T.Sphere();
      const rings = instances.mesh(
        scene,
        ripple,
        this.materials.ripples,
        "Lily ripples",
      );
      rings.frustumCulled = true;
      rings.geometry.boundingSphere = mesh.geometry.boundingSphere;
      return {
        instances,
        mesh,
        rings,
        bounds: new T.Box3(),
        lastLily: -Infinity,
      };
    });
  }

  emit(dt: number, f: Flight) {
    this.emitting = true;
    const due = Math.ceil((dt - this.nextSeedIn) * FLOWERS_PER_SECOND);
    this.nextSeedIn += due / FLOWERS_PER_SECOND - dt;
    for (let n = 0; n < due; n++) {
      if (this.seeds.length === this.air.planted.count) break;
      const i = this.sequence++;
      const side = i % 2 ? -1 : 1;
      const position = VENT.clone();
      position.x *= side;
      position.applyQuaternion(f.quaternion).add(f.position);
      const velocity = launch(f.velocity);
      const spread = side * (this.random() * 22 - 8);
      velocity.x += spread * Math.cos(f.heading);
      velocity.z += spread * Math.sin(f.heading);
      velocity.y *= 0.65 + this.random() * 0.7;
      const hue = Math.floor(i / 18 + this.random() * 3) % palette.length;
      this.seeds.push({
        position,
        velocity,
        birth: this.materials.uniforms.uTime.value,
        signedRadius: side * (BLOSSOM.radius + this.random() * BLOSSOM.spread),
        color: palette[hue],
      });
    }
  }

  bloomGrove(grove: { x: number; z: number; radius: number }) {
    for (let i = 0; i < 224; i++) {
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      const reach = Math.sqrt((i + this.random()) / 224);
      const distance =
        reach * grove.radius * (0.82 + 0.1 * Math.cos(5 * angle));
      const x = grove.x + Math.cos(angle) * distance;
      const z = grove.z + Math.sin(angle) * distance;
      if (this.heightAt(x, z) <= this.waterLevel) continue;
      this.plant(
        x,
        z,
        this.materials.uniforms.uTime.value + reach * 0.85,
        palette[Math.floor(2 * this.random() + reach * 6)],
        3.8 + this.random() * 2.2,
      );
    }
  }

  private plant(
    x: number,
    z: number,
    birth: number,
    color: T.Color,
    radius: number,
  ) {
    const patch =
      this.patches[Math.floor(this.bloomCount / PATCH_SIZE) % PATCHES];
    const i = this.bloomCount++ % PATCH_SIZE;
    const { instances, bounds, mesh } = patch;
    this.root.set(x, Math.max(this.waterLevel, this.heightAt(x, z)), z);
    instances.set(i, this.root, birth, color, radius);
    mesh.visible = true;
    mesh.geometry.instanceCount = Math.max(mesh.geometry.instanceCount, i + 1);
    patch.rings.geometry.instanceCount = mesh.geometry.instanceCount;
    if (this.root.y === this.waterLevel)
      patch.lastLily = Math.max(patch.lastLily, birth);
    bounds.expandByPoint(this.root);
    if (i === PATCH_SIZE - 1) bounds.setFromBufferAttribute(instances.planted);
    bounds.getBoundingSphere(mesh.geometry.boundingSphere!).radius +=
      MAX_CANOPY_HEIGHT;
  }

  /** Re-root the garden when a visit changes the terrain mesh under existing plants. */
  refreshGround() {
    for (const patch of this.patches) {
      const { instances, mesh, bounds } = patch;
      const count = mesh.geometry.instanceCount;
      if (!count) continue;
      const roots = instances.planted;
      bounds.makeEmpty();
      patch.lastLily = -Infinity;
      for (let i = 0; i < count; i++) {
        this.root.fromBufferAttribute(roots, i);
        const { x, z } = this.root;
        this.root.y = Math.max(this.waterLevel, this.heightAt(x, z));
        roots.setY(i, this.root.y);
        if (this.root.y === this.waterLevel)
          patch.lastLily = Math.max(patch.lastLily, roots.getW(i));
        bounds.expandByPoint(this.root);
      }
      roots.needsUpdate = true;
      bounds.getBoundingSphere(mesh.geometry.boundingSphere!).radius +=
        MAX_CANOPY_HEIGHT;
    }
    const { uTime, uNight } = this.materials.uniforms;
    this.updateRipples(uTime.value, uNight.value);
  }

  private updateRipples(time: number, night: number) {
    for (const { rings, lastLily } of this.patches)
      rings.visible =
        Number.isFinite(lastLily) &&
        (night > 0 || time - lastLily < RIPPLE_DURATION);
  }

  update(dt: number, wind: T.Vector3, night: number) {
    const uniforms = this.materials.uniforms;
    const time = (uniforms.uTime.value += dt);
    uniforms.uNight.value = night;
    if (dt === 0) return this.updateRipples(time, night);
    if (!this.emitting) this.nextSeedIn = 0;
    this.emitting = false;
    if (!this.seeds.length && !this.bloomCount) return;
    let count = 0;
    for (const seed of this.seeds) {
      const { position: p, velocity, color, birth } = seed;
      fall(p, velocity, wind, dt);
      if (p.y <= Math.max(this.waterLevel, this.heightAt(p.x, p.z))) {
        this.onImpact(p.x, p.z);
        const radius = Math.abs(seed.signedRadius);
        this.plant(p.x, p.z, time, color, radius);
        const angle = this.random() * Math.PI * 2;
        const distance = radius * 1.45;
        this.plant(
          p.x + Math.cos(angle) * distance,
          p.z + Math.sin(angle) * distance,
          time + 0.14,
          this.random() < 0.52 ? palette[5] : color,
          radius * BLOSSOM.companion,
        );
      } else if (time - birth < MAX_FALL) {
        this.seeds[count] = seed;
        this.air.set(count++, p, birth, color, seed.signedRadius);
      }
    }
    this.seeds.length = count;
    for (const mesh of [this.petals, this.sparks]) {
      mesh.geometry.instanceCount = count;
      mesh.visible = count > 0;
    }
    this.updateRipples(time, night);
  }

  clearFalling() {
    this.seeds.length = this.nextSeedIn = 0;
    this.emitting = false;
    this.petals.visible = this.sparks.visible = false;
    this.petals.geometry.instanceCount = this.sparks.geometry.instanceCount = 0;
  }

  clear() {
    this.clearFalling();
    this.bloomCount = 0;
    for (const patch of this.patches) {
      const { mesh, bounds, rings } = patch;
      rings.visible = false;
      patch.lastLily = -Infinity;
      mesh.visible = false;
      mesh.geometry.instanceCount = rings.geometry.instanceCount = 0;
      bounds.makeEmpty();
    }
  }
}
