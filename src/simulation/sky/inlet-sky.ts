import * as T from "three";
import { inletMoon, inletSun } from "../inlet/light";
import { stormUniforms, noiseGLSL } from "../glsl";
import { deckCoverGLSL } from "./storm-sky";

const nightSky = `
float starHash(vec2 cell) {
  vec3 p=fract(cell.xyx*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float curtainNoise(float x) {
  float i=floor(x), f=fract(x);
  return mix(starHash(vec2(i,19.)),starHash(vec2(i+1.,19.)),f*f*(3.-2.*f));
}
vec3 starlight(vec3 d, float time) {
  vec2 stereographic=d.xz/(1.+max(d.y,0.));
  vec2 field=250.*stereographic;
  vec2 cell=floor(field);
  float seed=starHash(cell);
  float magnitude=smoothstep(.89,1.,seed);
  vec2 offset=.21+.58*vec2(starHash(cell+12.),starHash(cell+43.));
  vec2 delta=fract(field)-offset;
  float dist2=dot(delta,delta);
  float size=.034+.093*pow(magnitude,12.);
  vec2 pixel=dFdx(field);
  float variance=size*size+.24*dot(pixel,pixel);
  float star=exp(-dist2/variance)*size*size/variance;
  float halo=.084*exp(-dist2*16.)*smoothstep(.985,1.,seed);
  float pulse=.88+.12*sin(2.6*time+6350.*seed);
  vec3 tint=mix(vec3(.58,.86,1.),vec3(1.32,1.,.83),offset.x);
  return tint*(star*3.2+halo)*magnitude*pulse;
}
vec3 aurora(float az,float el,float drift,float layer) {
  float phase=az+layer*1.75+drift*.16;
  float fold=phase+.11*sin(5.*phase+drift)+.025*sin(15.*phase-drift);
  float hem=.204+.097*layer+.076*sin(4.6*fold-.55)
           +.033*sin(12.*fold+drift)+.016*sin(32.*fold-drift*.5);
  float h=el-hem;
  float stream=phase+h*(.12+.26*sin(5.*fold))+.035*sin(7.*fold-el*4.);
  float strands=.24+.46*curtainNoise(stream*91.+drift)
                       +.30*curtainNoise(stream*337.-drift);
  float folds=curtainNoise(17.*fold+drift*.26);
  float width=.047+.148*folds;
  float sheet=smoothstep(-.018,.013,h)*exp(-max(h,0.)/width);
  float rim=exp(-abs(h)*112.);
  vec3 glow=mix(vec3(.032,4.05,1.08),vec3(1.86,.18,2.38),
                smoothstep(.014,.183,h+layer*.052));
  return (glow*sheet+vec3(.63,1.62,.73)*rim)*strands*(.31+1.37*folds);
}
vec3 nightRadiance(vec3 d, float time, vec3 cloud, float ready) {
  float az=atan(d.x,-d.z), el=asin(clamp(d.y,-1.,1.));
  float cloudValue=dot(cloud,vec3(.21,.72,.07));
  float opening=mix(.87,1.-.75*smoothstep(.05,.58,cloudValue),ready);
  vec3 sky=mix(vec3(.058,.10,.14),vec3(.006,.011,.037),smoothstep(-.03,.48,el));
  sky+=vec3(.10,.125,.17)*sqrt(cloudValue)*ready;
  sky+=starlight(d,time)*opening*smoothstep(.015,.15,el);
  float north=smoothstep(.12,.80,-d.z);
  if(north>0.) {
    vec3 light=aurora(az,el,time*.036,0.)+.54*aurora(az,el,-time*.023,1.);
    sky+=light*north*opening;
  }
  float radius=length(d-uMoon);
  float feather=max(.00075,.60*fwidth(radius));
  if(radius<.014+feather){
    float disc=1.-smoothstep(.014-feather,.014+feather,radius);
    vec3 normal=(d-uMoon)/.014;
    normal-=uMoon*sqrt(max(0.,1.-dot(normal,normal)));
    float lit=dot(normal,normalize(vec3(.74,.54,.52)));
    float maria=curtainNoise(dot(normal.xy,vec2(4.3,1.8))+curtainNoise(normal.y*6.));
    float albedo=mix(.76,1.2,smoothstep(.2,.74,maria));
    sky=mix(sky,vec3(1.18,1.12,1.)*(.15+3.5*smoothstep(-.08,.6,lit)*albedo)*opening,disc);
  }
  sky+=vec3(.63,.81,1.)*(1.12*exp(-radius*62.)+.22*exp(-radius*11.))*opening;
  return sky;
}
`;

/** The storm deck seen from below as a flat sheet, for the sky dome and its reflection. */
const stormCeiling = `
${deckCoverGLSL}
uniform float uStorm,uBelow,uFlash;
uniform vec3 uFlashAt;
vec3 stormCeiling(vec3 sky,vec3 d,vec3 eye,float time){
  float sunward=smoothstep(-.2,1.,dot(normalize(d.xz+1e-5),normalize(uSun.xz)));
  float shade=deckCover(uStorm,sunward)*uBelow;
  float el=max(d.y,0.);
  // Light still enters under the far edge of the deck.
  float slit=exp(-el*10.);
  sky*=mix(vec3(1.),vec3(.04,.06,.09)+vec3(1.12,.82,.62)*slit*(.25+.75*sunward),shade);
  if(el>.03){
    vec2 at=eye.xz+d.xz/d.y*1350.;
    vec2 q=at*.00042+vec2(time*.006,time*.002);
    float folds=fbm2(q+1.3*fbm2(q*.7));
    float seen=smoothstep(.03,.16,el)*shade;
    sky=mix(sky,mix(vec3(.014,.019,.028),vec3(.115,.135,.165),smoothstep(.32,.68,folds)),seen*.86);
    float reach=length(at-uFlashAt.xz);
    sky+=vec3(.62,.70,1.)*uFlash*seen*(.35+folds)*(1.5*exp(-reach/900.)+.16*exp(-reach/4200.));
  }
  return sky;
}
`;

const skyVertex = `varying vec3 vWorld; void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

const skyFragment = `
varying vec3 vWorld;
uniform vec3 uSun, uMoon;
uniform sampler2D uCloudDeck;
uniform float uSkyReady, uTime, uNight;
${noiseGLSL}
${stormCeiling}
${nightSky}
void main() {
 vec3 d = normalize(vWorld - cameraPosition);
 vec2 forward = normalize(uSun.xz);
 vec2 bearing = vec2(dot(d.xz, vec2(-forward.y, forward.x)), dot(d.xz, forward));
 float azimuth = atan(bearing.x, bearing.y);
 float elevation = asin(clamp(d.y, -1., 1.));
 float height = max(elevation, 0.);
 float v = clamp(.025 + .30 * height + .55 * height * height, .0, 1.);
 vec2 uv = vec2(.5 + azimuth / 6.2831853 + .0015*sin(uTime*.016), v);
 vec3 deck = texture2D(uCloudDeck, uv).rgb;
 vec3 col;
 if (uNight>.5) {
   col=nightRadiance(d,uTime,deck,uSkyReady);
 } else {
   float towardSun = max(dot(d, uSun), 0.);
   float rim = pow(towardSun, 18.);
   vec3 horizon = mix(vec3(.42,.49,.56), vec3(1.02,.58,.29), rim);
   vec3 fallback = mix(horizon, vec3(.071,.16,.25), smoothstep(.0, .7, d.y));
   vec3 twilight=mix(vec3(.66,.94,1.29),vec3(1.41,.94,.78),smoothstep(.09,.48,deck.r));
   col = mix(fallback, deck * twilight * 1.46 + vec3(.012,.022,.042), uSkyReady);
   col = mix(col, vec3(.14,.24,.32), smoothstep(.86,1.,d.y));
   float discDistance = length(d - uSun);
   float radius = max(.0004,.6*fwidth(discDistance));
   float solarDisc = 1.-smoothstep(.007-radius,.007+radius,discDistance);
   float glare = 4.9*exp(-discDistance*58.) + .84*exp(-discDistance*13.) + .095*rim;
   if(discDistance>.004&&discDistance<.16) {
     float angle=atan(bearing.x,d.y-uSun.y);
     float spoke=abs(cos(5.*angle+.74));
     float star=pow(spoke,120.)+1.1*pow(spoke,1400.);
     glare+=star*(1.-smoothstep(.004,.16,discDistance))*exp(-discDistance*14.);
   }
   col += vec3(1.,.53,.16)*glare + vec3(1.,.88,.59)*solarDisc*15.;
   col = mix(horizon, col, smoothstep(-.095,.018,d.y));
   #ifdef BAKE_INLET
     float mountain = .08+.09*sin(azimuth*5.)+.04*sin(azimuth*12.);
     float ridge = smoothstep(mountain-.08,mountain+.02,d.y);
     vec3 basin = mix(vec3(.024,.112,.121),vec3(.14,.21,.25),smoothstep(-.7,.08,d.y));
     float glint = exp(-abs(bearing.x)*6.-abs(d.y+.16)*13.)*max(0.,bearing.y);
     col = mix(basin+vec3(1.7,.83,.28)*glint, col*1.38, ridge);
     col += vec3(28.,14.,6.)*exp(-discDistance*15.);
   #endif
 }
 #ifndef BAKE_INLET
 if (uStorm>0.) col=stormCeiling(col,d,cameraPosition,uTime);
 #endif
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

export function createInletSky(
  storm = stormUniforms(),
  night: T.IUniform<number> = { value: 0 },
) {
  const skyMat = new T.ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    uniforms: {
      ...storm,
      uTime: { value: 0 },
      uSun: { value: inletSun },
      uMoon: { value: inletMoon },
      uCloudDeck: { value: null },
      uSkyReady: { value: 0 },
      uNight: night,
    },
    side: T.BackSide,
    depthWrite: false,
  });
  return new T.Mesh(new T.SphereGeometry(22000, 32, 20), skyMat);
}

export function setInletSkyPanorama(
  sky: ReturnType<typeof createInletSky>,
  panorama: T.Texture,
) {
  panorama.colorSpace = T.SRGBColorSpace;
  panorama.wrapS = T.RepeatWrapping;
  // The azimuth wraps opposite the sun. Mip selection there would follow
  // the jump in the coordinate and draw the panorama's average as a seam.
  panorama.generateMipmaps = false;
  panorama.minFilter = T.LinearFilter;
  sky.material.uniforms.uCloudDeck.value = panorama;
  sky.material.uniforms.uSkyReady.value = 1;
}

export function bakeInletEnvironment(
  renderer: T.WebGLRenderer,
  panorama?: T.Texture,
  night = false,
) {
  const sky = createInletSky();
  sky.material.defines.BAKE_INLET = 1;
  sky.material.uniforms.uNight.value = Number(night);
  if (panorama) setInletSkyPanorama(sky, panorama);
  const scene = new T.Scene();
  scene.add(sky);
  const generator = new T.PMREMGenerator(renderer);
  try {
    return generator.fromScene(scene, 0, 1, 25000, { size: 128 });
  } finally {
    generator.dispose();
    sky.material.dispose();
    sky.geometry.dispose();
  }
}
