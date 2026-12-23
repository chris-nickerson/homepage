import { MathUtils } from "three";
import type { AircraftId } from "../../fleet";
import { GRAVITY, clamp, smoothstep } from "../math";

/** SI units. Wing loading is mass per square metre. Prop power is shaft watts per kilogram at the propeller, jet thrust is newtons per kilogram. */
interface AircraftPerformance {
  loading: number;
  maxLift: number;
  liftSlope: number;
  parasite: number;
  induced: number;
  engine: { prop: number } | { jet: number };
  spool: number;
  rollFrequency: number;
  bankLimit: number;
  pitchResponse: number;
  pathLimit: number;
  maxLoad: number;
  rotation: number;
  waterThrust: number;
  waterRudder: number;
}
/** The air around the aircraft and what is asked of it, in SI units and radians. */
interface AirState {
  /** Dynamic pressure over wing loading. */
  pressure: number;
  speed: number;
  path: number;
  bank: number;
  targetPath: number;
  /** Height of the floats above the surface. */
  clearance: number;
  thrust: number;
}
export const performanceByType: Record<AircraftId, AircraftPerformance> = {
  survey: {
    loading: 64,
    maxLift: 1.69,
    liftSlope: 4.6,
    parasite: 0.062,
    induced: 0.087,
    engine: { prop: 165 },
    spool: 0.43,
    rollFrequency: 4.7,
    bankLimit: 0.91,
    pitchResponse: 1.36,
    pathLimit: 0.3,
    maxLoad: 3.4,
    rotation: 32,
    waterThrust: 7.9,
    waterRudder: 1.1,
  },
  alder: {
    loading: 76,
    maxLift: 1.85,
    liftSlope: 5.3,
    parasite: 0.042,
    induced: 0.061,
    engine: { prop: 183 },
    spool: 0.54,
    rollFrequency: 3.75,
    bankLimit: 0.82,
    pitchResponse: 1.14,
    pathLimit: 0.26,
    maxLoad: 3.1,
    rotation: 33,
    waterThrust: 7.6,
    waterRudder: 0.95,
  },
  marlin: {
    loading: 103,
    maxLift: 1.79,
    liftSlope: 5,
    parasite: 0.04,
    induced: 0.065,
    engine: { prop: 238 },
    spool: 0.81,
    rollFrequency: 2.85,
    bankLimit: 0.79,
    pitchResponse: 0.95,
    pathLimit: 0.27,
    maxLoad: 3,
    rotation: 39,
    waterThrust: 8.7,
    waterRudder: 0.79,
  },
  kestrel: {
    loading: 117,
    maxLift: 1.6,
    liftSlope: 4.1,
    parasite: 0.034,
    induced: 0.077,
    engine: { jet: 7.8 },
    spool: 1.16,
    rollFrequency: 7.2,
    bankLimit: 1.24,
    pitchResponse: 2,
    pathLimit: 0.56,
    maxLoad: 5.8,
    rotation: 43,
    waterThrust: 10.4,
    waterRudder: 0.88,
  },
};

export function densityRatio(altitude: number) {
  return Math.exp(-Math.max(0, altitude) / 9800);
}

export function pressurePerMass(
  type: AircraftPerformance,
  density: number,
  speed: number,
) {
  return (0.5 * 1.225 * density * speed * speed) / type.loading;
}

export function thrustPerMass(
  type: AircraftPerformance,
  density: number,
  speed: number,
) {
  const engine = type.engine;
  return (
    density *
    ("prop" in engine ? engine.prop / Math.hypot(18, speed) : engine.jet)
  );
}

export function dragPerMass(
  type: AircraftPerformance,
  q: number,
  lift: number,
  clearance: number,
  stall: number,
) {
  const groundEffect = 0.54 + 0.46 * smoothstep(0, 17, clearance);
  return (
    q *
    (type.parasite + type.induced * lift * lift * groundEffect + 0.42 * stall)
  );
}

export class Controls {
  roll = 0;
  pitch = 0;
  rollRate = 0;
  lift = 0;
  stall = 0;
  load = 1;
  thrust = 0;
  drag = 0;
  private recovery = 0;

  reset() {
    this.roll = this.pitch = this.rollRate = this.stall = this.recovery = 0;
    this.load = 1;
    this.lift = this.drag = this.thrust = 0;
  }

  rollStep(
    dt: number,
    type: AircraftPerformance,
    demand: number,
    bank: number,
    airspeed: number,
  ) {
    const frequency = type.rollFrequency * clamp(airspeed / 40, 0.5, 1.15);
    const error = -demand * type.bankLimit - bank;
    const torque = frequency * (frequency * error - 1.76 * this.rollRate);
    this.roll = clamp(
      -torque / (frequency * frequency * type.bankLimit) - 0.33 * this.rollRate,
      -1,
      1,
    );
    this.rollRate += torque * dt;
    return bank + this.rollRate * dt;
  }

  forces(
    dt: number,
    type: AircraftPerformance,
    { pressure, speed, path, bank, targetPath, clearance, thrust }: AirState,
  ) {
    const support = GRAVITY * Math.cos(path);
    const correction = (targetPath - path) * speed * type.pitchResponse;
    const normal = (support + correction) / Math.max(0.3, Math.cos(bank));
    const demand = clamp(normal, -0.45 * GRAVITY, GRAVITY * type.maxLoad);
    const target = clamp(
      demand / pressure,
      -0.42 * type.maxLift,
      (1.14 - this.recovery * 0.42) * type.maxLift,
    );
    const trim = GRAVITY / pressure;
    this.pitch = clamp(
      (target - trim) * 1.35 + (target - this.lift) * 0.75,
      -1,
      1,
    );
    this.lift = MathUtils.damp(this.lift, target, type.pitchResponse * 4.1, dt);
    this.stall = smoothstep(0.95, 1.13, this.lift / type.maxLift);
    this.recovery = MathUtils.damp(
      this.recovery,
      this.stall,
      this.stall > this.recovery ? 3 : 0.65,
      dt,
    );
    const cl = Math.min(this.lift, type.maxLift) * (1 - 0.42 * this.stall);
    this.load = (pressure * cl) / GRAVITY;
    this.drag = dragPerMass(type, pressure, cl, clearance, this.stall);
    this.thrust = thrust;
  }
}
