import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { terrainHeight } from "../inlet/terrain";
import { createNightLights, tagWindow } from "./night-lights";
export type PlaceId = "memory" | "workshop" | "dock";
export const places = {
  memory: {
    x: -292,
    z: 1800,
    berth: new T.Vector3(-153, 6.6, 1828),
    color: 0x7da28a,
  },
  workshop: {
    x: 752,
    z: -1280,
    berth: new T.Vector3(636, 6.6, -1252),
    color: 0xc24e2e,
  },
  dock: {
    x: -1030,
    z: -1420,
    berth: new T.Vector3(-1115, 6.6, -1392),
    color: 0xe9dfbe,
  },
} satisfies Record<
  PlaceId,
  {
    x: number;
    z: number;
    berth: T.Vector3;
    color: number;
  }
>;

export function createPlaces(scene: T.Scene) {
  const roots: Record<string, T.Group> = {};
  const rotors: T.Group[] = [];
  const lighting = createNightLights(scene);
  for (const [id, p] of Object.entries(places)) {
    const root = new T.Group();
    roots[id] = root;
    root.position.set(
      p.x,
      Math.max(3, terrainHeight(p.x, p.z), terrainHeight(p.x, p.z + 28)),
      p.z,
    );
    scene.add(root);
    const station = lighting.station(root);
    let greenhouse: T.MeshPhysicalMaterial | undefined;
    const buckets = new Map<T.MeshStandardMaterial, T.BufferGeometry[]>();
    const wood = new T.MeshStandardMaterial({
        color: 0x9c704a,
        roughness: 0.9,
      }),
      wall = new T.MeshStandardMaterial({ color: p.color, roughness: 0.8 }),
      roof = new T.MeshStandardMaterial({
        color: 0x31524a,
        roughness: 0.47,
        metalness: 0.22,
      }),
      frame = new T.MeshStandardMaterial({ color: 0xfff2cf, roughness: 0.65 }),
      glass = new T.MeshStandardMaterial({
        color: 0x583e22,
        emissive: 0xffbb78,
        emissiveIntensity: 0.69,
        roughness: 0.26,
        metalness: 0.45,
      }),
      lantern = glass.clone(),
      light = new T.MeshStandardMaterial({
        color: 0xffd49a,
        emissive: 0xffc175,
        emissiveIntensity: 0.6,
        roughness: 0.2,
      });
    wood.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec3 vTimber;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vTimber=position;",
      );
      shader.fragmentShader = "varying vec3 vTimber;\n" + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float grain = vTimber.y*8. + sin(vTimber.x*.5) + vTimber.z*3.;
        float weather = .9 + .09*sin(vTimber.z*1.5 - vTimber.x*.85);
        diffuseColor.rgb *= weather + .13*sin(grain)*(1.-smoothstep(1.,4.,fwidth(grain)));
        `,
      );
    };
    wall.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec3 vBoard;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vBoard=position;",
      );
      shader.fragmentShader = "varying vec3 vBoard;\n" + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float board = vBoard.y*.64;
        float fade = 1.-smoothstep(.27,.82,fwidth(board));
        float course = fract(board);
        float edge = smoothstep(.78,.99,course);
        float variation = .06 * sin(floor(board) * 23.);
        float kick = smoothstep(3.,7.,vBoard.y);
        diffuseColor.rgb *= (.65+.35*kick) * (1.+(variation+.16*(1.-course)-.42*edge)*fade);
      `,
      );
    };
    function part(
      g: T.BufferGeometry,
      m: T.MeshStandardMaterial,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) {
      const o = new T.Object3D();
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, rz);
      o.updateMatrix();
      if (m === glass) tagWindow(g, x, z);
      g.applyMatrix4(o.matrix);
      if (!buckets.has(m)) buckets.set(m, []);
      buckets.get(m)!.push(g);
    }
    function box(
      w: number,
      h: number,
      d: number,
      m: T.MeshStandardMaterial,
      x: number,
      y: number,
      z: number,
      ry = 0,
    ) {
      part(new T.BoxGeometry(w, h, d), m, x, y, z, 0, ry);
    }
    function beam(
      a: number[],
      b: number[],
      r: number,
      m: T.MeshStandardMaterial,
    ) {
      const v = new T.Vector3(...a),
        q = new T.Vector3(...b),
        delta = q.clone().sub(v),
        g = new T.CylinderGeometry(r, r, delta.length(), 6),
        o = new T.Object3D();
      o.position.copy(v.add(q).multiplyScalar(0.5));
      o.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        delta.normalize(),
      );
      o.updateMatrix();
      g.applyMatrix4(o.matrix);
      if (!buckets.has(m)) buckets.set(m, []);
      buckets.get(m)!.push(g);
    }
    function ground(x: number, z: number) {
      return (
        terrainHeight(root.position.x + x, root.position.z + z) -
        root.position.y
      );
    }
    function deck(
      width: number,
      depth: number,
      x: number,
      z: number,
      top: number,
    ) {
      box(width, 1.1, depth, wood, x, top - 0.55, z);
      for (const dx of [-width / 2 + 1, 0, width / 2 - 1]) {
        for (const dz of [-depth / 2 + 1, depth / 2 - 1]) {
          const px = x + dx,
            pz = z + dz;
          const bed = ground(px, pz);
          if (bed < top - 1)
            beam([px, bed - 1.5, pz], [px, top - 0.6, pz], 0.56, wood);
          if (bed < top - 5 && dx !== 0 && width > 10)
            beam(
              [px, top - 5, pz],
              [px - Math.sign(dx) * 4, top - 0.8, pz],
              0.38,
              wood,
            );
        }
      }
    }
    function sash(
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      side: -1 | 0 | 1,
    ) {
      function trim(
        width: number,
        height: number,
        material: T.MeshStandardMaterial,
        offset: number,
        lift = 0,
      ) {
        box(
          width,
          height,
          0.42,
          material,
          x + side * offset,
          y + lift,
          z + (side === 0 ? offset : 0),
          (side * Math.PI) / 2,
        );
      }
      trim(w + 1.3, h + 1.3, roof, 0.16);
      trim(w, h, glass, 0.46);
      trim(0.42, h, roof, 0.66);
      trim(w, 0.4, roof, 0.66, h * 0.08);
      trim(w + 1.75, 0.48, frame, 0.6, -h / 2 - 0.41);
      trim(w + 1.75, 0.42, frame, 0.6, h / 2 + 0.41);
    }
    function cabin(
      x: number,
      z: number,
      w: number,
      d: number,
      h: number,
      boatShed = false,
    ) {
      box(w, h, d, wall, x, h / 2 + 3, z);
      box(w + 4, 2, d + 4, wood, x, 2, z);
      const pitch = 0.47;
      const rise = Math.tan(pitch) * w * 0.5;
      const ridge = h + 3 + rise;
      const front = z + d / 2;
      const overhang = w / 2 + 1.8;
      const slope = overhang / Math.cos(pitch);
      const roofY = ridge - (overhang * Math.tan(pitch)) / 2;
      box(1.2, 0.75, d + 4.4, roof, x, ridge + 0.38, z);
      for (const side of [-1, 1]) {
        const roofX = x + (side * overhang) / 2;
        const angle = -side * pitch;
        part(
          new T.BoxGeometry(slope, 1, d + 4),
          roof,
          roofX,
          roofY,
          z,
          0,
          0,
          angle,
        );
        for (let dz = 2 - d / 2; dz < d / 2; dz += 4)
          part(
            new T.BoxGeometry(slope, 0.24, 0.28),
            roof,
            roofX,
            roofY + 0.6,
            z + dz,
            0,
            0,
            angle,
          );
        part(
          new T.BoxGeometry(slope, 1.15, 0.95),
          frame,
          roofX,
          roofY - 0.56,
          front + 0.86,
          0,
          0,
          angle,
        );
        box(1, 0.9, d + 3, roof, x + side * (overhang - 0.48), h + 2.2, z);
      }
      for (const side of [-1, 1]) {
        const g = new T.BufferGeometry();
        g.setAttribute(
          "position",
          new T.Float32BufferAttribute(
            [-w / 2, h + 3, 0, w / 2, h + 3, 0, 0, h + 3 + rise, 0],
            3,
          ),
        );
        g.setAttribute(
          "uv",
          new T.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2),
        );
        g.setIndex(side === 1 ? [0, 1, 2] : [2, 1, 0]);
        g.computeVertexNormals();
        part(g, wall, x, 0, z + (side * d) / 2);
      }
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const px = x + a * w * 0.44,
            pz = z + b * d * 0.43;
          beam(
            [px, terrainHeight(p.x + px, p.z + pz) - root.position.y - 1, pz],
            [px, 3, pz],
            0.7,
            wood,
          );
        }
      const wy = h * 0.55 + 3;
      const wh = h * 0.44;
      for (const side of [-1, 1] as const) {
        sash(
          x + side * w * (boatShed ? 0.37 : 0.3),
          wy,
          front,
          w * (boatShed ? 0.115 : 0.17),
          wh,
          0,
        );
        for (const row of [-1, 0, 1])
          sash(x + side * w * 0.5, wy, z + row * d * 0.29, d * 0.19, wh, side);
        box(0.9, h, 0.95, frame, x + (side * (w - 0.55)) / 2, 3 + h / 2, front);
        box(
          0.9,
          h,
          0.95,
          frame,
          x + (side * (w - 0.55)) / 2,
          3 + h / 2,
          z - d / 2,
        );
      }
      const eye = ridge - rise * 0.62;
      const radius = Math.min(2.45, rise * 0.295);
      part(
        new T.CylinderGeometry(radius, radius, 0.85, 16),
        roof,
        x,
        eye,
        front + 0.35,
        Math.PI / 2,
      );
      part(
        new T.CylinderGeometry(radius * 0.6, radius * 0.6, 0.22, 16),
        glass,
        x,
        eye,
        front + 0.83,
        Math.PI / 2,
      );
      if (!boatShed) {
        const doorHeight = h * 0.72;
        box(
          6,
          doorHeight + 0.6,
          0.8,
          frame,
          x,
          doorHeight / 2 + 3.25,
          front + 0.3,
        );
        box(4.9, doorHeight, 0.6, roof, x, doorHeight / 2 + 3, front + 0.8);
        box(
          3.28,
          doorHeight * 0.36,
          0.32,
          glass,
          x,
          doorHeight * 0.66 + 3,
          front + 1.05,
        );
        box(
          0.28,
          doorHeight * 0.4,
          0.4,
          roof,
          x,
          doorHeight * 0.66 + 3,
          front + 1.18,
        );
        box(5.6, 0.55, 2.2, wood, x, 2.92, front + 2.2);
      }
    }
    if (id === "memory") {
      cabin(-8, -8, 42, 30, 15);
      cabin(-30, -43, 24, 22, 12);
      deck(29, 35, 30, -12, 4);
      greenhouse = new T.MeshPhysicalMaterial({
        color: 0xb1cfc2,
        roughness: 0.18,
        metalness: 0.08,
        transparent: true,
        opacity: 0.42,
        side: T.DoubleSide,
        depthWrite: false,
      });
      for (const x of [23, 38]) station.lamp(x, 13.6, -3.9, 7);
      const green = new T.MeshStandardMaterial({
        color: 0x587e39,
        roughness: 1,
      });
      const shell = new T.BufferGeometry();
      shell.setAttribute(
        "position",
        new T.Float32BufferAttribute(
          [
            18, 4, 5, 18, 24, -12, 18, 4, -29, 43, 4, 5, 43, 24, -12, 43, 4,
            -29,
          ],
          3,
        ),
      );
      shell.setAttribute(
        "uv",
        new T.Float32BufferAttribute(
          [0, 0, 0.5, 1, 1, 0, 0, 0, 0.5, 1, 1, 0],
          2,
        ),
      );
      shell.setIndex([0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5, 0, 2, 1, 3, 4, 5]);
      shell.computeVertexNormals();
      part(shell, greenhouse, 0, 0, 0);
      for (let x = 22; x <= 39; x += 5)
        for (const z of [-21, -12, -3]) {
          box(3.5, 1.1, 5, wood, x, 5, z);
          const height = 1.55 + 0.9 * Math.sin(x * 3.11 + z * 0.78);
          const plant = new T.IcosahedronGeometry(1, 0).scale(
            2.1,
            height * 1.8,
            2.25,
          );
          part(plant, green, x, 5.6 + height, z, 0, x + z);
        }

      for (let x = 18; x <= 43; x += 5) {
        beam([x, 4, 5], [x, 24, -12], 0.35, frame);
        beam([x, 24, -12], [x, 4, -29], 0.35, frame);
      }
      beam([18, 24, -12], [43, 24, -12], 0.4, frame);
      for (const x of [18, 43]) {
        beam([x, 4, -12], [x, 24, -12], 0.35, frame);
        beam([x, 14, -20.5], [x, 14, -3.5], 0.26, frame);
      }
      box(26, 1.4, 35, roof, 30.5, 4.55, -12);
      for (const slope of [-1, 1])
        beam(
          [18, 14, -12 + slope * 8.5],
          [43, 14, -12 + slope * 8.5],
          0.22,
          frame,
        );
      const foot = ground(-45, 20) - 1;
      part(
        new T.CylinderGeometry(0.65, 1.55, 56 - foot, 8),
        frame,
        -45,
        (foot + 56) / 2,
        20,
      );
      const hub = new T.CylinderGeometry(1.7, 1.3, 4.6, 10);
      const spinner = new T.CylinderGeometry(0.87, 1.7, 2, 10);
      part(hub, frame, -45, 56, 20, Math.PI / 2);
      part(spinner, wood, -45, 56, 23.2, Math.PI / 2);
      const rotor = new T.Group();
      rotor.position.set(-45, 56, 22.7);
      root.add(rotor);
      rotors.push(rotor);
      const blade = new T.Shape();
      blade.moveTo(-0.55, 0);
      blade.lineTo(-1.65, 6);
      blade.lineTo(0.75, 19);
      blade.lineTo(1.36, 18.8);
      blade.lineTo(0.5, 0);
      const foil = new T.ExtrudeGeometry(blade, {
        depth: 0.38,
        bevelEnabled: false,
      });
      rotor.add(
        new T.Mesh(
          mergeGeometries(
            [0, 1, 2].map((i) => foil.clone().rotateZ((i * Math.PI * 2) / 3)),
          ),
          frame,
        ),
      );
    } else if (id === "workshop") {
      cabin(0, 0, 46, 40, 17, true);
      cabin(8, -39, 22, 25, 12);
      deck(70, 58, 2, 8, 2.5);
      for (const x of [-29, 29]) beam([x, 2, 35], [x, 29, 35], 0.8, frame);
      beam([-29, 29, 35], [29, 29, 35], 0.85, frame);
      for (const x of [-22, 22]) station.lamp(x, 28, 35, 9);
      beam([10, 29, 35], [10, 12, 35], 0.3, wood);
      deck(14, 14, -31, -15, 2.5);
      part(new T.CylinderGeometry(5, 5, 9, 24), roof, -31, 7, -15);
      part(new T.ConeGeometry(5.3, 2.2, 24), frame, -31, 12.6, -15);
      for (const y of [3.5, 7.2, 10.8])
        part(new T.CylinderGeometry(5.1, 5.1, 0.26, 24), frame, -31, y, -15);
      box(22, 13, 0.65, roof, 0, 9, 21);
      for (const x of [-8, -4, 0, 4, 8])
        box(0.39, 12.8, 0.42, wood, x, 9, 21.5);
      box(21.8, 0.6, 0.65, wood, 0, 9, 21.65);
      for (const x of [-22, 22]) {
        beam([Math.sign(x) * 29, 21, 35], [x, 29, 35], 0.56, wood);
        box(2.8, 0.7, 1.4, roof, x, 28.7, 35);
        box(1.7, 0.8, 1.1, light, x, 28, 35);
      }
      box(3.8, 2.4, 2.8, roof, 10, 29, 35);
      for (const x of [-11.5, 11.5]) box(1.2, 14, 1.3, frame, x, 9.5, 21.5);
      box(24, 1.2, 1.5, frame, 0, 16.5, 21.5);
      part(
        new T.TorusGeometry(1.0, 0.25, 6, 14, Math.PI * 1.65),
        frame,
        10.6,
        11.4,
        35,
      );
      for (let j = 0; j < 3; j++) {
        const x = 17 + j * 5;
        part(new T.CylinderGeometry(1.65, 1.65, 4.5, 14), wall, x, 4.9, 26);
        for (const y of [3.7, 6.2])
          part(new T.CylinderGeometry(1.72, 1.72, 0.3, 14), frame, x, y, 26);
      }
    } else {
      cabin(0, -8, 25, 23, 13);
      cabin(-4, -34, 14, 18, 9);
      const foundation = new T.MeshStandardMaterial({
        color: 0x777a6d,
        roughness: 0.97,
      });
      const footing =
        Math.min(
          ground(-32, -27),
          ground(-22, -37),
          ground(-22, -17),
          ground(-12, -27),
          0,
        ) - 2;
      part(
        new T.CylinderGeometry(8.9, 10, 1 - footing, 20),
        foundation,
        -22,
        (1 + footing) / 2,
        -27,
      );
      part(new T.CylinderGeometry(6, 8, 40, 16), frame, -22, 20, -27);
      part(new T.CylinderGeometry(7.5, 7.5, 4, 16), roof, -22, 41, -27);
      part(new T.CylinderGeometry(5.5, 5.5, 7, 16), lantern, -22, 46, -27);
      part(new T.ConeGeometry(8, 5, 16), wood, -22, 52, -27);
      beam([-22, 54, -27], [-22, 58, -27], 0.22, roof);
      part(new T.CylinderGeometry(8.25, 8.25, 0.72, 16), roof, -22, 49.6, -27);
      part(new T.CylinderGeometry(8.25, 8.25, 0.85, 16), roof, -22, 43, -27);
      for (const y of [14, 33]) {
        const r = 8 - y * 0.05;
        box(0.9, 4.4, 2.6, roof, -22 - r, y, -27);
        box(0.35, 3.25, 1.55, glass, -22 - r - 0.46, y, -27);
      }
      deck(8, 23, -22, -8, 2.5);
      box(5, 7, 1.25, roof, -22, 6, -19.35);
      box(3, 2, 0.45, glass, -22, 7, -18.56);
      part(new T.CylinderGeometry(6.95, 7.2, 5, 16), roof, -22, 25, -27);
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6,
          b = ((i + 1) * Math.PI) / 6;
        const x = -22 + Math.cos(a) * 7,
          z = -27 + Math.sin(a) * 7;
        beam([x, 43, z], [x, 45.5, z], 0.18, frame);
        beam(
          [x, 45.5, z],
          [-22 + Math.cos(b) * 7, 45.5, -27 + Math.sin(b) * 7],
          0.18,
          frame,
        );
        if (i % 2 === 0)
          beam(
            [-22 + Math.cos(a) * 5.6, 43, -27 + Math.sin(a) * 5.6],
            [-22 + Math.cos(a) * 5.6, 49, -27 + Math.sin(a) * 5.6],
            0.25,
            roof,
          );
      }
      part(new T.CylinderGeometry(5.58, 5.58, 1.4, 16), light, -22, 46.5, -27);
      station.lamp(-22, 46.5, -27, 19, "beacon");
    }
    if (id !== "workshop") {
      deck(49, 27, 0, 17, 2.5);
      for (const x of [-15, -6]) {
        box(7, 0.5, 2.4, wood, x, 4.8, 15);
        box(7, 2, 0.4, wood, x, 6.1, 14);
        for (const side of [-1, 1])
          box(0.5, 2.7, 2, roof, x + side * 2.6, 3.6, 15);
      }
      for (let j = 0; j < 9; j++)
        part(
          new T.CylinderGeometry(0.55, 0.55, 3.8, 8),
          wood,
          (id === "dock" ? 4.5 : 14) + (j % 3) * 1.2,
          3 + Math.floor(j / 3) * 1.1,
          17,
          Math.PI / 2,
        );
    }
    const porch = id === "workshop" ? 36.5 : 30;
    const halfSpan = id === "workshop" ? 32 : 24;
    for (const x of [-halfSpan, -halfSpan / 2, 0, halfSpan / 2, halfSpan])
      box(1, 4.4, 1, wood, x, 3, porch);
    box(halfSpan * 2 + 0.9, 0.35, 0.47, wood, 0, 3.45, porch);
    box(halfSpan * 2 + 0.9, 0.35, 0.47, frame, 0, 5.05, porch);
    const shoreSide = Math.sign(p.x - p.berth.x);
    const lanternZ = id === "workshop" ? 23.5 : 16;
    for (const x of [-22, id === "dock" ? 8 : 22]) {
      beam([x, 1, lanternZ], [x, 7, lanternZ], 0.16, roof);
      box(0.8, 1.3, 0.8, light, x, 7, lanternZ);
      station.lamp(
        x,
        7,
        lanternZ,
        6.3,
        Math.sign(x) === -shoreSide ? "shore" : "lamp",
      );
      box(1.4, 0.2, 1.4, roof, x, 7.8, lanternZ);
    }
    const deckY = 1.15 - root.position.y;
    const faceX = p.berth.x - p.x + shoreSide * 7.3;
    const dockZ = p.berth.z - p.z;
    const dockWidth = 8,
      dockLength = 31;
    const dockX = faceX + (shoreSide * dockWidth) / 2;
    for (const end of [-1, 1])
      station.lamp(
        dockX + shoreSide * 3.3,
        deckY + 0.47,
        dockZ + end * 14.4,
        5.7,
        "marker",
      );
    box(dockWidth, 1.1, dockLength, roof, dockX, deckY - 0.85, dockZ);
    for (let i = 0; i < 32; i++)
      box(
        dockWidth,
        0.5,
        dockLength / 32 - 0.035,
        wood,
        dockX,
        deckY,
        dockZ + ((i - 15.5) * dockLength) / 32,
      );
    for (const dz of [-11, 0, 11]) {
      part(
        new T.CylinderGeometry(0.45, 0.45, 1.2, 12),
        roof,
        faceX - shoreSide * 0.35,
        deckY - 0.43,
        dockZ + dz,
      );
      const cleatX = faceX + shoreSide * 0.9;
      box(0.4, 0.45, 0.65, frame, cleatX, deckY + 0.45, dockZ + dz);
      box(0.46, 0.3, 1.65, frame, cleatX, deckY + 0.78, dockZ + dz);
    }

    const start = new T.Vector3(
      -shoreSide * (id === "workshop" ? 33 : 24.5),
      2.25,
      28,
    );
    const end = new T.Vector3(faceX + shoreSide * dockWidth, deckY, dockZ);
    const run = end.x - start.x;
    const count = Math.ceil(Math.abs(run) / 1.5);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      box(
        Math.abs(run) / count - 0.03,
        0.55,
        5.4,
        wood,
        start.x + run * t,
        start.y + (end.y - start.y) * t,
        start.z + (end.z - start.z) * t,
      );
    }
    for (const dz of [-2.35, 2.35]) {
      const z = start.z + dz;
      beam([start.x, start.y - 0.38, z], [end.x, end.y - 0.38, z], 0.35, wood);
      const bays = Math.ceil(Math.abs(run) / 11);
      for (let i = 0; i <= bays; i++) {
        const t = i / bays,
          x = start.x + run * t,
          y = start.y + (end.y - start.y) * t;
        const bed = terrainHeight(p.x + x, p.z + z) - root.position.y;
        beam([x, Math.min(y - 1, bed - 1), z], [x, y + 1.9, z], 0.32, wood);
        if (dz < 0 && (i % 2 === 0 || i === bays))
          station.lamp(x, y + 2.22, z, 5.3);
      }
      beam([start.x, start.y + 1.9, z], [end.x, end.y + 1.9, z], 0.17, frame);
    }
    for (const [m, geometries] of buckets) {
      const geometry = mergeGeometries(geometries);
      let material = m;
      if (m === glass) material = lighting.windows(m);
      else if (m === lantern)
        lighting.emissive(m, new T.Color(0.93, 0.54, 0.19), 1);
      else if (m === light) lighting.emissive(m, new T.Color(0xffcf88), 2.7);
      else if (m === greenhouse)
        lighting.emissive(m, new T.Color(0xe2ae70), 0.13);
      else material = station.surface(m);
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  }
  lighting.finish();
  return {
    roots,
    setNight: lighting.setNight,
    update: (time: number, aircraft: T.Vector3) => {
      rotors.forEach((r) => (r.rotation.z = time * 0.65));
      lighting.update(time, aircraft);
    },
  };
}
