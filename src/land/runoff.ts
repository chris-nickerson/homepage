import * as T from "three";
import { terrainHeight, WORLD_SIZE } from "../inlet/terrain";
import { clamp, hash } from "../math";
import { GRID, type Watershed } from "./hydrology";

/** Visible runoff is derived from the same reservoir and height grid as infiltration. */
export class Runoff {
  private geometry = new T.BufferGeometry<{
    position: T.BufferAttribute;
    strength: T.BufferAttribute;
  }>();
  private channelAtSlot = new Uint32Array(GRID * GRID);
  private points = new Float32Array(GRID * GRID * 6 * 4);
  private strengths = new Float32Array(GRID * GRID * 2 * 4);
  private uniforms = { uTime: { value: 0 }, uSurvey: { value: 0 } };
  readonly mesh: T.LineSegments;
  constructor(scene: T.Scene) {
    this.geometry.setAttribute(
      "position",
      new T.BufferAttribute(this.points, 3).setUsage(T.DynamicDrawUsage),
    );
    this.geometry.setAttribute(
      "strength",
      new T.BufferAttribute(this.strengths, 1).setUsage(T.DynamicDrawUsage),
    );
    this.mesh = new T.LineSegments(
      this.geometry,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute float strength;varying float vStrength;varying vec3 vP;void main(){vStrength=strength;vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform float uTime;uniform float uSurvey;varying float vStrength;varying vec3 vP;void main(){float pulse=.7+.3*sin(vP.x*.04+vP.z*.04+uTime*4.);gl_FragColor=vec4(mix(vec3(.7,.9,.85),vec3(.48,.95,.8),uSurvey),vStrength*pulse*(.3+uSurvey*.6));}`,
        uniforms: this.uniforms,
      }),
    );
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  private writeChannel(slot: number, i: number, low: number) {
    const node = (j: number) => ({
      x: ((j % GRID) / (GRID - 1) - 0.5) * WORLD_SIZE + (hash(j, 3) - 0.5) * 54,
      z:
        (Math.floor(j / GRID) / (GRID - 1) - 0.5) * WORLD_SIZE +
        (hash(j, 7) - 0.5) * 54,
    });
    const a = node(i),
      b = node(low),
      mx = (a.x + b.x) / 2 + (hash(i, 11) - 0.5) * 38,
      mz = (a.z + b.z) / 2 + (hash(i, 13) - 0.5) * 38;
    const at = (t: number) => ({
      x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mx + t * t * b.x,
      z: (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * mz + t * t * b.z,
    });
    for (let s = 0; s < 4; s++) {
      const p = at(s / 4),
        q = at((s + 1) / 4),
        j = slot * 24 + s * 6;
      this.points[j] = p.x;
      this.points[j + 1] = Math.max(2, terrainHeight(p.x, p.z) + 3);
      this.points[j + 2] = p.z;
      this.points[j + 3] = q.x;
      this.points[j + 4] = Math.max(2, terrainHeight(q.x, q.z) + 3);
      this.points[j + 5] = q.z;
    }
  }
  update(w: Watershed) {
    let count = 0;
    for (let z = 1; z < GRID - 1; z++)
      for (let x = 1; x < GRID - 1; x++) {
        const i = z * GRID + x;
        if (w.heights[i] < 0 || w.surface[i] + w.moisture[i] < 0.025) continue;
        let low = i;
        for (const j of [i - 1, i + 1, i - GRID, i + GRID])
          if (w.heights[j] < w.heights[low]) low = j;
        if (low === i) continue;
        const channel = i * w.heights.length + low;
        if (this.channelAtSlot[count] !== channel) {
          this.writeChannel(count, i, low);
          this.channelAtSlot[count] = channel;
        }
        const strength = clamp((w.surface[i] + w.moisture[i]) * 0.15, 0.05, 1);
        this.strengths.fill(strength, count * 8, (count + 1) * 8);
        count++;
      }
    const vertexCount = count * 8;
    this.geometry.setDrawRange(0, vertexCount);
    this.mesh.visible = count > 0;
    if (!count) return;
    for (const attribute of Object.values(this.geometry.attributes)) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, vertexCount * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
  animate(time: number, survey: number) {
    this.uniforms.uTime.value = time;
    this.uniforms.uSurvey.value = survey;
  }
}
