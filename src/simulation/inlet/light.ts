import { HemisphereLight, Vector3 } from "three";
import { smoothstep } from "../math";

export const inletSun = new Vector3(-0.14, 0.17, -1).normalize();

export const inletMoon = new Vector3(-0.065, 0.245, -1).normalize();

/** How thickly the haze gathers with distance, in the exponent of the scene's fog. */
export const HAZE_DENSITY = 0.000024;

/** Colors and strengths of the light, by day and by night. */
export const DAY = {
  sun: 0xffd39a,
  sunlight: 3.7,
  skylight: 1.02,
  haze: 0x9ba8af,
};
export const NIGHT = {
  sun: 0xbad1ff,
  sunlight: 1.75,
  skylight: 0.57,
  haze: 0x495b77,
};

/** Light from the open sky, and from the ground beneath it. */
export function createSkylight(strength: number) {
  const light = new HemisphereLight(0xc1d5e8, 0x42574c, strength);
  light.position.set(-0.62, 1, 0.25);
  return light;
}

/** How strongly the clear sky is reflected by what it shines on. */
export const SKY_STRENGTH = 0.8;

export const EXPOSURE = 0.94;

/** Fraction of the sun's angular halo that clears the ridgeline. `height` is asked out to `edge` metres
 * from the middle of the inlet. */
export function sunlightVisibility(
  eye: Vector3,
  height: (x: number, z: number) => number,
  edge: number,
) {
  const radius = 0.028;
  let clearance = radius;
  for (let t = 16; ; t += Math.min(96, 14 + t * 0.026)) {
    const x = eye.x + t * inletSun.x;
    const z = eye.z + t * inletSun.z;
    if (Math.abs(x) > edge || Math.abs(z) > edge) break;
    const slope = (eye.y - height(x, z)) / t + inletSun.y;
    if (slope <= -radius) return 0;
    clearance = Math.min(clearance, slope);
  }
  return smoothstep(-radius, radius, clearance);
}

/** How much sun comes through the clouds to a point. The gap drifts, and lights ground, trees, water and
 * air alike. */
export const sunlightGLSL = `
float sunlightAt(vec3 point, vec3 sun, float time) {
  vec2 ground = point.xz - point.y * sun.xz / sun.y;
  float edge = ground.x - .27 * ground.y - 630.
             + 270. * sin(ground.y * .00064 + time * .0018);
  float opening = 1. - smoothstep(240., 1420., abs(edge));
  float fringe = 1. - smoothstep(80., 410., abs(edge + 1620.));
  return min(1., opening + .48 * fringe);
}
`;
