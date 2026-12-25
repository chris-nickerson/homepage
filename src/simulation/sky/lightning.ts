import * as T from "three";
import { FLASH_INTERVAL } from "./storm-cycle";
import { DECK_BASE } from "./storm-sky";
import { clamp, seededRandom, smoothstep } from "../math";

const MAX_NODES = 2200;

type Tip = {
  node: number;
  direction: T.Vector3;
  /** Steps left before the charge at this tip runs out. The channel to ground never does. */
  life: number;
  order: number;
};

/** A stepped leader. Each tip carries its heading forward, is pulled down the field and pushed about by
 * uneven air, and now and then splits. A branch leaves at a sharp angle with less charge than its
 * parent, so it tapers out. Near the land the field is strongest above high ground, which is why peaks
 * are struck. A crawler has no ground to reach and spreads along the underside of the cloud. */
export class Leader {
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly z: number[] = [];
  readonly parent: number[] = [];
  /** Nodes on the channels that carry most of the current. */
  private readonly trunk: boolean[] = [];
  /** The node that touched the ground, or -1 while the leader is still in the air. */
  ground = -1;
  private tips: Tip[] = [];
  private readonly wander = new T.Vector3();
  private readonly push = new T.Vector3();
  constructor(
    readonly origin: T.Vector3,
    private readonly height: (x: number, z: number) => number,
    private readonly random: () => number,
    readonly crawler: boolean,
  ) {
    const root = this.add(origin.x, origin.y, origin.z, -1, true);
    const arms = crawler ? 5 : 1;
    const turn = random() * Math.PI * 2;
    for (let k = 0; k < arms; k++) {
      const angle = turn + ((k + 0.6 * random()) * Math.PI * 2) / arms;
      this.tips.push({
        node: root,
        direction: crawler
          ? new T.Vector3(Math.cos(angle), 0, Math.sin(angle))
          : new T.Vector3(random() - 0.5, -1.2, random() - 0.5).normalize(),
        life: crawler ? 35 + random() * 60 : Infinity,
        order: 0,
      });
    }
  }
  private add(x: number, y: number, z: number, parent: number, trunk: boolean) {
    this.y.push(y);
    this.z.push(z);
    this.parent.push(parent);
    this.trunk.push(trunk);
    return this.x.push(x) - 1;
  }
  private uneven(target: T.Vector3) {
    const r = () => this.random() + this.random() + this.random() - 1.5;
    return target.set(r(), r(), r());
  }
  private grow(tip: Tip) {
    const { random, push } = this;
    const { node, direction } = tip;
    const x = this.x[node],
      y = this.y[node],
      z = this.z[node];
    const clearance = y - Math.max(0, this.height(x, z));
    // Bends come at every scale: a small one at each step, and now and then a sharp kink.
    const kink =
      (random() < 0.12 ? 1.4 : 0.58) * (this.crawler || tip.order ? 0.68 : 1);
    direction.addScaledVector(this.uneven(push), kink);
    if (this.crawler)
      direction.y = direction.y * 0.5 - (y - this.origin.y) * 0.012;
    else {
      direction.y -= tip.order ? 0.12 : 0.27;
      if (!tip.order) {
        // A slow drift gives the whole channel its sweep.
        this.wander
          .multiplyScalar(0.96)
          .addScaledVector(this.uneven(push), 0.035);
        direction.x += this.wander.x;
        direction.z += this.wander.z;
        if (clearance < 700)
          for (let k = 0; k < 6; k++) {
            const dx = Math.cos((k * Math.PI) / 3),
              dz = Math.sin((k * Math.PI) / 3);
            const rise = this.height(x + dx * 220, z + dz * 220);
            const lean = clamp((rise - y + clearance) / 900, 0, 0.3);
            direction.x += dx * lean;
            direction.z += dz * lean;
          }
      }
    }
    direction.normalize();
    const length = (this.crawler ? 22 : 11) * (0.6 + 0.8 * random());
    const next = this.add(
      x + direction.x * length,
      y + direction.y * length,
      z + direction.z * length,
      node,
      !tip.order,
    );
    tip.node = next;
    tip.life--;
    if (
      this.random() <
      (this.crawler ? [0.05, 0.03, 0, 0] : [0.12, 0.06, 0.035, 0])[tip.order]
    ) {
      const branch = this.uneven(new T.Vector3());
      if (this.crawler) branch.y *= 0.2;
      // At right angles to the channel, then folded forward to between 25 and 55 degrees.
      branch.addScaledVector(direction, -branch.dot(direction)).normalize();
      branch
        .multiplyScalar(0.5 + 0.9 * random())
        .add(direction)
        .normalize();
      const reach = tip.order ? 11 : 34;
      this.tips.push({
        node: next,
        direction: branch,
        life: Math.min(
          tip.life * 0.7,
          4 - Math.log(1 - random() * 0.97) * reach,
        ),
        order: tip.order + 1,
      });
    }
    if (this.crawler) return;
    const under =
      this.y[next] - Math.max(0, this.height(this.x[next], this.z[next]));
    if (under > 0) return;
    if (tip.order) tip.life = 0;
    else {
      this.y[next] -= under;
      this.ground = next;
    }
  }
  /** Grows every tip by up to `steps` steps. Returns true once the channel reaches the ground or, for a
   * crawler, once its charge is spent. */
  advance(steps: number) {
    for (; steps > 0; steps--) {
      if (this.ground >= 0 || !this.tips.length || this.x.length >= MAX_NODES)
        return true;
      for (const tip of [...this.tips]) {
        if (this.x.length >= MAX_NODES || this.ground >= 0) break;
        this.grow(tip);
      }
      this.tips = this.tips.filter((tip) => tip.life > 0);
    }
    return this.ground >= 0;
  }
  /** Current in each segment as a fraction of the return stroke: 1 on the channel to ground, and on
   * a branch the share of it that lies beyond. */
  current() {
    const load = new Float32Array(this.x.length).fill(1);
    for (let i = load.length - 1; i > 0; i--) load[this.parent[i]] += load[i];
    for (let i = 0; i < load.length; i++) {
      const branch = 0.03 + 0.5 * Math.sqrt(clamp(load[i] / 150, 0, 1));
      load[i] = this.trunk[i] ? (this.crawler ? 0.25 + branch : 1) : branch;
    }
    return load;
  }
  point(i: number, target = new T.Vector3()) {
    return target.set(this.x[i], this.y[i], this.z[i]);
  }
}

/** Finer bends drawn within each step. */
const PIECES = 2;
const MAX_SEGMENTS = MAX_NODES * PIECES;
/** How long the channel glows after its stroke. */
const GLOW_SECONDS = 1.6;
/** The leader's descent, slowed from its real twenty milliseconds until it can be seen. */
const LEADER_SECONDS = 0.36;

export type Strike = {
  /** Where the light comes from: the middle of the channel, or the glow inside the cloud. */
  light: T.Vector3;
  ground?: T.Vector3;
};

/** Light from one discharge, `age` seconds after the return stroke: a fast rise, then the glow of
 * the continuing current. It rises once, so a strike is a single flash. */
export function flashLight(age: number) {
  if (age < 0) return 0;
  return (
    clamp(age / 0.03, 0, 1) *
    (0.72 * Math.exp(-age / 0.09) + 0.28 * Math.exp(-age / 0.42))
  );
}

/** Draws one discharge at a time as camera-facing ribbons. The view takes it from a target of its own, at
 * full resolution, whose smaller mip levels are the glow around it. The inlet reflects a copy in the
 * scene. */
export class Lightning {
  readonly mesh: T.Mesh;
  readonly target = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  private readonly scene = new T.Scene();
  readonly reflected: T.Mesh;
  /** How much of the last stroke may still be seen. It only falls until the next stroke. */
  private exposure = 0;
  /** Light on the rest of the scene. */
  flash = 0;
  /** Set once the flash has dimmed, so that it cannot rise again before the next stroke. */
  private fading = false;
  readonly light = new T.Vector3(0, 1200, 0);
  private readonly geometry = new T.InstancedBufferGeometry();
  private readonly starts = new T.InstancedBufferAttribute(
    new Float32Array(MAX_SEGMENTS * 4),
    4,
  ).setUsage(T.DynamicDrawUsage);
  private readonly ends = new T.InstancedBufferAttribute(
    new Float32Array(MAX_SEGMENTS * 4),
    4,
  ).setUsage(T.DynamicDrawUsage);
  private readonly uniforms = {
    uGrown: { value: 0 },
    /** Brightness of the channel to ground and of its branches, which go out sooner. */
    uStroke: { value: new T.Vector2() },
    uAge: { value: 0 },
    uViewport: { value: new T.Vector2(1, 1) },
    uDepth: { value: null as T.Texture | null },
    uHidden: { value: 0 },
  };
  private leader?: Leader;
  private leaderAge = 0;
  private strokeAge = Infinity;
  /** Cloud hides part of a crawler's light. */
  private strength = 1;
  private written = false;
  private readonly random;
  private onStroke?: (strike: Strike) => void;
  constructor(
    scene: T.Scene,
    depth: T.Texture | null,
    seed: number,
    private readonly height: (x: number, z: number) => number,
  ) {
    this.random = seededRandom(seed ^ 0x51f3);
    this.geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute("a", this.starts);
    this.geometry.setAttribute("b", this.ends);
    this.geometry.instanceCount = 0;
    this.mesh = new T.Mesh(
      this.geometry,
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        // The brightest wins, so the joints between segments do not show as knots.
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneFactor,
        blendEquation: T.MaxEquation,
        vertexShader: `
attribute vec4 a,b;
uniform float uGrown,uAge;uniform vec2 uStroke,uViewport;
varying float vSide,vLight,vCore;
float hash(float n){return fract(sin(n*91.345)*47453.5453);}
void main(){
  vec4 p=viewMatrix*vec4(a.xyz,1.),q=viewMatrix*vec4(b.xyz,1.);
  float current=a.w;
  bool hidden=b.w>uGrown||max(p.z,q.z)>-20.;
  vec4 cp=projectionMatrix*p,cq=projectionMatrix*q;
  vec2 along=(cq.xy/cq.w-cp.xy/cp.w)*uViewport;
  along=length(along)>1e-4?normalize(along):vec2(0.,1.);
  vec4 c=mix(cp,cq,position.x);
  // A channel is centimetres wide; what shows is glare. Keep it at least a pixel wide at any range and
  // dim it instead.
  float wanted=uViewport.y*mix(.35,1.75,current*current)*(1.+.5*uStroke.x)/c.w;
  float core=max(.8,wanted);
  float edge=core+1.2;
  c.xy+=vec2(-along.y,along.x)*position.y*edge*2./uViewport*c.w;
  c.xy+=along*(position.x*2.-1.)*core*.5/uViewport*c.w;
  vSide=position.y*edge;vCore=core;
  float tip=exp(-max(0.,uGrown-b.w)*22.);
  float stroke=mix(uStroke.y,uStroke.x,smoothstep(.6,.95,current));
  // The dying channel breaks up into beads.
  stroke*=mix(1.,.25+1.5*hash(floor(a.y*.045)),smoothstep(.12,.6,uAge));
  vLight=uGrown<1.?(.10+2.2*tip)*(.3+current):34.*mix(.012,1.,pow(current,1.6))*stroke;
  vLight*=min(1.,.35+wanted/core)*(1.-smoothstep(${DECK_BASE - 190}.,${DECK_BASE + 50}.,mix(a.y,b.y,position.x)));
  gl_Position=hidden||vLight<.002?vec4(2.,2.,2.,1.):c;
}`,
        fragmentShader: `
uniform sampler2D uDepth;uniform vec2 uViewport;uniform float uHidden;
varying float vSide,vLight,vCore;
void main(){
  if(uHidden>.5&&texture2D(uDepth,gl_FragCoord.xy/uViewport).r<gl_FragCoord.z)discard;
  float line=1.-smoothstep(vCore-.4,vCore+1.,abs(vSide));
  gl_FragColor=vec4(vec3(.86,.90,1.)*vLight*line,1.);
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = () => {
      this.uniforms.uHidden.value = 1;
      this.uniforms.uDepth.value = depth;
      (this.mesh.material as T.ShaderMaterial).uniformsNeedUpdate = true;
    };
    this.scene.add(this.mesh);
    this.reflected = new T.Mesh(this.geometry, this.mesh.material);
    this.reflected.frustumCulled = false;
    this.reflected.visible = false;
    this.reflected.onBeforeRender = () => {
      this.uniforms.uHidden.value = 0;
      // The reflection is drawn before the scene. Sampling the scene depth here, straight after a
      // resize, would upload it at its old size and leave the scene's framebuffer incomplete.
      this.uniforms.uDepth.value = null;
      (this.mesh.material as T.ShaderMaterial).uniformsNeedUpdate = true;
    };
    scene.add(this.reflected);
  }
  /** Starts a discharge from the cloud above `origin`, to the ground or along the cloud's underside. */
  strike(
    origin: T.Vector3,
    inCloud: boolean,
    onStroke: (strike: Strike) => void,
  ) {
    this.onStroke = onStroke;
    this.leaderAge = 0;
    this.written = false;
    this.uniforms.uGrown.value = 0;
    this.leader = new Leader(origin.clone(), this.height, this.random, inCloud);
    this.light.copy(origin);
  }
  private stroke(ground?: T.Vector3) {
    this.strength = ground ? 1 : 0.62;
    this.strokeAge = 0;
    this.exposure = 1;
    this.flash = 0;
    this.fading = false;
    this.onStroke?.({ light: this.light, ground });
  }
  private write(leader: Leader) {
    const current = leader.current();
    const p = new T.Vector3(),
      q = new T.Vector3(),
      from = new T.Vector3(),
      to = new T.Vector3();
    const total = leader.x.length;
    let slot = 0;
    for (let i = 1; i < total; i++) {
      leader.point(leader.parent[i], p);
      leader.point(i, q);
      from.copy(p);
      for (let s = 1; s <= PIECES; s++) {
        to.lerpVectors(p, q, s / PIECES);
        if (s < PIECES) {
          to.x += (this.random() - 0.5) * 5;
          to.y += (this.random() - 0.5) * 3;
          to.z += (this.random() - 0.5) * 5;
        }
        this.starts.setXYZW(slot, from.x, from.y, from.z, current[i]);
        this.ends.setXYZW(slot, to.x, to.y, to.z, i / total);
        from.copy(to);
        slot++;
      }
    }
    this.geometry.instanceCount = slot;
    for (const buffer of [this.starts, this.ends]) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, slot * 4);
      buffer.needsUpdate = true;
    }
    this.written = true;
  }
  /** Whether a channel is growing or still glowing. */
  get lit() {
    const glowing = this.exposure > 0 && this.strokeAge < GLOW_SECONDS;
    return this.written && (glowing || !!this.leader);
  }
  step(dt: number) {
    this.strokeAge += dt;
    const { leader } = this;
    if (!leader) return;
    if (!this.written) {
      // Growing the channel over several ticks keeps a strike from costing a frame.
      if (!leader.advance(12)) return;
      this.write(leader);
    }
    this.leaderAge += dt;
    this.uniforms.uGrown.value = Math.min(1, this.leaderAge / LEADER_SECONDS);
    // Leaders take unequal times to form, so the interval is kept here, between the flashes seen.
    if (this.leaderAge < LEADER_SECONDS || this.strokeAge < FLASH_INTERVAL)
      return;
    this.leader = undefined;
    if (leader.ground < 0) this.stroke();
    else {
      const ground = leader.point(leader.ground);
      this.light.lerpVectors(leader.origin, ground, 0.45);
      this.stroke(ground);
    }
  }
  /** Whether a flash may still be growing brighter. */
  get brightening() {
    return this.exposure > 0 && !this.fading;
  }
  /** Drops the strike when the view moves to another place. */
  cut() {
    this.leader = undefined;
    this.written = false;
    this.exposure = 0;
  }
  /** Sets the light of the next frame, before anything draws or reflects it. `limit` is the most that may
   * show. The channel only ever dims after its stroke, because its glare covers much of the view. Once it has
   * been out of view, it stays away. */
  show(limit: number, channelInView = true) {
    this.exposure = Math.min(this.exposure, limit);
    if (!channelInView && !this.leader) this.written = false;
    const age = this.strokeAge;
    const flash =
      age > FLASH_INTERVAL
        ? 0
        : flashLight(age) * this.strength * this.exposure;
    this.fading ||= flash < this.flash;
    this.flash = this.fading ? Math.min(flash, this.flash) : flash;
    const light = age > GLOW_SECONDS ? 0 : this.exposure;
    this.uniforms.uAge.value = Math.min(age, 9);
    // The main channel, then its branches. These are short for safety, not for looks. A gentle turn is too
    // slow to dim the strike, but it carries the bolt over parts of the view that have just gone dark, and a
    // longer glow lights more of them a second time.
    this.uniforms.uStroke.value.set(
      light * Math.exp(-age / 0.12),
      light * Math.exp(-age / 0.08),
    );
    this.uniforms.uViewport.value.set(this.target.width, this.target.height);
  }
  /** Dims this strike as the view turns, at `speed` radians a second. Swinging away from a flash and back
   * would show it twice, so a quick turn puts it out. The autopilot hardly ever passes 0.2. */
  turn(speed: number) {
    this.exposure = Math.min(this.exposure, 1 - smoothstep(0.2, 0.4, speed));
  }
  draw(renderer: T.WebGLRenderer, camera: T.Camera) {
    if (!this.mesh.visible) return;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, camera);
  }
}
