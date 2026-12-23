import test from "node:test";
import assert from "node:assert/strict";
import {
  airy,
  halfFloats,
  descartes,
  rainbowTable,
  waterIndex,
  RAINBOW_MAX_DEG,
  RAINBOW_MIN_DEG,
  RAINBOW_SAMPLES,
} from "../src/simulation/sky/rainbow";

const degrees = (radians: number) => (radians * 180) / Math.PI;

test("the Airy function matches tabulated values on both sides of its turning point", () => {
  // Reference values from the Maclaurin series summed in 80-digit decimal arithmetic.
  // -12 exercises the asymptotic branch; -9 is the series at its edge.
  for (const [x, expected] of [
    [0, 0.3550280539],
    [1, 0.1352924163],
    [2, 0.0349241304],
    [-5, 0.350761009],
    [-9, -0.0221337215],
    [-12, -0.0665551751],
  ])
    assert.ok(Math.abs(airy(x) - expected) < 2e-5, `Ai(${x}) = ${airy(x)}`);
});

test("Descartes rays put violet inside red in the primary bow and outside it in the secondary", () => {
  const red = waterIndex(700),
    violet = waterIndex(400);
  const primary = [
    degrees(descartes(red, 1).angle),
    degrees(descartes(violet, 1).angle),
  ];
  const secondary = [
    degrees(descartes(red, 2).angle),
    degrees(descartes(violet, 2).angle),
  ];
  assert.ok(
    primary[0] > 42 && primary[0] < 42.6,
    `red primary at ${primary[0]}°`,
  );
  assert.ok(
    primary[1] > 40.3 && primary[1] < 41,
    `violet primary at ${primary[1]}°`,
  );
  assert.ok(
    secondary[0] > 50 && secondary[0] < 50.6,
    `red secondary at ${secondary[0]}°`,
  );
  assert.ok(
    secondary[1] > 53.2 && secondary[1] < 54,
    `violet secondary at ${secondary[1]}°`,
  );
  // Polarisation-resolved Fresnel losses at the Descartes angle, chained through the drop for s and p
  // light separately and then averaged. Averaging the reflectances first gives 0.0510 and 0.0177.
  assert.ok(Math.abs(descartes(red, 1).throughput - 0.04573586) < 1e-7);
  assert.ok(Math.abs(descartes(red, 2).throughput - 0.0195015) < 1e-7);
});

test("the radiance table shows both bows in reversed order with a dark band between them", () => {
  const table = rainbowTable();
  assert.equal(table.length, 256 * 4, "256 RGBA texels");
  const at = (deg: number) => {
    const i = Math.round(
      ((deg - RAINBOW_MIN_DEG) / (RAINBOW_MAX_DEG - RAINBOW_MIN_DEG)) *
        (RAINBOW_SAMPLES - 1),
    );
    return [table[i * 4], table[i * 4 + 1], table[i * 4 + 2]];
  };
  const peak = (channel: number, from: number, to: number) => {
    let best = from;
    for (let d = from; d <= to; d += 0.05)
      if (at(d)[channel] > at(best)[channel]) best = d;
    return best;
  };
  const luminance = ([r, g, b]: number[]) =>
    0.2126 * r + 0.7152 * g + 0.0722 * b;
  const primaryRed = peak(0, 38, 45),
    primaryBlue = peak(2, 38, 45),
    secondaryRed = peak(0, 48, 56),
    secondaryBlue = peak(2, 48, 56);
  assert.ok(
    primaryRed > primaryBlue,
    `primary red ${primaryRed}°, blue ${primaryBlue}°`,
  );
  assert.ok(
    secondaryBlue > secondaryRed,
    `secondary red ${secondaryRed}°, blue ${secondaryBlue}°`,
  );
  const band = luminance(at(46.5));
  const inside = luminance(at(38));
  assert.ok(band < 0.01, `Alexander's band ${band}`);
  assert.ok(
    inside > 5 * band,
    "sky inside the primary bow is brighter than the band",
  );
  assert.ok(
    luminance(at(secondaryRed)) < luminance(at(primaryRed)),
    "the secondary bow is the fainter",
  );
  assert.ok(
    band < 0.1 * luminance(at(secondaryRed)),
    "the band is darker than the secondary bow",
  );
  // Airy amplitude scales as curvature^(-1/3), so the tighter secondary peaks near 0.14 of the primary.
  // Without that factor it would be about 0.47.
  const brightest = (from: number, to: number) => {
    let best = 0;
    for (let d = from; d <= to; d += 0.05)
      best = Math.max(best, luminance(at(d)));
    return best;
  };
  const ratio = brightest(48, 56) / brightest(38, 45);
  assert.ok(ratio > 0.1 && ratio < 0.2, `secondary to primary peak ${ratio}`);
  for (const v of table) assert.ok(Number.isFinite(v) && v >= 0);
  const rgb = table.filter((_, i) => i % 4 !== 3);
  assert.equal(Math.max(...rgb), 1, "the brightest channel is 1");
});

test("the worker packs the table into the nearest half-precision values", () => {
  const decode = (h: number) => {
    const exponent = (h >> 10) & 0x1f,
      fraction = h & 0x3ff;
    return exponent
      ? 2 ** (exponent - 15) * (1 + fraction / 1024)
      : 2 ** -14 * (fraction / 1024);
  };
  const values = Float32Array.from({ length: 4000 }, (_, i) => (i / 3999) ** 3);
  const packed = halfFloats(values);
  assert.equal(packed.length, values.length);
  for (const h of packed) assert.ok(h <= 0x3c00, `${h} is beyond 1.0`);
  // Halfway between 1.0 (0x3c00) and the next half (0x3c01), ties round up.
  assert.equal(halfFloats(Float32Array.of(1 + 2 ** -11))[0], 0x3c01);
  packed.forEach((h, i) => {
    const error = Math.abs(decode(h) - values[i]);
    for (const neighbour of [h - 1, h + 1])
      if (neighbour >= 0 && neighbour < 0x7c00)
        assert.ok(
          error <= Math.abs(decode(neighbour) - values[i]),
          `${values[i]} -> ${h}`,
        );
  });
});
