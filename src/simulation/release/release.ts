import type * as T from "three";
import type { Flight } from "../flight/flight";
import { terrainHeight } from "../inlet/terrain";
import type { Watershed } from "../land/watershed";
import type { LiveWater } from "../water/live-water";
import {
  FLOWERS_PER_SECOND,
  FlowerRelease,
  predictFlowerImpact,
} from "./flowers";
import type { RainRun } from "./rain-run";
import {
  DROPS_PER_SECOND,
  WaterRelease,
  predictWaterImpact,
} from "./water-release";

/** A tap drops flowers for at least this many seconds. */
const BURST = 0.24;

type Inlet = {
  surfaceHeight(x: number, z: number): number;
  water: { level: number; liveWater: LiveWater };
};

/** What the aircraft lets go over the inlet: water, or flowers from the jet. It holds the pilot's
 * control and passes on where everything lands. */
export class Release {
  /** Whether anything is leaving the aircraft. */
  active = false;
  private readonly water: WaterRelease;
  /** Made when the jet is first chosen. */
  private flowers?: FlowerRelease;
  /** The simulation's clock at the last step. */
  private time = 0;
  private held = false;
  private toggled = false;
  private burstUntil = -Infinity;
  private lastPetals = -Infinity;
  constructor(
    private readonly scene: T.Scene,
    private readonly inlet: Inlet,
    private readonly flight: Flight,
    watershed: Watershed,
    private readonly run: RainRun,
  ) {
    this.water = new WaterRelease(scene, (x, z) => {
      watershed.deposit(x, z, 1.0);
      run.deposit(x, z, 1.0);
      if (terrainHeight(x, z) < 0 && Math.random() < 0.35)
        inlet.water.liveWater.press(x, z, 1.4, -70, 6);
    });
  }
  /** Whether the pilot is asking for a release. It waits out a pause or a guided arrival, and touching
   * the water cancels it. */
  get requested() {
    return this.toggled || this.held || this.time < this.burstUntil;
  }
  get bloomCount() {
    return this.flowers?.bloomCount ?? 0;
  }
  /** Seconds since the last petal was in the air. */
  get sincePetals() {
    return this.time - this.lastPetals;
  }
  /** Where something released now would land. */
  get predictImpact() {
    return this.flight.jet ? predictFlowerImpact : predictWaterImpact;
  }
  hold(held: boolean, paused: boolean) {
    if (held && !this.held && this.flight.jet && !paused)
      this.burstUntil = this.time + BURST;
    this.held = held;
  }
  toggle() {
    this.toggled = !this.toggled;
    return this.toggled;
  }
  stop() {
    this.burstUntil = -Infinity;
    this.active = this.toggled = this.held = false;
  }
  /** Readies the aircraft that has just been chosen. */
  load() {
    this.lastPetals = -Infinity;
    if (!this.flight.jet) return;
    this.flowers ??= new FlowerRelease(
      this.scene,
      (x, z) => {
        const { run } = this;
        if (!run.active || run.complete) return;
        run.deposit(x, z, DROPS_PER_SECOND / FLOWERS_PER_SECOND);
        if (run.complete) this.flowers!.bloomGrove(run.grove);
      },
      this.inlet.surfaceHeight,
      this.inlet.water.level,
    );
  }
  step(dt: number, elapsed: number, guided: boolean, night: boolean) {
    const { flight } = this;
    this.time = elapsed;
    if (flight.onWater) this.stop();
    this.active = !guided && !flight.onWater && this.requested;
    if (this.active) {
      if (flight.jet) this.flowers!.emit(dt, flight);
      else this.water.emit(dt, flight);
    }
    this.water.update(dt, flight.wind);
    if (flight.jet && this.flowers?.falling) this.lastPetals = this.time;
    this.flowers?.update(dt, flight.wind, Number(night));
  }
  /** Leaves no petals in the air when the aircraft moves to another place. */
  cut() {
    this.stop();
    this.flowers?.clearFalling();
    this.lastPetals = -Infinity;
  }
  clearWater() {
    this.water.clear();
  }
  /** Fits the flowers to the ground after its detail moves. */
  refreshGround() {
    this.flowers?.refreshGround();
  }
  /** Lights the flowers for the time of day without waiting for the next step. */
  setNight(night: boolean) {
    this.flowers?.update(0, this.flight.wind, Number(night));
  }
  /** Removes all the water and flowers, fallen or not. */
  clear() {
    this.stop();
    this.water.clear();
    this.lastPetals = -Infinity;
    this.flowers?.clear();
  }
}
