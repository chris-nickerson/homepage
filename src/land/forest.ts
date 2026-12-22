import * as T from "three";
import { inletSun, stormOpening } from "../inlet/light";
import { places } from "../inlet/places";
import { terrainHeight } from "../inlet/terrain";
import { seededRandom } from "../math";
import { canopyFootprints, createCanopy, createNearCanopy } from "./canopy";
import type { Watershed } from "./hydrology";
import { canPlantTree } from "./landscape";

/** Plants the forest, and saplings that come up wherever the soil has been watered. `time` is shared
 * with the ground, so the same gap in the clouds lights both. */
export async function plantForest(
  scene: T.Scene,
  {
    low,
    hydrology,
    landscape,
    time,
  }: {
    low: boolean;
    hydrology: Watershed;
    landscape: T.Texture;
    time: { value: number };
  },
  pause: () => Promise<void>,
) {
  // Spatial batches let every camera (including reflections and shadows) reject unseen forest.
  const random = seededRandom(937);
  const treeCount = low ? 22000 : 82000;
  const landmarks = Object.values(places);
  const locations: { x: number; y: number; z: number; h: number; r: number }[] =
    [];
  for (let i = 0; i < treeCount * 10 && locations.length < treeCount; i++) {
    const x = (random() - 0.5) * 11500,
      z = (random() - 0.5) * 12500,
      y = terrainHeight(x, z);
    if (y < 12 || y > 1050) continue;
    if (landmarks.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < 9500)) continue;
    if (!canPlantTree(x, z, y, random())) continue;
    locations.push({ x, y, z, h: 18 + random() * 23, r: 5 + random() * 6.5 });
    if (locations.length % 8192 === 0) await pause();
  }
  await pause();
  const shade = canopyFootprints(locations, inletSun);
  await pause();
  const { geometry: canopy, texture: treeTexture } = createCanopy();
  await pause();
  const treeMaterial = new T.MeshBasicMaterial({
    color: 0xffffff,
    map: treeTexture,
    alphaTest: 0.36,
    alphaToCoverage: !low,
    side: T.DoubleSide,
  });

  treeMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uLandscape = { value: landscape };
    shader.uniforms.uSun = { value: inletSun };
    shader.uniforms.uLandTime = time;
    shader.vertexShader =
      stormOpening +
      "\nuniform float uLandTime;uniform vec3 uSun;varying float vBranchLight, vClearing;varying vec3 vTreeWorld;\n" +
      shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      "#include <uv_vertex>\n vMapUv.x=(vMapUv.x+mod(float(gl_InstanceID),3.))/3.;",
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      mat4 treeWorld = modelMatrix*instanceMatrix;
      vTreeWorld = (treeWorld*vec4(position,1.)).xyz;
      vec2 radius = mat3(treeWorld)[0].xz;
      vec2 branch = (mat3(treeWorld)*vec3(position.x,0.,position.z)).xz / max(length(radius),.001);
      vBranchLight = dot(branch,uSun.xz);
      vClearing = sunlightAt(vTreeWorld,uSun,uLandTime);`,
    );
    shader.fragmentShader =
      "uniform sampler2D uLandscape;varying float vBranchLight, vClearing;varying vec3 vTreeWorld;\n" +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      float shelter = texture2D(uLandscape,vTreeWorld.xz/15000.+.5).r;
      float crown = smoothstep(.08,.91,vMapUv.y);
      float lit = smoothstep(-.28,.55,vBranchLight + crown*.32) * (1.-shelter*.86)*(.50+.50*vClearing);
      diffuseColor.rgb *= mix(vec3(.28,.44,.49),vec3(1.45,1.22,.77),lit)*(.49+.52*crown);`,
    );
  };

  const treeDepth = new T.MeshDepthMaterial({
    map: treeTexture,
    alphaTest: 0.36,
    depthPacking: T.RGBADepthPacking,
  });
  treeDepth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      "#include <uv_vertex>\n vMapUv.x=(vMapUv.x+mod(float(gl_InstanceID),3.))/3.;",
    );
  };
  const dummy = new T.Object3D(),
    color = new T.Color();
  const cells = new Map<string, typeof locations>();
  for (const tree of locations) {
    const key = `${Math.floor(tree.x / 600)},${Math.floor(tree.z / 600)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(tree);
  }
  const forest: T.InstancedMesh[] = [];
  const forestLODs: T.LOD[] = [];
  const { geometry: nearCanopy, texture: branchTexture } = createNearCanopy();
  await pause();
  const nearMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    map: branchTexture,
    alphaTest: 0.22,
    alphaToCoverage: !low,
    side: T.DoubleSide,
  });
  const nearDepth = new T.MeshDepthMaterial({
    map: branchTexture,
    alphaTest: 0.22,
    depthPacking: T.RGBADepthPacking,
    side: T.DoubleSide,
  });
  for (const trees of cells.values()) {
    const foliage = new T.InstancedMesh(canopy, treeMaterial, trees.length);
    foliage.castShadow = true;
    foliage.customDepthMaterial = treeDepth;
    trees.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.scale.set(t.r, t.h, t.r);
      dummy.rotation.y = random() * 6.28;
      dummy.updateMatrix();
      foliage.setMatrixAt(i, dummy.matrix);
      const shade = 0.85 + random() * 0.4;
      const glade =
        0.5 +
        0.5 * Math.sin(t.x * 0.019 + Math.sin(t.z * 0.008) * 3 + t.z * 0.011);
      color.setRGB(
        (0.72 + 0.29 * glade) * shade,
        (0.9 + 0.12 * glade) * shade,
        (1.02 - 0.14 * glade) * shade,
      );
      foliage.setColorAt(i, color);
    });
    foliage.computeBoundingSphere();
    const near = new T.InstancedMesh(nearCanopy, nearMaterial, trees.length);
    near.instanceMatrix = foliage.instanceMatrix;
    near.instanceColor = foliage.instanceColor;
    near.castShadow = true;
    near.customDepthMaterial = nearDepth;
    near.receiveShadow = true;
    near.computeBoundingSphere();
    const lod = new T.LOD();
    lod.position.copy(foliage.boundingSphere!.center);
    foliage.position.copy(lod.position).negate();
    near.position.copy(foliage.position);
    foliage.updateMatrix();
    near.updateMatrix();
    foliage.matrixAutoUpdate = near.matrixAutoUpdate = false;
    lod.addLevel(near, 0);
    lod.addLevel(foliage, low ? 600 : 850, 0.12);
    scene.add(lod);
    forestLODs.push(lod);
    forest.push(foliage, near);
  }
  // Dormant saplings respond to the soil reservoir, including remembered moisture.
  const sprouts: {
    x: number;
    y: number;
    z: number;
    h: number;
    r: number;
    cell: number;
  }[] = [];
  for (let i = 0; i < 15000; i++) {
    const x = (random() - 0.5) * 11000,
      z = (random() - 0.5) * 11500,
      y = terrainHeight(x, z);
    if (
      y > 8 &&
      y < 650 &&
      !Object.values(places).some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < 9500)
    )
      sprouts.push({
        x,
        y,
        z,
        h: 8 + random() * 13,
        r: 3 + random() * 4,
        cell: hydrology.index(x, z),
      });
  }
  const youngForest = new T.InstancedMesh(
    canopy,
    new T.MeshBasicMaterial({
      color: 0xadc88a,
      map: treeTexture,
      alphaTest: 0.42,
      side: T.DoubleSide,
    }),
    sprouts.length,
  );
  (youngForest.material as T.MeshBasicMaterial).onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      "#include <uv_vertex>\n vMapUv.x=(vMapUv.x+mod(float(gl_InstanceID),3.))/3.;",
    );
  };
  youngForest.instanceMatrix.setUsage(T.DynamicDrawUsage);
  youngForest.frustumCulled = false;
  scene.add(youngForest);
  await pause();
  youngForest.count = 0;
  let lastGrowth = -100;
  /** Grows the saplings to match the soil. `force` skips the wait between redraws. */
  function grow(now: number, force = false) {
    if (!force && now - lastGrowth < 0.5) return;
    lastGrowth = now;
    let active = 0;
    sprouts.forEach((s) => {
      const growth = hydrology.vegetation[s.cell];
      if (growth < 0.005) return;
      dummy.position.set(s.x, s.y, s.z);
      dummy.scale.set(s.r * growth, s.h * growth, s.r * growth);
      dummy.updateMatrix();
      youngForest.setMatrixAt(active++, dummy.matrix);
    });
    youngForest.count = active;
    youngForest.instanceMatrix.needsUpdate = true;
  }
  /** Draws fewer trees, all of them in their simpler form. */
  function setLowPower(value: boolean) {
    for (const lod of forestLODs)
      lod.levels[1].distance = value ? 0 : low ? 600 : 850;
    for (const foliage of forest)
      foliage.count = value
        ? Math.ceil(
            foliage.instanceMatrix.count *
              Math.min(1, 22000 / locations.length),
          )
        : foliage.instanceMatrix.count;
  }
  return {
    treeCount: locations.length,
    /** Where the trees shade the ground. */
    shade,
    grow,
    setLowPower,
  };
}
