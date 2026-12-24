import * as T from "three";
import { RAINBOW_MAX_DEG, RAINBOW_MIN_DEG, RAINBOW_SAMPLES } from "./rainbow";
import {
  hazeGLSL,
  screenVertex,
  viewDepthGLSL,
  type SceneUniforms,
  noiseGLSL,
} from "../glsl";
import { inletSun } from "../inlet/light";
import { smoothstep } from "../math";

/** The shower and its bow along one ray, for any pass that knows where the ray meets the scene.
 * A pass finds the ray's `showerSpan`, ends it at the first opaque surface, then calls `shower`.
 * Include it after `noiseGLSL`. */
export const showerGLSL = `
uniform sampler2D uRainbow;
uniform vec3 uAntiSun,uSunColor;
uniform vec4 uShower;
uniform float uRainbowStrength,uShowerTime;
// Where a ray runs through the shower: a vertical cylinder from the water to the cloud base.
vec2 showerSpan(vec3 ro,vec3 rd){
 vec2 o=ro.xz-uShower.xy,d=rd.xz;
 float a=dot(d,d),b=dot(o,d),k=b*b-a*(dot(o,o)-uShower.z*uShower.z);
 if(k<=0.||a<1e-6)return vec2(0.);
 k=sqrt(k);vec2 span=vec2(-b-k,-b+k)/a;
 if(abs(rd.y)>1e-5){vec2 slab=(vec2(0.,uShower.w)-ro.y)/rd.y;span=vec2(max(span.x,min(slab.x,slab.y)),min(span.y,max(slab.x,slab.y)));}
 return vec2(max(span.x,0.),span.y);
}
// Premultiplied light from the rain within the span: rain veil plus bow in rgb, veil coverage in alpha.
// Without detail it skips the texture of the rain, which ripples hide in a reflection.
vec4 shower(vec3 ro,vec3 rd,vec2 span,bool detail){
 if(span.y<=span.x)return vec4(0.);
 vec3 mid=ro+rd*(.5*(span.x+span.y));
 // Thin toward the edge of the cell and toward the cloud base, so no hard silhouette remains.
 float radial=length(mid.xz-uShower.xy)/uShower.z;
 float rain=(span.y-span.x)*(1.-radial*radial)*(1.-smoothstep(uShower.w*.45,uShower.w,mid.y))*uRainbowStrength;
 float sheets=1.,streaks=1.;
 if(detail){
  float az=atan(rd.z,rd.x);
  sheets=.55+.45*noise2(vec2(az*22.,rd.y*2.6-uShowerTime*.045));
  // Streaks several cloud-layer pixels wide, so the reduced resolution does not alias them.
  streaks=.9+.2*noise2(vec2(az*70.,rd.y*5.-uShowerTime*.4));
 }
 float veil=(1.-exp(-rain*sheets/9000.))*.24*streaks;
 float theta=degrees(acos(clamp(dot(rd,uAntiSun),-1.,1.)));
 vec3 bow=texture2D(uRainbow,vec2((theta-${RAINBOW_MIN_DEG.toFixed(1)})*${((RAINBOW_SAMPLES - 1) / RAINBOW_SAMPLES / (RAINBOW_MAX_DEG - RAINBOW_MIN_DEG)).toFixed(7)}+${(0.5 / RAINBOW_SAMPLES).toFixed(7)},.5)).rgb;
 bow*=(1.-smoothstep(${(RAINBOW_MAX_DEG - 3).toFixed(1)},${(RAINBOW_MAX_DEG + 6).toFixed(1)},theta))*(1.-exp(-rain*sheets/2600.))*.85;
 return vec4(vec3(.25,.31,.37)*veil+bow*uSunColor,veil);
}
`;

/** The shower stands this far down-sun of the camera, so the bow is always on the far side of the inlet. */
const SHOWER_DISTANCE = 6000;
const SHOWER_RADIUS = 4200;
const CLOUD_BASE = 2600;
const FADE_SECONDS = 4;

/** Draws the shower and bow into the low-resolution cloud layer and feeds the water its reflection:
 * the radiance table, the antisolar direction and the shower that catches the light. */
export class Shower {
  /** Half floats, because linear filtering of float32 textures is optional in WebGL. */
  readonly texture = new T.DataTexture(
    new Uint16Array(RAINBOW_SAMPLES * 4),
    RAINBOW_SAMPLES,
    1,
    T.RGBAFormat,
    T.HalfFloatType,
  );
  readonly uniforms = {
    uRainbow: { value: this.texture },
    uAntiSun: { value: new T.Vector3() },
    uSunColor: { value: new T.Color() },
    uShower: { value: new T.Vector4(0, 0, SHOWER_RADIUS, CLOUD_BASE) },
    uRainbowStrength: { value: 0 },
    uShowerTime: { value: 0 },
  };
  /** A full-screen layer for the cloud pass. Rain is soft, so it shares the clouds' reduced resolution
   * and their depth-aware reconstruction in the composite. */
  readonly mesh: T.Mesh;
  ready = false;
  private shownAt?: number;
  /** How far the bow has faded in, whatever brightness the weather gives it. */
  private presence = 0;
  private readonly down: T.Vector2;
  /** `onReady` runs once the table arrives, so a still frame can be redrawn with it. */
  constructor(
    sunColor: T.Color,
    scene: SceneUniforms,
    private readonly onReady: () => void,
  ) {
    this.texture.minFilter = this.texture.magFilter = T.LinearFilter;
    this.texture.colorSpace = T.NoColorSpace;
    this.uniforms.uAntiSun.value.copy(inletSun).negate();
    this.uniforms.uSunColor.value.copy(sunColor);
    this.down = new T.Vector2(-inletSun.x, -inletSun.z).normalize();
    const { uDepth, uNearFar, uProjectionInverse, uCameraWorld, uCamera } =
      scene;
    this.mesh = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: {
          ...this.uniforms,
          uDepth,
          uNearFar,
          uProjectionInverse,
          uCameraWorld,
          uCamera,
        },
        vertexShader: screenVertex,
        fragmentShader: `uniform sampler2D uDepth;uniform vec3 uCamera;varying vec2 vUv;varying vec3 vRay;
${noiseGLSL}
${hazeGLSL}
${viewDepthGLSL}
${showerGLSL}
void main(){
 vec3 rd=normalize(vRay);
 vec2 span=showerSpan(uCamera,rd);
 // Most rays miss the column of rain; they cost no depth read.
 if(span.y<=span.x){gl_FragColor=vec4(0.);return;}
 // Terrain nearer than the rain hides the bow, as it does outdoors.
 float depth=texture2D(uDepth,vUv).r;
 if(depth<1.)span.y=min(span.y,length(vRay)*viewDepth(depth));
 gl_FragColor=shower(uCamera,rd,span,true)*exp(-min(hazeDepth(rd*span.x,uCamera.y),1.5));
}`,
        // Premultiplied. Drawn before the clouds, which composite over it.
        transparent: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
    // The optics take tens of milliseconds, so a worker computes and packs them off the main thread.
    // A page that cannot start a worker flies on without the bow.
    try {
      const worker = new Worker(
        new URL("./rainbow-worker.ts", import.meta.url),
        { type: "module" },
      );
      worker.onmessage = (e: MessageEvent<Uint16Array>) => this.receive(e.data);
    } catch {}
  }
  private receive(table: Uint16Array) {
    this.texture.image.data = table;
    this.texture.needsUpdate = true;
    this.ready = true;
    this.onReady();
  }
  /** The bow fades in over a few seconds once its table arrives. A still frame is the only one anyone
   * sees, so it shows the bow in full, and the bow stays in full afterwards. The overhead survey looks
   * down through the cloud base and night has no sunlight, so both put the shower out. */
  update(
    time: number,
    camera: T.Vector3,
    survey: number,
    still: boolean,
    night: boolean,
    weather: number,
  ) {
    if (this.ready) this.shownAt = still ? -Infinity : (this.shownAt ?? time);
    const shown =
      this.shownAt === undefined
        ? 0
        : smoothstep(0, FADE_SECONDS, time - this.shownAt);
    const presence = night ? 0 : shown * (1 - survey);
    this.presence = presence < 0.002 || weather < 0.002 ? 0 : presence;
    const strength = presence * weather;
    // The survey's easing only approaches its end, so a faded shower snaps to off and skips its passes.
    this.uniforms.uRainbowStrength.value = strength < 0.002 ? 0 : strength;
    this.mesh.visible = this.uniforms.uRainbowStrength.value > 0;
    this.uniforms.uShowerTime.value = time;
    this.uniforms.uShower.value.setX(camera.x + this.down.x * SHOWER_DISTANCE);
    this.uniforms.uShower.value.setY(camera.z + this.down.y * SHOWER_DISTANCE);
  }
  /** For browser checks: whether the bow shows, screen points on either flank of the primary bow at
   * its red and violet edges, in the paler sky just inside it and in Alexander's dark band, and the
   * red and violet edges of both flanks reflected in the water. */
  stats<P>(project: (point: T.Vector3) => P, camera: T.Vector3) {
    const probe = (degrees: number, clock: number) =>
      project(this.direction(degrees, clock).multiplyScalar(1000).add(camera));
    // Where calm water mirrors a point on the bow: the mirrored ray from the camera meets the surface.
    const mirrored = (degrees: number, clock: number) => {
      const d = this.direction(degrees, clock);
      d.y = -d.y;
      return project(d.multiplyScalar(camera.y / -d.y).add(camera));
    };
    return {
      ready: this.ready,
      presence: this.presence,
      probes: [-50, 50].map((clock) => ({
        red: probe(42.1, clock),
        violet: probe(40.7, clock),
        inside: probe(38.5, clock),
        band: probe(46, clock),
      })),
      reflections: [-50, 50].map((clock) => ({
        red: mirrored(42.1, clock),
        violet: mirrored(40.7, clock),
      })),
    };
  }
  /** A direction `degrees` from the antisolar point, turned `clock` degrees from straight up around it. */
  private direction(degrees: number, clock: number) {
    const anti = this.uniforms.uAntiSun.value;
    const up = new T.Vector3(0, 1, 0)
      .addScaledVector(anti, -anti.y)
      .normalize();
    const side = new T.Vector3().crossVectors(anti, up);
    const t = T.MathUtils.degToRad(degrees),
      c = T.MathUtils.degToRad(clock);
    return anti
      .clone()
      .multiplyScalar(Math.cos(t))
      .addScaledVector(up, Math.sin(t) * Math.cos(c))
      .addScaledVector(side, Math.sin(t) * Math.sin(c));
  }
}
