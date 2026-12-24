/** Arithmetic and constants shared by everything. Nothing here knows about the inlet. */

/** Metres per second squared. */
export const GRAVITY = 9.81;

/** Seconds in one step of the simulation. The water's shader is built for it too. */
export const TICK = 1 / 60;

export function clamp(x: number, a: number, b: number) {
  return Math.max(a, Math.min(b, x));
}

/** Takes the edges first, as GLSL does. Three.js has one that takes them last. */
export function smoothstep(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Where point `i` of a square grid lies, counted row by row, with `n` points and `size` metres to a side
 * and the origin in the middle. */
export function gridPoint(i: number, n: number, size: number) {
  return {
    x: ((i % n) / (n - 1) - 0.5) * size,
    z: (Math.floor(i / n) / (n - 1) - 0.5) * size,
  };
}

/** A repeatable value from 0 to 1 for each pair of whole numbers. */
export function hash(x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y);
  let u = x - i,
    v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash(i, j),
    b = hash(i + 1, j),
    c = hash(i, j + 1),
    d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x: number, z: number, octaves = 5) {
  let v = 0,
    a = 0.5;
  for (let i = 0; i < octaves; i++) {
    v += noise(x, z) * a;
    x = x * 2.03 + 12.7;
    z = z * 2.03 + 4.3;
    a *= 0.5;
  }
  return v;
}

export function seededRandom(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
