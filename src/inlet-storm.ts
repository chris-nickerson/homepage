import * as T from "three";
import { createCascades } from "./cascades";
import { Lightning, type Strike } from "./lightning";
import { Rain } from "./rain";
import type { RenderPipeline } from "./render-pipeline";
import { StormCycle } from "./storm";
import { DECK_BASE, createStormSky, type StormUniforms } from "./storm-sky";
import { seededRandom, terrainHeight } from "./terrain";
import type { createWorld } from "./world";

type Inlet = {
  scene: T.Scene;
  camera: T.PerspectiveCamera;
  world: Pick<
    Awaited<ReturnType<typeof createWorld>>,
    "surfaceHeight" | "setStorm"
  >;
  pipeline: Pick<RenderPipeline, "clouds" | "view">;
  uniforms: StormUniforms;
  seed: number;
  low: boolean;
  /** Opens on the moment after the storm instead of its last seconds. */
  still: boolean;
};

/** The storm over the inlet. It runs the weather, chooses where lightning falls, and shows both in the
 * sky, on the land and on the cliffs. */
export class InletStorm {
  readonly cycle: StormCycle;
  readonly lightning: Lightning;
  /** Discharges since the storm was called, or since the page opened. */
  strikes = 0;
  /** Reports each discharge, so the sound of it can follow. */
  onThunder?: (distance: number, pan: number, strength: number) => void;
  private readonly rain: Rain;
  private readonly random: () => number;
  static async create(inlet: Inlet, pause: () => Promise<void>) {
    const { scene, low, world, pipeline, uniforms } = inlet;
    const sky = await createStormSky(
      pipeline.clouds,
      low,
      pipeline.view,
      uniforms,
      pause,
    );
    const cascades = await createCascades(
      scene,
      world.surfaceHeight,
      uniforms,
      pause,
    );
    return new InletStorm(inlet, sky, cascades);
  }
  private constructor(
    private readonly inlet: Inlet,
    private readonly sky: Awaited<ReturnType<typeof createStormSky>>,
    private readonly cascades: Awaited<ReturnType<typeof createCascades>>,
  ) {
    const { scene, pipeline, uniforms, seed, low, still } = inlet;
    this.random = seededRandom(seed ^ 0x2b7e);
    this.lightning = new Lightning(
      scene,
      pipeline.view.uDepth.value,
      seed,
      terrainHeight,
    );
    this.rain = new Rain(scene, low, uniforms);
    this.cycle = new StormCycle(seed);
    this.cycle.arriveAtTheEnd(still);
  }
  /** Streams that run down the cliffs. */
  get streams() {
    return this.cascades.streams;
  }
  /** How much of the sun the deck leaves for the lens. Whether the camera is under the deck comes from
   * the last `show`. */
  get sunVisibility() {
    return (
      1 -
      T.MathUtils.smoothstep(this.cycle.cover, 0.35, 0.95) *
        this.inlet.uniforms.uBelow.value
    );
  }
  /** Calls the storm in, or sends one away early. Returns whether one is on its way. */
  toggle() {
    if (this.cycle.active) this.cycle.dismiss();
    else {
      this.strikes = 0;
      this.cycle.call();
    }
    return this.cycle.active;
  }
  resize(width: number, height: number) {
    this.lightning.target.setSize(width, height);
  }
  step(dt: number) {
    if (this.cycle.step(dt)) this.discharge();
    this.lightning.step(dt);
  }
  private discharge() {
    // Strikes fall ahead of the camera, where the pilot can see them. In landscape most fall on the
    // right, clear of the introduction.
    const { camera } = this.inlet;
    const ahead = camera.getWorldDirection(new T.Vector3());
    const half = Math.atan(
      Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * camera.aspect,
    );
    const crawler = this.strikes++ % 3 === 2;
    const origin = new T.Vector3();
    for (let attempt = 0; attempt < 8; attempt++) {
      const across =
        camera.aspect > 1.2
          ? -0.3 + 1.05 * this.random()
          : 1.3 * (this.random() - 0.5);
      const bearing = Math.atan2(ahead.x, -ahead.z) + across * half;
      const range = (crawler ? 2600 : 1500) + this.random() * 1900;
      origin.set(
        camera.position.x + Math.sin(bearing) * range,
        DECK_BASE + (crawler ? -210 : 60),
        camera.position.z - Math.cos(bearing) * range,
      );
      if (this.inSight(origin.x, crawler ? origin.y : 350, origin.z)) break;
    }
    this.lightning.brightness = matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0.2
      : 1;
    this.lightning.strike(origin, crawler, (strike) => this.thunder(strike));
  }
  /** Whether no mountain stands between the camera and a point. */
  private inSight(x: number, y: number, z: number) {
    const from = this.inlet.camera.position;
    for (let i = 1; i < 32; i++) {
      const t = i / 32;
      const ground = terrainHeight(
        from.x + (x - from.x) * t,
        from.z + (z - from.z) * t,
      );
      if (ground > from.y + (y - from.y) * t) return false;
    }
    return true;
  }
  private thunder({ light, ground }: Strike) {
    const { camera } = this.inlet;
    const offset = light.clone().sub(camera.position);
    const right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const distance = offset.length();
    this.onThunder?.(distance, offset.dot(right) / distance, ground ? 1 : 0.55);
  }
  /** Sets the scene for the next frame. `survey` is how far the view has moved to the map. */
  show(
    time: number,
    {
      survey,
      wind,
      night,
    }: { survey: number; wind: T.Vector3; night: boolean },
  ) {
    const { cycle, lightning } = this;
    const { scene, camera, world, uniforms: u } = this.inlet;
    // The survey map reads the ground, so the weather clears out of its way.
    const seen = 1 - survey;
    u.uStorm.value = cycle.cover < 0.003 ? 0 : cycle.cover * seen;
    u.uRain.value = cycle.rain < 0.003 ? 0 : cycle.rain * seen;
    u.uWet.value = cycle.wet;
    u.uAfterglow.value = cycle.afterglow * seen;
    u.uFlash.value = lightning.flash * seen;
    u.uFlashAt.value.copy(lightning.light);
    scene.environmentIntensity = 0.8 * (1 - 0.45 * cycle.cover);
    world.setStorm(u.uStorm.value * u.uBelow.value);
    // From above the deck, or over the map, only the glow inside the cloud shows.
    if (u.uBelow.value < 0.5) lightning.mesh.visible = false;
    this.sky.update(time, camera.position, survey);
    this.cascades.update(time, cycle.discharge, survey);
    const { width, height } = lightning.target;
    this.rain.update(time, camera, wind, width, height, night);
  }
  /** Draws a reflection, which has the bolt in it but not the rain: rain is drawn around the camera. */
  reflect(draw: () => void) {
    const { lightning, rain } = this;
    const raining = rain.mesh.visible;
    rain.mesh.visible = false;
    lightning.reflected.visible = lightning.mesh.visible;
    draw();
    lightning.reflected.visible = false;
    rain.mesh.visible = raining;
  }
}
