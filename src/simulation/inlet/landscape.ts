import { ValleyWind } from "./valley-wind";
import * as T from "three";
import { inletSun } from "./light";
import { groves } from "./groves";
import { terrainHeight, WORLD_SIZE } from "./terrain";
import { clamp, fbm, gridPoint, smoothstep } from "../math";

function forestDensity(x: number, z: number, y: number) {
  let clearing = 1;
  for (const g of groves) {
    const edge = g.radius * 1.32;
    if (Math.abs(x - g.x) >= edge || Math.abs(z - g.z) >= edge) continue;
    clearing = Math.min(
      clearing,
      smoothstep(g.radius * 0.92, edge, Math.hypot(x - g.x, z - g.z)),
    );
  }
  const patches = fbm(x * 0.0021 + 71, z * 0.0021 - 19, 3);
  return (
    clearing * smoothstep(0.27, 0.61, patches) * (1 - smoothstep(540, 1040, y))
  );
}

function coverOnSlope(density: number, y: number, slope: number) {
  return density * (1 - smoothstep(0.24, 0.64, slope)) * smoothstep(6, 35, y);
}

function forestCover(x: number, z: number, y: number, slope: number) {
  return coverOnSlope(forestDensity(x, z, y), y, slope);
}

export function canPlantTree(x: number, z: number, y: number, roll: number) {
  const density = forestDensity(x, z, y);
  // Slope can only lower the density. Skip both terrain probes for rejected trees.
  if (roll > density) return false;
  const slope =
    Math.abs(terrainHeight(x + 12, z) - y) +
    Math.abs(terrainHeight(x, z + 12) - y);
  // On even ground that slopes along the diagonal, the two rises add up to 12 * sqrt(2), about 17, times
  // the slope.
  return roll <= coverOnSlope(density, y, slope / 17);
}

const TEXELS = 320;
/** The blue channel holds the ground from this height, in metres, to `HEIGHT_RANGE` above it. */
const LOWEST = -60;
const HEIGHT_RANGE = 180;

/** Reads the map at a point in metres, and the height of the ground from what it holds there.
 * `worldMap` reads any map whose outermost texels are centred on the edges of the world. */
export const landscapeGLSL = `
vec4 worldMap(sampler2D map,vec2 p){float n=float(textureSize(map,0).x);return texture2D(map,((p/${WORLD_SIZE}.+.5)*(n-1.)+.5)/n);}
vec4 landscapeAt(vec2 p){return worldMap(uLandscape,p);}
float groundHeight(vec4 land){return land.b*${HEIGHT_RANGE}.+(${LOWEST}.);}
`;

/** A CPU-baked map of sun shelter, forest cover, depth and wind exposure, one to a channel.
 * The terrain, trees and water all sample it. */
export function landscapeMap(seed: number) {
  const n = TEXELS,
    heights = new Float32Array(n * n),
    data = new Uint8Array(n * n * 4);
  const spacing = WORLD_SIZE / (n - 1);
  for (let i = 0; i < n * n; i++) {
    const ground = gridPoint(i, n, WORLD_SIZE);
    heights[i] = terrainHeight(ground.x, ground.z);
  }
  const wind = new ValleyWind(seed, heights, n);
  const horizontal = Math.hypot(inletSun.x, inletSun.z),
    dx = inletSun.x / horizontal,
    dz = inletSun.z / horizontal;
  const sunProbes = Array.from({ length: 36 }, (_, i) => {
    const cells = i + 1 + (i + 1) ** 2 * 0.07;
    return {
      x: dx * cells,
      z: dz * cells,
      rise: (cells * spacing * inletSun.y) / horizontal,
    };
  });
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const i = z * n + x,
        y = heights[i],
        ground = gridPoint(i, n, WORLD_SIZE);
      let highest = -30;
      for (const probe of sunProbes) {
        const xx = Math.round(x + probe.x),
          zz = Math.round(z + probe.z);
        if (xx < 0 || xx >= n || zz < 0 || zz >= n) break;
        highest = Math.max(highest, heights[zz * n + xx] - y - probe.rise);
        if (highest >= 90) break;
      }
      const slope =
        Math.hypot(
          heights[z * n + Math.min(n - 1, x + 1)] - y,
          heights[Math.min(n - 1, z + 1) * n + x] - y,
        ) / spacing;
      data[i * 4] = Math.round(smoothstep(-30, 90, highest) * 255);
      data[i * 4 + 1] = Math.round(
        forestCover(ground.x, ground.z, y, slope) * 255,
      );
      data[i * 4 + 2] = Math.round(
        clamp((y - LOWEST) / HEIGHT_RANGE, 0, 1) * 255,
      );
      data[i * 4 + 3] = wind.exposed[i];
    }
  const map = new T.DataTexture(data, n, n, T.RGBAFormat);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return { map, wind };
}
