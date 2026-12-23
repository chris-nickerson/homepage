import * as T from "three";
import { FLOAT_HEIGHT, buoyancy } from "./float-contact";
import { clamp, smoothstep } from "../math";
import type { Flight } from "./flight";
import { places, type PlaceId } from "../inlet/places";

/** Guided six-degree glideslope, flare, and a spring/damper float-water contact model. */
export class Arrival {
  readonly place: PlaceId;
  readonly target: T.Vector3;
  stage: "approach" | "water" | "moored" = "approach";
  elapsed = 0;
  constructor(id: PlaceId, flight: Flight) {
    this.place = id;
    const { x, z } = places[id].berth;
    this.target = new T.Vector3(x, FLOAT_HEIGHT, z);
    flight.reset();
    flight.throttle = 0.35;
    flight.power = flight.throttle;
    flight.position.copy(this.target).add(new T.Vector3(0, 15, 190));
    flight.velocity.set(0, -3, -30);
    flight.airspeed = flight.speed = flight.velocity.length();
  }
  step(dt: number, f: Flight) {
    this.elapsed += dt;
    f.sampleWind();
    f.elapsed += dt;
    const remaining = f.position.z - this.target.z;
    if (this.stage === "approach") {
      const desiredSpeed = clamp(20 + remaining * 0.032, 23, 40),
        airspeed = Math.max(1, -f.velocity.z);
      const glideY = this.target.y + Math.max(0, remaining - 100) * 0.115;
      const desiredVY = clamp((glideY - f.position.y) * 0.75, -7.5, 2);
      f.velocity.z += clamp(-(desiredSpeed - airspeed) * 1.6, -3, 3) * dt;
      f.velocity.y += clamp((desiredVY - f.velocity.y) * 2.0, -2.0, 2.5) * dt;
      f.velocity.x +=
        clamp(
          (this.target.x - f.position.x) * 0.4 - f.velocity.x * 1.5,
          -4,
          4,
        ) * dt;
      const flare = 1 - smoothstep(0.6, 11, f.position.y - this.target.y);
      const glide = Math.atan2(f.velocity.y, airspeed);
      f.pitch = T.MathUtils.damp(
        f.pitch,
        glide + 0.08 + flare * 0.022,
        3.8,
        dt,
      );
      f.heading = T.MathUtils.damp(
        f.heading,
        Math.atan2(-f.wind.x, airspeed) * (1 - flare),
        3,
        dt,
      );
      f.controls.pitch = flare * 0.5;
      f.throttle = 0.35 * (1 - flare);
      f.position.addScaledVector(f.velocity, dt);
      if (f.position.y <= this.target.y + 0.6 && remaining < 150) {
        this.stage = "water";
        f.onWater = true;
        f.throttle = 0;
        f.touchdownSink = Math.max(0, -f.velocity.y);
        f.velocity.y = Math.max(-2, f.velocity.y);
      }
    } else {
      f.waterTime += dt;
      f.heading = T.MathUtils.damp(f.heading, 0, 2, dt);
      f.controls.pitch = T.MathUtils.damp(f.controls.pitch, 0, 2, dt);
      buoyancy(f.position, f.velocity, this.elapsed, dt, f.exposure);
      const goalZ = this.target.z;
      const desiredSpeed = -clamp((f.position.z - goalZ) * 0.13, -2, 5);
      f.velocity.z += (desiredSpeed - f.velocity.z) * Math.min(1, dt * 0.8);
      f.velocity.x *= Math.exp(-dt * 2);
      f.position.addScaledVector(f.velocity, dt);
      f.pitch +=
        (Math.sin(this.elapsed * 0.9) * 0.006 - f.pitch) *
        Math.min(1, dt * 1.2);
      if (Math.abs(f.position.z - goalZ) < 2 && Math.abs(f.velocity.z) < 0.5)
        this.stage = "moored";
    }
    f.spool(dt, f.throttle);
    f.airspeed = f.velocity.distanceTo(f.wind);
    f.speed = f.velocity.length();
    f.quaternion.setFromEuler(new T.Euler(f.pitch, -f.heading, 0, "YXZ"));
  }
}
