import * as T from "three";
import { noiseGLSL } from "../glsl";
import { terrainHeight } from "../inlet/terrain";
import { gridPoint, hash, smoothstep } from "../math";

/** The square of land the falls are traced over, in metres and in cells. */
export const EXTENT = 11800;
export const CELLS = 236;
const STEP = EXTENT / (CELLS - 1);
const MAX_STREAMS = 240;
/** Falls kept apart by at least this many cells, so a cliff carries a few that read as water. */
const SPACING = 2;
/** Where the hillside gives water in dry weather too. Each spring is beside a fall that reaches the water
 * without joining another, crossing a hollow or running straight for long. */
const SPRINGS = [
  [-2460, -2970],
  [980, -3790],
  [-2230, -1930],
  [-2130, -3740],
  [2490, 1180],
];

/** Where rain that lands on each cell drains to, and how many cells drain through it. */
interface Drainage {
  heights: Float32Array;
  /** The next cell downhill, or -1 at the water. */
  receiver: Int32Array;
  area: Float32Array;
}

/** Floods the land upward from the sea with a priority queue (Barnes, Lehman and Mulla, 2014). Every
 * cell is reached first from its lowest outlet, so each one has a way down and no hollow traps water.
 * Walking the cells back in reverse then adds up the land that drains through each. */
export function drainage(heights: Float32Array, n: number): Drainage {
  const receiver = new Int32Array(n * n).fill(-2);
  const order = new Int32Array(n * n);
  const level = new Float32Array(n * n);
  const heap: number[] = [];
  const push = (i: number) => {
    let k = heap.push(i) - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (level[heap[up]] <= level[i]) break;
      heap[k] = heap[up];
      k = up;
    }
    heap[k] = i;
  };
  const pop = () => {
    const top = heap[0],
      last = heap.pop()!;
    if (!heap.length) return top;
    let k = 0;
    for (;;) {
      let child = 2 * k + 1;
      if (child >= heap.length) break;
      if (
        child + 1 < heap.length &&
        level[heap[child + 1]] < level[heap[child]]
      )
        child++;
      if (level[heap[child]] >= level[last]) break;
      heap[k] = heap[child];
      k = child;
    }
    heap[k] = last;
    return top;
  };
  for (let i = 0; i < n * n; i++) {
    const x = i % n,
      z = Math.floor(i / n);
    if (heights[i] <= 0 || x === 0 || z === 0 || x === n - 1 || z === n - 1) {
      receiver[i] = -1;
      level[i] = heights[i];
      push(i);
    }
  }
  let visited = 0;
  while (heap.length) {
    const i = pop();
    order[visited++] = i;
    const x = i % n,
      z = Math.floor(i / n);
    for (let k = 0; k < 9; k++) {
      const nx = x + (k % 3) - 1,
        nz = z + Math.floor(k / 3) - 1;
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const j = nz * n + nx;
      if (receiver[j] !== -2) continue;
      receiver[j] = i;
      level[j] = Math.max(heights[j], level[i] + 1e-3);
      push(j);
    }
  }
  const area = new Float32Array(n * n).fill(1);
  for (let k = visited - 1; k >= 0; k--) {
    const i = order[k];
    if (receiver[i] >= 0) area[receiver[i]] += area[i];
  }
  return { heights, receiver, area };
}

/** Channel cells from each head down to the water, or to the stream it joins, highest heads first. */
export function traceStreams({ heights, receiver, area }: Drainage, n: number) {
  const heads: number[] = [];
  const fedBy = new Uint8Array(n * n);
  const threshold = 5;
  for (let i = 0; i < n * n; i++)
    if (area[i] >= threshold && receiver[i] >= 0) fedBy[receiver[i]] = 1;
  for (let i = 0; i < n * n; i++) {
    if (fedBy[i] || area[i] < threshold || receiver[i] < 0) continue;
    if (heights[i] < 90 || heights[i] > 1900) continue;
    heads.push(i);
  }
  const used = new Uint8Array(n * n);
  const streams: number[][] = [];
  // Taller falls first: they are the ones seen from the water.
  heads.sort((a, b) => heights[b] - heights[a]);
  const near = new Uint8Array(n * n);
  for (const head of heads) {
    if (near[head]) continue;
    const cells = [head];
    for (let i = head; receiver[i] >= 0 && !used[i]; ) {
      i = receiver[i];
      cells.push(i);
    }
    const drop = heights[head] - heights[cells[cells.length - 1]];
    if (cells.length <= 3 || drop / (cells.length * STEP) <= 0.3) continue;
    streams.push(cells);
    for (const i of cells) used[i] = 1;
    for (const i of cells)
      for (let dz = -SPACING; dz <= SPACING; dz++)
        for (let dx = -SPACING; dx <= SPACING; dx++) {
          const j = i + dz * n + dx;
          if (j >= 0 && j < n * n) near[j] = 1;
        }
    if (streams.length === MAX_STREAMS) break;
  }
  return streams;
}

/** The fall nearest to each spring, with the cell beside it. */
function springFalls(streams: number[][], n: number) {
  const falls = new Map<number, number>();
  for (const [x, z] of SPRINGS) {
    let nearest = Infinity,
      fall = 0,
      start = 0;
    for (const [s, cells] of streams.entries())
      for (const [k, cell] of cells.entries()) {
        const at = gridPoint(cell, n, EXTENT);
        const distance = Math.hypot(at.x - x, at.z - z);
        if (distance < nearest) [nearest, fall, start] = [distance, s, k];
      }
    falls.set(fall, start);
  }
  return falls;
}

/** Waterfalls that fill while it rains and for a while after, as they do on fjord walls. The drainage
 * network says where they run and how much hillside feeds each one. A few keep a stream in dry weather. */
export async function createCascades(
  scene: T.Scene,
  surface: (x: number, z: number) => number,
  uniforms: Record<"uFlash" | "uStorm", T.IUniform>,
  pause: () => Promise<void>,
) {
  const n = CELLS;
  const heights = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const { x, z } = gridPoint(i, n, EXTENT);
    heights[i] = surface(x, z);
  }
  const network = drainage(heights, n);
  await pause();
  const streams = traceStreams(network, n);
  const springs = springFalls(streams, n);
  const center: number[] = [],
    side: number[] = [],
    water: number[] = [],
    dry: number[] = [],
    index: number[] = [],
    dryIndex: number[] = [];
  const node = (i: number) => {
    const { x, z } = gridPoint(i, n, EXTENT);
    return {
      x: x + (hash(i, 5) - 0.5) * STEP * 0.75,
      z: z + (hash(i, 9) - 0.5) * STEP * 0.75,
    };
  };
  const groundAt = (x: number, z: number) =>
    Math.max(surface(x, z), terrainHeight(x, z));
  /** Joins the last two rows of vertices with two triangles. */
  const join = (triangles: number[]) => {
    const j = center.length / 3 - 4;
    triangles.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
  };
  for (const [s, cells] of streams.entries()) {
    const nodes = cells.map(node);
    const spring = springs.get(s) ?? Infinity;
    const points: {
      x: number;
      y: number;
      z: number;
      area: number;
      cell: number;
    }[] = [];
    // A quadratic B-spline through the cell midpoints rounds off the lattice.
    for (let k = 0; k < cells.length - 1; k++) {
      const a = nodes[Math.max(0, k - 1)],
        b = nodes[k],
        c = nodes[k + 1];
      for (let t = 0; t < 1; t += 0.2) {
        const u = 1 - t;
        const x =
          0.5 * u * u * (a.x + b.x) +
          2 * u * t * b.x +
          0.5 * t * t * (b.x + c.x);
        const z =
          0.5 * u * u * (a.z + b.z) +
          2 * u * t * b.z +
          0.5 * t * t * (b.z + c.z);
        const y = groundAt(x, z) + 1.2;
        if (y > 1.3 || k < cells.length - 3)
          points.push({
            x,
            y: Math.max(y, 0.5),
            z,
            area: network.area[cells[k]],
            cell: k,
          });
      }
    }
    if (points.length < 6) continue;
    let along = hash(s, 31) * 400,
      travelled = 0,
      // Metres on the map, which set how wide the stream has grown.
      sinceSpring = 0,
      across = { x: 0, z: 0 };
    const row = (
      p: { x: number; y: number; z: number },
      width: number,
      steep: number,
      stream: number,
    ) => {
      for (const edge of [-1, 1]) {
        center.push(p.x, p.y, p.z);
        side.push(across.x * edge, across.z * edge, width, edge);
        water.push(along, steep, travelled / 2600, hash(s, 77));
        dry.push(stream);
      }
    };
    const streamWidth = () => 3.5 + 0.48 * Math.sqrt(sinceSpring / 16);
    for (let k = 0; k < points.length; k++) {
      const p = points[k],
        next = points[Math.min(points.length - 1, k + 1)],
        prev = points[Math.max(0, k - 1)];
      const dx = next.x - prev.x,
        dz = next.z - prev.z,
        run = Math.hypot(dx, dz) || 1;
      const steep = smoothstep(0.35, 1.1, (prev.y - next.y) / run);
      const width = Math.min(
        11 + 4 * hash(k, s + 3),
        (1.6 + Math.sqrt(p.area) * 0.95) *
          (0.45 + 1.15 * hash(s, 13) ** 2) *
          (0.3 + 0.7 * smoothstep(0, 12, k)) *
          // Falling water spreads into spray.
          (1 + 1.3 * steep) *
          (0.75 + 0.5 * hash(k, s)),
      );
      if (k) {
        const length = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
        along += length;
        travelled += length;
        if (prev.cell >= spring)
          sinceSpring += Math.hypot(p.x - prev.x, p.z - prev.z);
      }
      across = { x: -dz / run, z: dx / run };
      const flows = p.cell >= spring;
      if (flows && !sinceSpring) {
        // The fall runs on past the spring. The stream starts there, at a width of its own.
        if (k) {
          row(p, width, steep, 0);
          join(index);
        }
        row(p, width, steep, streamWidth());
      } else {
        row(p, width, steep, flows ? streamWidth() : 0);
        if (k) join(index);
        if (flows) join(dryIndex);
      }
    }
    if (spring !== Infinity) {
      // The curve stops short of the last cell, which is in the water. The stream goes on until it is there.
      const from = points[points.length - 1],
        to = gridPoint(cells[cells.length - 1], n, EXTENT),
        gap = Math.hypot(to.x - from.x, to.z - from.z),
        steps = Math.ceil(gap / 10),
        stride = gap / steps;
      row(from, 0, 0, streamWidth());
      across = { x: -(to.z - from.z) / gap, z: (to.x - from.x) / gap };
      for (let k = 1; k <= steps; k++) {
        const x = from.x + ((to.x - from.x) * k) / steps,
          z = from.z + ((to.z - from.z) * k) / steps,
          ground = groundAt(x, z);
        along += stride;
        sinceSpring += stride;
        row({ x, y: Math.max(ground + 1.2, 0.5), z }, 0, 0, streamWidth());
        join(index);
        join(dryIndex);
        if (ground <= 0) break;
      }
    }
    if (s % 60 === 59) await pause();
  }
  // Spray hangs where a big stream drops steeply, and where one meets the inlet.
  const mist: number[] = [];
  for (const [s, cells] of streams.entries()) {
    const size = Math.sqrt(network.area[cells[cells.length - 1]]);
    for (let k = 2; k < cells.length; k += 2) {
      const from = node(cells[k - 2]),
        to = node(cells[k]);
      const y = Math.max(0, surface(to.x, to.z));
      const drop = Math.max(0, surface(from.x, from.z)) - y;
      const foot = k >= cells.length - 2 && y < 40;
      if (drop / (2 * STEP) < 0.8 && !foot) continue;
      if (mist.length < 4 * 700)
        mist.push(
          to.x,
          y + 12,
          to.z,
          (24 + size * 5.5) * (0.7 + 0.6 * hash(s, k)),
        );
    }
  }
  const spray = new T.InstancedBufferGeometry();
  spray.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  spray.setIndex([0, 1, 2, 0, 2, 3]);
  spray.setAttribute(
    "puff",
    new T.InstancedBufferAttribute(new Float32Array(mist), 4),
  );
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(center, 3));
  geometry.setAttribute("side", new T.Float32BufferAttribute(side, 4));
  geometry.setAttribute("water", new T.Float32BufferAttribute(water, 4));
  geometry.setAttribute("dry", new T.Float32BufferAttribute(dry, 1));
  // In dry weather only the streams are drawn, from the same vertices.
  const dryGeometry = new T.BufferGeometry();
  Object.assign(dryGeometry.attributes, geometry.attributes);
  geometry.setIndex(index);
  dryGeometry.setIndex(dryIndex);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    // The ribbon lies on ground that is coarser far away, so pull it a little toward the camera.
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
    uniforms: {
      ...uniforms,
      uTime: { value: 0 },
      uDischarge: { value: 0 },
      uSurvey: { value: 0 },
      uWatered: { value: 0 },
    },
    vertexShader: `
attribute vec4 side,water;attribute float dry;
uniform float uDischarge,uSurvey;
varying vec4 vWater;varying vec3 vWorld;varying float vAcross,vFlow,vThin,vDry;
void main(){
  // Water takes time to come down the hill, and small catchments run dry first.
  float reach=uDischarge-water.z*.22-water.w*.30;
  vFlow=smoothstep(.02,.42,reach);
  vec3 p=position;
  float range=distance(cameraPosition,p);
  float width=side.z*(.45+.85*vFlow)*(1.-.62*uSurvey);
  if(dry>0.)width=mix(dry,width,vFlow);
  float shown=max(width,range*.00085);
  vThin=width/shown;
  p.xz+=side.xy*shown;
  p+=normalize(cameraPosition-p)*min(9.,range*.0035);
  vWater=water;vWorld=p;vAcross=side.w;
  vDry=dry>0.?1.-vFlow:0.;
  gl_Position=vFlow<=0.&&dry<=0.?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p,1.);
}`,
    fragmentShader: `
uniform float uTime,uFlash,uStorm,uWatered;
varying vec4 vWater;varying vec3 vWorld;varying float vAcross,vFlow,vThin,vDry;
${noiseGLSL}
void main(){
  float fall=vWater.x-uTime*mix(9.,26.,vWater.y);
  float threads=noise2(vec2(vAcross*2.6+vWater.w*40.,fall*.035));
  float beads=noise2(vec2(vAcross*5.,fall*.16));
  float edge=1.-smoothstep(.45,1.,abs(vAcross)+.35*(threads-.5));
  float white=mix(.35,1.,vWater.y)*(.45+.55*threads)+.35*beads*vWater.y;
  vec3 c=mix(vec3(.16,.25,.29),vec3(.80,.90,.97),clamp(white,0.,1.));
  c*=mix(1.,.62,uStorm)*(1.+1.6*uFlash);
  float alpha=edge*vFlow*vThin*mix(.45,.92,vWater.y)*(.55+.45*threads);
  if(vDry>0.){
    // The stream of dry weather gives way to the fall as the water rises.
    float bank=vAcross*.5+.5;
    float foam=pow(.5+.5*sin(vWater.x*.12-uTime*3.+sin(bank*22.)),5.);
    vec3 stream=mix(vec3(.13,.41,.43),vec3(.78,.88,.82),foam*.6);
    stream=mix(stream,vec3(.43,.60,.65),1.-exp(-distance(cameraPosition,vWorld)*.00005));
    float calm=smoothstep(0.,.2,bank)*(1.-smoothstep(.8,1.,bank))*(.7+uWatered*.25)*(1.-smoothstep(600.,1100.,vWorld.y))*vThin*vDry;
    c=mix(c,stream,calm/max(alpha+calm,1e-4));
    alpha+=calm;
  }
  gl_FragColor=vec4(c,alpha);
}`,
  });
  const mesh = new T.Mesh(geometry, material);
  const puffs = new T.Mesh(
    spray,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...uniforms,
        uTime: material.uniforms.uTime,
        uDischarge: material.uniforms.uDischarge,
      },
      vertexShader: `
attribute vec4 puff;uniform float uTime,uDischarge;
varying vec2 vAt;varying float vShown,vSeed;
void main(){
  vSeed=fract(puff.x*.137+puff.z*.071);
  vec3 p=puff.xyz;
  float breath=.5+.5*sin(uTime*.45+vSeed*40.);
  float size=puff.w*(.85+.3*breath);
  p.y+=size*(.35+.2*breath);
  vec4 view=viewMatrix*vec4(p,1.);
  vShown=smoothstep(.15,.8,uDischarge)*smoothstep(60.,260.,-view.z)*min(1.,900./max(1.,-view.z)+.35);
  view.xy+=position.xy*size*vec2(1.,1.25);
  // Stand a little in front of the cliff behind it.
  view.z+=size*.6;
  vAt=position.xy;
  gl_Position=vShown<.01?vec4(2.,2.,2.,1.):projectionMatrix*view;
}`,
      fragmentShader: `
uniform float uTime,uFlash,uStorm;varying vec2 vAt;varying float vShown,vSeed;
${noiseGLSL}
void main(){
  vec2 q=vAt*1.7+vSeed*50.+vec2(uTime*.10,-uTime*.26);
  float wisps=noise2(q)*.6+noise2(q*2.6)*.4;
  float a=(1.-smoothstep(.1,1.,length(vAt)+.55*(wisps-.5)))*(.35+.9*wisps);
  vec3 c=mix(vec3(.62,.60,.60),vec3(.30,.38,.46),uStorm)*(1.+1.5*uFlash);
  gl_FragColor=vec4(c,a*vShown*.34);
}`,
    }),
  );
  puffs.frustumCulled = false;
  puffs.renderOrder = 2;
  mesh.add(puffs);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const dryMesh = new T.Mesh(dryGeometry, material);
  dryMesh.frustumCulled = false;
  scene.add(mesh, dryMesh);
  return {
    /** `delivered` is the water the visitor has dropped, which makes the streams a little stronger. */
    update(time: number, discharge: number, survey: number, delivered: number) {
      material.uniforms.uSurvey.value = survey;
      puffs.visible = survey < 0.3;
      material.uniforms.uTime.value = time;
      material.uniforms.uDischarge.value = discharge;
      material.uniforms.uWatered.value = Math.min(1, delivered / 5000);
      mesh.visible = discharge > 0.02;
      dryMesh.visible = !mesh.visible;
    },
  };
}
