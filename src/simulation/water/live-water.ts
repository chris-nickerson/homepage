import * as T from "three";
import { landscapeGLSL } from "../inlet/landscape";
import { GRAVITY, TICK } from "../math";

/** Taps on each side of the centre of the dispersion kernel. */
const REACH = 4;
/** Presses kept for one frame. A frame runs up to six ticks, and in each the floats press four times and the
 * whale once. That leaves two for falling water, and a frame full of spray can lose a few. */
const SOURCES = 32;
/** Waves left alone fade below notice in about this long, after which the solver rests. */
const SETTLE_SECONDS = 24;

/** Deep-water waves obey w^2 = g|k|: long ones outrun short ones, which is what spreads a wake into
 * feathers. |k| is not a derivative, so it is applied as a convolution (Tessendorf's iWave). This is the
 * kernel for one quadrant: the inverse transform of |k|, windowed to `REACH` and with no response to
 * still water. */
export function dispersionKernel() {
  const samples = 48;
  const kernel: number[][] = [];
  let sum = 0;
  for (let y = 0; y <= REACH; y++) {
    kernel.push([]);
    for (let x = 0; x <= REACH; x++) {
      let value = 0;
      for (let j = 0; j < samples; j++)
        for (let i = 0; i < samples; i++) {
          const kx = ((i + 0.5) / samples) * Math.PI,
            ky = ((j + 0.5) / samples) * Math.PI;
          value += Math.hypot(kx, ky) * Math.cos(kx * x) * Math.cos(ky * y);
        }
      const r = Math.hypot(x, y) / (REACH + 1);
      value *= r < 1 ? Math.cos((r * Math.PI) / 2) ** 2 : 0;
      kernel[y].push(value / samples ** 2);
      sum += kernel[y][x] * (x ? 2 : 1) * (y ? 2 : 1);
    }
  }
  kernel[0][0] -= sum;
  // The window weakens the response. Restore it for waves about four cells long.
  const gain = 1.5 / kernelResponse(kernel, 1.5);
  return kernel.map((row) => row.map((value) => value * gain));
}

/** What the kernel makes of a wave with `k` radians per cell along x. Ideally, `k` itself. */
export function kernelResponse(kernel: number[][], k: number) {
  let sum = 0;
  kernel.forEach((row, y) =>
    row.forEach((value, x) => {
      sum += value * Math.cos(k * x) * (x ? 2 : 1) * (y ? 2 : 1);
    }),
  );
  return sum;
}

function convolution(kernel: number[][]) {
  const lines: string[] = [];
  kernel.forEach((row, y) =>
    row.forEach((value, x) => {
      if (Math.abs(value) < 1e-5) return;
      const taps = [];
      for (const sx of x ? [-x, x] : [0])
        for (const sy of y ? [-y, y] : [0]) taps.push(`H(${sx},${sy})`);
      lines.push(`k+=${value.toFixed(6)}*(${taps.join("+")});`);
    }),
  );
  return lines.join("\n  ");
}

/** A square of real water that travels with the aircraft. Floats, propwash, falling water and the whale
 * press on it, and the wakes and rings come from the wave equation rather than from drawn shapes. Each
 * texel holds height, vertical speed and foam. */
export class LiveWater {
  /** World x and z of the corner, the side in metres, and 0 when the water is still. */
  readonly frame = new T.Vector4(0, 0, 1, 0);
  private readonly cells: number;
  private readonly cell: number;
  private targets: T.WebGLRenderTarget[];
  private readonly sources = Array.from(
    { length: SOURCES },
    () => new T.Vector4(),
  );
  private readonly foam = new Float32Array(SOURCES);
  private count = 0;
  private corner = new T.Vector2(NaN, NaN);
  private calm = Infinity;
  private steps = 0;
  private readonly material: T.ShaderMaterial;
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  constructor(low: boolean, landscape: T.Texture) {
    this.cells = low ? 192 : 384;
    this.cell = low ? 1.5 : 0.8;
    this.frame.z = this.cells * this.cell;
    this.targets = [0, 1].map(
      () =>
        new T.WebGLRenderTarget(this.cells, this.cells, {
          type: T.HalfFloatType,
          depthBuffer: false,
          minFilter: T.LinearFilter,
          magFilter: T.LinearFilter,
        }),
    );
    this.material = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uState: { value: null },
        uShift: { value: new T.Vector2() },
        uSources: { value: this.sources },
        uFoam: { value: this.foam },
        uCount: { value: 0 },
        uCorner: { value: this.corner },
        uLandscape: { value: landscape },
        uReset: { value: 0 },
      },
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: `
uniform sampler2D uState,uLandscape;uniform vec2 uShift,uCorner;uniform float uReset;
uniform vec4 uSources[${SOURCES}];uniform float uFoam[${SOURCES}];uniform int uCount;
${landscapeGLSL}
const int N=${this.cells};
ivec2 at;
vec4 state(ivec2 p){return any(lessThan(p,ivec2(0)))||any(greaterThanEqual(p,ivec2(N)))?vec4(0.):texelFetch(uState,p,0);}
float H(int x,int y){return state(at+ivec2(x,y)).r;}
void main(){
  if(uReset>.5){gl_FragColor=vec4(0.);return;}
  vec2 cell=floor(gl_FragCoord.xy);
  at=ivec2(cell+uShift);
  vec4 s=state(at);
  float k=0.;
  ${convolution(dispersionKernel())}
  float h=s.r,v=s.g,foam=s.b;
  v-=${((GRAVITY / this.cell) * TICK).toFixed(6)}*k;
  // Waves longer than the kernel can see still have to settle.
  v-=h*${(0.5 * TICK).toFixed(6)};
  vec2 here=(cell+.5)*${this.cell.toFixed(2)};
  for(int i=0;i<uCount;i++){
    vec2 d=here-uSources[i].xy;
    float r=dot(d,d)/(uSources[i].z*uSources[i].z),w=exp(-r);
    // Water pushed down here rises around it. The ring keeps the volume the same.
    v+=uSources[i].w*(1.-r)*w*${TICK.toFixed(6)};
    foam+=uFoam[i]*w*${TICK.toFixed(6)};
  }
  v*=${Math.exp(-TICK / 7).toFixed(6)};
  h=(h+v*${TICK.toFixed(6)})*${Math.exp(-TICK / 9).toFixed(6)};
  // Steep crests break.
  float slope=length(vec2(H(1,0)-H(-1,0),H(0,1)-H(0,-1)))/${(2 * this.cell).toFixed(2)};
  foam+=smoothstep(.34,.80,slope)*${(TICK * 2.2).toFixed(6)};
  foam=min(1.4,foam*${Math.exp(-TICK / 3.4).toFixed(6)});
  // Waves run out before the border and stand against the shore.
  vec2 edge=min(cell,float(N)-1.-cell)/float(N);
  float open=smoothstep(0.,.10,min(edge.x,edge.y));
  h*=mix(.90,1.,open);v*=mix(.90,1.,open);foam*=mix(.94,1.,open);
  float ground=groundHeight(landscapeAt(uCorner+here));
  if(ground>1.)h=v=0.;
  gl_FragColor=vec4(clamp(h,-3.,3.),clamp(v,-12.,12.),foam,1.);
}`,
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }
  get texture() {
    return this.targets[0].texture;
  }
  get texel() {
    return 1 / this.cells;
  }
  /** For the startup compile. */
  get program() {
    return { scene: this.scene, camera: this.camera, target: this.targets[1] };
  }
  /** Presses on the water around a point for one tick. `push` is an acceleration in m/s^2, down when
   * negative, and `foam` the coverage it adds per second. */
  press(x: number, z: number, radius: number, push: number, foam = 0) {
    if (this.count === SOURCES) return;
    this.sources[this.count].set(x, z, radius, push);
    this.foam[this.count++] = foam;
    this.calm = 0;
  }
  /** Called once per physics tick, for the solver to catch up with in the next frame. */
  tick() {
    this.steps++;
    this.calm += TICK;
  }
  clear() {
    this.corner.set(NaN, NaN);
    this.calm = Infinity;
    this.count = this.steps = 0;
    this.frame.w = 0;
  }
  /** Runs the steps the physics took since the last frame, up to three of them. */
  update(renderer: T.WebGLRenderer, x: number, z: number, heading: number) {
    const steps = this.steps;
    this.steps = 0;
    if (this.calm > SETTLE_SECONDS) {
      this.count = 0;
      if (this.frame.w) this.clear();
      return;
    }
    if (!steps) return;
    const { uniforms } = this.material;
    // The square trails the aircraft, because that is where its wake is.
    const lead = -0.24 * this.frame.z;
    const snap = (v: number) =>
      Math.round((v - this.frame.z / 2) / this.cell) * this.cell;
    const cx = snap(x + Math.sin(heading) * lead),
      cz = snap(z - Math.cos(heading) * lead);
    const shift = uniforms.uShift.value as T.Vector2;
    shift.set(
      Math.round((cx - this.corner.x) / this.cell),
      Math.round((cz - this.corner.y) / this.cell),
    );
    const cut =
      !Number.isFinite(shift.x + shift.y) ||
      Math.max(Math.abs(shift.x), Math.abs(shift.y)) > this.cells;
    this.corner.set(cx, cz);
    for (let i = 0; i < this.count; i++) {
      this.sources[i].x -= cx;
      this.sources[i].y -= cz;
    }
    const previous = renderer.getRenderTarget();
    if (cut) {
      uniforms.uReset.value = 1;
      this.pass(renderer);
      uniforms.uReset.value = 0;
      shift.set(0, 0);
    }
    for (let i = 0; i < Math.min(steps, 3); i++) {
      // The sources are already one tick's impulse each, so only the first step takes them.
      uniforms.uCount.value = i ? 0 : this.count;
      this.pass(renderer);
      shift.set(0, 0);
    }
    renderer.setRenderTarget(previous);
    this.count = 0;
    this.frame.set(cx, cz, this.frame.z, 1);
  }
  private pass(renderer: T.WebGLRenderer) {
    this.material.uniforms.uState.value = this.targets[0].texture;
    renderer.setRenderTarget(this.targets[1]);
    renderer.render(this.scene, this.camera);
    this.targets.reverse();
  }
}
