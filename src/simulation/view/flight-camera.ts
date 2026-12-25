import * as T from "three";
import type { Arrival } from "../flight/arrival";
import type { Flight } from "../flight/flight";
import type { FlightPresentation } from "../flight/flight-presentation";
import { HAZE_DENSITY } from "../inlet/light";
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
  private readonly framing: CameraFraming;
  constructor(
    camera: T.PerspectiveCamera,
    private readonly scene: T.Scene,
  ) {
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
  /** Whether a visitor's hand or a flypast is turning the view, and not only the flight. */
  get steered() {
    return this.framing.passing || this.look.moving;
  }
  /** Holds the camera still while the aircraft flies past it. */
  beginPass(
    { position, bank }: FlightPresentation,
    flight: Flight,
    time: number,
  ) {
    this.look.clear();
    this.setSurvey(0);
    this.framing.beginPass(position, flight.velocity, time, bank);
  }
  stopPass() {
    this.framing.stopPass();
  }
  /** Finishes the move to the map, or back from it. */
  settleMap(map: boolean) {
    this.setSurvey(Number(map));
  }
  /** The map looks through more air than the chase does, so the haze thins as the view climbs. */
  private setSurvey(mix: number) {
    this.mapMix = mix;
    (this.scene.fog as T.FogExp2).density = HAZE_DENSITY - mix * 0.00001;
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
    this.setSurvey(0);
    this.look.clear();
    this.framing.stopPass();
  }
  /** Moves the camera, and returns whether it jumped. */
  update(dt: number, instant: boolean, shot: Shot) {
    const { flight, presentation, arrival, rainRun, width, height } = shot;
    const { look, framing } = this;
    const p = presentation.position;
    look.update(dt, shot.paused, instant);
    this.surfaceMix +=
      (Number(flight.onWater) - this.surfaceMix) *
      (instant ? 1 : 1 - Math.exp(-dt * 0.85));
    const passing = framing.passing;
    if (passing && (look.dragging || !shot.canPass)) framing.stopPass();
    const following =
      flight.assisted ||
      flight.onApproach ||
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
        following,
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
      });
      return instant;
    }
    this.setSurvey(
      this.mapMix + (Number(shot.map) - this.mapMix) * Math.min(1, dt * 1.8),
    );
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
    const bearing = flight.onApproach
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
      climb: velocity.y * following,
      flowerView: this.flowerMix,
      width,
      height,
      ease: instant ? 1 : 1 - Math.exp(-dt * (look.dragging ? 14 : 5)),
    });
    return instant;
  }
}
