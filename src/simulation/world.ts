import * as T from "three";
import type { SceneUniforms, StormUniforms } from "./glsl";
import { landscapeMap } from "./inlet/landscape";
import {
  createSkylight,
  DAY,
  HAZE_DENSITY,
  inletMoon,
  inletSun,
  NIGHT,
  sunlightVisibility,
} from "./inlet/light";
import { terrainHeight, WORLD_SIZE } from "./inlet/terrain";
import { createBuildings } from "./land/buildings";
import { createCascades } from "./land/cascades";
import { createCloseGround } from "./land/close-ground";
import { plantForest } from "./land/forest";
import { createGround } from "./land/ground";
import { createHeadwall } from "./land/headwall";
import { gridHeight } from "./land/height-grid";
import { createRivers } from "./land/rivers";
import { Runoff } from "./land/runoff";
import { createShoreDetail } from "./land/shore-detail";
import type { Watershed } from "./land/watershed";
import { createClouds } from "./sky/clouds";
import { createInletSky } from "./sky/inlet-sky";
import { InletStorm } from "./sky/inlet-storm";
import { Shower } from "./sky/shower";
import type { SkyLight } from "./sky/sky-light";
import { createWaterSurface } from "./water/water-surface";
import { Migration } from "./wildlife/migration";
import { Whale } from "./wildlife/whale";

interface Setting {
  scene: T.Scene;
  camera: T.PerspectiveCamera;
  renderer: T.WebGLRenderer;
  /** The scene the cloud pass draws, and what its shaders read. */
  pipeline: { clouds: T.Scene; view: SceneUniforms };
  uniforms: StormUniforms;
  skyLight: SkyLight;
  watershed: Watershed;
  seed: number;
  low: boolean;
  /** Opens on the moment after the storm instead of its last seconds. */
  still: boolean;
  /** Runs when the rainbow is ready to show. */
  onRainbow: () => void;
}

/** Builds everything in the inlet that would be there without an aircraft: the land and what stands on
 * it, the water, the sky and its weather, and the wildlife. It lights them by day and by night. */
export async function createWorld(
  {
    scene,
    camera,
    renderer,
    pipeline,
    uniforms,
    skyLight,
    watershed,
    seed,
    low,
    still,
    onRainbow,
  }: Setting,
  pause: () => Promise<void>,
) {
  const night = { value: 0 };
  const headwall = createHeadwall(night, low);
  scene.add(headwall);
  const haze = new T.FogExp2(DAY.haze, HAZE_DENSITY);
  scene.fog = haze;
  const { map: landscape, wind } = landscapeMap(seed);
  await pause();
  const hemi = createSkylight(DAY.skylight);
  scene.add(hemi);
  const sunlight = new T.DirectionalLight(DAY.sun, DAY.sunlight);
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
  // Made after the headwall, so that it is drawn after it and its shader skips what the headwall hides.
  // Three.js draws solid meshes in the order their materials were made.
  const sky = createInletSky(uniforms, night);
  let light = DAY;
  let keyLight = inletSun;
  scene.add(sky);
  const landTime = { value: 0 };
  const shared = {
    low,
    watershed,
    landscape,
    storm: uniforms,
    night,
    time: landTime,
  };
  const ground = await createGround(scene, shared, pause);
  const forest = await plantForest(scene, shared, pause);
  ground.canopy.value = forest.shade;
  const closeGround = createCloseGround(scene, low, ground);
  createShoreDetail(scene);
  await pause();
  const shower = new Shower(inletSun, sunlight.color, pipeline.view, onRainbow);
  const water = createWaterSurface(scene, {
    ...shared,
    wind,
    shower: shower.uniforms,
  });
  const upstream = gridHeight(headwall.geometry, -Infinity);
  const skylineHeight = (x: number, z: number) =>
    Math.max(Math.abs(x), Math.abs(z)) <= WORLD_SIZE / 2
      ? closeGround.heightAt(x, z)
      : Math.max(upstream(x, z), ground.farHeightAt(x, z));
  const migration = new Migration(wind, low);
  const whale = new Whale(wind, low);
  scene.add(whale.root);
  scene.add(migration.birds.mesh);
  if (migration.wakes) scene.add(migration.wakes.mesh);
  await pause();
  skyLight.shineFrom(sky);
  await pause();
  const buildings = createBuildings(scene);
  const rivers = createRivers(scene);
  const clouds = createClouds(pipeline.clouds, low, pipeline.view, uniforms);
  // Made before the storm, so that bolts draw in front of the falls. The two share an origin, and three.js
  // then draws them in the order they were made.
  const cascades = await createCascades(
    scene,
    closeGround.heightAt,
    uniforms,
    pause,
  );
  const storm = await InletStorm.create(
    {
      scene,
      camera,
      pipeline,
      uniforms,
      seed,
      low,
      still,
      // The deck takes the direct light first and leaves the sky's.
      dimLight(cover) {
        sunlight.intensity = light.sunlight * (1 - 0.82 * cover);
        hemi.intensity = light.skylight * (1 - 0.2 * cover);
      },
    },
    pause,
  );
  pipeline.clouds.add(shower.mesh);
  const runoff = new Runoff(scene);
  return {
    wind,
    sunlight,
    water,
    buildings,
    runoff,
    storm,
    shower,
    migration,
    whale,
    treeCount: forest.treeCount,
    setLowPower: forest.setLowPower,
    focus: closeGround.focus,
    surfaceHeight: closeGround.heightAt,
    /** How much of the sun the lens sees past the ridges and the storm. */
    sunVisibility: () =>
      light === NIGHT
        ? 0
        : sunlightVisibility(camera.position, skylineHeight, ground.farEdge) *
          storm.sunVisibility,
    resize(width: number, height: number) {
      storm.lightning.target.setSize(width, height);
      water.resizeReflection(width, height);
    },
    /** Sets the inlet for the next frame, around the aircraft. `survey` is how far the view has moved to
     * the map. */
    show(
      time: number,
      aircraft: { position: T.Vector3; heading: number; wind: T.Vector3 },
      survey: number,
      paused: boolean,
    ) {
      const { position, heading } = aircraft;
      const dark = light === NIGHT;
      storm.show(time, { survey, wind: aircraft.wind, night: dark, paused });
      cascades.update(time, storm.cycle.discharge, survey);
      migration.update(time);
      whale.update(time, position);
      // The shadows stay centred on the aircraft.
      sunlight.target.position.copy(position);
      sunlight.target.position.y = terrainHeight(position.x, position.z) + 30;
      sunlight.position
        .copy(sunlight.target.position)
        .addScaledVector(keyLight, 2400);
      water.follow(renderer, position, heading);
      landTime.value = time;
      if (watershed.dirty) {
        forest.grow();
        ground.showSoil();
        runoff.update(watershed);
        watershed.dirty = false;
      }
      ground.survey.value = survey;
      // The map looks through more air than the chase does, so the haze thins as the view climbs.
      haze.density = HAZE_DENSITY - survey * 0.00001;
      sky.material.uniforms.uTime.value = time;
      water.update(time);
      runoff.animate(time, survey);
      rivers.update(time, watershed.delivered);
      buildings.update(time, position);
      clouds.update(time);
      const { cycle } = storm;
      shower.update(
        time,
        camera.position,
        survey,
        paused,
        dark,
        (1 - cycle.cover) * (1 + 0.4 * cycle.afterglow),
      );
    },
    /** Draws what the water mirrors. */
    reflect: () => storm.reflect(() => water.reflect(renderer, camera)),
    setNight(isNight: boolean) {
      night.value = Number(isNight);
      keyLight = isNight ? inletMoon : inletSun;
      light = isNight ? NIGHT : DAY;
      sunlight.color.setHex(light.sun);
      haze.color.setHex(light.haze);
      water.setNight(isNight);
      buildings.setNight(isNight);
      skyLight.setNight(isNight);
    },
  };
}
