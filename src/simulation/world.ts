import * as T from "three";
import type { StormUniforms } from "./glsl";
import {
  HAZE_DENSITY,
  inletMoon,
  inletSun,
  sunlightVisibility,
} from "./inlet/light";
import { terrainHeight, WATER_SIZE, WORLD_SIZE } from "./inlet/terrain";
import { createCloseGround } from "./land/close-ground";
import { plantForest } from "./land/forest";
import { createGround } from "./land/ground";
import { createHeadwall } from "./land/headwall";
import { gridHeight, omitLakeBed } from "./land/height-grid";
import type { Watershed } from "./land/hydrology";
import { landscapeMap } from "./land/landscape";
import { createShoreDetail } from "./land/shore-detail";
import { createInletSky } from "./sky/inlet-sky";
import { createWaterSurface } from "./water/water-surface";

/** Builds the land, the water and the sky, and lights them by day and by night. */
export async function createWorld(
  scene: T.Scene,
  low: boolean,
  hydrology: Watershed,
  seed: number,
  storm: StormUniforms,
  pause: () => Promise<void>,
) {
  const headwall = createHeadwall(inletSun, low);
  omitLakeBed(headwall.geometry, WATER_SIZE);
  scene.add(headwall);
  scene.fog = new T.FogExp2(0x9ba8af, HAZE_DENSITY);
  const { map: landscape, wind } = landscapeMap(inletSun, seed);
  await pause();
  const hemi = new T.HemisphereLight(0xc1d5e8, 0x42574c, 1.02);
  hemi.position.set(-0.62, 1, 0.25);
  scene.add(hemi);
  const sunlight = new T.DirectionalLight(0xffd39a, 3.7);
  sunlight.position.copy(inletSun).multiplyScalar(3500);
  scene.add(sunlight);
  scene.add(sunlight.target);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  Object.assign(sunlight.shadow.camera, {
    left: -450,
    right: 450,
    top: 450,
    bottom: -450,
    near: 10,
    far: 4500,
  });
  sunlight.shadow.bias = -0.0001;
  sunlight.shadow.normalBias = 0.35;
  sunlight.shadow.radius = 2;
  const sky = createInletSky(storm);
  const night = sky.material.uniforms.uNight;
  headwall.material.uniforms.uNight = night;
  let keyLight = inletSun;
  scene.add(sky);
  const landTime = { value: 0 };
  const shared = { low, hydrology, landscape, storm, night, time: landTime };
  const ground = await createGround(scene, shared, pause);
  const forest = await plantForest(scene, shared, pause);
  ground.canopy.value = forest.shade;
  const closeGround = createCloseGround(scene, low, ground);
  createShoreDetail(scene);
  await pause();
  const water = createWaterSurface(scene, { ...shared, wind });
  const upstream = gridHeight(headwall.geometry, -Infinity);
  const skylineHeight = (x: number, z: number) =>
    Math.max(Math.abs(x), Math.abs(z)) <= WORLD_SIZE / 2
      ? closeGround.heightAt(x, z)
      : Math.max(upstream(x, z), ground.farHeightAt(x, z));
  return {
    wind,
    sky,
    sunlight,
    water,
    treeCount: forest.treeCount,
    setLowPower: forest.setLowPower,
    focus: closeGround.focus,
    surfaceHeight: closeGround.heightAt,
    sunVisibility: (eye: T.Vector3) =>
      sunlightVisibility(eye, skylineHeight, ground.farEdge),
    /** `view` is how far the camera has moved to the map. */
    update(time: number, view: number) {
      landTime.value = time;
      if (hydrology.dirty) forest.grow();
      ground.update(view);
      hydrology.dirty = false;
      closeGround.update(time);
      sky.material.uniforms.uTime.value = time;
      water.update(time);
    },
    /** The deck takes the direct light first and leaves the sky's. */
    setStorm(cover: number) {
      const dark = night.value > 0.5;
      sunlight.intensity = (dark ? 1.75 : 3.7) * (1 - 0.82 * cover);
      hemi.intensity = (dark ? 0.57 : 1.02) * (1 - 0.2 * cover);
    },
    setNight(isNight: boolean) {
      night.value = Number(isNight);
      keyLight = isNight ? inletMoon : inletSun;
      sunlight.color.setHex(isNight ? 0xbad1ff : 0xffd39a);
      (scene.fog as T.FogExp2).color.setHex(isNight ? 0x495b77 : 0x9ba8af);
      water.setNight(isNight);
    },
    /** Keeps the shadows centred on the aircraft. */
    updateSun(p: T.Vector3) {
      sunlight.target.position.copy(p);
      sunlight.target.position.y = terrainHeight(p.x, p.z) + 30;
      sunlight.position
        .copy(sunlight.target.position)
        .addScaledVector(keyLight, 2400);
    },
  };
}
