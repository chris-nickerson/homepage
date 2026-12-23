import * as T from "three";
import { slopeNormalGLSL } from "../glsl";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  AirframeMotion,
  PropellerMotion,
  type AircraftState,
} from "./aircraft-motion";
import type { AircraftId } from "../../fleet";
import { navigationLights } from "./navigation-lights";

export const AIRFRAME_SCALE = 2;
export const NOZZLE_HEIGHT = -1.1;

/** Smooth-shaded geometry from flat position and texture-coordinate arrays. */
export function surface(
  position: ArrayLike<number>,
  uv: ArrayLike<number>,
  index: number[],
) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export type Station = [
  z: number,
  halfWidth: number,
  halfHeight: number,
  centerY: number,
];

/** Lofts the body through transverse sections. UVs give longitudinal position and
 * height relative to the section centre, from −1 at the belly to 1 at the crown. */
export function hullGeometry(stations: Station[], fullness: number) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const section = new T.CatmullRomCurve3(
    stations.map(([z, w, h]) => new T.Vector3(w, h, z)),
  );
  const spine = new T.CatmullRomCurve3(
    stations.map(([z, , , y]) => new T.Vector3(0, y, z)),
  );
  const rows = (stations.length - 1) * 6,
    sides = 48;
  for (let row = 0; row <= rows; row++) {
    const p = section.getPoint(row / rows),
      center = spine.getPoint(row / rows);
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2,
        x = Math.sin(angle),
        y = Math.cos(angle);
      const height = Math.sign(y) * Math.abs(y) ** fullness;
      positions.push(
        Math.max(0.001, p.x) * Math.sign(x) * Math.abs(x) ** fullness,
        center.y + height * Math.max(0.001, p.y),
        p.z,
      );
      uv.push(p.z, height);
      if (row < rows && i < sides) {
        const a = row * (sides + 1) + i,
          b = a + sides + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  return surface(positions, uv, indices);
}

export function createAirframe(name: string) {
  const root = new T.Group();
  root.name = name;
  const enamel = new T.MeshPhysicalMaterial({
    color: 0xb63d26,
    roughness: 0.39,
    metalness: 0.045,
    clearcoat: 0.72,
    clearcoatRoughness: 0.21,
  });
  const cream = new T.MeshStandardMaterial({
    color: 0xe8dfc5,
    roughness: 0.72,
  });
  const petrol = new T.MeshStandardMaterial({
    color: 0x183d43,
    roughness: 0.37,
    metalness: 0.32,
  });
  const metal = new T.MeshStandardMaterial({
    color: 0xbac6c5,
    roughness: 0.3,
    metalness: 0.82,
  });
  const brass = new T.MeshStandardMaterial({
    color: 0xc0a478,
    roughness: 0.34,
    metalness: 0.75,
  });
  const black = new T.MeshStandardMaterial({
    color: 0x16232a,
    roughness: 0.65,
  });
  const leather = new T.MeshStandardMaterial({
    color: 0x62392a,
    roughness: 0.78,
  });
  const wood = new T.MeshStandardMaterial({
    color: 0x84502d,
    roughness: 0.43,
    metalness: 0.05,
  });
  wood.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vWood;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vWood=position;",
    );
    shader.fragmentShader = "varying vec3 vWood;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float grain=sin(vWood.x*55.+sin(vWood.y*3.)*.7);diffuseColor.rgb*=.94+.06*grain;
    `,
    );
  };
  function mesh(
    g: T.BufferGeometry,
    m: T.Material,
    x = 0,
    y = 0,
    z = 0,
    parent: T.Object3D = root,
  ) {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  function rod(a: number[], b: number[], r: number, m: T.Material) {
    const p = new T.Vector3(...a),
      q = new T.Vector3(...b),
      d = q.clone().sub(p);
    const o = mesh(new T.CylinderGeometry(r, r, d.length(), 8), m);
    o.position.copy(p.add(q).multiplyScalar(0.5));
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return o;
  }
  function tube(
    points: T.Vector3[],
    radius: number,
    m: T.Material,
    closed = false,
  ) {
    return mesh(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points, closed),
        Math.max(16, points.length * 3),
        radius,
        6,
        closed,
      ),
      m,
    );
  }
  function ellipsoid(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    m: T.Material,
    parent: T.Object3D = root,
  ) {
    const small = Math.max(sx, sy, sz) < 0.15;
    const o = mesh(
      new T.SphereGeometry(1, small ? 8 : 20, small ? 6 : 12),
      m,
      x,
      y,
      z,
      parent,
    );
    o.scale.set(sx, sy, sz);
    return o;
  }
  const fabric = cream.clone();
  fabric.color.setHex(0xeadbb8);
  fabric.roughness = 0.49;
  fabric.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec2 vFabric;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vFabric=uv;",
    );
    shader.fragmentShader =
      `
      varying vec2 vFabric;
      float fabricBand(float x, float from, float to, float feather) {
        return smoothstep(from-feather,from+feather,x) - smoothstep(to-feather,to+feather,x);
      }
      ${slopeNormalGLSL}
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float x = abs(vFabric.x), t = vFabric.y;
      float bow = sin(t * 3.14159);
      float spar = 1.-smoothstep(.018,.048,abs(t-.30));
      float spanPhase = vFabric.x * .64;
      float underTape = abs(fract(spanPhase)-.5);
      float detailFade = 1.-smoothstep(.10,.62,fwidth(spanPhase));
      float tape = (1.-smoothstep(.012,.039,underTape))*detailFade;
      float feather = max(.012, .5*fwidth(vFabric.x));
      float paint = fabricBand(x,8.74,10.37,feather);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.43,.035,.016),paint);
      float line = fabricBand(x,8.562,8.638,feather) + fabricBand(x,10.48,10.52,feather);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.045,.05),clamp(line,0.,1.));
      diffuseColor.rgb *= 1. - .11*tape*bow;
    `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      float camber = .073 * cos(spanPhase*6.283185) * bow;
      normal = slopeNormal(normal, -vViewPosition,
        detailFade*vec2(dFdx(camber),dFdy(camber)));`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_pars_fragment>",
      `#include <lights_physical_pars_fragment>
      float openFabric;
      void lightFabric(IncidentLight light, vec3 position, vec3 n, vec3 viewDir,
        vec3 coatNormal, PhysicalMaterial material, inout ReflectedLight reflected) {
        RE_Direct(light, position, n, viewDir, coatNormal, material, reflected);
        float wrap = clamp(.36-dot(n, light.direction), 0., 1.);
        float forward = pow(max(0., dot(-light.direction, viewDir)), 3.);
        reflected.directDiffuse += light.color * vec3(.37,.23,.087) *
          wrap * (.13+.87*forward) * openFabric;
      }
      #undef RE_Direct
      #define RE_Direct lightFabric`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      `openFabric = (1.-.65*tape)*(1.-.38*spar)*(1.-.96*clamp(paint+line,0.,1.));
      #include <lights_fragment_begin>`,
    );
  };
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
        tip = T.MathUtils.smoothstep(Math.abs(x), span * 0.38, span * 0.5);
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
    const panels =
      span > 10
        ? [
            { start: 9, end: 20, side: -1, indices: [] as number[] },
            { start: 52, end: 63, side: 1, indices: [] as number[] },
          ]
        : [];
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
  function addFloats() {
    for (const side of [-1, 1]) {
      rod([side * 1, -0.5, -1.9], [side * 2.15, -2.7, -1.45], 0.095, metal);
      rod([side * 0.7, -0.4, 1.25], [side * 2.15, -2.7, 1.25], 0.085, metal);
      rod([side * 2.15, -2.7, -1.45], [side * 0.7, -0.4, 1.25], 0.03, petrol);
    }
    rod([-2.15, -2.68, -1.45], [2.15, -2.68, -1.45], 0.065, metal);
    rod([-2.15, -2.68, 1.25], [2.15, -2.68, 1.25], 0.065, metal);
    // Chine-sided float hulls with a planing step, upswept bow and tapered stern.
    const floatMetal = new T.MeshStandardMaterial({
      color: 0xc5cbc8,
      roughness: 0.31,
      metalness: 0.72,
    });
    floatMetal.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "varying float vPanel;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n vPanel=uv.y*6.5;",
        );
      shader.fragmentShader =
        "varying float vPanel;\n" +
        shader.fragmentShader.replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
        float edge = abs(fract(vPanel+.5)-.5);
        float join = 1.-smoothstep(.007,.007+max(.007,fwidth(vPanel)),edge);
        float resolved = 1.-smoothstep(.08,.4,fwidth(vPanel));
        diffuseColor.rgb *= 1.-.22*join*resolved;
        roughnessFactor += (.035*cos(floor(vPanel)*3.)+.16*join)*resolved;`,
        );
    };
    for (const side of [-1, 1]) {
      const sections = [
        [-4.45, 0.025, 0.28],
        [-4.0, 0.26, 0.16],
        [-3.25, 0.49, 0.02],
        [-1.5, 0.57, 0],
        [0.45, 0.57, 0],
        [0.52, 0.56, 0.2],
        [2.5, 0.4, 0.25],
        [3.8, 0.12, 0.33],
        [4.05, 0.025, 0.34],
      ];
      const cross = [
        [0, 0.31],
        [0.82, 0.28],
        [1, 0.04],
        [0.75, -0.22],
        [0, -0.5],
        [-0.75, -0.22],
        [-1, 0.04],
        [-0.82, 0.28],
      ];
      const pos: number[] = [],
        idx: number[] = [],
        uv: number[] = [];
      for (const [z, w, lift] of sections)
        for (let k = 0; k < cross.length; k++) {
          const [x, y] = cross[k];
          pos.push(
            side * 2.15 + x * w,
            -3.05 +
              0.39 * (1 - T.MathUtils.smoothstep(z, -4.45, -3.8)) +
              (y + (y < 0 ? lift : lift * 0.4)) *
                T.MathUtils.smoothstep(z, -4.45, -3.8),
            z,
          );
          uv.push(k / 8, (z + 4.45) / 8.5);
        }
      for (let j = 0; j < sections.length - 1; j++)
        for (let k = 0; k < 8; k++) {
          const a = j * 8 + k,
            b = j * 8 + ((k + 1) % 8);
          idx.push(a, a + 8, b, b, a + 8, b + 8);
        }
      mesh(surface(pos, uv, idx), floatMetal);
      const edge = sections.map(
        ([z, w, lift]) =>
          new T.Vector3(side * 2.15 + w * 0.85, -2.77 + lift * 0.4, z),
      );
      tube(edge, 0.022, petrol);
      const inner = sections.map(
        ([z, w, lift]) =>
          new T.Vector3(side * 2.15 - w * 0.85, -2.77 + lift * 0.4, z),
      );
      tube(inner, 0.022, petrol);
      mesh(
        new T.BoxGeometry(0.56, 0.025, 3.9),
        petrol,
        side * 2.15,
        -2.72,
        -0.45,
      );
      for (const z of [-1.45, 1.25])
        mesh(new T.BoxGeometry(0.44, 0.075, 0.4), metal, side * 2.15, -2.68, z);
      for (const z of [-2.65, 2.7]) {
        const eye = mesh(
          new T.TorusGeometry(0.09, 0.019, 6, 12),
          brass,
          side * 2.15,
          -2.66,
          z,
        );
        eye.rotation.y = Math.PI / 2;
      }
      for (const z of [-2.2, -1.2, -0.2, 0.8])
        rod(
          [side * 2.15 - 0.24, -2.7, z],
          [side * 2.15 + 0.24, -2.7, z],
          0.014,
          metal,
        );
    }
  }
  const propellers: {
    hub: T.Group;
    update: (dt: number, state: AircraftState) => void;
  }[] = [];
  function addPropeller(
    id: Exclude<AircraftId, "kestrel">,
    x: number,
    y: number,
    z: number,
    scale = 1,
    blades = 2,
    bladeMaterial: T.MeshStandardMaterial = wood,
    hubMaterial: T.Material = enamel,
  ) {
    const propeller = new T.Group();
    propeller.position.set(x, y, z);
    propeller.scale.setScalar(scale);
    root.add(propeller);
    const rotor = new T.Group();
    propeller.add(rotor);
    const paint = bladeMaterial.clone();
    paint.onBeforeCompile = bladeMaterial.onBeforeCompile;
    paint.transparent = true;
    const bladeShape = new T.Shape();
    bladeShape.moveTo(-0.13, 0.12);
    bladeShape.bezierCurveTo(-0.36, 0.7, -0.34, 1.65, -0.1, 2.35);
    bladeShape.bezierCurveTo(0.03, 2.55, 0.24, 2.33, 0.27, 2.12);
    bladeShape.bezierCurveTo(0.31, 1.4, 0.17, 0.64, 0.13, 0.12);
    bladeShape.closePath();
    const bladeGeo = new T.ExtrudeGeometry(bladeShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.035,
      bevelThickness: 0.025,
      curveSegments: 24,
    });
    for (let i = 0; i < blades; i++) {
      const blade = mesh(bladeGeo, paint, 0, 0, 0, rotor);
      blade.rotation.z = (i / blades) * Math.PI * 2;
      blade.rotation.y = 0.1;
    }
    const spinner = mesh(
      new T.ConeGeometry(0.27, 0.48, 32),
      hubMaterial,
      0,
      0,
      -0.23,
      propeller,
    );
    spinner.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ellipsoid(
        Math.sin(a) * 0.19,
        Math.cos(a) * 0.19,
        -0.06,
        0.028,
        0.028,
        0.035,
        brass,
        propeller,
      );
    }
    const blurMaterial = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        shutter: { value: 0 },
        opacity: { value: 0 },
        spacing: { value: (Math.PI * 2) / blades },
        paint: { value: paint.color },
      },
      vertexShader: `
        varying vec2 p;
        void main(){
          p=uv*2.-1.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader: `
        varying vec2 p;
        uniform float shutter, opacity, spacing;
        uniform vec3 paint;
        void main(){
          float r=length(p);
          float bladeWidth=.16/max(.21,r);
          float theta=atan(-p.x,p.y)+shutter*.5;
          float angle=abs(mod(theta+spacing*.5,spacing)-spacing*.5);
          float arc=1.-smoothstep(shutter*.5-bladeWidth,shutter*.5+bladeWidth,angle);
          float density=bladeWidth / max(shutter,bladeWidth) * arc;
          density=mix(density,bladeWidth / spacing,smoothstep(spacing*.72,spacing,shutter));
          float edge=smoothstep(.1,.24,r)*(1.-smoothstep(.924,1.,r));
          vec3 tint=mix(paint,vec3(1.,.78,.42),smoothstep(.86,.93,r));
          gl_FragColor=vec4(tint,edge*opacity*min(.85,density));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const disc = mesh(
      new T.CircleGeometry(2.48, 64),
      blurMaterial,
      0,
      0,
      -0.07,
      propeller,
    );
    disc.castShadow = false;
    disc.visible = false;
    const motor = new PropellerMotion(id, Math.sign(x));
    propellers.push({
      hub: propeller,
      update(dt, state) {
        motor.update(dt, state);
        propeller.rotation.z = motor.angle;
        const blur = T.MathUtils.smoothstep(motor.speed, 8, 51);
        rotor.visible = blur < 1;
        paint.opacity = 1 - blur;
        disc.visible = blur > 0;
        blurMaterial.uniforms.opacity.value = blur;
        blurMaterial.uniforms.shutter.value = motor.speed / 88;
      },
    });
  }
  function addSprayBar() {
    rod([-5, -0.8, 1], [5, -0.8, 1], 0.055, metal);
    for (let x = -5; x <= 5; x++)
      rod([x, -0.8, 1], [x, NOZZLE_HEIGHT, 1], 0.055, brass);
  }
  function finish(elevator: T.Group, rudders: T.Group[], beacon?: T.Vector3) {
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
    const lamps =
      beacon && lights.length === 2
        ? navigationLights(
            lights.map((light) => light.position),
            beacon,
          )
        : null;
    if (lamps) root.add(lamps);
    function update(dt: number, state: AircraftState) {
      motion.update(dt, state);
      for (const propeller of propellers) propeller.update(dt, state);
      for (const part of flexible) part.morphTargetInfluences![0] = motion.flex;
      for (const light of lights)
        light.position.y = light.y + light.bend * motion.flex;
      if (lamps) {
        lamps.visible = state.night;
        lamps.material.uniforms.time.value = state.time;
      }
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
    mesh,
    rod,
    tube,
    ellipsoid,
    wing,
    wingtipLight,
    addFloats,
    addSprayBar,
    addPropeller,
    finish,
    enamel,
    cream,
    petrol,
    metal,
    black,
    leather,
    wood,
  };
}
export type Airframe = ReturnType<typeof createAirframe>;
