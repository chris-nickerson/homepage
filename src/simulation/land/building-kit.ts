import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { terrainHeight } from "../inlet/terrain";
import type { Place } from "../inlet/places";
import { tagWindow, type createNightLights } from "./night-lights";

/** Weathered wood, with a grain that fades before it can shimmer in the distance. */
function timber() {
  const wood = new T.MeshStandardMaterial({ color: 0x9c704a, roughness: 0.9 });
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
  return wood;
}

/** Painted walls of overlapping boards, darker towards the ground. */
function boards(color: number) {
  const wall = new T.MeshStandardMaterial({ color, roughness: 0.8 });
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
  return wall;
}

/** The materials and tools that raise the buildings of one place. Positions are in metres from the
 * place, and `finish` merges the parts into one mesh for each material. */
export function createBuildingKit(
  scene: T.Scene,
  place: Place,
  lighting: ReturnType<typeof createNightLights>,
) {
  const root = new T.Group();
  root.position.set(
    place.x,
    Math.max(
      3,
      terrainHeight(place.x, place.z),
      terrainHeight(place.x, place.z + 28),
    ),
    place.z,
  );
  scene.add(root);
  const station = lighting.station(root);
  const wood = timber(),
    wall = boards(place.color),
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
  /** What gives off its own light, with its color and strength at night. */
  const glowing = new Map<
    T.MeshStandardMaterial,
    { color: T.Color; intensity: number }
  >([
    [lantern, { color: new T.Color(0.93, 0.54, 0.19), intensity: 1 }],
    [light, { color: new T.Color(0xffcf88), intensity: 2.7 }],
  ]);
  const buckets = new Map<T.MeshStandardMaterial, T.BufferGeometry[]>();
  function add(g: T.BufferGeometry, m: T.MeshStandardMaterial, o: T.Object3D) {
    o.updateMatrix();
    g.applyMatrix4(o.matrix);
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m)!.push(g);
  }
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
    if (m === glass) tagWindow(g, x, z);
    add(g, m, o);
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
  /** A round bar from one point to another. */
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
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize());
    add(g, m, o);
  }
  /** The height of the land, measured from the place. */
  function ground(x: number, z: number) {
    return (
      terrainHeight(root.position.x + x, root.position.z + z) - root.position.y
    );
  }
  /** A platform with its top at `top`, on posts where the land falls away. */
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
  function finish() {
    for (const [m, geometries] of buckets) {
      const geometry = mergeGeometries(geometries);
      const glow = glowing.get(m);
      let material = m;
      if (m === glass) material = lighting.windows(m);
      else if (glow) lighting.emissive(m, glow.color, glow.intensity);
      else material = station.surface(m);
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  }
  return {
    place,
    root,
    wood,
    wall,
    roof,
    frame,
    glass,
    lantern,
    light,
    glowing,
    lamp: station.lamp,
    part,
    box,
    beam,
    ground,
    deck,
    finish,
  };
}
export type BuildingKit = ReturnType<typeof createBuildingKit>;
