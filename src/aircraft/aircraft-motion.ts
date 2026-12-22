import { MathUtils } from "three";
import { propellerRpm, type AircraftId } from "../flight/fleet";

const { clamp, damp, smoothstep } = MathUtils;

/** Attitude in radians, signed stick inputs in [−1, 1], speed in m/s and normal load in g. */
export interface AircraftState {
  bank: number;
  pitch: number;
  steer: number;
  stickPitch?: number;
  speed?: number;
  loadFactor?: number;
  throttle: number;
  onWater: boolean;
  night?: boolean;
  time?: number;
}

export class AirframeMotion {
  aileron = 0;
  elevator = 0;
  rudder = 0;
  flap = 0;
  flex = 0;
  private flexRate = 0;

  update(dt: number, state: AircraftState) {
    const { bank, pitch, steer, onWater, speed = 53, throttle } = state;
    const stick = state.stickPitch ?? pitch / 0.28;
    const authority = 1 - 0.52 * smoothstep(speed, 55, 110);
    const roll = onWater ? 0 : steer;
    const yaw = onWater
      ? steer * 0.45
      : (steer * 0.14 - bank * 0.09) * authority;
    const pull = clamp(stick, -1, 1);
    const approach = 1 - smoothstep(speed, 34, 51);
    const flap = onWater
      ? 0.27 * smoothstep(throttle, 0.18, 0.62)
      : approach * (0.46 - 0.22 * smoothstep(throttle, 0.44, 0.78));
    this.aileron = damp(this.aileron, roll * 0.44 * authority, 14, dt);
    this.elevator = damp(this.elevator, -pull * 0.45 * authority, 13, dt);
    this.rudder = damp(this.rudder, yaw, 10, dt);
    this.flap = damp(this.flap, flap, 2.4, dt);
    const load = onWater
      ? -0.55
      : clamp((state.loadFactor ?? 1) - 1, -1.5, 2.4);
    const displacement = this.flex - load;
    const decay = Math.exp(-15 * dt);
    const velocity = this.flexRate + 15 * displacement;
    this.flex = load + (displacement + velocity * dt) * decay;
    this.flexRate = (this.flexRate - 15 * velocity * dt) * decay;
  }
}

export class PropellerMotion {
  angle = 0;
  speed = 0;
  private initialized = false;

  constructor(
    private readonly id: Exclude<AircraftId, "kestrel">,
    private readonly side = 0,
  ) {}

  update(dt: number, state: AircraftState) {
    const rpm = propellerRpm(this.id, state.throttle, state.onWater);
    const target = (rpm * (1 + this.side * 0.002) * Math.PI) / 30;
    if (!this.initialized) {
      this.speed = target;
      this.initialized = true;
    }
    const rate = rpm === 0 ? 2.65 : 5.5;
    const previous = this.speed;
    this.speed = damp(previous, target, rate, dt);
    this.angle =
      (this.angle + target * dt + (previous - this.speed) / rate) %
      (2 * Math.PI);
    if (!rpm && this.speed < 0.04) this.speed = 0;
  }
}
