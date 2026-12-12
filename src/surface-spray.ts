import * as T from "three";
import type { Flight } from "./flight";
/** Spray thrown up by the floats. It is visual only and never reaches the watershed. */
export class SurfaceSpray {
  private positions = new Float32Array(420 * 3);
  private velocities = new Float32Array(420 * 3);
  private life = new Float32Array(420);
  private cursor = 0;
  private clock = 0;
  private wasWet = false;
  readonly mesh: T.Points;
  constructor(scene: T.Scene) {
    this.positions.fill(-10000);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.positions, 3));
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
    scene.add(this.mesh);
  }
  clear() {
    this.life.fill(0);
    this.positions.fill(-10000);
    this.mesh.geometry.getAttribute("position").needsUpdate = true;
    this.clock = 0;
    this.wasWet = false;
  }
  update(dt: number, f: Flight, wet: boolean) {
    const impact = wet && !this.wasWet ? Math.min(1, f.touchdownSink / 5) : 0;
    if (wet && !this.wasWet) this.clock += 64 + 145 * impact;
    this.wasWet = wet;
    if (wet && f.speed > 2) this.clock += dt * Math.min(208, f.speed * 6);
    const c = Math.cos(f.heading),
      s = Math.sin(f.heading);
    while (this.clock >= 1) {
      this.clock--;
      const i = this.cursor++ % 420,
        j = i * 3,
        side = i % 2 ? 1 : -1,
        stern = 1 + Math.random() * 6,
        fan = 2 + Math.random() * (4 + 6 * impact);
      this.positions[j] = f.position.x + side * c * 4.3 - s * stern;
      this.positions[j + 1] = 0.6;
      this.positions[j + 2] = f.position.z + side * s * 4.3 + c * stern;
      this.velocities[j] = f.velocity.x * 0.35 + side * c * fan;
      this.velocities[j + 1] =
        1 + Math.random() * (Math.min(8, 2 + f.speed * 0.14) + 5 * impact);
      this.velocities[j + 2] = f.velocity.z * 0.35 + side * s * fan;
      this.life[i] = 1.1;
    }
    for (let i = 0; i < 420; i++)
      if (this.life[i] > 0) {
        const j = i * 3;
        this.life[i] -= dt;
        this.velocities[j + 1] -= 9.81 * dt;
        for (let k = 0; k < 3; k++)
          this.positions[j + k] += this.velocities[j + k] * dt;
        if (this.positions[j + 1] < 0 || this.life[i] <= 0) {
          this.life[i] = 0;
          this.positions[j + 1] = -10000;
        }
      }
    this.mesh.geometry.getAttribute("position").needsUpdate = true;
  }
}
