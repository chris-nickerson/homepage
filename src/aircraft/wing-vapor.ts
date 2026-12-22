import * as T from "three";
import { KESTREL_WINGTIP } from "./kestrel";

const samples = 96;
const lifetime = 2.7;
const positionsPerPair = 4;
const stride = positionsPerPair * 3;

export class WingVapor {
  private readonly positions = new Float32Array(samples * stride);
  private readonly history = new Float32Array(samples * stride);
  private readonly position = new T.BufferAttribute(this.positions, 3).setUsage(
    T.DynamicDrawUsage,
  );
  private readonly directions = new Float32Array(samples * stride);
  private readonly direction = new T.BufferAttribute(
    this.directions,
    3,
  ).setUsage(T.DynamicDrawUsage);
  private readonly emission = new T.BufferAttribute(this.history, 3).setUsage(
    T.DynamicDrawUsage,
  );
  private readonly tip = new T.Vector3();
  private readonly tangent = new T.Vector3();
  private readonly material = new T.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    side: T.DoubleSide,
    uniforms: {
      now: { value: 0 },
      wind: { value: new T.Vector3() },
      night: { value: 0 },
    },
    vertexShader: `
      attribute vec3 emission;
      attribute vec3 tangentLine;
      uniform float now;
      uniform vec3 wind;
      varying vec4 trail;
      void main() {
        float birth = emission.x;
        float age = max(0., now - birth);
        float t = age / ${lifetime};
        trail = vec4(uv.x, t, emission.yz);
        float spin = age * 5. + birth * 1.5;
        float curl = t * (1. + t * 3.);
        vec3 drift = wind * age;
        vec2 across = tangentLine.zx * vec2(1., -1.);
        drift.xz += across * (uv.y * cos(spin) * curl / max(.001, length(across)));
        drift.y += (sin(spin) - .8) * curl;
        vec4 p = modelViewMatrix * vec4(position + drift, 1.);
        vec3 d = mat3(viewMatrix) * tangentLine;
        vec2 axis = d.xy - p.xy * (d.z / min(-1., p.z));
        vec2 side = vec2(axis.y, -axis.x) / max(.001, length(axis));
        float width = .47 + 2.9 * t + 4. * t * t;
        p.xy += side * uv.x * width;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float night;
      varying vec4 trail;
      void main() {
        float x = trail.x;
        float t = trail.y;
        float strength = trail.z, bloom = trail.w;
        float mist = exp(-4.5*x*x) + .52 * exp(-32.*x*x);
        float alpha = mist * strength * smoothstep(0., .035, t) * pow(max(0., 1.-t), 2.);
        vec3 ice = mix(vec3(1.2, 1.1, .98), vec3(.18, .74, 1.4), night);
        vec3 petals = mix(vec3(2., .94, .24), vec3(1.65, .12, .36), smoothstep(.0, .4, t));
        gl_FragColor = vec4(mix(ice, petals, bloom), alpha);
      }`,
  });
  private readonly mesh: T.Mesh;
  private count = 0;
  private tick = -1;

  constructor(scene: T.Scene) {
    const geometry = new T.BufferGeometry();
    const edges = [];
    const indices = [];
    for (let i = 0; i < samples; i++) {
      for (const side of [-1, 1]) {
        const a = edges.length / 2;
        edges.push(-1, side, 1, side);
        if (i) indices.push(a - 4, a - 3, a, a, a - 3, a + 1);
      }
    }
    geometry.setIndex(indices);
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("tangentLine", this.direction);
    geometry.setAttribute("emission", this.emission);
    geometry.setAttribute("uv", new T.Float32BufferAttribute(edges, 2));
    this.material.forceSinglePass = true;
    this.mesh = new T.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.clear();
    scene.add(this.mesh);
  }

  clear() {
    this.mesh.visible = false;
    this.count = 0;
    this.tick = -1;
  }

  update(
    root: T.Group,
    now: number,
    bank: number,
    night: boolean,
    bloom: number,
    wind: T.Vector3,
  ) {
    const tick = Math.floor(now * 30);
    if (tick !== this.tick) {
      this.positions.copyWithin(stride, 0);
      this.directions.copyWithin(stride, 0);
      this.history.copyWithin(stride, 0);
      this.tick = tick;
      this.count = Math.min(this.count + 1, samples);
      this.mesh.geometry.setDrawRange(0, 12 * (this.count - 1));
    }
    for (let i = 0; i < 2; i++) {
      this.tip.copy(KESTREL_WINGTIP);
      if (!i) this.tip.x *= -1;
      this.tip
        .multiply(root.scale)
        .applyQuaternion(root.quaternion)
        .add(root.position);
      this.tip.toArray(this.positions, i * 6);
      this.tip.toArray(this.positions, i * 6 + 3);
      if (this.count > 1) {
        this.tangent.fromArray(this.positions, i * 6 + stride).sub(this.tip);
        this.tangent.toArray(this.directions, i * 6);
        this.tangent.toArray(this.directions, i * 6 + 3);
      }
    }
    const strength = 0.17 + 0.16 * Math.abs(bank) + 0.05 * bloom;
    for (let i = 0; i < positionsPerPair; i++)
      this.emission.setXYZ(i, now, strength, bloom);
    this.emission.needsUpdate =
      this.position.needsUpdate =
      this.direction.needsUpdate =
        true;
    const u = this.material.uniforms;
    u.now.value = now;
    u.wind.value.copy(wind);
    u.night.value = Number(night);
    this.mesh.visible = this.count > 1;
  }
}
