import { Vector3, Quaternion, Euler, MathUtils } from "three";
import type { ValleyWind } from "../inlet/valley-wind";
import { FLOAT_HEIGHT, FLOAT_OFFSET, buoyancy } from "./float-contact";
import { places, type PlaceId } from "../inlet/places";
import { riverCenter, terrainHeight } from "../inlet/terrain";
import { clamp, smoothstep, GRAVITY } from "../math";
import { isJet, type AircraftId } from "../../fleet";
import {
  Controls,
  densityRatio,
  dragPerMass,
  performanceByType,
  pressurePerMass,
  thrustPerMass,
} from "./aerodynamics";
export interface FlightInput {
  roll: number;
  pitch: number;
  throttle: number;
}
const SIDE = new Vector3(1, 0, 0);
/** Above this throttle the floats plane. `setThrottle` at or below it abandons a takeoff run. */
const PLANING_THROTTLE = 0.7;
const LANDING_DEPTH = 0.7;
const TAXI_DEPTH = 0.4;
const FLIGHT_CEILING = 2700;
const CRUISE_SPEED = 53;
const CRUISE_THROTTLE = 0.65;

function inletCourse(seconds: number) {
  const turn = 0.18 * Math.cos(0.7 * seconds);
  return 0.025 - turn * (1 - smoothstep(4.5, 9, seconds));
}

function steeringDemand(course: number, heading: number) {
  const error = course - heading;
  return clamp(1.4 * Math.atan2(Math.sin(error), Math.cos(error)), -0.72, 0.72);
}

/** Points around the loop the autopilot flies. */
const ROUTE_POINTS = 240;

export class Flight {
  position = new Vector3();
  /** World velocity in m/s, including wind drift. */
  velocity = new Vector3();
  quaternion = new Quaternion();
  heading = 0;
  bank = 0;
  pitch = 0;
  speed = 0;
  airspeed = 0;
  power = 0;
  readonly controls = new Controls();
  private id: AircraftId = "survey";
  throttle = 0;
  elapsed = 0;
  onWater = false;
  waterTime = 0;
  landingCount = 0;
  touchdownSink = 0;
  takingOff = false;
  shoreBlocked = false;
  private takeoffTrim = 0;
  private liftoffRemaining = 0;
  /** The place this practice approach is for. Touching down, going around, or letting the aircraft fly
   * itself ends it. */
  approach?: PlaceId;
  private routeIndex = -1;
  private route = Array.from({ length: ROUTE_POINTS }, (_, i) => {
    const t = (i / ROUTE_POINTS) * Math.PI * 2,
      z = Math.cos(t) * 4000;
    return new Vector3(riverCenter(z) - 850 - Math.sin(t) * 450, 0, z);
  });
  assisted = true;

  wind = new Vector3();
  private air = new Vector3();
  private incidence = new Quaternion();
  private lift = new Vector3();
  private force = new Vector3();
  private euler = new Euler(0, 0, 0, "YXZ");
  valley?: ValleyWind;
  surfaceHeight?: (x: number, z: number) => number;
  exposure = 0.2;
  /** Storm wind, from none to a full gale. */
  storm = 0;
  private inletStart?: number;
  private inletAltitude = 108;
  get inletTime() {
    return this.inletStart === undefined
      ? Infinity
      : this.elapsed - this.inletStart;
  }
  get loadFactor() {
    return this.controls.load;
  }
  get stall() {
    return this.controls.stall;
  }
  get aircraftId() {
    return this.id;
  }
  set aircraftId(value: AircraftId) {
    if (value === this.id) return;
    this.id = value;
    this.trimLift();
  }
  get jet() {
    return isJet(this.id);
  }
  private get type() {
    return performanceByType[this.id];
  }
  private trimLift() {
    const pressure = pressurePerMass(
      this.type,
      densityRatio(this.position.y),
      Math.max(1, this.airspeed),
    );
    this.controls.lift = Math.min(
      this.type.maxLift,
      (GRAVITY * this.loadFactor) / pressure,
    );
  }
  constructor() {
    this.reset();
  }

  enterInlet(start: number[], entry: "level" | "turn" = "level") {
    this.reset();
    this.position.set(start[0], start[1], start[2]);
    this.sampleWind();
    this.air.copy(this.velocity);
    this.velocity.add(this.wind);
    this.speed = this.velocity.length();
    if (entry === "turn") {
      this.bank = -steeringDemand(inletCourse(0), this.heading);
      this.controls.load = 1 / Math.cos(this.bank);
    }
    this.trimLift();
    this.alignWithAir(0);
    this.inletAltitude = start[1];
    this.inletStart = this.elapsed;
  }
  enterManualApproach(id: PlaceId) {
    const { x: shoreX, berth } = places[id];
    this.reset();
    this.assisted = false;
    this.approach = id;
    this.throttle = 0.42;
    const offshoreOffsetX = Math.sign(berth.x - shoreX) * 130;
    this.position.set(
      berth.x + offshoreOffsetX,
      FLOAT_HEIGHT + 78,
      berth.z + 710,
    );
    this.velocity.set(0, -3, -40);
    this.power = this.throttle;
    this.meetAir();
  }
  /** Hands over an aircraft cruising up the inlet from a point. */
  enterRun(x: number, y: number, z: number) {
    this.reset();
    this.assisted = false;
    this.position.set(x, y, z);
    this.meetAir();
  }
  /** Trims for the wind where the aircraft is and points it into the air it meets. Without this the
   * first tick would turn it all at once. */
  private meetAir() {
    this.sampleWind();
    this.speed = this.velocity.length();
    this.airspeed = this.air.copy(this.velocity).sub(this.wind).length();
    this.trimLift();
    this.alignWithAir(0);
  }
  /** How rough the storm makes the air here. It fades near the surface, so a landing in the rain stays
   * fair. */
  private get roughAir() {
    return this.storm * smoothstep(10, 70, this.position.y);
  }
  sampleWind() {
    if (!this.valley) return;
    const { x, y, z } = this.position;
    this.exposure = this.valley.exposure(x, z);
    const phase = x * 0.017 + z * 0.011 + (this.valley.seed % 79);
    const gust =
      Math.sin(phase + this.elapsed * 0.63) * 0.32 +
      Math.sin(phase * 2.6 - this.elapsed * 1.13) * 0.14;
    const speed =
      (this.valley.speed + gust) *
      (0.25 + this.exposure * 0.75) *
      (1 + this.storm * 1.5);
    const rough = this.roughAir;
    const t = this.elapsed;
    const across =
      rough * (1.5 * Math.sin(phase * 1.7 + t * 1.9) + Math.sin(t * 3.7));
    const updraft =
      rough *
      (1.7 * Math.sin(phase * 1.3 + t * 1.31) +
        1.1 * Math.sin(phase * 3.1 - t * 2.9));
    this.wind.set(
      this.valley.east * speed - this.valley.south * across,
      this.valley.lift(x, y, z) + updraft,
      this.valley.south * speed + this.valley.east * across,
    );
  }
  step(dt: number, input: FlightInput) {
    this.elapsed += dt;
    this.sampleWind();
    if (input.throttle)
      this.setThrottle(this.throttle + input.throttle * dt * 0.23);
    if (this.onWater) {
      this.spool(dt, this.throttle);
      this.stepWater(dt, input);
    } else {
      const altitude = this.position.y;
      let roll = input.roll,
        pitch = input.pitch;
      if (this.takeoffTrim > 0) {
        this.takeoffTrim -= dt;
        if (input.pitch < -0.2) this.takeoffTrim = 0;
        else pitch = Math.max(pitch, 0.45);
      }
      if (this.assisted) {
        this.throttle = CRUISE_THROTTLE;
        ({ roll, pitch } = this.guidance());
      }
      roll +=
        this.roughAir *
        (0.09 * Math.sin(this.elapsed * 2.3) +
          0.06 * Math.sin(this.elapsed * 5.1 + 1));
      this.stepAir(dt, roll, pitch);
      this.resolveContact(altitude);
    }
    const outside =
      Math.abs(this.position.x) > 6800 || Math.abs(this.position.z) > 6800;
    if (outside) {
      this.reset();
      this.meetAir();
      return "boundary-reset";
    }
    this.speed = this.velocity.length();
  }

  private guidance() {
    if (this.routeIndex < 0) {
      let best = Infinity;
      this.route.forEach((p, i) => {
        const d = (p.x - this.position.x) ** 2 + (p.z - this.position.z) ** 2;
        if (d < best) {
          best = d;
          this.routeIndex = i;
        }
      });
    }
    let best = Infinity,
      nextIndex = this.routeIndex;
    for (let j = -3; j <= 5; j++) {
      const i = (this.routeIndex + j + ROUTE_POINTS) % ROUTE_POINTS,
        p = this.route[i],
        d = (p.x - this.position.x) ** 2 + (p.z - this.position.z) ** 2;
      if (d < best) {
        best = d;
        nextIndex = i;
      }
    }
    this.routeIndex = nextIndex;
    const target = this.route[(this.routeIndex + 8) % ROUTE_POINTS];
    const time = this.inletTime;
    const opening = time < 31;
    const desired = opening
      ? inletCourse(time)
      : Math.atan2(target.x - this.position.x, this.position.z - target.z);
    const roll = steeringDemand(desired, this.heading) / this.type.bankLimit;
    const ahead = terrainHeight(
      this.position.x + Math.sin(this.heading) * 350,
      this.position.z - Math.cos(this.heading) * 350,
    );
    const altitude =
      (opening
        ? Math.max(this.inletAltitude, ahead + 45)
        : Math.max(920, ahead + 300)) +
      Math.sin(this.elapsed * 0.035) * 32;
    const pitch = clamp(
      (altitude - this.position.y) * 0.003 - this.velocity.y * 0.035,
      -0.35,
      0.4,
    );
    return { roll, pitch };
  }

  private groundHeight(x: number, z: number) {
    const ground = terrainHeight(x, z);
    if (ground < -LANDING_DEPTH || !this.surfaceHeight) return ground;
    return Math.max(ground, this.surfaceHeight(x, z));
  }

  private stepAir(dt: number, roll: number, pitch: number) {
    const type = this.type;
    const here = this.groundHeight(this.position.x, this.position.z);
    const height = this.position.y - Math.max(0, here);
    const air = this.air.copy(this.velocity).sub(this.wind);
    const speed = Math.max(1, air.length());
    const level = Math.hypot(air.x, air.z);
    const path = Math.atan2(air.y, level);
    const density = densityRatio(this.position.y);
    const pressure = pressurePerMass(type, density, speed);
    const availableThrust = thrustPerMass(type, density, speed);
    const landing = !this.assisted && here < -LANDING_DEPTH;
    const overWater = landing ? smoothstep(0, 24, height - FLOAT_HEIGHT) : 1;
    const availableBank = Math.acos(
      Math.min(1, GRAVITY / (0.79 * pressure * type.maxLift)),
    );
    const limit = Math.min(1, Math.max(0.16, availableBank) / type.bankLimit);
    const bankDemand = clamp(roll, -limit, limit) * (0.2 + overWater * 0.8);
    this.bank = this.controls.rollStep(dt, type, bankDemand, this.bank, speed);
    const trim = GRAVITY / (pressure * Math.cos(this.bank));
    // Advancing the throttle is how a pilot goes around.
    if (this.throttle > 0.6) this.approach = undefined;
    const targetPath = this.targetPath(pitch, {
      ground: here,
      speed,
      path,
      pressure,
      trim,
    });
    const cruiseThrust =
      dragPerMass(type, pressure, trim, height - FLOAT_HEIGHT, 0) +
      GRAVITY * Math.sin(targetPath) +
      (CRUISE_SPEED - speed) * 0.42;
    this.spool(
      dt,
      this.assisted
        ? clamp(cruiseThrust / availableThrust, 0, 1)
        : this.throttle,
    );
    this.controls.forces(dt, type, {
      pressure,
      speed,
      path,
      bank: this.bank,
      targetPath,
      clearance: height - FLOAT_HEIGHT,
      thrust: this.power * availableThrust,
    });

    if (this.approach) {
      this.controls.drag += pressure * 0.21 * smoothstep(38, 49, speed);
    }
    this.integrate(dt, speed, path);
  }

  /** The climb angle to fly for a stick position, in radians. `trim` is the lift that holds the
   * present path. */
  private targetPath(
    pitch: number,
    {
      ground: here,
      speed,
      path,
      pressure,
      trim,
    }: Record<"ground" | "speed" | "path" | "pressure" | "trim", number>,
  ) {
    const type = this.type;
    const guidedPath = pitch * 0.32;
    const idleGlide = Math.max(0, 0.62 - this.throttle) * 0.235;
    let targetPath = this.assisted
      ? guidedPath
      : pitch * type.pathLimit - idleGlide;
    if (this.approach) {
      const descent = (0.63 - this.throttle) * 0.62;
      targetPath = Math.max(
        -0.195,
        pitch * (pitch > 0 ? 0.055 : 0.125) - descent,
      );
      if (here < -LANDING_DEPTH) {
        const flare = 1 - smoothstep(0, 25, this.position.y - FLOAT_HEIGHT);
        const sink =
          1.85 + 2.1 * Math.max(0, -pitch) - 0.78 * Math.max(0, pitch);
        targetPath += (-sink / speed - targetPath) * flare;
      }
      targetPath -= this.wind.y / speed;
    }
    const reserve = smoothstep(0.62, 1.06, (pressure * type.maxLift) / GRAVITY);
    targetPath = Math.min(
      targetPath,
      -0.28 + reserve * (type.pathLimit + 0.28),
      clamp((FLIGHT_CEILING - 10 - this.position.y) / (speed * 2), -0.15, 1),
    );
    const aheadX = this.position.x + this.velocity.x * 2.5;
    const aheadZ = this.position.z + this.velocity.z * 2.5;
    const ahead = this.groundHeight(aheadX, aheadZ);
    if (ahead > 0 && (here > 0 || ahead > 8)) {
      const desired = Math.max(here + 32, ahead + 40);
      targetPath = Math.max(
        targetPath,
        clamp((desired - this.position.y) / (speed * 2.4), -1, 0.45),
      );
    }
    if (this.assisted || pitch <= 0.1 || this.takeoffTrim > 0) {
      const liftMargin =
        (type.maxLift * 0.88 - trim) * pressure * Math.cos(this.bank);
      targetPath = Math.min(
        targetPath,
        path + Math.max(0, liftMargin) / (speed * type.pitchResponse),
      );
    }

    return targetPath;
  }

  private integrate(dt: number, speed: number, path: number) {
    const { air } = this;
    const track = Math.atan2(air.x, -air.z);
    const c = Math.cos(track),
      s = Math.sin(track);
    const up = Math.cos(this.bank),
      side = Math.sin(this.bank);
    const sinPath = Math.sin(path);
    this.lift.set(
      -s * sinPath * up - c * side,
      Math.cos(path) * up,
      c * sinPath * up - s * side,
    );
    this.force.copy(this.lift).multiplyScalar(this.loadFactor * GRAVITY);
    this.force.addScaledVector(
      air,
      (this.controls.thrust - this.controls.drag) / speed,
    );
    this.force.y -= GRAVITY;
    this.velocity.addScaledVector(this.force, dt);
    this.position.addScaledVector(this.velocity, dt);
    air.copy(this.velocity).sub(this.wind);
    this.airspeed = air.length();
    this.alignWithAir(dt);
  }

  private alignWithAir(dt: number) {
    const { air, type } = this;
    const response =
      this.liftoffRemaining > 0
        ? 1 - Math.exp((-3 * dt) / this.liftoffRemaining)
        : 1;
    this.liftoffRemaining = Math.max(0, this.liftoffRemaining - dt);
    const newTrack = Math.atan2(air.x, -air.z);
    const turn = newTrack - this.heading;
    this.heading += response * Math.atan2(Math.sin(turn), Math.cos(turn));
    const newPath = Math.atan2(air.y, Math.hypot(air.x, air.z));
    const rigging = GRAVITY / pressurePerMass(type, 1, CRUISE_SPEED);
    const nose = (this.controls.lift - rigging) / type.liftSlope;
    const pitchOffset = nose * Math.cos(this.bank);
    this.pitch = MathUtils.lerp(this.pitch, newPath + pitchOffset, response);
    this.euler.set(this.pitch - pitchOffset, -this.heading, this.bank);
    this.quaternion
      .setFromEuler(this.euler)
      .multiply(this.incidence.setFromAxisAngle(SIDE, nose));
  }

  private resolveContact(previousAltitude: number) {
    const ceiling = Math.max(FLIGHT_CEILING, previousAltitude);
    if (this.position.y >= ceiling) {
      this.position.y = ceiling;
      this.velocity.y = Math.min(0, this.velocity.y);
    }
    const ground = this.groundHeight(this.position.x, this.position.z);
    if (!this.assisted && this.floatsReachWater(ground)) this.touchDown();
    else if (ground >= -LANDING_DEPTH || this.assisted) {
      const floor = Math.max(12, ground + 20);
      if (this.position.y < floor) {
        this.position.y = floor;
        this.velocity.y = Math.max(0, this.velocity.y);
      }
    }
  }
  spool(dt: number, setting: number) {
    this.power = MathUtils.damp(
      this.power,
      setting,
      (setting < this.power ? 1.35 : 1) / this.type.spool,
      dt,
    );
  }
  private floatsReachWater(ground: number) {
    const contactHeight =
      FLOAT_HEIGHT +
      Math.abs(Math.sin(this.bank)) * FLOAT_OFFSET +
      Math.abs(Math.sin(this.pitch)) * 5.5;
    return (
      ground < -LANDING_DEPTH &&
      this.position.y <= contactHeight &&
      this.velocity.y < 1
    );
  }
  private touchDown() {
    this.approach = undefined;
    this.onWater = true;
    this.waterTime = 0;
    this.landingCount++;
    this.touchdownSink = Math.max(0, -this.velocity.y);
    this.velocity.y = Math.max(-2, this.velocity.y);
    this.position.y = Math.max(FLOAT_HEIGHT - 0.8, this.position.y);
    this.throttle = 0;
    this.controls.reset();
    this.takingOff = false;
  }
  private liftOff() {
    this.onWater = false;
    this.liftoffRemaining = 0.8;
    this.takeoffTrim = this.takingOff ? 7 : 1.1;
    this.takingOff = false;
    this.velocity.y = Math.max(1.6, this.velocity.y);
    this.trimLift();
  }
  requestTakeoff() {
    if (!this.onWater) return;
    this.takingOff = true;
    this.throttle = 1;
  }
  setThrottle(throttle: number) {
    this.throttle = clamp(throttle, 0, 1);
    if (this.throttle <= PLANING_THROTTLE) this.takingOff = false;
  }
  private stepWater(dt: number, input: FlightInput) {
    this.waterTime += dt;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.controls.roll = input.roll;
    this.heading +=
      input.roll *
      (0.12 + Math.min(speed, 18) * 0.014) *
      this.type.waterRudder *
      dt;
    const dx = Math.sin(this.heading),
      dz = -Math.cos(this.heading);
    const lateral =
      this.velocity.x * Math.cos(this.heading) +
      this.velocity.z * Math.sin(this.heading);
    const planing = this.throttle > PLANING_THROTTLE;
    const step = smoothstep(10, 26, speed);
    const drag = planing
      ? 0.08 + speed * (0.0054 - step * 0.0037)
      : 0.1 + speed * 0.007;
    const thrust = this.power * this.type.waterThrust;
    this.velocity.x +=
      (dx * thrust -
        this.velocity.x * drag -
        lateral * Math.cos(this.heading) * 1.5) *
      dt;
    this.velocity.z +=
      (dz * thrust -
        this.velocity.z * drag -
        lateral * Math.sin(this.heading) * 1.5) *
      dt;
    buoyancy(this.position, this.velocity, this.elapsed, dt, this.exposure);
    const nx = this.position.x + this.velocity.x * dt,
      nz = this.position.z + this.velocity.z * dt;
    this.shoreBlocked = [
      [0, 0],
      [dx * 10, dz * 10],
      [Math.cos(this.heading) * 5, Math.sin(this.heading) * 5],
      [-Math.cos(this.heading) * 5, -Math.sin(this.heading) * 5],
    ].some(([x, z]) => terrainHeight(nx + x, nz + z) > -TAXI_DEPTH);
    if (this.shoreBlocked) {
      this.velocity.x *= Math.exp(-dt * 14);
      this.velocity.z *= Math.exp(-dt * 14);
    } else {
      this.position.x = nx;
      this.position.z = nz;
    }
    this.position.y += this.velocity.y * dt;
    this.bank +=
      (Math.sin(this.elapsed * 1.28 + this.position.z * 0.04) *
        (0.002 + this.exposure * 0.023) -
        this.bank) *
      Math.min(1, dt * 3);
    const rotate = (this.takingOff || input.pitch > 0.25) && planing;
    const trim =
      rotate && speed > this.type.rotation * 0.74
        ? 0.1
        : Math.sin(this.elapsed * 0.9) * 0.006 +
          Math.min(speed / 50, 1) * 0.025 +
          (planing ? 0.064 * (1 - step) * smoothstep(3, 14, speed) : 0);
    this.pitch += (trim - this.pitch) * Math.min(1, dt * 2);
    this.airspeed = this.velocity.distanceTo(this.wind);
    this.controls.pitch = rotate ? 0.52 : 0;
    if (
      rotate &&
      this.pitch > 0.075 &&
      this.power > 0.65 &&
      this.airspeed > this.type.rotation &&
      !this.shoreBlocked
    )
      this.liftOff();
    this.euler.set(this.pitch, -this.heading, this.bank);
    this.quaternion.setFromEuler(this.euler);
  }
  /** Cruising level over the head of the inlet, on autopilot. */
  reset() {
    this.inletStart = undefined;
    this.approach = undefined;
    this.onWater = false;
    this.waterTime = 0;
    this.takingOff = false;
    this.shoreBlocked = false;
    this.takeoffTrim = 0;
    this.liftoffRemaining = 0;
    this.routeIndex = -1;
    this.position.set(-900, 1080, 3400);
    this.velocity.set(0, 0, -CRUISE_SPEED);
    this.speed = this.airspeed = CRUISE_SPEED;
    this.controls.reset();
    this.trimLift();
    this.power = this.throttle = CRUISE_THROTTLE;
    this.quaternion.identity();
    this.heading = this.bank = this.pitch = 0;
    this.assisted = true;
  }
}
