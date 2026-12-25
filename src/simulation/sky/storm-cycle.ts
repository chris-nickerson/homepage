import { MathUtils } from "three";
import { clamp, seededRandom, smoothstep } from "../math";

export type StormPhase =
  | "clear"
  | "gathering"
  | "downpour"
  | "breaking"
  | "afterglow";

const DOWNPOUR_SECONDS = 48;
/** Charge a cloud holds before the air breaks down, in the same units it separates per second. */
const BREAKDOWN = 5.2;
/** Seconds of flight between flashes, so that no two are seen within 2.4 s. That is well under the three a
 * second that can trigger photosensitive seizures. The rest is margin: one frame may carry 0.1 s of
 * flight, and coming back to the tab adds a tick. */
export const FLASH_INTERVAL = 2.6;

const approach = (value: number, target: number, seconds: number, dt: number) =>
  MathUtils.damp(value, target, 1 / seconds, dt);

/** The weather's memory. Each quantity relaxes toward what drives it, so a storm can be called or
 * dismissed at any moment without a jump, and the land goes on running after the rain has stopped. */
export class StormCycle {
  phase: StormPhase = "clear";
  /** How much of the sky the deck covers. */
  cover = 0;
  /** Rainfall, as a fraction of the downpour. */
  rain = 0;
  /** Water held on rock and leaves. */
  wet = 0;
  /** Streamflow. A linear reservoir: it rises after the rain and recedes slowly. */
  discharge = 0;
  charge = 0;
  private clock = 0;
  /** Seconds the weather holds before a storm that is already ending starts to break. */
  private hold = 0;
  private sinceStrike = Infinity;
  private threshold = BREAKDOWN;
  private readonly random;
  constructor(seed: number) {
    this.random = seededRandom(seed);
  }
  get active() {
    return this.phase === "gathering" || this.phase === "downpour";
  }
  /** Sun on wet air and wet rock, once the deck has opened. */
  get afterglow() {
    return (
      smoothstep(0.02, 0.5, this.wet) * (1 - smoothstep(0, 0.5, this.cover))
    );
  }
  get wind() {
    return this.cover * (0.45 + 0.55 * this.rain);
  }
  call() {
    this.phase = "gathering";
    this.clock = this.hold = 0;
  }
  /** Starts at the end of a long storm: the land running with water, the deck still closed, one more
   * strike to come, then the break. A `still` view shows the moment after instead. */
  arriveAtTheEnd(still = false) {
    this.wet = 1;
    this.discharge = 0.94;
    this.clock = 0;
    if (still) {
      this.phase = "afterglow";
      return;
    }
    this.phase = "breaking";
    this.cover = this.rain = 1;
    this.hold = 2.6;
    this.charge = this.threshold - 1.7;
  }
  dismiss() {
    if (this.active) this.phase = "breaking";
  }
  /** Advances the weather and returns whether the cloud discharged during this step. */
  step(dt: number) {
    if (this.phase === "clear") return false;
    this.clock += dt;
    this.sinceStrike += dt;
    const fed = this.active || this.clock < this.hold;
    this.cover = approach(this.cover, Number(fed), 4.2, dt);
    const raining = fed && this.cover > 0.72;
    this.rain = approach(this.rain, Number(raining), raining ? 4 : 3.2, dt);
    this.wet +=
      ((this.rain * (1 - this.wet)) / 7 - ((1 - this.rain) * this.wet) / 55) *
      dt;
    this.discharge = approach(
      this.discharge,
      this.rain,
      this.rain > this.discharge ? 11 : 26,
      dt,
    );
    if (this.phase === "gathering" && this.rain > 0.5) {
      this.phase = "downpour";
      this.clock = 0;
    } else if (this.phase === "downpour" && this.clock > DOWNPOUR_SECONDS)
      this.phase = "breaking";
    else if (this.phase === "breaking" && this.cover < 0.12)
      this.phase = "afterglow";
    else if (
      this.phase === "afterglow" &&
      Math.max(this.wet, this.discharge) < 0.01
    ) {
      this.phase = "clear";
      this.cover = this.rain = this.wet = this.discharge = this.charge = 0;
    }
    // Falling ice separates charge in proportion to the rain it makes; the air leaks a little away.
    this.charge = Math.max(
      0,
      this.charge +
        (this.cover * (0.18 + 0.82 * this.rain) - this.charge * 0.02) * dt,
    );
    if (this.charge < this.threshold || this.sinceStrike < FLASH_INTERVAL)
      return false;
    if (this.cover < 0.6) return false;
    this.charge *= 0.12 + this.random() * 0.4;
    this.threshold = BREAKDOWN * (0.6 + this.random() * 0.7);
    this.sinceStrike = 0;
    return true;
  }
}

/** Light from one discharge, `age` seconds after the return stroke: a fast rise, then the glow of
 * the continuing current. It rises once, so a strike is a single flash. */
export function flashLight(age: number) {
  if (age < 0) return 0;
  return (
    clamp(age / 0.03, 0, 1) *
    (0.72 * Math.exp(-age / 0.09) + 0.28 * Math.exp(-age / 0.42))
  );
}
