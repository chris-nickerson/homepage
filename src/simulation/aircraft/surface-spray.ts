import * as T from "three";
import type { Flight } from "../flight/flight";
import { FLOAT_OFFSET } from "../flight/float-contact";
import { GRAVITY } from "../math";

/** The most drops in the air at once. After that, each new one replaces the oldest. */
const CAPACITY = 420;

/** Spray thrown up by the floats. It is visual only and never reaches the watershed. */
export class SurfaceSpray {
  private positions = new Float32Array(CAPACITY * 3);
  private readonly buffer = new T.BufferAttribute(this.positions, 3).setUsage(
    T.DynamicDrawUsage,
  );
  private velocities = new Float32Array(CAPACITY * 3);
  private life = new Float32Array(CAPACITY);
  private cursor = 0;
  private clock = 0;
  private wasWet = false;
  readonly mesh: T.Points;
  constructor(scene: T.Scene) {
    // Three.js sorts transparent things by a sphere around every point, drawn or not. These
    // usually put the spray behind the others.
    this.positions.fill(-10000);
    const g = new T.BufferGeometry();
    g.setAttribute("position", this.buffer);
    g.setDrawRange(0, 0);
    this.mesh = new T.Points(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader:
          "varying float vFade;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(280./(-p.z),1.,5.);vFade=clamp(1.-(-p.z)/550.,0.,1.);gl_Position=projectionMatrix*p;}",
        fragmentShader:
          "varying float vFade;void main(){float a=1.-smoothstep(.05,.5,length(gl_PointCoord-.5));gl_FragColor=vec4(.82,.91,.88,a*.5*vFade);}",
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  clear() {
    this.cursor = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
    this.clock = 0;
    this.wasWet = false;
  }
  update(dt: number, f: Flight) {
    const wet = f.onWater;
    const impact = wet && !this.wasWet ? Math.min(1, f.touchdownSink / 5) : 0;
    if (wet && !this.wasWet) this.clock += 64 + 145 * impact;
    this.wasWet = wet;
    if (wet && f.speed > 2) this.clock += dt * Math.min(208, f.speed * 6);
    if (!this.cursor && this.clock < 1) return;
    const c = Math.cos(f.heading),
      s = Math.sin(f.heading);
    while (this.clock >= 1) {
      this.clock--;
      const i = this.cursor++ % this.life.length,
        j = i * 3,
        side = i % 2 ? 1 : -1,
        stern = 1 + Math.random() * 6,
        fan = 2 + Math.random() * (4 + 6 * impact);
      this.positions[j] = f.position.x + side * c * FLOAT_OFFSET - s * stern;
      this.positions[j + 1] = 0.6;
      this.positions[j + 2] =
        f.position.z + side * s * FLOAT_OFFSET + c * stern;
      this.velocities[j] = f.velocity.x * 0.35 + side * c * fan;
      this.velocities[j + 1] =
        1 + Math.random() * (Math.min(8, 2 + f.speed * 0.14) + 5 * impact);
      this.velocities[j + 2] = f.velocity.z * 0.35 + side * s * fan;
      this.life[i] = 1.1;
    }
    let end = 0;
    const limit = Math.min(this.cursor, this.life.length);
    for (let i = 0; i < limit; i++)
      if (this.life[i] > 0) {
        const j = i * 3;
        this.life[i] -= dt;
        this.velocities[j + 1] -= GRAVITY * dt;
        for (let k = 0; k < 3; k++)
          this.positions[j + k] += this.velocities[j + k] * dt;
        if (this.positions[j + 1] < 0 || this.life[i] <= 0) {
          this.life[i] = 0;
          this.positions[j + 1] = -10000;
        } else end = i + 1;
      }
    this.mesh.geometry.setDrawRange(0, end);
    this.mesh.visible = end > 0;
    if (!end) {
      this.cursor = 0;
      return;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, end * 3);
    this.buffer.needsUpdate = true;
  }
}
