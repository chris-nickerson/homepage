/** Rainbow radiance from Airy theory, integrated over wavelength, drop size and the solar disk.
 *
 * The table is indexed by the angle between a view ray and the antisolar point.
 * Shaders read one texel per ray; all of the optics happen here, once.
 */

export const RAINBOW_MIN_DEG = 30;
export const RAINBOW_MAX_DEG = 60;
export const RAINBOW_SAMPLES = 256;

const DEG = Math.PI / 180;
const SUN_RADIUS = 0.266 * DEG;

/** Airy function Ai(x). */
export function airy(x: number) {
  if (x > 9) return 0;
  if (x < -9) {
    const z = -x,
      zeta = (2 / 3) * z ** 1.5,
      phase = zeta + Math.PI / 4;
    return (
      (Math.sin(phase) - (5 / (72 * zeta)) * Math.cos(phase)) /
      (Math.sqrt(Math.PI) * z ** 0.25)
    );
  }
  const x3 = x * x * x;
  let f = 1,
    g = x,
    tf = 1,
    tg = x;
  for (let k = 1; k < 60; k++) {
    tf *= x3 / ((3 * k - 1) * (3 * k));
    tg *= x3 / (3 * k * (3 * k + 1));
    f += tf;
    g += tg;
    if (Math.abs(tf) + Math.abs(tg) < 1e-17 * (Math.abs(f) + Math.abs(g)))
      break;
  }
  return 0.355028053887817239 * f - 0.258819403792806798 * g;
}

/** Fresh water near 15 °C (Quan and Fry, 1995), wavelength in nanometres. */
export function waterIndex(nm: number) {
  const t = 15;
  return (
    1.31405 -
    2.02e-6 * t * t +
    (15.868 - 0.00423 * t) / nm -
    4382 / (nm * nm) +
    1.1455e6 / (nm * nm * nm)
  );
}

/** CIE 1931 2° observer, multi-lobe fit by Wyman, Sloan and Shirley (2013). */
function lobe(nm: number, mu: number, below: number, above: number) {
  const t = (nm - mu) / (nm < mu ? below : above);
  return Math.exp(-0.5 * t * t);
}
function cie(nm: number): [number, number, number] {
  return [
    1.056 * lobe(nm, 599.8, 37.9, 31.0) +
      0.362 * lobe(nm, 442.0, 16.0, 26.7) -
      0.065 * lobe(nm, 501.1, 20.4, 26.2),
    0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1),
    1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8),
  ];
}

/** Relative solar spectral radiance, a 5778 K blackbody. */
function sunlight(nm: number) {
  const m = nm * 1e-9;
  return 1 / (m ** 5 * (Math.exp(0.014388 / (m * 5778)) - 1));
}

/** Fresnel reflectance of each polarisation at a water surface, the same from inside or outside. */
function reflectance(cosI: number, cosT: number, n: number) {
  const s = (cosI - n * cosT) / (cosI + n * cosT),
    p = (n * cosI - cosT) / (n * cosI + cosT);
  return [s * s, p * p];
}

/** Descartes ray for `reflections` internal bounces: its angle from the antisolar point,
 * the curvature of that angle against impact parameter, and its Fresnel throughput. */
export function descartes(n: number, reflections: number) {
  const k = reflections;
  const cosI = Math.sqrt((n * n - 1) / (k * (k + 2)));
  const x0 = Math.sqrt(1 - cosI * cosI);
  // Angle from the antisolar point; the primary bow is a maximum, the secondary a minimum.
  const angle = (x: number) =>
    k === 1
      ? 4 * Math.asin(x / n) - 2 * Math.asin(x)
      : Math.PI + 2 * Math.asin(x) - 6 * Math.asin(x / n);
  const h = 1e-4;
  const curvature =
    Math.abs(angle(x0 + h) - 2 * angle(x0) + angle(x0 - h)) / (2 * h * h);
  const cosT = Math.sqrt(1 - (x0 / n) ** 2);
  // Each polarisation crosses the drop separately; unpolarised sunlight is their average.
  const throughput =
    reflectance(cosI, cosT, n).reduce((a, r) => a + (1 - r) ** 2 * r ** k, 0) /
    2;
  return { angle: angle(x0), curvature, throughput };
}

/** Linear sRGB radiance, `RAINBOW_SAMPLES` RGBA texels from `RAINBOW_MIN_DEG` to `RAINBOW_MAX_DEG`.
 * The brightest channel is 1 and sunlight is white, so a renderer applies its own sun colour and brightness. */
export function rainbowTable() {
  const table = new Float32Array(RAINBOW_SAMPLES * 4);
  // A light shower's drops: log-normal in radius about 0.45 mm, sampled on a log scale.
  // A continuum of sizes washes out supernumeraries away from the bow, as in real rain.
  const drops = Array.from({ length: 12 }, (_, i) => {
    const radius = 0.0002 * 6 ** (i / 11),
      spread = Math.log(radius / 0.00045) / 0.45;
    return { radius, weight: Math.exp(-0.5 * spread * spread) };
  });
  // Running integral of Ai²(-z). A box of the solar disk averages from its two ends, so fringes
  // finer than the box still average out rather than alias, however large the drops.
  const zMin = -9,
    zStep = 0.01,
    zCount = 12000,
    zMax = zMin + (zCount - 1) * zStep;
  const integral = new Float64Array(zCount);
  let previous = airy(-zMin) ** 2;
  for (let i = 1; i < zCount; i++) {
    const next = airy(-(zMin + i * zStep)) ** 2;
    integral[i] = integral[i - 1] + 0.5 * (previous + next) * zStep;
    previous = next;
  }
  const cumulative = (z: number) => {
    if (z <= zMin) return 0;
    // Beyond the table Ai²(-z) averages 1/(2π√z).
    if (z >= zMax)
      return integral[zCount - 1] + (Math.sqrt(z) - Math.sqrt(zMax)) / Math.PI;
    const f = (z - zMin) / zStep,
      i = Math.floor(f);
    return integral[i] + (integral[i + 1] - integral[i]) * (f - i);
  };
  // The solar disk as seven equal-width boxes weighted by its chord.
  const boxes = 7,
    boxWidth = (2 * SUN_RADIUS) / boxes;
  const chord = Array.from({ length: boxes }, (_, j) =>
    Math.sqrt(1 - ((2 * (j + 0.5)) / boxes - 1) ** 2),
  );
  const chordTotal = chord.reduce((a, w) => a + w, 0);
  const edges = new Float64Array(boxes + 1);
  const white = [0, 0, 0];
  const xyz = new Float64Array(RAINBOW_SAMPLES * 3);
  const radiance = new Float64Array(RAINBOW_SAMPLES);
  for (let nm = 380; nm <= 720; nm += 10) {
    const [cx, cy, cz] = cie(nm);
    const light = sunlight(nm);
    white[0] += cx * light;
    white[1] += cy * light;
    white[2] += cz * light;
    const n = waterIndex(nm);
    radiance.fill(0);
    for (const reflections of [1, 2]) {
      const bow = descartes(n, reflections);
      // Light exists inside the primary maximum and outside the secondary minimum.
      const side = reflections === 1 ? 1 : -1;
      for (const { radius, weight } of drops) {
        const scale =
          ((2 * Math.PI * radius) / (nm * 1e-9)) ** (2 / 3) /
          Math.cbrt(bow.curvature);
        // The Airy integral is 2πα·Ai(-z) with α = (a²/kc)^(1/3); across the ring it gives a peak
        // radiance of a^(7/3)·λ^(-1/3)·c^(-2/3). The tighter secondary curvature makes it the fainter bow.
        const strength =
          (weight *
            radius ** (7 / 3) *
            (nm * 1e-9) ** (-1 / 3) *
            bow.curvature ** (-2 / 3) *
            bow.throughput *
            light) /
          (chordTotal * boxWidth * scale);
        for (let i = 0; i < RAINBOW_SAMPLES; i++) {
          const theta =
            (RAINBOW_MIN_DEG +
              ((RAINBOW_MAX_DEG - RAINBOW_MIN_DEG) * i) /
                (RAINBOW_SAMPLES - 1)) *
            DEG;
          for (let e = 0; e <= boxes; e++)
            edges[e] = cumulative(
              side * (bow.angle - theta - (e * boxWidth - SUN_RADIUS)) * scale,
            );
          let disk = 0;
          for (let j = 0; j < boxes; j++)
            disk += chord[j] * Math.abs(edges[j] - edges[j + 1]);
          radiance[i] += strength * disk;
        }
      }
    }
    for (let i = 0; i < RAINBOW_SAMPLES; i++) {
      xyz[i * 3] += cx * radiance[i];
      xyz[i * 3 + 1] += cy * radiance[i];
      xyz[i * 3 + 2] += cz * radiance[i];
    }
  }
  const toRGB = (x: number, y: number, z: number) => [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ];
  const sunRGB = toRGB(white[0], white[1], white[2]);
  for (let i = 0; i < RAINBOW_SAMPLES; i++) {
    const rgb = toRGB(xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]).map(
      (v, c) => v / sunRGB[c],
    );
    // Spectral colours fall outside sRGB.
    const lift = Math.max(0, -Math.min(...rgb));
    for (let c = 0; c < 3; c++) table[i * 4 + c] = rgb[c] + lift;
    table[i * 4 + 3] = 1;
  }
  let peak = 0;
  for (let i = 0; i < table.length; i++)
    if (i % 4 !== 3) peak = Math.max(peak, table[i]);
  for (let i = 0; i < table.length; i++) if (i % 4 !== 3) table[i] /= peak;
  return table;
}

const bits = new Float32Array(1),
  word = new Uint32Array(bits.buffer);
/** IEEE 754 half-precision words for a half-float texture: nearest for the table's finite,
 * non-negative values, with ties rounding up. */
export function halfFloats(values: Float32Array) {
  const out = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) {
    bits[0] = values[i];
    const x = word[0],
      sign = (x >>> 16) & 0x8000,
      exponent = ((x >>> 23) & 0xff) - 112,
      mantissa = x & 0x7fffff;
    if (exponent >= 31) out[i] = sign | 0x7c00;
    else if (exponent > 0)
      out[i] = sign | ((exponent << 10) + ((mantissa + 0x1000) >> 13));
    else if (exponent > -11)
      out[i] =
        sign | ((((mantissa | 0x800000) >> (1 - exponent)) + 0x1000) >> 13);
    else out[i] = sign;
  }
  return out;
}
