import * as T from "three";
import { terrainHeight } from "../inlet/terrain";

const CAPACITY = 6000;
const SECONDS_PER_POINT = 0.8;

type Place = { x: number; z: number };

/** What the watershed map draws over the land: the trail flown on this leg and a ring around the aircraft. */
export class MapOverlay {
  private readonly points = new Float32Array(CAPACITY * 3);
  private count = 0;
  private clock = 0;
  private readonly trail: T.Line;
  private readonly ring: T.Mesh;
  constructor(scene: T.Scene) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.BufferAttribute(this.points, 3));
    geometry.setDrawRange(0, 0);
    this.trail = new T.Line(
      geometry,
      new T.LineBasicMaterial({
        color: 0xf6c995,
        transparent: true,
        opacity: 0.7,
        depthTest: false,
      }),
    );
    this.trail.frustumCulled = false;
    this.ring = new T.Mesh(
      new T.RingGeometry(36, 43, 40),
      new T.MeshBasicMaterial({
        color: 0xffd8a0,
        side: T.DoubleSide,
        depthTest: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.show(false);
    scene.add(this.trail, this.ring);
  }
  show(visible: boolean) {
    this.trail.visible = this.ring.visible = visible;
  }
  /** Extends the trail, whether or not the map is open. */
  step(dt: number, { x, z }: Place) {
    this.clock += dt;
    if (this.clock <= SECONDS_PER_POINT) return;
    this.clock = 0;
    if (this.count >= CAPACITY) {
      this.points.copyWithin(0, 3);
      this.count = CAPACITY - 1;
    }
    this.points.set(
      [x, Math.max(terrainHeight(x, z) + 8, 8), z],
      this.count++ * 3,
    );
    const { geometry } = this.trail;
    geometry.getAttribute("position").needsUpdate = true;
    geometry.setDrawRange(0, this.count);
  }
  /** Starts the trail again, so no line joins two legs. */
  restart() {
    this.count = 0;
    this.trail.geometry.setDrawRange(0, 0);
  }
  /** Puts the ring around the aircraft for the next frame. */
  follow({ x, z }: Place) {
    if (this.ring.visible)
      this.ring.position.set(x, Math.max(0, terrainHeight(x, z)) + 15, z);
  }
  stats() {
    return {
      visible: this.trail.visible,
      recent: Array.from(
        this.points.subarray(Math.max(0, this.count - 16) * 3, this.count * 3),
      ),
    };
  }
}
