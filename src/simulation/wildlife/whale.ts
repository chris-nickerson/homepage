import * as T from "three";
import { inletRoute } from "../inlet/routes";
import { GRAVITY, seededRandom, smoothstep } from "../math";
import type { ValleyWind } from "../inlet/valley-wind";
import type { LiveWater } from "../water/live-water";

type Section = [number, number, number, number];
/** Seconds from one breach to the next. */
const INTERVAL = 47;
/** Seconds into each interval when the whale is at the top of its leap. */
const PEAK = 4.8;
/** A falling body drops this times the square of the time. */
const HALF_GRAVITY = GRAVITY / 2;
/** Seconds from the top of the nearest leap, negative while the whale still rises. */
const sinceLeap = (time: number) => (time % INTERVAL) - PEAK;
const skin = 0x182933;
const ivory = 0xe5e4d9;

function humpback() {
  const points: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  const color = new T.Color();
  function loft(
    sections: Section[],
    sides: number,
    vertex: (
      section: Section,
      cos: number,
      sin: number,
      j: number,
    ) => [number, number, number, number],
  ) {
    for (const [i, section] of sections.entries()) {
      const start = points.length / 3;
      for (let j = 0; j < sides; j++) {
        const angle = (2 * Math.PI * j) / sides;
        const [x, y, z, tint] = vertex(
          section,
          Math.cos(angle),
          Math.sin(angle),
          j,
        );
        points.push(x, y, z);
        color.setHex(tint);
        colors.push(color.r, color.g, color.b);
        if (i) {
          const a = start + j,
            b = start + ((j + 1) % sides);
          indices.push(a - sides, a, b, a - sides, b, b - sides);
        }
      }
    }
  }
  loft(
    [
      [-22, -5, 0.08, 0.1],
      [-20, -4, 0.9, 0.65],
      [-17, -2.4, 1, 1.35],
      [-14, -1, 1.6, 1.9],
      [-10, 0, 2.4, 2.85],
      [-7, 0.35, 3.3, 3.65],
      [-4, 0.05, 4.05, 4.15],
      [0, 0, 4.75, 4.95],
      [4, 0, 4.95, 5.15],
      [7, -0.16, 4.75, 4.7],
      [10, -0.65, 4.55, 3.7],
      [14, -0.83, 4.1, 2.8],
      [17, -0.62, 3, 1.85],
      [18.6, -0.4, 1.6, 1],
      [19.2, -0.16, 0.06, 0.15],
    ],
    40,
    ([x, y, width, depth], cos, sin, j) => {
      const throat = x >= -4 && sin < -0.28 - Math.max(0, 3 - x) * 0.085;
      const jaw = x >= 7 && (j === 21 || j === 39);
      const tint = throat ? (j % 2 ? ivory : 0xa9b8ba) : jaw ? 0x08121c : skin;
      return [x, y + depth * sin, width * cos, tint];
    },
  );
  loft(
    [
      [3, -6, 2.4, 0.85],
      [4.2, -6.4, 1.8, 0.54],
      [5.2, -7.26, 0.76, 0.29],
      [5.6, -8.26, 0.05, 0.06],
    ],
    8,
    ([y, x, chord, width], cos, sin) => [x + chord * cos, y, width * sin, skin],
  );
  for (const side of [-1, 1]) {
    const fin =
      (tip: number) =>
      (
        [span, x, chord, y]: Section,
        cos: number,
        sin: number,
      ): [number, number, number, number] => [
        x + cos * side * chord,
        y + sin * chord * 0.21,
        side * span,
        span > 4 ? tip : skin,
      ];
    loft(
      [
        [3.5, 5.4, 2.1, -1.45],
        [5.5, 4, 2.55, -2.12],
        [8, 2.6, 2.3, -2.81],
        [10.5, 0.75, 2.25, -3.7],
        [13, -1, 1.9, -5.25],
        [15, -3.5, 1.3, -6.48],
        [16.2, -5.3, 0.1, -6.85],
      ],
      12,
      fin(ivory),
    );
    loft(
      [
        [0, -20, 1.2, -4.1],
        [1.5, -20.5, 2.3, -4.2],
        [4.8, -20.85, 2.15, -4.3],
        [7.3, -21.6, 1.8, -4.1],
        [9.6, -23.6, 0.08, -3.2],
      ],
      10,
      fin(skin),
    );
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.26 }),
  );
}

function splash(wind: ValleyWind, low: boolean) {
  const random = seededRandom(wind.seed);
  const origins: number[] = [],
    velocities: number[] = [],
    particles: number[] = [];
  function burst(
    start: number,
    x: number,
    radius: number,
    speed: number,
    count: number,
  ) {
    for (let i = 0; i < count; i++) {
      const a = random() * 2 * Math.PI;
      const dx = Math.cos(a),
        dz = Math.sin(a);
      const foam = i % 3 === 0;
      const r = radius * Math.sqrt(random());
      const horizontal = foam
        ? 4 + random() * 1.5
        : speed * (0.15 + random() * 0.6);
      const vertical = foam ? 0 : speed * (0.15 + random());
      origins.push(x + r * dx, 0.42, r * dz * 0.55);
      velocities.push(
        horizontal * dx + wind.east,
        vertical,
        horizontal * dz + wind.south,
      );
      const mist = i % 4 === 1 && !foam;
      particles.push(
        start + random() * 0.44,
        foam ? 5.8 : vertical / HALF_GRAVITY,
        foam
          ? 0.8 + random() * 1.8
          : mist
            ? 3.5 + random() * 2.5
            : 0.4 + random() * 0.9,
        mist ? 0.12 : 0.8,
      );
    }
  }
  burst(-2.25, 13, 5, 12, low ? 260 : 520);
  burst(-1.1, 11, 7, 7, low ? 160 : 320);
  burst(1.1, -13, 16, 17, low ? 1000 : 2000);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(origins, 3));
  geometry.setAttribute(
    "velocity",
    new T.Float32BufferAttribute(velocities, 3),
  );
  geometry.setAttribute("particle", new T.Float32BufferAttribute(particles, 4));
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 100);
  return new T.Points(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 } },
      vertexShader: `
      uniform float time;
      attribute vec3 velocity;
      attribute vec4 particle;
      varying float opacity, light;
      void main(){
        float age = time - particle.x;
        float life = clamp(age / particle.y, 0., 1.);
        vec3 p = position + velocity * age;
        bool foam = velocity.y == 0.;
        if (!foam) p.y -= ${HALF_GRAVITY} * age * age;
        opacity = particle.w * smoothstep(0., .1, age) * (1. - smoothstep(.28, 1., life));
        light = foam ? .62 : .6 + velocity.y * .07;
        vec4 eye = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp(900. * particle.z * (1. + life * .25) / -eye.z, 1., 12.);
        if (opacity <= 0.) gl_Position = vec4(2., 2., 2., 1.);
      }`,
      fragmentShader: `
      varying float opacity, light;
      void main(){
        float alpha = 1. - smoothstep(.02, .5, length(gl_PointCoord - .5));
        gl_FragColor = vec4(vec3(.81, .93, .94) * light, alpha * opacity);
      }`,
    }),
  );
}

export class Whale {
  readonly root = new T.Group();
  private readonly body = humpback();
  private readonly spray;
  private readonly pool: T.Vector3;
  constructor(wind: ValleyWind, low: boolean) {
    const {
      start: [x, , z],
      kind,
    } = inletRoute(wind.seed);
    this.pool = new T.Vector3(x + 116, 0, z - (kind === "island" ? 580 : 625));
    this.spray = splash(wind, low);
    this.root.add(this.body, this.spray);
  }

  /** Pushes the water aside as the whale leaves it and again as it falls back. */
  press(time: number, water: LiveWater) {
    if (!this.root.visible) return;
    const t = sinceLeap(time);
    const { x, z } = this.root.position;
    if (t > -1.7 && t < -1) water.press(x + 12, z, 5, 22, 2.5);
    if (t > 1.1 && t < 1.8) water.press(x - 13, z, 9, -30, 4);
  }

  update(time: number, aircraft: T.Vector3) {
    const t = sinceLeap(time);
    this.root.visible = t >= -2.5 && t <= 7.5;
    if (!this.root.visible) return;
    const angle = Math.floor(time / INTERVAL) * 2.4;
    const position = this.root.position.copy(this.pool);
    position.x += 55 * Math.sin(angle);
    position.z += 40 * (1 - Math.cos(angle));
    const separation = position.distanceTo(aircraft);
    position.y = -32 * (1 - smoothstep(80, 190, separation));
    if (separation < 80) {
      this.root.visible = false;
      return;
    }
    this.spray.material.uniforms.time.value = t;
    this.body.visible = t < 2.4;
    this.body.position.set(-9 * t, 10 - HALF_GRAVITY * t * t, -2 * t);
    const arc = smoothstep(-1.8, 2.4, t);
    this.body.rotation.set(
      0.22 + 2.47 * arc,
      Math.PI - 0.22,
      1.3 - 1.65 * arc,
      "YZX",
    );
  }
}
