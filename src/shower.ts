import * as T from "three";
import { RAINBOW_SAMPLES } from "./rainbow";
import { hazeGLSL, screenVertex, viewDepthGLSL } from "./composite";
import { noiseGLSL, showerGLSL } from "./shaders";

/** The shower stands this far down-sun of the camera, so the bow is always on the far side of the inlet. */
const SHOWER_DISTANCE = 6000;
const SHOWER_RADIUS = 4200;
const CLOUD_BASE = 2600;
const FADE_SECONDS = 4;

/** The composite's uniforms that describe the scene camera and its depth. */
type SceneUniforms = Record<
  "uDepth" | "uNearFar" | "uProjectionInverse" | "uCameraWorld" | "uCamera",
  T.IUniform
>;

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
    sun: T.Vector3,
    sunColor: T.Color,
    scene: SceneUniforms,
    private readonly onReady: () => void,
  ) {
    this.texture.minFilter = this.texture.magFilter = T.LinearFilter;
    this.texture.colorSpace = T.NoColorSpace;
    this.uniforms.uAntiSun.value.copy(sun).negate();
    this.uniforms.uSunColor.value.copy(sunColor);
    this.down = new T.Vector2(-sun.x, -sun.z).normalize();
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
    this.mesh.layers.set(1);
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
    weather = 1,
  ) {
    if (this.ready) this.shownAt = still ? -Infinity : (this.shownAt ?? time);
    const shown =
      this.shownAt === undefined
        ? 0
        : T.MathUtils.smoothstep(time - this.shownAt, 0, FADE_SECONDS);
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
      strength: this.presence,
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
