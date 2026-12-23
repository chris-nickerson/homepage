import * as T from "three";
import { createAircraft } from "../src/simulation/aircraft/aircraft";
import {
  createSkylight,
  DAY,
  EXPOSURE,
  inletSun,
  SKY_STRENGTH,
} from "../src/simulation/inlet/light";
import type { AircraftId } from "../src/fleet";
import { bakeInletEnvironment } from "../src/simulation/sky/inlet-sky";

export const WIDTH = 840;
export const HEIGHT = 510;

/** One aircraft as the hangar shows it: lit like the inlet, three-quarters from the front, on a clear background. */
export async function renderPreview(id: AircraftId) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(WIDTH, HEIGHT);
  renderer.setClearColor(0x9bafb2, 0);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene();
  const sky = await new T.TextureLoader().loadAsync(
    new URL("../src/simulation/sky/storm-sky.webp", import.meta.url).href,
  );
  scene.environment = bakeInletEnvironment(renderer, sky).texture;
  scene.environmentIntensity = SKY_STRENGTH;
  const fill = createSkylight(1.2);
  const sun = new T.DirectionalLight(DAY.sun, DAY.sunlight);
  sun.position.copy(inletSun).multiplyScalar(80);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -35,
    right: 35,
    top: 35,
    bottom: -35,
    near: 1,
    far: 200,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.03;
  sun.shadow.intensity = 0.55;
  const aircraft = createAircraft(id);
  if (aircraft.propeller) aircraft.propeller.rotation.z = 0.53;
  scene.add(fill, sun, aircraft.root);

  const half = (25 * HEIGHT) / WIDTH;
  const camera = new T.OrthographicCamera(-25, 25, half, -half, 0.1, 300);
  camera.position.set(34, 18, -52);
  camera.lookAt(0, -0.3, 0);
  if (id === "kestrel") {
    camera.translateX(-4);
    camera.translateY(2.9);
    camera.zoom = 1.15;
    camera.updateProjectionMatrix();
  }
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/webp", 0.9);
}
