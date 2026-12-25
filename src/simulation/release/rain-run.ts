import * as T from "three";
import { terrainHeight } from "../inlet/terrain";
import { seededRandom, clamp } from "../math";
import type { Flight } from "../flight/flight";
import { groves } from "../inlet/groves";

type ImpactPredictor = (
  position: T.Vector3,
  velocity: T.Vector3,
  wind: T.Vector3,
) => T.Vector3;

const REQUIRED_WATER = 180;
const BUSHES_PER_GROVE = 120;

/** Three groves to water or plant in turn. */
export class RainRun {
  active = false;
  index = 0;
  delivered = groves.map(() => 0);
  missed = false;
  /** Where the aiming mark is shown. */
  mark = new T.Vector3();
  get grove() {
    return groves[this.index];
  }
  get progress() {
    return this.progressOf(this.index);
  }
  progressOf(index: number) {
    return clamp(this.delivered[index] / REQUIRED_WATER, 0, 1);
  }
  get complete() {
    return this.progress >= 1;
  }
  get finished() {
    return this.delivered.every((v) => v >= REQUIRED_WATER);
  }
  get aimed() {
    return (
      Math.hypot(this.mark.x - this.grove.x, this.mark.z - this.grove.z) <
      this.grove.radius * 0.85
    );
  }
  start(f: Flight, index: number, fresh: boolean) {
    if (fresh) this.delivered.fill(0);
    this.active = true;
    this.index = index;
    this.missed = false;
    const g = this.grove;
    let high = terrainHeight(g.x, g.z);
    for (let z = g.z; z < g.z + 900; z += 50)
      high = Math.max(high, terrainHeight(g.x, z));
    f.enterRun(g.x, high + 125, g.z + 900);
  }
  deposit(x: number, z: number, amount: number) {
    if (!this.active) return;
    const g = this.grove;
    if (Math.hypot(x - g.x, z - g.z) < g.radius)
      this.delivered[this.index] += amount;
  }
  /** `predict` says where something released now would land. */
  update(f: Flight, predict: ImpactPredictor) {
    if (!this.active) return;
    this.mark.copy(predict(f.position, f.velocity, f.wind));
    // The mark floats two metres above the landing point.
    this.mark.y += 2;
    this.missed = !this.complete && f.position.z < this.grove.z - 240;
  }
  stop() {
    this.active = false;
  }
  stats() {
    return this.active
      ? {
          index: this.index,
          progress: this.progress,
          complete: this.complete,
          finished: this.finished,
          aimed: this.aimed,
          missed: this.missed,
        }
      : null;
  }
}

export function createGroves(scene: T.Scene, run: RainRun) {
  const root = new T.Group();
  root.visible = false;
  scene.add(root);
  const random = seededRandom(918);
  const geo = new T.IcosahedronGeometry(1, 1);
  geo.translate(0, 1, 0);
  const leaves = new T.InstancedMesh(
    geo,
    new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }),
    groves.length * BUSHES_PER_GROVE,
  );
  leaves.castShadow = true;
  const transforms: {
    x: number;
    y: number;
    z: number;
    r: number;
    grove: number;
  }[] = [];
  const d = new T.Object3D(),
    col = new T.Color();
  for (let i = 0; i < leaves.count; i++) {
    const grove = Math.floor(i / BUSHES_PER_GROVE);
    const g = groves[grove],
      angle = random() * Math.PI * 2,
      r = Math.sqrt(random()) * g.radius * 0.88;
    const x = g.x + Math.cos(angle) * r,
      z = g.z + Math.sin(angle) * r;
    transforms.push({
      x,
      y: Math.max(0, terrainHeight(x, z)),
      z,
      r: 2 + random() * 3,
      grove,
    });
  }
  root.add(leaves);
  const rings = groves.map((g) => {
    const pts = [];
    for (let i = 0; i <= 100; i++) {
      const t = (i / 100) * Math.PI * 2,
        r = g.radius * (1 + 0.035 * Math.sin(t * 7) + 0.02 * Math.cos(t * 11));
      const x = g.x + Math.cos(t) * r,
        z = g.z + Math.sin(t) * r;
      pts.push(new T.Vector3(x, Math.max(0, terrainHeight(x, z)) + 1.2, z));
    }
    const line = new T.Line(
      new T.BufferGeometry().setFromPoints(pts),
      new T.LineBasicMaterial({
        color: 0xf5d094,
        transparent: true,
        opacity: 0.8,
      }),
    );
    root.add(line);
    return line;
  });
  const growth = groves.map(() => 0);
  let lastTime = 0;
  return {
    update(time: number, flowers: boolean) {
      const dt = time - lastTime;
      lastTime = time;
      root.visible = run.active;
      if (!run.active) return;
      leaves.visible = !flowers;
      rings.forEach((r, i) => {
        r.visible = i === run.index && !(flowers && run.complete);
        r.material.opacity = 0.65 + Math.sin(time * 1.5) * 0.1;
        r.material.color.set(run.complete ? 0xbad780 : 0xf5d094);
      });
      if (flowers) return;
      for (let j = 0; j < growth.length; j++)
        growth[j] += (run.progressOf(j) - growth[j]) * Math.min(1, dt * 0.8);
      transforms.forEach((p, i) => {
        const g = growth[p.grove];
        d.position.set(p.x, p.y, p.z);
        d.scale.set(
          p.r * (0.4 + g * 0.8),
          p.r * (0.25 + g * 1.9),
          p.r * (0.4 + g * 0.8),
        );
        d.rotation.y = i * 2.39;
        d.updateMatrix();
        leaves.setMatrixAt(i, d.matrix);
        col.setRGB(0.39 - g * 0.2, 0.31 + g * 0.15, 0.13 - g * 0.02);
        leaves.setColorAt(i, col);
      });
      leaves.instanceMatrix.needsUpdate = true;
      leaves.instanceColor!.needsUpdate = true;
    },
  };
}
