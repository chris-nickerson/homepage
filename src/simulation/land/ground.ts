import * as T from "three";
import type { StormUniforms } from "../glsl";
import { inletSun } from "../inlet/light";
import {
  riverCenter,
  terrainHeight,
  WATER_SIZE,
  WORLD_SIZE,
} from "../inlet/terrain";
import { fbm, smoothstep } from "../math";
import {
  cirqueShelter,
  graniteRelief,
  shadeAlpineSurface,
} from "./alpine-surface";
import { gridHeight, omitLakeBed, terrainTiles } from "./height-grid";
import { GRID, type Watershed } from "./hydrology";
import { shoreline } from "./shore";

/** Builds the mountains, the shoreline and the far ranges, and colours them by the state of the soil. */
export async function createGround(
  scene: T.Scene,
  {
    low,
    hydrology,
    landscape,
    storm,
    night,
    time,
  }: {
    low: boolean;
    hydrology: Watershed;
    landscape: T.Texture;
    storm: StormUniforms;
    night: { value: number };
    time: { value: number };
  },
  pause: () => Promise<void>,
) {
  const moisture = new T.DataTexture(
    hydrology.pixels,
    GRID,
    GRID,
    T.RGBAFormat,
  );
  moisture.minFilter = T.LinearFilter;
  moisture.magFilter = T.LinearFilter;
  moisture.needsUpdate = true;
  const survey = { value: 0 },
    detailCenter = { value: new T.Vector2() },
    detailRadius = { value: 0 };
  /** Set once the trees that cast it have been planted. */
  const canopy = { value: null as T.Texture | null };
  const rockTexture = graniteRelief();
  const material = new T.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.14,
  });
  material.onBeforeCompile = (shader) =>
    shadeAlpineSurface(shader, {
      uLandscape: { value: landscape },
      uSun: { value: inletSun },
      uNight: night,
      uWet: storm.uWet,
      uStorm: storm.uStorm,
      uLandTime: time,
      uDetailCenter: detailCenter,
      uDetailRadius: detailRadius,
      uIsDetail: { value: 0 },
      uCanopy: canopy,
      uGranite: { value: rockTexture },
      uShelter: { value: shelter },
      uMoisture: { value: moisture },
      uSurvey: survey,
      uWorldSize: { value: WORLD_SIZE },
    });
  // Coarse and focused ground differ only by a uniform; share their compiled program.
  material.customProgramCacheKey = () => "filtered-terrain-v2";
  const geometry = new T.PlaneGeometry(
    WORLD_SIZE,
    WORLD_SIZE,
    low ? 300 : 640,
    low ? 300 : 640,
  );
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    positions.setY(i, terrainHeight(positions.getX(i), positions.getZ(i)));
    if (i % 65536 === 65535) await pause();
  }
  await pause();
  const shelter = cirqueShelter(
    positions,
    geometry.parameters.widthSegments + 1,
    WORLD_SIZE,
  );
  geometry.computeVertexNormals();
  const terrain = terrainTiles(geometry, material, low ? 50 : 80);
  for (const tile of terrain.children as T.Mesh[])
    omitLakeBed(tile.geometry, WATER_SIZE);
  scene.add(terrain);
  const coast = shoreline(geometry, detailCenter, detailRadius);
  scene.add(coast);
  await pause();
  // Far ranges continue beyond the simulation domain, making the inlet feel enclosed in a continent.
  const farGeo = new T.PlaneGeometry(42000, 42000, 170, 170);
  farGeo.rotateX(-Math.PI / 2);
  const fp = farGeo.getAttribute("position");
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i),
      z = fp.getZ(i),
      r = Math.max(Math.abs(x), Math.abs(z));
    const fade = smoothstep(7300, 11500, r);
    const channel = smoothstep(500, 2600, Math.abs(x - riverCenter(z)));
    fp.setY(
      i,
      -150 +
        fade * channel * (300 + fbm(x * 0.00035 + 50, z * 0.00035 + 20) * 3000),
    );
  }
  farGeo.computeVertexNormals();
  omitLakeBed(farGeo, WATER_SIZE);
  const far = new T.Mesh(farGeo, material);
  scene.add(far);
  await pause();
  return {
    material,
    canopy,
    detailCenter,
    detailRadius,
    heightAt: gridHeight(geometry),
    farHeightAt: gridHeight(farGeo),
    farEdge: farGeo.parameters.width / 2,
    /** `view` is how far the camera has moved to the map. */
    update(view: number) {
      survey.value = view;
      coast.material.uniforms.uTime.value = time.value;
    },
    /** Draws the soil as the watershed now has it. */
    showSoil() {
      moisture.needsUpdate = true;
    },
  };
}
