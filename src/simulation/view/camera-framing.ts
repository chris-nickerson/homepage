import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { terrainHeight } from "../inlet/terrain";
import { clamp, smoothstep } from "../math";
import type { Arrival } from "../flight/arrival";
import { places } from "../inlet/places";

const vertical = new Vector3(0, 1, 0);
const mapOffset = new Vector3(800, 3600, 2500);
const mapYaw = Math.atan2(mapOffset.x, mapOffset.z);
const mapPullback = new Vector3(mapOffset.x, 0, mapOffset.z).setLength(1200);
const mapRight = new Vector3(mapOffset.z, 0, -mapOffset.x).normalize();

/** Vertical fields of view, in degrees. A phone needs the wider one to hold both wingtips. */
const FIELD = 49,
  PHONE_FIELD = 62;

/** The lens of the flight. The near plane is well inside the chase distance and as far out as it can be,
 * which keeps depth precise at the distant shores. `CameraFraming` sets the field of view. */
export const createLens = (aspect = 1) =>
  new PerspectiveCamera(FIELD, aspect, 8, 35000);

export class CameraFraming {
  private readonly eye = new Vector3();
  private readonly aim = new Vector3();
  private readonly target = new Vector3();
  private readonly offset = new Vector3();
  private readonly chaseEye = new Vector3();
  private readonly chaseAim = new Vector3();
  // Where the last frame was going, before easing. The turn is the orbit of an arrival or the heading of a chase.
  private readonly goalEye = new Vector3();
  private readonly goalAim = new Vector3();
  private goalTurn = 0;
  private goalLift = 0;
  private bearing = 0;
  private mapBlend = 0;
  private mapTurn = 0;
  private terrainLift = 0;
  private arrivalLift = 0;

  private readonly passEye = new Vector3();
  private readonly passTrack = new Vector3();
  private passEnd = -Infinity;
  private bank = 0;
  private field = 0;

  constructor(private readonly camera: PerspectiveCamera) {}

  get passing() {
    return Number.isFinite(this.passEnd);
  }
  stopPass() {
    this.passEnd = -Infinity;
  }

  beginPass(position: Vector3, velocity: Vector3, time: number, bank: number) {
    const speed = velocity.length();
    const approach = clamp(speed * 2.1, 88, 195);
    const side = bank < 0 ? -1 : 1;
    const distance = this.standoff();
    const track = this.passTrack.copy(velocity).normalize();
    this.passEye.copy(position).addScaledVector(track, approach);
    this.passEye.x -= side * track.z * distance;
    this.passEye.z += side * track.x * distance;
    this.passEye.y = Math.max(
      this.passEye.y - 11,
      terrainHeight(this.passEye.x, this.passEye.z) + 38,
      16,
    );
    this.passEnd = time + (approach * 2.1) / Math.max(25, speed);
  }
  private standoff() {
    return clamp(57 / this.camera.aspect, 66, 155);
  }

  pass(position: Vector3, time: number, height: number) {
    if (!this.passing) return false;
    const distance = this.passEye.distanceTo(position);
    if (time >= this.passEnd || distance < this.standoff() * 0.78) {
      this.stopPass();
      return false;
    }
    this.eye.copy(this.passEye);
    this.aim
      .copy(position)
      .addScaledVector(
        this.passTrack,
        Math.min(12, distance * (this.camera.aspect < 0.8 ? 0.02 : 0.083)),
      );
    this.apply();
    if (this.camera.aspect < 0.8)
      this.camera.rotateX(height < 690 ? -0.15 : -0.057);
    return true;
  }

  lens(
    width: number,
    dt: number,
    speed: number,
    bank: number,
    active: number,
    instant: boolean,
  ) {
    const extra = this.passing ? -6 : active * smoothstep(45, 155, speed) * 7.5;
    const tilt = this.passing ? 0 : bank * active * 0.16;
    this.bank = instant ? tilt : MathUtils.damp(this.bank, tilt, 4, dt);
    this.field = instant ? extra : MathUtils.damp(this.field, extra, 3.5, dt);
    const fov = (width < 600 ? PHONE_FIELD : FIELD) + this.field;
    if (Math.abs(this.camera.fov - fov) > 0.001) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  arrival(
    position: Vector3,
    {
      arrival,
      landmark,
      width,
      height,
      orbit,
      tilt,
      ease,
      byHand,
    }: {
      arrival: Arrival;
      landmark: Vector3;
      width: number;
      height: number;
      orbit: number;
      tilt: number;
      ease: number;
      /** Set when the visitor drags a paused view. */
      byHand: boolean;
    },
  ) {
    const { eye, aim } = this;
    const portrait = this.camera.aspect <= 1.25;
    if (arrival.stage === "approach") {
      eye.set(portrait ? -12 : -63, portrait ? 35 : 27, portrait ? 190 : 105);
      aim.set(0, portrait ? 6 : 2, portrait ? -90 : -150);
    } else {
      const place = places[arrival.place];
      const waterSide = Math.sign(place.berth.x - place.x);
      eye.set(
        waterSide * (portrait ? 133 : 79),
        portrait ? 43 : 29,
        portrait ? 55 : 89,
      );
      aim
        .copy(landmark)
        .sub(position)
        .multiplyScalar(portrait ? 0.42 : 0.34);
      if (portrait) {
        aim.y -= 5 + clamp((880 - height) * 0.065, 0, width <= 560 ? 5 : 18);
      } else {
        aim.y += 9;
        // The story sits on the left, and the inset allows for how far the words of
        // .place-panel reach in style.css. Its nearest subject is the station on
        // one bank of the inlet and the aircraft's wing on the other.
        const inset = Math.min(390, width * 0.42);
        const span = waterSide > 0 ? 0.26 : 0.37;
        const pan = clamp(inset + height * span - width / 2, 0, height * 0.29);
        const focalLength =
          (height * this.camera.projectionMatrix.elements[5]) / 2;
        aim
          .sub(eye)
          .applyAxisAngle(vertical, Math.atan(pan / focalLength))
          .add(eye);
      }
    }
    eye.applyAxisAngle(vertical, orbit).add(position);
    eye.y = Math.max(eye.y + tilt * 90, terrainHeight(eye.x, eye.z) + 10);
    aim.applyAxisAngle(vertical, orbit).add(position);
    const at = this.camera.position;
    at.y -= this.arrivalLift;
    this.followGoal(byHand, at, this.target, orbit - this.goalTurn);
    this.goalTurn = orbit;
    at.lerp(eye, ease);
    // A paused view that a hand has turned can pass over higher ground on its way there. In flight it stays
    // about 10 m up by itself.
    this.arrivalLift = Math.max(0, terrainHeight(at.x, at.z) + 9 - at.y);
    at.y += this.arrivalLift;
    this.face(ease);
  }

  /** Chases the aircraft. The view is composed in the aircraft's own frame, in metres to its right,
   * above it and behind it, then turned to its heading and moved to where it is. */
  follow(
    position: Vector3,
    {
      heading,
      assisted,
      inletTime,
      tilt,
      surfaceMix,
      mapMix,
      rainRunActive,
      jet,
      climb,
      flowerView,
      width,
      height,
      ease,
      byHand,
    }: {
      heading: number;
      assisted: boolean;
      inletTime: number;
      tilt: number;
      surfaceMix: number;
      mapMix: number;
      rainRunActive: boolean;
      jet: boolean;
      climb: number;
      flowerView: number;
      width: number;
      height: number;
      ease: number;
      byHand: boolean;
    },
  ) {
    const { eye, aim, offset } = this;
    const portrait = this.camera.aspect < 0.8;
    const scenic = !portrait && height >= 700 && assisted && !rainRunActive;
    this.composeChase({
      portrait,
      scenic,
      assisted,
      run: rainRunActive,
      jet,
      tilt,
      surfaceMix,
      height,
    });
    if (assisted && !rainRunActive && inletTime < 15)
      this.openingGlide(inletTime, portrait, scenic, tilt, height);
    if (!assisted && !rainRunActive) {
      const lift = clamp(climb * 0.65, -21, 22);
      eye.y -= lift * 0.51;
      aim.y += lift;
    }
    if (flowerView > 0)
      this.frameFlowers(
        position,
        portrait,
        assisted,
        rainRunActive,
        tilt,
        flowerView,
      );
    eye.lerp(
      offset.set(portrait ? -10 : -52, 38 + tilt * 100, portrait ? 185 : 125),
      surfaceMix,
    );
    aim.lerp(
      offset.set(0, 6, -35),
      Math.max(surfaceMix, clamp((tilt - 0.12) / 0.35, 0, 1)),
    );
    if (byHand) {
      this.bearing += heading - this.goalTurn;
      this.mapTurn += heading - this.goalTurn;
    }
    this.goalTurn = heading;
    this.followGoal(byHand, this.chaseEye, this.chaseAim, 0);
    const turn = heading - this.bearing;
    this.bearing += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
    this.chaseEye.lerp(eye, ease);
    this.chaseAim.lerp(aim, ease);
    eye
      .copy(this.chaseEye)
      .applyAxisAngle(vertical, -this.bearing)
      .add(position);
    aim
      .copy(this.chaseAim)
      .applyAxisAngle(vertical, -this.bearing)
      .add(position);
    this.mapBlend = MathUtils.lerp(this.mapBlend, mapMix, ease);
    if (this.mapBlend > 0.0001) this.frameMap(position, width, height);
    else this.mapTurn = 0;
    this.clearTerrain(position, ease, byHand);
    this.apply();
  }

  /** Notes where the view is going. A hand on a paused view keeps the eye and the aim as far from there as they
   * were, which is left to ease when the flight goes on. In an arrival those distances turn with the hand. In a
   * chase `bearing` turns them. */
  private followGoal(
    byHand: boolean,
    eye: Vector3,
    aim: Vector3,
    turn: number,
  ) {
    const { goalEye, goalAim } = this;
    if (byHand) {
      eye.sub(goalEye).applyAxisAngle(vertical, turn).add(this.eye);
      aim.sub(goalAim).applyAxisAngle(vertical, turn).add(this.aim);
    }
    goalEye.copy(this.eye);
    goalAim.copy(this.aim);
  }

  /** Where the chase stands and looks for this window, aircraft and task. */
  private composeChase({
    portrait,
    scenic,
    assisted,
    run,
    jet,
    tilt,
    surfaceMix,
    height,
  }: {
    portrait: boolean;
    scenic: boolean;
    assisted: boolean;
    run: boolean;
    jet: boolean;
    tilt: number;
    surfaceMix: number;
    height: number;
  }) {
    const { eye, aim } = this;
    if (run && height <= 500 && !portrait) {
      eye.set(-106, 156 + tilt * 120, 230);
      aim.set(0, -161, -180);
    } else if (jet && !run) {
      if (portrait) {
        eye.set(-9, 31 + tilt * 110, 158);
        aim.set(7, height < 700 ? -100 : assisted ? -72 : -45, -160);
      } else if (assisted) {
        eye.set(-35, 15 + tilt * 110, 94);
        aim.set(22, 24, -174);
      } else {
        eye.set(-21, 18 + tilt * 110, 90);
        aim.set(36, -9, -150);
      }
    } else if (scenic) {
      eye.set(-46, 15 + tilt * 120, 110);
      aim.set(15, 28, -180);
    } else {
      eye.set(
        portrait ? -12 : -66,
        (run ? 100 : 34) + tilt * 120,
        portrait ? (run ? 220 : 180) : run ? 150 : 120,
      );
      aim.set(
        portrait && !run ? -12 * (1 - surfaceMix) : 0,
        run ? -80 : portrait ? (height < 700 ? -110 : -45) : 10,
        -180,
      );
    }
  }

  /** The flight opens close to the aircraft and falls back to the chase over fifteen seconds. */
  private openingGlide(
    inletTime: number,
    portrait: boolean,
    scenic: boolean,
    tilt: number,
    height: number,
  ) {
    const { eye, aim, offset } = this;
    const close = 1 - smoothstep(0, 15, inletTime);
    if (portrait) {
      const halfWidth = 1 / this.camera.projectionMatrix.elements[0];
      const room = smoothstep(0.2, 0.267, halfWidth);
      const rise = smoothstep(575, 780, height);
      eye.lerp(offset.set(22, 24 + tilt * 110, 132), room * close);
      aim.lerp(offset.set(-44, -97 + rise * 47, -180), room * close);
    } else if (scenic) {
      const room = smoothstep(1.18, 1.55, this.camera.aspect);
      eye.lerp(offset.set(-40, 12 + tilt * 110, 79), room * close);
      aim.lerp(offset.set(22, 21, -180), room * close);
    }
  }

  /** Makes room for .watershed-panel in style.css, which is usually 400 pixels wide on the left, and
   * at these breakpoints a strip along the bottom. */
  private frameMap(position: Vector3, width: number, height: number) {
    const { eye, aim, offset, mapBlend } = this;
    const lift = Math.max(0, position.y - 400);
    const tilt = Math.max(0.05, 1 - lift / mapOffset.y);
    const landscapeStrip = height <= 500 && width <= 960;
    if (width <= 560 || landscapeStrip) {
      const compact = landscapeStrip && width < 600 ? 0.4 : 0;
      offset
        .set(300, lift - position.y, -200)
        .addScaledVector(mapPullback, 1 + compact + lift / mapOffset.length());
    } else {
      const depth =
        Math.hypot(mapOffset.x * tilt, mapOffset.z * tilt, mapOffset.y + lift) +
        lift * 0.5;
      const unitsPerPixel =
        (2 * depth) / (height * this.camera.projectionMatrix.elements[5]);
      const panelWidth = 400;
      offset
        .set(0, lift - position.y, 0)
        .addScaledVector(mapRight, -0.5 * panelWidth * unitsPerPixel);
    }
    if (mapBlend > 0.9999) this.mapTurn = 0;
    const yaw = Math.atan2(eye.x - aim.x, eye.z - aim.z);
    const turn = mapYaw - yaw - this.mapTurn;
    this.mapTurn += Math.atan2(Math.sin(turn), Math.cos(turn));
    aim.lerpVectors(eye, aim, eye.distanceTo(position) / eye.distanceTo(aim));
    this.orbitToMap(aim, position);
    offset.addScaledVector(mapOffset, tilt);
    offset.y = mapOffset.y + 2 * lift - position.y;
    this.orbitToMap(eye, position);
  }

  private orbitToMap(point: Vector3, position: Vector3) {
    point
      .sub(position)
      .applyAxisAngle(vertical, this.mapTurn)
      .lerp(this.offset, this.mapBlend ** 2)
      .applyAxisAngle(vertical, this.mapTurn * (this.mapBlend - 1))
      .add(position);
  }

  private clearTerrain(position: Vector3, ease: number, byHand: boolean) {
    const { eye, aim } = this;
    const goal = Math.max(0, terrainHeight(eye.x, eye.z) + 25 - eye.y);
    if (byHand) this.terrainLift += goal - this.goalLift;
    this.goalLift = goal;
    this.terrainLift = Math.max(this.terrainLift * (1 - ease), goal);
    if (this.terrainLift > 0.001) {
      const toPlane = Math.hypot(position.x - eye.x, position.z - eye.z);
      const toTarget = Math.hypot(aim.x - eye.x, aim.z - eye.z);
      eye.y += this.terrainLift;
      aim.y += this.terrainLift * (1 - toTarget / Math.max(toPlane, 1));
    }
  }

  private frameFlowers(
    position: Vector3,
    portrait: boolean,
    assisted: boolean,
    run: boolean,
    tilt: number,
    mix: number,
  ) {
    const { eye, aim, offset } = this;
    const clearance = Math.max(
      0,
      position.y - Math.max(0, terrainHeight(position.x, position.z)),
    );
    const altitude = Math.min(600, clearance);
    const x = portrait ? -20 : -136 - altitude * 0.12;
    const y = 31 + altitude * 0.63 + tilt * 120 + (run ? 66 : 0);
    const z = (portrait ? (run ? 332 : 155) : 40) + altitude * 0.22;
    eye.lerp(offset.set(x, y, z), mix);
    const radius = Math.hypot(x, z);
    const distance = offset.length();
    const dropAngle = portrait ? (run ? 0.12 : 0.235) : 0.255;
    const down = Math.min(1.46, Math.atan2(y, radius) + dropAngle);
    const forward = 1 - (Math.cos(down) * distance) / radius;
    const space = clamp((this.camera.aspect - 0.8) / 0.55, 0, 1);
    const right =
      ((assisted ? -0.02 : run ? 0.03 : 0.19) * space * distance) / radius;
    aim.lerp(
      offset.set(
        x * forward + z * right,
        y - Math.sin(down) * distance,
        z * forward - x * right,
      ),
      mix,
    );
  }

  private apply() {
    this.camera.position.lerp(this.eye, 1);
    this.face(1);
  }

  private face(ease: number) {
    this.target.lerp(this.aim, ease);
    this.camera.lookAt(this.target);
    this.camera.rotateZ(this.bank);
  }
}
