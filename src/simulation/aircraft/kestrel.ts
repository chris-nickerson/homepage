import * as T from "three";
import { FLOAT_HEIGHT, FLOAT_OFFSET } from "../flight/float-contact";
import { smoothstep } from "../math";
import { AIRFRAME_SCALE, type Airframe } from "./airframe";
import { hullGeometry, surface, type Station } from "./shapes";

/** Starboard tip in local model coordinates, before the aircraft's scale and pose. */
export const KESTREL_WINGTIP = new T.Vector3(9.4, 0.15, 4.3);
const vent = new T.Vector3(3.5, -0.3, 1.5);
/** Starboard flower outlet in metres, relative to the aircraft's centre before rotation. */
export const KESTREL_VENT = vent.clone().multiplyScalar(AIRFRAME_SCALE);

const red = "#e9331e",
  pearl = "#fff1cd",
  gold = "#ffb736",
  teal = "#162735";

/** The line the wing's trailing edge bends along, at z = front + sweep × span. The flap runs from
 * `inner` to `split` and the aileron from there to `outer`. */
const hingeLine = {
  inner: 3,
  split: 5.65,
  outer: 8.94,
  front: 1.77,
  sweep: 0.25,
};

const innerWing: Section = [2.66, 0.24, -2.44, 3.3, 0.34];
const outerWing: Section = [8.95, 0.12, 2.71, 4.45, 0.12];
const wingSections: Section[] = [
  [0.66, 0.22, -6.3, 3.07, 0.5],
  [1.68, 0.27, -3.84, 3.16, 0.4],
  innerWing,
  // Sections close to the ends and split of `hingeLine` keep each control's bend to itself.
  ...[2.94, 3.06, 5.6, 5.7, 8.88].map((x) => {
    const t = (x - innerWing[0]) / (outerWing[0] - innerWing[0]);
    return innerWing.map((value, i) =>
      T.MathUtils.lerp(value, outerWing[i], t),
    ) as Section;
  }),
  outerWing,
  [9.36, 0.15, 3.12, 4.38, 0.06],
  [KESTREL_WINGTIP.x, KESTREL_WINGTIP.y, 3.24, KESTREL_WINGTIP.z, 0.023],
];

function lacquer(size: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.scale(size / 10, size / 10);
  draw(c);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  return new T.MeshPhysicalMaterial({
    map,
    roughness: 0.31,
    clearcoat: 0.9,
    clearcoatRoughness: 0.16,
    metalness: 0.06,
  });
}

function blossom(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.save();
  c.translate(x, y);
  c.scale(r, r);
  for (let i = 0; i < 5; i++) {
    c.rotate((Math.PI * 2) / 5);
    c.fillStyle = pearl;
    c.beginPath();
    c.moveTo(0, -0.14);
    c.bezierCurveTo(-0.48, -0.46, -0.34, -0.96, -0.09, -0.96);
    c.lineTo(0, -0.84);
    c.lineTo(0.09, -0.96);
    c.bezierCurveTo(0.34, -0.96, 0.48, -0.46, 0, -0.14);
    c.fill();
    c.fillStyle = gold;
    c.beginPath();
    c.ellipse(0, -0.32, 0.057, 0.24, 0, 0, 2 * Math.PI);
    c.fill();
  }
  c.beginPath();
  c.arc(0, 0, 0.16, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function wingLivery(c: CanvasRenderingContext2D) {
  c.fillStyle = red;
  c.fillRect(0, 0, 10, 10);
  for (const [color, offset] of [
    [gold, 0],
    [red, 0.12],
    [pearl, 0.19],
    [teal, 1.2],
  ] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, 3 + offset);
    c.bezierCurveTo(3, 7 + offset, 5.7, 9.9 + offset, 10, 7.1 + offset);
    c.lineTo(10, 10);
    c.lineTo(0, 10);
    c.fill();
  }
  c.fillStyle = gold;
  c.fillRect(8, 0, 0.12, 10);
  c.fillStyle = pearl;
  c.fillRect(8.25, 0, 0.38, 10);
  blossom(c, 5.45, 6.56, 1.22);
  c.beginPath();
  for (const [x, , z] of wingSections) c.lineTo(x, z + 5);
  c.strokeStyle = gold;
  c.lineWidth = 0.38;
  c.stroke();
  c.strokeStyle = teal;
  c.lineWidth = 0.21;
  c.stroke();
  // The livery's z starts 5 ahead of the wing's.
  const { inner, split, outer, front, sweep } = hingeLine;
  const gap = (x: number) => front + sweep * x + 5;
  const hinge = new Path2D();
  hinge.moveTo(inner, 9);
  hinge.lineTo(inner, gap(inner));
  hinge.lineTo(outer, gap(outer));
  hinge.lineTo(outer, 10);
  hinge.moveTo(split, gap(split));
  hinge.lineTo(split, 10);
  c.strokeStyle = "#19152299";
  c.lineWidth = 0.03;
  c.stroke(hinge);
  c.strokeStyle = "#20153555";
  c.lineWidth = 0.065;
  c.setLineDash([0.036, 0.088]);
  c.translate(0, -0.08);
  c.stroke(hinge);
}

type Section = [
  span: number,
  height: number,
  front: number,
  back: number,
  thickness: number,
];

function swept(side: number, sections: Section[]) {
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const n = 24;
  for (const [span, height, front, back, thickness] of sections) {
    for (let i = 0; i < n; i++) {
      const angle = (2 * Math.PI * i) / n;
      const t = (1 - Math.cos(angle)) / 2;
      const z = T.MathUtils.lerp(front, back, t);
      pos.push(
        side * span,
        height + Math.sin(angle) * thickness * (1 - 0.74 * t),
        z,
      );
      uv.push(span / 10, (z + 5) / 10);
    }
  }
  for (let j = 0; j < sections.length - 1; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  }
  const end = (sections.length - 1) * n;
  for (let i = 1; i < n - 1; i++) idx.push(end, end + i, end + i + 1);
  if (side < 0) idx.reverse();
  return surface(pos, uv, idx);
}

function hinge(
  geometry: T.BufferGeometry,
  start: number,
  end: number,
  front: number,
  sweep: number,
) {
  const { position, normal } = geometry.attributes;
  const bend = new T.BufferAttribute(new Float32Array(position.count * 3), 3);
  const twist = new T.BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const span = Math.abs(position.getX(i));
    const depth = position.getZ(i) - front - span * sweep;
    if (span < start || span > end || depth <= 0) continue;
    bend.setY(i, -depth);
    const n = normal.getY(i);
    twist.setXYZ(i, -Math.sign(position.getX(i)) * sweep * n, 0, n);
  }
  geometry.morphTargetsRelative = true;
  (geometry.morphAttributes.position ??= []).push(bend);
  (geometry.morphAttributes.normal ??= []).push(twist);
}

function exhaust() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { power: { value: 0 }, time: { value: 0 } },
    vertexShader: `
      uniform float power;
      varying vec2 p;
      varying float lengthOnScreen;
      void main(){
        vec3 axis=modelViewMatrix[2].xyz;
        float scale=length(axis);
        axis/=scale;
        float reach=.65+4.6*power+3.*smoothstep(.8,1.,power);
        lengthOnScreen=reach*length(axis.xy);
        vec2 dir=lengthOnScreen>.001 ? normalize(axis.xy) : vec2(1.,0.);
        p=vec2(mix(-2.5,lengthOnScreen+2.5,uv.x),5.*uv.y-2.5);
        vec2 offset=mat2(dir,vec2(-dir.y,dir.x))*p;
        vec4 at=modelViewMatrix[3];
        at.xyz+=scale*vec3(offset,uv.x*reach*axis.z);
        gl_Position=projectionMatrix*at;
      }
    `,
    fragmentShader: `
      uniform float time, power;
      varying vec2 p;
      varying float lengthOnScreen;
      void main(){
        float t=clamp(p.x/max(.001,lengthOnScreen),0.,1.);
        float r=length(p-vec2(lengthOnScreen*t,0.));
        float flicker=sin(t*22.-time*11.);
        float hot=smoothstep(.76,.99,power);
        float shock=hot*pow(.5+.5*cos(t*31.-.24*flicker),3.);
        float width=.52*(1.-.84*t)+.04*flicker-.11*shock*(1.-t);
        float core=exp(-r*r/(width*width))*pow(1.-t,1.25);
        float halo=exp(-1.6*dot(p,p))+.19*exp(-2.*r*r)*(1.-t);
        vec3 plume=mix(vec3(4.8,1.52,.36),vec3(1.3,.05,.37),t)*core;
        vec3 color=plume+halo*vec3(1.,.13,.025)
          + core * (hot * vec3(.25,.45,1.2) + shock * vec3(1.8,1.9,3.));
        gl_FragColor=vec4(color,power);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function landingSkids({ root, mesh, metal, enamel }: Airframe) {
  const gear = new T.Group();
  root.add(gear);
  const float = hullGeometry(
    [
      [-4.8, 0.016, 0.016, 0.37],
      [-3.24, 0.46, 0.32, 0.08],
      [-1.5, 0.53, 0.41, 0],
      [1.22, 0.46, 0.41, 0],
      [3.88, 0.034, 0.034, 0.28],
    ],
    0.78,
  );
  const strut = new T.BoxGeometry(0.21, 1, 0.6);
  const pontoon = [-1, 1].map((side) => ({
    side,
    hull: mesh(float, enamel, 0, 0, 0, gear),
    legs: [-1.58, 1.26].map((z) => mesh(strut, metal, 0, 0, z, gear)),
  }));
  gear.visible = false;
  // Fully lowered, the skids stand as far out as the floats of the other aircraft.
  const stowed = 1.25,
    fullReach = (FLOAT_OFFSET / AIRFRAME_SCALE - stowed) / 2;
  return (height: number) => {
    const extension =
      1 - smoothstep(FLOAT_HEIGHT + 4, FLOAT_HEIGHT + 28, height);
    gear.visible = extension > 0;
    if (!gear.visible) return;
    const reach = fullReach * extension;
    const drop = 2.77 * extension;
    for (const { side, hull, legs } of pontoon) {
      hull.position.set(
        side * (stowed + 2 * reach),
        -0.28 - drop,
        1.4 * (1 - extension),
      );
      for (const leg of legs) {
        leg.position.x = hull.position.x - side * reach * 0.5;
        leg.position.y = -0.28 - drop * 0.5;
        leg.scale.y = Math.hypot(reach, drop);
        leg.rotation.z = side * 0.16;
      }
    }
  };
}

export function buildKestrel(a: Airframe) {
  const { root, mesh, ellipsoid, metal, enamel, black, cream } = a;
  enamel.color.set(red);
  cream.color.set(pearl);
  black.color.set(teal);
  const wingPaint = lacquer(1024, wingLivery);
  const hullPaint = lacquer(512, (c) => {
    c.fillStyle = red;
    c.fillRect(0, 0, 10, 10);
    c.fillStyle = gold;
    c.fillRect(0.94, 0, 0.064, 10);
    c.fillStyle = teal;
    c.fillRect(1.09, 0, 0.035, 10);
    c.fillRect(2.44, 0, 0.024, 10);
    for (const [color, offset] of [
      [gold, 0],
      [teal, -0.39],
      [pearl, -1.3],
    ] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, offset + 3);
      c.quadraticCurveTo(4, offset + 1.75, 6, offset + 9.75);
      c.lineTo(10, offset + 9.75);
      c.lineTo(10, 0);
      c.lineTo(0, 0);
      c.fill();
    }
  });
  hullPaint.map!.repeat.set(1 / 17, 0.5);
  hullPaint.map!.offset.set(10 / 17, 0.5);
  const tailPaint = lacquer(512, (c) => {
    c.fillStyle = red;
    c.fillRect(0, 0, 10, 10);
    c.fillStyle = gold;
    c.fillRect(2.55, 0, 0.09, 10);
    c.fillStyle = pearl;
    c.fillRect(2.75, 0, 0.46, 10);
    blossom(c, 1.49, 5.11, 0.92);
    c.strokeStyle = "#301b2266";
    c.lineWidth = 0.027;
    c.beginPath();
    c.moveTo(0, 6.2);
    c.lineTo(4, 6.64);
    c.stroke();
  });
  const glass = new T.MeshPhysicalMaterial({
    color: 0x153854,
    metalness: 0.56,
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
  });
  const trim = new T.MeshStandardMaterial({
    color: gold,
    metalness: 0.35,
    roughness: 0.33,
  });
  mesh(
    hullGeometry(
      [
        [-10, 0.006, 0.012, -0.24],
        [-8.56, 0.52, 0.37, -0.19],
        [-6.5, 0.95, 0.84, -0.03],
        [-4, 1.15, 1.02, 0.04],
        [-1, 1.55, 1.16, 0.07],
        [1.6, 1.51, 0.97, 0.13],
        [3, 1.19, 0.73, 0.11],
        [5.8, 0.63, 0.44, 0.07],
        [6.8, 0.015, 0.036, 0.1],
      ],
      0.88,
    ),
    hullPaint,
  );
  const canopy: Station[] = [
    [-6.75, 0.01, 0.01, 0.64],
    [-5.7, 0.69, 0.71, 0.82],
    [-4.48, 0.86, 0.99, 0.91],
    [-3.18, 0.85, 0.91, 0.94],
    [-1.28, 0.61, 0.48, 1.12],
    [0.5, 0.006, 0.006, 1],
  ];
  mesh(hullGeometry(canopy, 0.88), glass);
  for (const [z, w, h, y] of [canopy[1], canopy[3]]) {
    const arch = [];
    for (let i = 0; i <= 32; i++) {
      const theta = (Math.PI * i) / 32,
        x = Math.cos(theta);
      arch.push(
        new T.Vector3(
          Math.sign(x) * Math.abs(x) ** 0.88 * w,
          y + Math.sin(theta) ** 0.88 * h,
          z,
        ),
      );
    }
    a.tube(arch, 0.04, trim);
  }
  const elevator = new T.Group();
  elevator.position.set(0, -0.13, 5.5);
  root.add(elevator);
  const surfaces: {
    side: number;
    main: T.Mesh;
    stabilator: T.Mesh;
    rudder: T.Mesh;
  }[] = [];
  const fire = exhaust();
  const lowerSkids = landingSkids(a);
  const { inner, split, outer, front, sweep } = hingeLine;
  // How high the middle of each engine's intake and nozzle sits.
  const intakeY = -0.26,
    nozzleY = -0.18;
  for (const side of [-1, 1]) {
    const x = side * 1.25;
    const wing = swept(side, wingSections);
    hinge(wing, inner, split, front, sweep);
    hinge(wing, split, outer, front, sweep);
    const main = mesh(wing, wingPaint);
    const stabilator = mesh(
      swept(side, [
        [1.88, 0, -2.26, -0.16, 0.21],
        [2.28, 0, -2.04, 0.97, 0.2],
        [5.5, -0.22, 0.45, 1.95, 0.09],
        [5.62, -0.21, 0.63, 1.87, 0.024],
      ]),
      tailPaint,
      0,
      0,
      0,
      elevator,
    );
    const fin = swept(side, [
      [0, 0, -3, 1.74, 0.24],
      [0.83, 0, -1.71, 1.74, 0.17],
      [3.4, 0, 0.58, 2.04, 0.09],
      [3.46, 0, 0.68, 1.96, 0.042],
    ]);
    hinge(fin, 0, 3.46, 1.2, 0.11);
    const rudder = mesh(fin, tailPaint, side * 1.7, 0.33, 4.31);
    rudder.rotation.z = side * 1.17;
    surfaces.push({ side, main, stabilator, rudder });
    mesh(
      hullGeometry(
        [
          [-3.6, 0.77, 0.67, intakeY],
          [-3.22, 0.89, 0.83, -0.24],
          [-1, 1.15, 1.06, -0.24],
          [1.38, 1.15, 1.03, -0.17],
          [3.3, 1.03, 0.96, -0.15],
          [5.21, 0.89, 0.89, nozzleY],
        ],
        0.78,
      ),
      cream,
      x,
    );
    const intake = mesh(
      new T.CircleGeometry(0.755, 32),
      black,
      x,
      intakeY,
      -3.62,
    );
    intake.scale.y = 0.88;
    intake.rotation.y = Math.PI;
    mesh(
      new T.TorusGeometry(0.731, 0.069, 6, 32),
      trim,
      x,
      intakeY,
      -3.62,
    ).scale.y = 0.88;
    ellipsoid(x, intakeY, -3.64, 0.25, 0.25, 0.14, metal);
    ellipsoid(side * vent.x, vent.y + 0.225, vent.z, 0.21, 0.225, 0.83, metal);
    mesh(new T.TorusGeometry(0.89, 0.05, 6, 32), trim, x, nozzleY, 5.2);
    mesh(
      new T.CylinderGeometry(0.765, 0.91, 1.2, 32, 1, true),
      metal,
      x,
      nozzleY,
      5.72,
    ).rotation.x = Math.PI / 2;
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      const rib = mesh(
        new T.BoxGeometry(0.034, 0.038, 0.97),
        black,
        x + 0.824 * Math.sin(angle),
        nozzleY + 0.824 * Math.cos(angle),
        5.83,
      );
      rib.rotation.set(0.121, 0, -angle, "ZXY");
    }
    mesh(new T.TorusGeometry(0.73, 0.07, 6, 32), black, x, nozzleY, 6.31);
    mesh(new T.TorusGeometry(0.63, 0.038, 6, 32), trim, x, nozzleY, 6.26);
    mesh(new T.CircleGeometry(0.67, 32), black, x, nozzleY, 6.21);
    const glow = mesh(new T.PlaneGeometry(1, 1), fire, x, nozzleY, 6.34);
    glow.castShadow = glow.receiveShadow = false;
    a.wingtipLight(
      ellipsoid(
        side * 9.37,
        0.15,
        4.18,
        0.07,
        0.065,
        0.21,
        new T.MeshBasicMaterial({ color: side < 0 ? 0xff1300 : 0x47ffaf }),
      ).position,
    );
  }
  const plane = a.finish(elevator, [], new T.Vector3(0, 1.1, 1.6));
  const update: typeof plane.update = (dt, state) => {
    plane.update(dt, state);
    fire.uniforms.time.value += dt;
    fire.uniforms.power.value = state.onWater
      ? state.throttle
      : 0.23 + 0.77 * state.throttle;
    for (const { side, main, stabilator, rudder } of surfaces) {
      const roll = -side * plane.motion.aileron;
      main.morphTargetInfluences![0] = plane.motion.flap * 0.72;
      main.morphTargetInfluences![1] = roll;
      stabilator.rotation.x = roll * 0.48;
      rudder.morphTargetInfluences![0] = side * plane.motion.rudder;
    }
    lowerSkids(root.position.y);
  };
  return { ...plane, update };
}
