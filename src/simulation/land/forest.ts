import * as T from "three";
import { inletSun, sunlightGLSL } from "../inlet/light";
import { places } from "../inlet/places";
import { terrainHeight } from "../inlet/terrain";
import { seededRandom } from "../math";
import { canopyFootprints, createCanopy, createNearCanopy } from "./canopy";
import type { Watershed } from "./watershed";
import { canPlantTree, landscapeGLSL } from "../inlet/landscape";

/** How many trees a low-end device plants, and the most that any device draws in low power. */
const LOW_POWER_TREES = 22000;

type Tree = { x: number; y: number; z: number; h: number; r: number };
type Shader = Parameters<T.Material["onBeforeCompile"]>[0];

const landmarks = Object.values(places);
/** Leaves room for the building at each landmark. */
const besideLandmark = (x: number, z: number) =>
  landmarks.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < 9500);

async function scatterTrees(
  random: () => number,
  count: number,
  pause: () => Promise<void>,
) {
  const trees: Tree[] = [];
  for (let i = 0; i < count * 10 && trees.length < count; i++) {
    const x = (random() - 0.5) * 11500,
      z = (random() - 0.5) * 12500,
      y = terrainHeight(x, z);
    if (y < 12 || y > 1050) continue;
    if (besideLandmark(x, z)) continue;
    if (!canPlantTree(x, z, y, random())) continue;
    trees.push({ x, y, z, h: 18 + random() * 23, r: 5 + random() * 6.5 });
    if (trees.length % 8192 === 0) await pause();
  }
  return trees;
}

/** Draws each instance as one of the three trees in the canopy's atlas. `column` is GLSL. */
function useAtlasColumn(shader: Shader, column: string) {
  shader.vertexShader = shader.vertexShader.replace(
    "#include <uv_vertex>",
    `#include <uv_vertex>\n vMapUv.x=(vMapUv.x+${column})/3.;`,
  );
}

/** A tree's color and shadow materials must agree, or it would cast another's shadow. */
function pickAtlasTree(shader: Shader) {
  useAtlasColumn(shader, "mod(float(gl_InstanceID),3.)");
}

/** A sapling's slot changes as others come up, so its species comes from where it stands. Three.js
 * shares a program between materials whose `onBeforeCompile` has the same source, so the column is
 * written out here, not passed in through a closure. */
function pickAtlasSapling(shader: Shader) {
  useAtlasColumn(shader, "float(int(abs(instanceMatrix[3].x))%3)");
}

/** The light on a distant tree is painted here, from the same map and clouds as the ground's. */
function distantMaterial(
  map: T.Texture,
  low: boolean,
  landscape: T.Texture,
  time: { value: number },
) {
  const material = new T.MeshBasicMaterial({
    color: 0xffffff,
    map,
    alphaTest: 0.36,
    alphaToCoverage: !low,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLandscape = { value: landscape };
    shader.uniforms.uSun = { value: inletSun };
    shader.uniforms.uLandTime = time;
    shader.vertexShader =
      sunlightGLSL +
      "\nuniform float uLandTime;uniform vec3 uSun;varying float vBranchLight, vClearing;varying vec3 vTreeWorld;\n" +
      shader.vertexShader;
    pickAtlasTree(shader);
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
      landscapeGLSL +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      float shelter = landscapeAt(vTreeWorld.xz).r;
      float crown = smoothstep(.08,.91,vMapUv.y);
      float lit = smoothstep(-.28,.55,vBranchLight + crown*.32) * (1.-shelter*.86)*(.50+.50*vClearing);
      diffuseColor.rgb *= mix(vec3(.28,.44,.49),vec3(1.45,1.22,.77),lit)*(.49+.52*crown);`,
    );
  };
  return material;
}

/** Spatial batches let every camera (including reflections and shadows) reject unseen forest. */
function batchTrees(trees: Tree[]) {
  const cells = new Map<string, Tree[]>();
  for (const tree of trees) {
    const key = `${Math.floor(tree.x / 600)},${Math.floor(tree.z / 600)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(tree);
  }
  return [...cells.values()];
}

interface TreeModel {
  geometry: T.BufferGeometry;
  material: T.Material;
}

/** Turns and tints each tree, then draws every batch in one of two forms by its distance. */
function plantBatches(
  scene: T.Scene,
  random: () => number,
  batches: Tree[][],
  distant: TreeModel & { depth: T.Material },
  close: TreeModel,
  farDistance: number,
) {
  const dummy = new T.Object3D(),
    color = new T.Color();
  const meshes: T.InstancedMesh[] = [];
  const lods: T.LOD[] = [];
  for (const trees of batches) {
    const foliage = new T.InstancedMesh(
      distant.geometry,
      distant.material,
      trees.length,
    );
    foliage.castShadow = true;
    foliage.customDepthMaterial = distant.depth;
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
    const near = new T.InstancedMesh(
      close.geometry,
      close.material,
      trees.length,
    );
    near.instanceMatrix = foliage.instanceMatrix;
    near.instanceColor = foliage.instanceColor;
    near.castShadow = true;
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
    lod.addLevel(foliage, farDistance, 0.12);
    scene.add(lod);
    lods.push(lod);
    meshes.push(foliage, near);
  }
  return { lods, meshes };
}

/** Dormant saplings respond to the soil reservoir, including remembered moisture. Returns the function that grows them to match the soil. */
async function plantSaplings(
  scene: T.Scene,
  random: () => number,
  watershed: Watershed,
  geometry: T.BufferGeometry,
  map: T.Texture,
  pause: () => Promise<void>,
) {
  const sprouts: (Tree & { cell: number })[] = [];
  for (let i = 0; i < 15000; i++) {
    const x = (random() - 0.5) * 11000,
      z = (random() - 0.5) * 11500,
      y = terrainHeight(x, z);
    if (y > 8 && y < 650 && !besideLandmark(x, z))
      sprouts.push({
        x,
        y,
        z,
        h: 8 + random() * 13,
        r: 3 + random() * 4,
        cell: watershed.index(x, z),
      });
  }
  const material = new T.MeshBasicMaterial({
    color: 0xadc88a,
    map,
    alphaTest: 0.42,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = pickAtlasSapling;
  const saplings = new T.InstancedMesh(geometry, material, sprouts.length);
  saplings.instanceMatrix.setUsage(T.DynamicDrawUsage);
  saplings.frustumCulled = false;
  scene.add(saplings);
  await pause();
  saplings.count = 0;
  const dummy = new T.Object3D();
  return function grow() {
    let active = 0;
    sprouts.forEach((s) => {
      const growth = watershed.vegetation[s.cell];
      if (growth < 0.005) return;
      dummy.position.set(s.x, s.y, s.z);
      dummy.scale.set(s.r * growth, s.h * growth, s.r * growth);
      dummy.updateMatrix();
      saplings.setMatrixAt(active++, dummy.matrix);
    });
    saplings.count = active;
    if (!active) return;
    // The buffer has room for thousands. Send the card only the ones that show.
    saplings.instanceMatrix.clearUpdateRanges();
    saplings.instanceMatrix.addUpdateRange(0, active * 16);
    saplings.instanceMatrix.needsUpdate = true;
  };
}

/** Plants the forest, and saplings that come up wherever the soil has been watered. `time` is shared
 * with the ground, so the same gap in the clouds lights both. */
export async function plantForest(
  scene: T.Scene,
  {
    low,
    watershed,
    landscape,
    time,
  }: {
    low: boolean;
    watershed: Watershed;
    landscape: T.Texture;
    time: { value: number };
  },
  pause: () => Promise<void>,
) {
  const random = seededRandom(937);
  const trees = await scatterTrees(
    random,
    low ? LOW_POWER_TREES : 82000,
    pause,
  );
  await pause();
  const shade = canopyFootprints(trees, inletSun);
  await pause();
  const { geometry: canopy, texture: treeTexture } = createCanopy();
  await pause();
  const treeMaterial = distantMaterial(treeTexture, low, landscape, time);
  const treeDepth = new T.MeshDepthMaterial({
    map: treeTexture,
    alphaTest: 0.36,
    depthPacking: T.RGBADepthPacking,
  });
  treeDepth.onBeforeCompile = pickAtlasTree;
  const batches = batchTrees(trees);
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
  const farDistance = low ? 600 : 850;
  const { lods, meshes } = plantBatches(
    scene,
    random,
    batches,
    { geometry: canopy, material: treeMaterial, depth: treeDepth },
    { geometry: nearCanopy, material: nearMaterial },
    farDistance,
  );
  const grow = await plantSaplings(
    scene,
    random,
    watershed,
    canopy,
    treeTexture,
    pause,
  );
  /** Draws fewer trees, all of them in their simpler form. */
  function setLowPower(value: boolean) {
    for (const lod of lods) lod.levels[1].distance = value ? 0 : farDistance;
    // `scatterTrees` can stop short of the number it was asked for.
    for (const foliage of meshes)
      foliage.count = value
        ? Math.ceil(
            foliage.instanceMatrix.count *
              Math.min(1, LOW_POWER_TREES / trees.length),
          )
        : foliage.instanceMatrix.count;
  }
  return {
    treeCount: trees.length,
    /** Where the trees shade the ground. */
    shade,
    /** Grows the saplings to match the soil. */
    grow,
    setLowPower,
  };
}
