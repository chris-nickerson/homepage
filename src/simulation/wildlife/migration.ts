import { Vector3, CatmullRomCurve3, Sphere } from "three";
import { SwanWakes } from "./swan-wakes";
import { SwanFlock } from "./swan";
import { inletRoute } from "../inlet/routes";
import { terrainHeight } from "../inlet/terrain";
import { clamp, seededRandom, smoothstep } from "../math";
import type { ValleyWind } from "../inlet/valley-wind";

const speed = 24;
/** Two loose families travel at different times. */
const FAMILY_SIZE = 8;
/** Swans bound for the cove ease out over this distance, in metres. */
const BRAKING = 90;

/** Swans on their way through the inlet, or down to rest in its cove. */
export class Migration {
  readonly birds: SwanFlock;
  readonly wakes?: SwanWakes;

  readonly kind: string;
  private readonly members;
  private readonly spine: Vector3[] = [];
  private readonly spacing: number;
  /** The bird that leads the second family, which the sound of the flock follows. */
  readonly caller = new Vector3();
  private readonly pos = new Vector3();
  private readonly front = new Vector3();
  private readonly tangent = new Vector3();
  constructor(
    readonly wind: ValleyWind,
    low: boolean,
  ) {
    const random = seededRandom(wind.seed);
    const route = inletRoute(wind.seed);
    this.kind = route.kind;
    const points = route.points.map(([x, y, z]) => new Vector3(x, y, z));
    const curve = new CatmullRomCurve3(points);
    curve.arcLengthDivisions = Math.ceil(
      curve.points.reduce(
        (total, p, i, list) => total + (i ? p.distanceTo(list[i - 1]) : 0),
        0,
      ) / 4,
    );
    // Cache an evenly spaced spine, including clearance for the width of the
    // formation. Render frames interpolate samples without probing the terrain.
    const length = curve.getLength();
    const count = Math.ceil(length / 8);
    this.spacing = length / count;
    for (let j = 0; j <= count; j++) {
      const p = curve.getPointAt(j / count);
      if (this.kind !== "cove") {
        const ground = Math.max(
          ...[-50, 0, 50].flatMap((dx) =>
            [-44, 0, 44].map((dz) => terrainHeight(p.x + dx, p.z + dz)),
          ),
        );
        p.y = Math.max(p.y, ground + 46);
      }
      this.spine.push(p);
    }
    // Start climbing before the steepest part of a distant ridge. A broad
    // envelope avoids pitching the formation at every little terrain ripple.
    if (this.kind !== "cove") {
      for (let j = count - 1; j >= 0; j--)
        this.spine[j].y = Math.max(
          this.spine[j].y,
          this.spine[j + 1].y - this.spacing * 0.28,
        );
      for (let j = 1; j <= count; j++)
        this.spine[j].y = Math.max(
          this.spine[j].y,
          this.spine[j - 1].y - this.spacing * 0.28,
        );
    }
    this.members = Array.from({ length: low ? 13 : 16 }, (_, i) => {
      const family = Math.floor(i / FAMILY_SIZE);
      const rank = i % FAMILY_SIZE;
      return {
        family,
        delay: family * 7 + Math.floor((rank + 1) / 2) * 0.57 + random() * 0.3,
        side:
          (rank % 2 ? 1 : -1) *
          (Math.ceil(rank / 2) * 12 + (random() - 0.5) * 1.5),
        high: random() * 5,
        phase: random() * Math.PI * 2,
        rate: 1.66 + random() * 0.25,
        size: 0.94 + random() * 0.16,
        // Young grey birds stay in pairs.
        grey: rank === 4 || rank === 5 ? 0.7 + random() * 0.3 : random() * 0.1,
      };
    });
    if (this.kind === "cove") this.wakes = new SwanWakes(this.members.length);
    this.birds = new SwanFlock(this.members.length);
    this.birds.mesh.boundingSphere = new Sphere();
    this.birds.mesh.frustumCulled = true;
  }
  update(time: number) {
    const last = this.spine.length - 1;
    const length = last * this.spacing;
    const settling = this.kind === "cove";
    const bounds = this.birds.mesh.boundingSphere!;
    let radiusSq = 0;
    let onSurface = false;
    for (const [i, m] of this.members.entries()) {
      const age = time + 4 - m.delay;
      const distance = age * speed;
      // Ease out, then paddle slowly in the cove.
      const braking = length - BRAKING;
      const run =
        settling && distance > braking
          ? braking + BRAKING * (1 - Math.exp(-(distance - braking) / BRAKING))
          : distance;
      const sample = Math.max(0, Math.min(last, run / this.spacing));
      const index = Math.min(last - 1, Math.floor(sample));
      this.pos.lerpVectors(
        this.spine[index],
        this.spine[index + 1],
        sample - index,
      );
      this.tangent
        .subVectors(
          this.spine[Math.min(last, index + 2)],
          this.spine[Math.max(0, index - 1)],
        )
        .normalize();
      this.front
        .subVectors(this.spine[Math.min(last, index + 4)], this.spine[index])
        .normalize();
      if (distance < 0) this.pos.addScaledVector(this.tangent, distance);
      if (!settling && distance > length)
        this.pos.addScaledVector(this.tangent, distance - length);
      if (distance > length && !settling)
        this.pos.y = Math.max(this.pos.y, this.spine[last].y);
      const folded = settling ? smoothstep(length - 38, length - 6, run) : 0;
      const paddle = Math.max(0, (distance - length) / speed);
      const course = Math.atan2(this.tangent.x, -this.tangent.z);
      const swimPhase = paddle * 0.07 + m.phase;
      const turnAfloat =
        Math.atan2(Math.cos(swimPhase), Math.sin(swimPhase)) - course;
      const heading =
        course +
        folded * Math.atan2(Math.sin(turnAfloat), Math.cos(turnAfloat));
      const split = settling
        ? smoothstep(420, 980, run) * (m.family ? 67 : -10)
        : 0;
      const spacing =
        m.side + split + (1 - folded) * 2 * Math.sin(age * 0.28 + m.phase);
      this.pos.x +=
        Math.cos(course) * spacing + folded * 2.5 * Math.sin(swimPhase);
      this.pos.z +=
        Math.sin(course) * spacing +
        (settling
          ? smoothstep(530, 1100, run) * (m.family ? 0 : 155) +
            smoothstep(800, length - 60, run) * m.delay * 3.3
          : 0) +
        folded * 2.5 * Math.cos(swimPhase);
      const lift = this.wind.lift(this.pos.x, this.pos.y, this.pos.z);
      const beat = age * m.rate * Math.PI * 2 + m.phase;
      const glide = smoothstep(
        0.42,
        0.87,
        Math.sin(age * 0.69 + m.phase * 0.6) + lift * 0.23,
      );
      this.pos.y +=
        (1 - folded) * (m.high + Math.sin(beat) * 0.4 + lift * 2) -
        folded * 0.6;
      const turn = Math.atan2(
        this.tangent.z * this.front.x - this.tangent.x * this.front.z,
        this.tangent.dot(this.front),
      );
      this.birds.setBird(i, {
        position: this.pos,
        heading,
        bank: clamp(turn * 3, -0.48, 0.48),
        pitch: Math.asin(this.tangent.y) * (1 - folded),
        phase: beat,
        amplitude: 1 - glide,
        folded,
        size: m.size,
        grey: m.grey,
      });
      if (this.wakes) {
        const contact = 1 - smoothstep(0.95, 2.1, this.pos.y);
        const skim = Math.min(1, (length - run) / 30);
        this.wakes.set(i, this.pos, heading, contact, skim);
        onSurface ||= contact > 0;
      }
      if (!i) bounds.center.copy(this.pos);
      radiusSq = Math.max(radiusSq, bounds.center.distanceToSquared(this.pos));
      if (i === FAMILY_SIZE) this.caller.copy(this.pos);
    }
    bounds.radius = Math.sqrt(radiusSq) + 9;
    this.birds.commit();
    this.wakes?.commit(onSurface);
  }
}
