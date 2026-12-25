import * as T from "three";
import { inletSun } from "../inlet/light";

export const RIPPLE_DURATION = 1.35;
/** Radii in metres. Flowers land in pairs, and the companion is a share of the first one's size. */
export const BLOSSOM = { radius: 3.35, spread: 2.1, companion: 0.56 };
/** Larger than any companion, so that only the first blossom of a pair rings the water. */
const RIPPLE_RADIUS = 3.2;

const common = `
uniform float uTime, uNight, uWaterLevel;
attribute vec4 planted;
attribute vec4 tint;
varying vec3 vColor;
mat2 turn(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}
`;

const flowerVertex =
  common +
  `
varying vec3 vWorld;
varying vec3 vDetail;
void main() {
  float part = uv.x;
  vDetail = vec3(position.xz, part);
  bool lily = planted.y <= uWaterLevel;
  float phase = tint.w * 8.;
  float age = (uTime - planted.w) * (1.23 + .16 * cos(phase));
  float sprout = smoothstep(0., .58, age);
  float open = smoothstep(.18, .94, age);
  float height = sprout * (lily ? .22 : 2.75 + .74 * sin(phase));
  float sway = sin(uTime * 1.95 + phase);
  vec2 lean = vec2(.28 * cos(phase) + .15 * sway, .25 * sin(phase));
  if (lily) lean *= .12;
  vec3 p = position;
  vColor = vec3(.061,.198,.048) * uv.y;
  if (part <= 1.) {
    float reach = length(p.xz);
    p.y += reach * (1. - open);
    p.xz *= .21 + .79 * open;
    p *= smoothstep(.035, .57, age);
    p.xy = turn((lily ? .09 : .35) * cos(phase) + sway * .047) * p.xy;
    p.xz += lean * sprout;
    p.y += height;
    if (part == 0.) {
      vColor = tint.rgb * uv.y + vec3(.21,.038,.006)*(1. - reach);
      vColor += vec3(.27,.17,.12) * smoothstep(1., 1.43, uv.y);
    } else vColor = vec3(1.48,.51,.017) * uv.y;
    vColor = mix(vColor, vec3(1.68,1.35,1.53) * pow(max(vColor,vec3(0.)), vec3(1.44)), uNight);
  } else if (part == 2.) {
    p *= lily ? sprout : 0.;
    p.y += .046 * sprout;
    vColor = vec3(.066,.202,.059) * uv.y;
  } else {
    p.xz = p.xz * sprout + lean * sprout * p.y;
    p.y *= height;
    if (part == 4. && lily) p = vec3(0.);
  }
  p.xz = turn(phase) * p.xz;
  vWorld = planted.xyz + tint.w * p;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld,1.);
}
`;

const petalVertex =
  common +
  `
varying vec3 vWorld;
void main() {
  float age = uTime - planted.w;
  float n = uv.x;
  float phase = tint.w * 15. + n * 2.4;
  float tumble = age * (5.7 + 2. * sin(phase)) + phase;
  vec3 p = position - vec3(.5, .1, 0.);
  p.xz = turn(tumble) * p.xz;
  p.xy = turn(.73 * tumble) * p.xy;
  p.yz = turn(1.27 * tumble) * p.yz;
  float fan = smoothstep(0.,1.18,age);
  vec3 drift = vec3(cos(phase), .058 * n - .39, sin(phase));
  drift += .23 * vec3(sin(tumble),cos(tumble),cos(tumble + phase));
  float size = abs(tint.w) * (.55 + .22 * cos(phase)) * (.84 + .43 * fan);
  p *= size * smoothstep(0., .09, age);
  float spin = 6.5 * age + .54 * planted.w + drift.y;
  float radius = smoothstep(0.,.59,age) * (14. + 5. * drift.x);
  drift *= 1. + fan * (3. + .63 * n);
  drift.xz += sign(tint.w) * radius * vec2(cos(spin), sin(spin));
  vWorld = planted.xyz + p + drift;
  vColor = mix(tint.rgb, vec3(1.8, .97, .33), step(14., n)) * uv.y;
  vColor *= 1.29 + uNight * .7;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld,1.);
}
`;

const litFragment = `
uniform vec3 uSun;
varying vec3 vColor, vWorld;
#ifdef BLOOM
varying vec3 vDetail;
#endif
void main() {
  vec3 normal = normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  float sun = dot(normal,uSun);
  float diffuse = .67 + .61 * max(0.,sun) + .38 * max(0.,-sun);
  #ifdef BLOOM
    vec2 uv = vDetail.xy;
    float grain = 1. - smoothstep(.013, .11, length(fwidth(uv)));
    if (vDetail.z > .5 && vDetail.z < 1.5) {
      vec2 cell = fract(uv * 14.) - .5;
      diffuse *= 1. + grain * (.44 - .94 * smoothstep(.17,.5,length(cell)));
    } else if (vDetail.z < 2.5) {
      float azimuth = atan(uv.y, uv.x);
      float veins = cos(azimuth * (vDetail.z > 1.5 ? 15. : 63.));
      diffuse *= 1. + grain * .16 * veins;
    }
  #endif
  gl_FragColor = vec4(diffuse * vColor, 1.);
}
`;

const pollenVertex =
  common +
  `
varying vec2 vUv;
void main() {
  float age = uTime - planted.w;
  float n = uv.x;
  float phase = tint.w * 10. + n * 2.4;
  float wave = sin(age * 8. + phase);
  float drift = smoothstep(0., .95, age);
  vec3 offset = vec3(cos(phase), .14 * n, sin(phase)) * (1. + drift * 14.);
  offset.x += wave * 2.;
  vec4 point = viewMatrix * vec4(planted.xyz + offset,1.);
  float scale = (.66 + .56 * wave) * (.86 + uNight * .21);
  vColor = vec3(3.7, 2.2, .69) * scale * smoothstep(0., .18, age);
  point.xy += position.xy * scale * 1.8;
  vUv = position.xy;
  gl_Position = projectionMatrix * point;
}`;

const pollenFragment = `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  float r2 = dot(vUv, vUv);
  float glint = exp(-8. * r2 - 170. * abs(vUv.x * vUv.y));
  gl_FragColor = vec4(vColor, glint + .08 * exp(-5. * r2));
}`;

const rippleVertex =
  common +
  `
varying vec2 vUv;
varying float vAge;
void main() {
  vAge = uTime - planted.w;
  vUv = position.xy;
  vec3 p = planted.xyz;
  vColor = tint.rgb * uNight;
  if (p.y <= uWaterLevel && vAge >= 0. && (vAge < ${RIPPLE_DURATION} || uNight > .5) && tint.w > ${RIPPLE_RADIUS}) {
    p.xz += vUv * 3. * tint.w;
    p.y += .08;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
}`;

const rippleFragment = `
varying vec2 vUv;
varying float vAge;
varying vec3 vColor;
void main() {
  float age = min(1.,vAge/${RIPPLE_DURATION});
  float radius = length(vUv);
  float wave = radius - sqrt(age) * .92;
  float edge = max(.009, fwidth(radius));
  float ring = 1. - smoothstep(.0,edge,abs(wave));
  ring += .52 * (1. - smoothstep(.0,edge,abs(wave + .091)));
  vec3 glow = vColor * exp(-5. * radius * radius) * smoothstep(0.,.5,vAge);
  gl_FragColor = vec4(.58 * glow + vec3(.37,.69,.78) * ring * .45 * (1. - age), 1.);
}`;

export function flowerMaterials(waterLevel: number) {
  const uniforms = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSun: { value: inletSun },
    uWaterLevel: { value: waterLevel },
  };
  const lit = (vertexShader: string, defines = {}) =>
    new T.ShaderMaterial({
      uniforms,
      defines,
      side: T.DoubleSide,
      vertexShader,
      fragmentShader: litFragment,
    });
  const glimmer = (vertexShader: string, fragmentShader: string) =>
    new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      transparent: true,
      forceSinglePass: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader,
      fragmentShader,
    });
  return {
    uniforms,
    flowers: lit(flowerVertex, { BLOOM: 1 }),
    petals: lit(petalVertex),
    pollen: glimmer(pollenVertex, pollenFragment),
    ripples: glimmer(rippleVertex, rippleFragment),
  };
}
