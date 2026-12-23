import * as T from "three";
import {
  bakeInletEnvironment,
  setInletSkyPanorama,
  type createInletSky,
} from "./inlet-sky";

/** The light the inlet takes from the sky, baked for day and for night when each is first needed. The
 * panorama loads while the inlet is built. Until it arrives the procedural sky lights the inlet, and
 * then the light is baked again. */
export class SkyLight {
  private panorama?: T.Texture;
  private sky?: ReturnType<typeof createInletSky>;
  private night = false;
  private disposed = false;
  private readonly baked = new Map<boolean, T.WebGLRenderTarget>();
  /** `onChange` runs when the panorama replaces a sky that is already shining. */
  constructor(
    private readonly renderer: T.WebGLRenderer,
    private readonly scene: T.Scene,
    private readonly onChange: () => void,
  ) {
    new T.TextureLoader().load(
      new URL("./storm-sky.webp", import.meta.url).href,
      (panorama) => this.receive(panorama),
    );
  }
  /** Whether the panorama has arrived. */
  get ready() {
    return Boolean(this.panorama);
  }
  private receive(panorama: T.Texture) {
    if (this.disposed) {
      panorama.dispose();
      return;
    }
    this.panorama = panorama;
    if (!this.sky) return;
    setInletSkyPanorama(this.sky, panorama);
    this.release();
    this.shine();
    this.onChange();
  }
  /** Lights the scene from this sky. */
  shineFrom(sky: ReturnType<typeof createInletSky>) {
    this.sky = sky;
    if (this.panorama) setInletSkyPanorama(sky, this.panorama);
    this.shine();
    this.scene.environmentIntensity = 0.8;
  }
  setNight(night: boolean) {
    this.night = night;
    this.shine();
  }
  private shine() {
    let target = this.baked.get(this.night);
    if (!target) {
      target = bakeInletEnvironment(this.renderer, this.panorama, this.night);
      this.baked.set(this.night, target);
    }
    this.scene.environment = target.texture;
  }
  private release() {
    for (const target of this.baked.values()) target.dispose();
    this.baked.clear();
  }
  dispose() {
    this.disposed = true;
    this.release();
    this.panorama?.dispose();
  }
}
