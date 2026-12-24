import * as T from "three";
import { GRAVITY } from "../math";
import { AIRFRAME_SCALE, SPRAY_BAR } from "../aircraft/airframe";
import type { Flight } from "../flight/flight";
import { terrainHeight } from "../inlet/terrain";

/** Metres from the spray bar back to where the drops start. */
const DROP_GAP = 1;
const NOZZLES = {
  span: 2 * SPRAY_BAR.halfSpan * AIRFRAME_SCALE,
  y: SPRAY_BAR.nozzleY * AIRFRAME_SCALE,
  z: SPRAY_BAR.z * AIRFRAME_SCALE + DROP_GAP,
};
const CARRIED_VELOCITY = 0.65;
const SINK = 5;
const SINK_SPREAD = 3;
const WIND_DRAG = 0.15;
export const DROPS_PER_SECOND = 230;
const MAX_FALL = 30;
const DROPS = MAX_FALL * DROPS_PER_SECOND;

const surface = (x: number, z: number) => Math.max(0, terrainHeight(x, z));

/** Where water released now would land. */
export function predictWaterImpact(
  position: T.Vector3,
  velocity: T.Vector3,
  wind: T.Vector3,
) {
  const p = position.clone();
  p.y += NOZZLES.y;
  p.z += NOZZLES.z;
  const v = velocity.clone().multiplyScalar(CARRIED_VELOCITY);
  v.y = -(SINK + SINK_SPREAD / 2);
  const dt = 1 / 30;
  for (let i = 0; i < MAX_FALL / dt; i++) {
    v.x += (wind.x - v.x) * WIND_DRAG * dt;
    v.z += (wind.z - v.z) * WIND_DRAG * dt;
    v.y -= GRAVITY * dt;
    p.addScaledVector(v, dt);
    const ground = surface(p.x, p.z);
    if (p.y <= ground) {
      p.y = ground;
      return p;
    }
  }
  return p;
}

/** A bounded buffer of ballistic drops. A drop that reaches the ground or the sea reports where. */
export class WaterRelease {
  private positions = new Float32Array(DROPS * 3);
  private readonly buffer = new T.BufferAttribute(this.positions, 3).setUsage(
    T.DynamicDrawUsage,
  );
  private readonly nozzle = new T.Vector3();
  private velocities = new Float32Array(DROPS * 3);
  private count = 0;
  private emission = 0;
  readonly mesh: T.Points;
  constructor(
    scene: T.Scene,
    private onImpact: (x: number, z: number) => void,
  ) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", this.buffer);
    g.setDrawRange(0, 0);
    this.mesh = new T.Points(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `varying float vFade;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(280./(-p.z),.65,2.5);vFade=1.-smoothstep(220.,750.,-p.z);gl_Position=projectionMatrix*p;}`,
        fragmentShader: `varying float vFade;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(.83,.94,.91,(1.-smoothstep(.05,.5,d))*.25*vFade);}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  emit(dt: number, f: Flight) {
    this.emission += dt * DROPS_PER_SECOND;
    while (this.emission >= 1 && this.count < DROPS) {
      this.emission--;
      const j = this.count++ * 3;
      this.nozzle
        .set((Math.random() - 0.5) * NOZZLES.span, NOZZLES.y, NOZZLES.z)
        .applyQuaternion(f.quaternion)
        .add(f.position)
        .toArray(this.positions, j);
      this.velocities[j] =
        f.velocity.x * CARRIED_VELOCITY + (Math.random() - 0.5) * 4;
      this.velocities[j + 1] = -SINK - Math.random() * SINK_SPREAD;
      this.velocities[j + 2] =
        f.velocity.z * CARRIED_VELOCITY + (Math.random() - 0.5) * 4;
    }
  }
  update(dt: number, wind: T.Vector3) {
    if (!this.count) return;
    const { positions, velocities } = this;
    let active = 0;
    for (let i = 0; i < this.count * 3; i += 3) {
      const vx = velocities[i] + (wind.x - velocities[i]) * WIND_DRAG * dt;
      const vy = velocities[i + 1] - GRAVITY * dt;
      const vz =
        velocities[i + 2] + (wind.z - velocities[i + 2]) * WIND_DRAG * dt;
      const x = positions[i] + vx * dt;
      const y = positions[i + 1] + vy * dt;
      const z = positions[i + 2] + vz * dt;
      if (y <= surface(x, z)) {
        this.onImpact(x, z);
        continue;
      }
      const j = active++ * 3;
      positions[j] = x;
      positions[j + 1] = y;
      positions[j + 2] = z;
      velocities[j] = vx;
      velocities[j + 1] = vy;
      velocities[j + 2] = vz;
    }
    this.count = active;
    this.mesh.geometry.setDrawRange(0, active);
    this.mesh.visible = active > 0;
    if (!active) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, active * 3);
    this.buffer.needsUpdate = true;
  }
  clear() {
    this.emission = 0;
    this.count = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }
}
