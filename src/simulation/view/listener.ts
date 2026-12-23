import { Vector3, type Camera } from "three";

/** Places sounds by distance in metres, and from left to right across the view. The engine is heard
 * from the camera, and the calling swan from the aircraft. */
export class Listener {
  private readonly right = new Vector3();
  private readonly offset = new Vector3();
  constructor(private readonly camera: Camera) {}
  /** The engine closes on a camera it is `passing`. The chase camera travels with it. */
  hear(engine: Vector3, velocity: Vector3, caller: Vector3, passing: boolean) {
    const right = this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    const toCaller = this.offset.subVectors(caller, engine);
    const distance = toCaller.length();
    const pan = toCaller.dot(right) / Math.max(1, distance);
    const toEngine = this.offset.subVectors(engine, this.camera.position);
    const engineDistance = toEngine.length();
    toEngine.normalize();
    return {
      distance,
      pan,
      engineDistance,
      enginePan: toEngine.dot(right),
      closingSpeed: passing ? -velocity.dot(toEngine) : 0,
    };
  }
}
