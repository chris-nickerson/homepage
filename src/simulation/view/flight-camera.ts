import * as T from "three";
import type { Arrival } from "../flight/arrival";
import type { Flight } from "../flight/flight";
import type { FlightPresentation } from "../flight/flight-presentation";
import type { PlaceId } from "../inlet/places";
import { CameraFraming } from "./camera-framing";
import { LookAround } from "./look-around";

/** What the camera needs to know about the flight to frame it. */
interface Shot {
  flight: Flight;
  presentation: FlightPresentation;
  arrival?: Arrival;
  /** Where each place stands, for the arrivals. */
  landmarks: Record<PlaceId, { position: T.Vector3 }>;
  rainRun: { active: boolean; complete: boolean };
  map: boolean;
  paused: boolean;
  canPass: boolean;
  elapsed: number;
  /** Seconds since the last petal was in the air. */
  sincePetals: number;
  width: number;
  height: number;
}

/** Chooses the view of the flight: a pass, an arrival, or the chase, which gives way to the map, to
 * falling flowers and to a visitor looking around. */
export class FlightCamera {
  readonly look = new LookAround();
  private mapMix = 0;
  private flowerMix = 0;
  private surfaceMix = 0;
  /** How far the view answers a climb, a bank and speed, from 0 to 1. */
  private following = 0;
  private readonly framing: CameraFraming;
  constructor(camera: T.PerspectiveCamera) {
    this.framing = new CameraFraming(camera);
  }
  /** How far the view has moved to the map, from 0 to 1. */
  get survey() {
    return this.mapMix;
  }
  /** How far the view has turned to the falling flowers, from 0 to 1. */
  get flowerView() {
    return this.flowerMix;
  }
  get trackingFlowers() {
    return this.flowerMix > 0.1;
  }
  get passing() {
    return this.framing.passing;
  }
  /** Holds the camera still while the aircraft flies past it. */
  beginPass(
    { position, bank }: FlightPresentation,
    flight: Flight,
    time: number,
  ) {
    this.look.clear();
    this.mapMix = 0;
    this.framing.beginPass(position, flight.velocity, time, bank);
  }
  stopPass() {
    this.framing.stopPass();
  }
  /** Finishes the move to the map, or back from it. */
  settleMap(map: boolean) {
    this.mapMix = Number(map);
  }
  leaveFlowers() {
    this.flowerMix = 0;
  }
  /** Turns back to the view ahead. */
  reset() {
    this.framing.stopPass();
    this.look.reset();
  }
  /** Forgets the last place, so that nothing eases from it. */
  cut() {
    this.flowerMix = 0;
    this.mapMix = 0;
    this.look.clear();
    this.framing.stopPass();
  }
  /** Moves the camera on by `seconds`, and returns whether it jumped. Without them it jumps to where it
   * is going, and the turns to the map and the flowers stay as far as they are. A frame that took no time
   * is not a jump. */
  update(seconds: number | undefined, shot: Shot) {
    const jumped = this.frame(seconds, shot, false);
    // The first frame notes where the view was going, so that the second moves it only as far as the hand has.
    if (this.look.followHand()) this.frame(0, shot, true);
    return jumped;
  }
  private frame(seconds: number | undefined, shot: Shot, byHand: boolean) {
    const dt = seconds ?? 0;
    let instant = seconds === undefined;
    const { flight, presentation, arrival, rainRun, width, height } = shot;
    const { look, framing } = this;
    const p = presentation.position;
    look.update(dt, shot.paused, instant);
    this.surfaceMix +=
      (Number(flight.onWater) - this.surfaceMix) *
      (instant ? 1 : 1 - Math.exp(-dt * 0.85));
    const passing = framing.passing;
    if (passing && (look.dragging || !shot.canPass)) framing.stopPass();
    // Turning a paused view would change this at once, so it waits for the flight to go on.
    if (seconds !== 0 || !shot.paused)
      this.following =
        flight.assisted ||
        flight.approach ||
        rainRun.active ||
        shot.map ||
        look.turned ||
        flight.onWater
          ? 0
          : 1 - this.flowerMix;
    const lens = (dt: number, instant: boolean) =>
      framing.lens(
        width,
        dt,
        flight.airspeed,
        presentation.bank,
        this.following,
        instant,
      );
    lens(dt, instant);
    if (passing) {
      if (framing.pass(p, shot.elapsed, height)) return instant;
      instant = true;
      lens(0, true);
    }
    if (arrival) {
      framing.arrival(p, {
        arrival,
        landmark: shot.landmarks[arrival.place].position,
        width,
        height,
        orbit: look.yaw,
        tilt: look.tilt,
        ease: instant ? 1 : 1 - Math.exp(-dt * 0.8),
        byHand,
      });
      return instant;
    }
    this.mapMix += (Number(shot.map) - this.mapMix) * Math.min(1, dt * 1.8);
    const tracking =
      shot.sincePetals < 1.45 &&
      !flight.onWater &&
      (!rainRun.active || rainRun.complete);
    this.flowerMix = T.MathUtils.damp(
      this.flowerMix,
      Number(tracking),
      tracking ? 2.3 : 1.6,
      dt,
    );
    if (this.flowerMix < 0.001) this.flowerMix = 0;
    const { velocity } = flight;
    const bearing = flight.approach
      ? Math.atan2(velocity.x, -velocity.z)
      : presentation.heading;
    framing.follow(p, {
      heading: bearing + look.yaw,
      assisted: flight.assisted,
      inletTime: flight.inletTime,
      tilt: look.tilt,
      surfaceMix: this.surfaceMix,
      mapMix: this.mapMix,
      rainRunActive: rainRun.active,
      jet: flight.jet,
      climb: velocity.y * this.following,
      flowerView: this.flowerMix,
      width,
      height,
      ease: instant ? 1 : 1 - Math.exp(-dt * (look.dragging ? 14 : 5)),
      byHand,
    });
    return instant;
  }
}
