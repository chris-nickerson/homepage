import { stormOpening } from "./inlet/light";
import {
  RAINBOW_MAX_DEG,
  RAINBOW_MIN_DEG,
  RAINBOW_SAMPLES,
} from "./sky/rainbow";

export const alpenglowGLSL = `
vec3 alpenglow(vec3 face, float height, float relief, float snow, float exposure) {
  float crown = smoothstep(1530.,3240.,height + 220.*relief);
  float sunset = dot(face,vec3(-.81,.49,-.32));
  float irradiance = crown * smoothstep(.04,.82,sunset+relief) * exposure;
  return vec3(1.,.32,.105) * irradiance * (.31+1.28*snow);
}
`;

export const noiseGLSL = `
float hash21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
float fbm2(vec2 p){float n=0.,a=.5;for(int i=0;i<5;i++){n+=noise2(p)*a;p=p*2.03+vec2(13.4,7.9);a*=.5;}return n;}
`;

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

/** The shower and its bow along one ray, for any pass that knows where the ray meets the scene.
 * A pass finds the ray's `showerSpan`, ends it at the first opaque surface, then calls `shower`.
 * Include it after `noiseGLSL`. */
export const showerGLSL = `
uniform sampler2D uRainbow;
uniform vec3 uAntiSun,uSunColor;
uniform vec4 uShower;
uniform float uRainbowStrength,uShowerTime;
// Where a ray runs through the shower: a vertical cylinder from the water to the cloud base.
vec2 showerSpan(vec3 ro,vec3 rd){
 vec2 o=ro.xz-uShower.xy,d=rd.xz;
 float a=dot(d,d),b=dot(o,d),k=b*b-a*(dot(o,o)-uShower.z*uShower.z);
 if(k<=0.||a<1e-6)return vec2(0.);
 k=sqrt(k);vec2 span=vec2(-b-k,-b+k)/a;
 if(abs(rd.y)>1e-5){vec2 slab=(vec2(0.,uShower.w)-ro.y)/rd.y;span=vec2(max(span.x,min(slab.x,slab.y)),min(span.y,max(slab.x,slab.y)));}
 return vec2(max(span.x,0.),span.y);
}
// Premultiplied light from the rain within the span: rain veil plus bow in rgb, veil coverage in alpha.
// Without detail it skips the texture of the rain, which ripples hide in a reflection.
vec4 shower(vec3 ro,vec3 rd,vec2 span,bool detail){
 if(span.y<=span.x)return vec4(0.);
 vec3 mid=ro+rd*(.5*(span.x+span.y));
 // Thin toward the edge of the cell and toward the cloud base, so no hard silhouette remains.
 float radial=length(mid.xz-uShower.xy)/uShower.z;
 float rain=(span.y-span.x)*(1.-radial*radial)*(1.-smoothstep(uShower.w*.45,uShower.w,mid.y))*uRainbowStrength;
 float sheets=1.,streaks=1.;
 if(detail){
  float az=atan(rd.z,rd.x);
  sheets=.55+.45*noise2(vec2(az*22.,rd.y*2.6-uShowerTime*.045));
  // Streaks several cloud-layer pixels wide, so the reduced resolution does not alias them.
  streaks=.9+.2*noise2(vec2(az*70.,rd.y*5.-uShowerTime*.4));
 }
 float veil=(1.-exp(-rain*sheets/9000.))*.24*streaks;
 float theta=degrees(acos(clamp(dot(rd,uAntiSun),-1.,1.)));
 vec3 bow=texture2D(uRainbow,vec2((theta-${RAINBOW_MIN_DEG.toFixed(1)})*${((RAINBOW_SAMPLES - 1) / RAINBOW_SAMPLES / (RAINBOW_MAX_DEG - RAINBOW_MIN_DEG)).toFixed(7)}+${(0.5 / RAINBOW_SAMPLES).toFixed(7)},.5)).rgb;
 bow*=(1.-smoothstep(${(RAINBOW_MAX_DEG - 3).toFixed(1)},${(RAINBOW_MAX_DEG + 6).toFixed(1)},theta))*(1.-exp(-rain*sheets/2600.))*.85;
 return vec4(vec3(.25,.31,.37)*veil+bow*uSunColor,veil);
}
`;

/** The storm deck seen from below as a flat sheet, for the sky dome and its reflection. */
const stormCeiling = `
uniform float uStorm,uBelow,uFlash;
uniform vec3 uFlashAt;
vec3 stormCeiling(vec3 sky,vec3 d,vec3 eye,float time){
  // The deck opens toward the sun first and closes there last.
  float sunward=smoothstep(-.2,1.,dot(normalize(d.xz+1e-5),normalize(uSun.xz)));
  float shade=clamp(uStorm*1.75-.75*sunward,0.,1.)*uBelow;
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

export const skyVertex = `varying vec3 vWorld; void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const skyFragment = `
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

/** Tilts a shading normal by the screen-space slope of a procedural height,
 * so relief needs neither tangents nor a height texture. */
export const slopeNormalGLSL = `
vec3 slopeNormal(vec3 normal, vec3 viewPosition, vec2 slope) {
  vec3 sx = dFdx(viewPosition), sy = dFdy(viewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  return normalize(abs(det)*normal - sign(det)*(slope.x*r1 + slope.y*r2));
}
`;
export const waterVertex = `
varying vec3 vWorld;
varying vec4 vReflect;
uniform mat4 uTextureMatrix;
#include <common>
#include <shadowmap_pars_vertex>
void main() {
  vec4 worldPosition = modelMatrix * vec4(position,1.);
  vWorld = worldPosition.xyz;
  vReflect = uTextureMatrix * worldPosition;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <shadowmap_vertex>
}`;
export const waterFragment = `
varying vec3 vWorld;
varying vec4 vReflect;
uniform mat4 uTextureMatrix;
uniform sampler2D uLandscape, uReflection, uWaves;
uniform vec3 uSun, uMoon;
uniform vec2 uWindAxis;
uniform float uTime, uReflectReady, uNight, uStorm, uRain, uFlash;
uniform vec3 uFlashAt;
uniform sampler2D uLive;
uniform vec4 uLiveFrame;
uniform float uLiveTexel;
uniform sampler2D uReflectionDepth;
uniform mat4 uReflectionInverse;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${stormOpening}
${noiseGLSL}
${showerGLSL}

// Rings from raindrops: one drop per cell, each landing somewhere new every time its ring dies away.
vec2 rings(vec2 p, float time, float amount) {
  vec2 cell = floor(p), slope = vec2(0.);
  float seed = hash21(cell);
  float clock = time*1.25 + seed*17.;
  float drop = floor(clock), age = fract(clock);
  vec2 center = .5 + .34*(2.*vec2(hash21(cell+drop*3.1),hash21(cell-drop*1.7)) - 1.);
  if (hash21(cell+drop*.61) > amount) return slope;
  vec2 d = fract(p)-center;
  float r = max(length(d),.002), front = r - age*.42;
  float reach = 1.-smoothstep(.36,.5,max(abs(fract(p.x)-.5),abs(fract(p.y)-.5)));
  return d/r * sin(front*58.)*exp(-front*front*620.)*(1.-age)*(1.-age)*reach;
}

void main() {
  vec2 p = vWorld.xz;
  vec2 wind = uWindAxis;
  vec2 crossWind = vec2(-wind.y, wind.x);
  vec2 q = vec2(dot(p, wind), dot(p, crossWind));
  vec4 land = texture2D(uLandscape, (p/15000. + .5)*(319./320.) + .5/320.);
  float depth = max(0., 60. - land.b * 180.);
  vec2 dx = dFdx(p), dy = dFdy(p);
  float footprint = max(length(dx), length(dy));

  vec2 drift = q - vec2(uTime*.72, 0.);
  float fetch = noise2(drift * vec2(.0028,.0041));
  float gust = noise2(drift * vec2(.008,.024) + fetch*2.8);
  float energy = mix(.33, 1., land.a) * mix(.51, 1., smoothstep(.22,.78,gust));
  energy = mix(energy, .62+.75*energy, uStorm);
  vec2 warped = q + vec2(32.*fetch, 13.*gust + 14.*fetch);
  vec2 swell = texture2D(uWaves, (warped-vec2(2.3,.36)*uTime)/180.).rg - .5;
  vec2 chop = texture2D(uWaves, (warped+vec2(-1.47,.43)*uTime)/54.).ba - .5;
  vec2 ripple = texture2D(uWaves, (q+vec2(-.75,-.21)*uTime)/11.5).rg - .5;
  vec2 slope = (.184*swell + .183*chop) * energy + .173*ripple*(.12+.88*energy);
  vec2 worldSlope = wind*slope.x + crossWind*slope.y;
  float liveFoam = 0., liveGlow = 0.;
  if (uLiveFrame.w > .5) {
    vec2 at = (p-uLiveFrame.xy)/uLiveFrame.z;
    vec2 inset = min(at,1.-at);
    float inside = smoothstep(0.,.09,min(inset.x,inset.y));
    if (inside > 0.) {
      vec2 e = vec2(uLiveTexel,0.);
      vec4 centre = texture2D(uLive,at);
      vec2 rise = vec2(texture2D(uLive,at+e.xy).r-texture2D(uLive,at-e.xy).r,
                       texture2D(uLive,at+e.yx).r-texture2D(uLive,at-e.yx).r)
                / (2.*uLiveTexel*uLiveFrame.z);
      float carried = inside*(1.-smoothstep(1.6,7.,footprint));
      worldSlope += clamp(rise,-.55,.55)*carried;
      liveFoam = centre.b*inside;
      liveGlow = inside*(.75*centre.b + 1.5*length(rise) + .10*abs(centre.g));
    }
  }
  float ringLight = 0.;
  float raining = uRain*(1.-smoothstep(.10,.55,footprint));
  if (raining > .01) {
    vec2 ringSlope = rings(p*.62,uTime,uRain*.85) + .8*rings(p*1.07+31.,uTime*1.13,uRain*.85);
    worldSlope += ringSlope*.42*raining;
    ringLight = max(0.,dot(ringSlope,vec2(.5,.86)))*raining;
    liveGlow += .5*length(ringSlope)*raining;
  }
  vec3 normal = normalize(vec3(-worldSlope.x, 1., -worldSlope.y));
  vec3 eye = cameraPosition-vWorld;
  float distanceToEye = length(eye);
  vec3 view = eye/distanceToEye;
  float facing = clamp(dot(normal,view),0.,1.);
  float fresnel = .026 + .94*pow(1.-facing,5.)*(1.+.62*facing*(1.-uNight));

  vec2 uv = vReflect.xy/vReflect.w;
  vec3 bendRay = reflect(-view,normal) - reflect(-view,vec3(0.,1.,0.));
  vec4 bendClip = uTextureMatrix * vec4(bendRay,0.);
  vec2 offset = (bendClip.xy - uv*bendClip.w) /
                max(.25,vReflect.w/distanceToEye + bendClip.w);
  float bend = mix(.195,.285,smoothstep(2.,38.,depth));
  uv += offset * bend;
  float rough = (.0025 + .011*smoothstep(.8,34.,footprint)) * energy + .010*uRain;
  vec2 blur = vec2(rough*.45,rough);
  vec3 reflected = texture2D(uReflection,clamp(uv,.002,.998)).rgb*.4
    + texture2D(uReflection,clamp(uv + blur,.002,.998)).rgb*.2
    + texture2D(uReflection,clamp(uv + vec2(.49,-1.3)*blur,.002,.998)).rgb*.2
    + texture2D(uReflection,clamp(uv + vec2(-1.49,.3)*blur,.002,.998)).rgb*.2;
  float backlit = smoothstep(.5,1.8,reflected.r) * clamp(reflected.r-reflected.b,0.,1.);
  float ridge = smoothstep(-.12,.22,swell.y+.6*chop.y);
  reflected += vec3(.8,.46,.17)*backlit*(.21+1.49*ridge)*(1.-uNight);

  if (uRainbowStrength > 0. && fresnel > .03) {
    vec3 rd = normalize(reflect(-view,vec3(0.,1.,0.)) + bendRay*bend);
    vec2 span = showerSpan(vWorld,rd);
    // What hides the bow is read from the reflection where this ray enters the rain, or a little way
    // out for water already under the rain. The reflection image holds rays from the mirrored camera,
    // which part from this ray beyond that point, so a distant ridge can hide it slightly early or late.
    vec4 entry = uTextureMatrix*vec4(vWorld + rd*max(span.x,150.),1.);
    if (span.y > span.x && entry.w > 0.) {
      vec2 st = clamp(entry.xy/entry.w,.002,.998);
      float sceneDepth = texture2D(uReflectionDepth,st).r;
      // The reflection projection is oblique, so a stored depth is unprojected through the inverse
      // texture matrix rather than linearised.
      if (sceneDepth < 1.) {
        vec4 hit = uReflectionInverse*vec4(st,sceneDepth,1.);
        span.y = min(span.y,distance(hit.xyz/hit.w,vWorld));
      }
      vec4 rain = shower(vWorld,rd,span,false);
      reflected = reflected*(1.-rain.a) + rain.rgb;
    }
  }

  float shelf = exp(-depth*.075);
  float illumination = getShadowMask();
  if (uNight < .5) illumination *= (1.-land.r)*(.28+.72*sunlightAt(vWorld,uSun,uTime));
  illumination *= 1.-.72*uStorm;
  float silt = noise2(p*.0016 + fetch*1.25);
  vec3 basin = mix(vec3(.002,.016,.05),vec3(.002,.105,.136),silt);
  vec3 gravel = mix(vec3(.006,.19,.18),vec3(.12,.56,.40),fetch);
  vec3 base = mix(basin,gravel,shelf)*mix(.36,1.,illumination);
  if (depth < 35. && footprint < 4.) {
    vec2 bed = (p - worldSlope*depth*.75) * .054;
    float stones = noise2(bed + .75);
    float shoal = noise2(bed * .26 + stones*.48);
    float bedVisibility = 1.-smoothstep(20.,35.,depth);
    float shoalMask = shelf * (1.-smoothstep(.65,4.,footprint)) * bedVisibility;
    base *= 1. + (stones + shoal - 1.) * shoalMask;
    base += vec3(.19,.22,.125)*smoothstep(.49,.85,shoal)*shoalMask*shoalMask*mix(.35,1.,illumination);
    float bedLight = bedVisibility * exp(-.08*depth/max(.58,view.y));
    vec2 fold = 13.*(ripple + .34*chop.yx);
    float caustic = exp(-min(fold.x*fold.x,fold.y*fold.y))*smoothstep(-.09,.23,swell.y-.4*chop.x);
    base += vec3(.26,.48,.29)*caustic*bedLight*illumination*(1.-smoothstep(.45,2.,footprint));
  }
  vec3 col = mix(base,reflected,fresnel*uReflectReady);
  float skyScatter = energy * (.08+.14*gust) * (1.-.4*fresnel);
  col = mix(col,vec3(.065,.26,.32)*mix(.53,1.,illumination),skyScatter);
  col *= 1.-.45*exp(-depth*.24)*(1.-illumination);

  vec3 keyLight = uNight > .5 ? uMoon : uSun;
  vec3 halfV = normalize(view+keyLight);
  float error = max(0.,1.-dot(halfV,normal));
  if(error<.12 && uStorm<.99){
    float unresolved = smoothstep(.16,4.,footprint);
    float spread = mix(.0017+.0052*energy,.0011+.0032*energy,uNight) + .004*smoothstep(.5,18.,footprint);
    float slopeError = error/spread;
    vec3 glint = mix(vec3(4.25,2.05,.69),vec3(1.,1.43,1.87),uNight);
    float sparkle = exp(-13.*slopeError)*smoothstep(.025,.24,abs(ripple.y-chop.x))*(1.-.6*unresolved);
    float halo = mix(.10,.054,uNight)*exp(-.34*slopeError);
    col += glint*(.57*exp(-2.25*slopeError)+5.4*sparkle+halo)*illumination*(1.-uStorm);
  }

  #if NUM_SPOT_LIGHTS > 0
    vec3 eyePoint = (viewMatrix*vec4(vWorld,1.)).xyz;
    vec3 eyeNormal = mat3(viewMatrix)*normal;
    IncidentLight beam;
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
      getSpotLightInfo(spotLights[i],eyePoint,beam);
      if (beam.visible) {
        float crest = max(0.,dot(eyeNormal,beam.direction));
        float sheen = pow(max(0.,dot(normalize(beam.direction-normalize(eyePoint)),eyeNormal)),26.);
        float facet = dot(eyeNormal - viewMatrix[1].xyz, beam.direction);
        float glitter = smoothstep(-.018, .014, facet);
        vec3 light = beam.color / (1. + .07*max(max(beam.color.r,beam.color.g),beam.color.b));
        col += light * (vec3(.23,.18,.13)*crest*(.28+.72*glitter) + .18*sheen);
      }
    }
    #pragma unroll_loop_end
  #endif

  col += vec3(.12,.155,.185)*ringLight;
  if (uStorm > .01) {
    // Whitecaps: short crests across the wind, broken up by the chop and trailing thin streaks.
    vec2 along = q*vec2(.40,.125) + vec2(-uTime*1.1,0.) + 1.4*vec2(chop.x,swell.y);
    float crest = noise2(along)*.62 + noise2(along*2.7+7.)*.38;
    float grain = noise2(q*vec2(2.3,.9)-vec2(uTime*1.6,0.)+ripple*3.);
    float cap = smoothstep(.75,.93,crest + .16*(grain-.5) + .10*(gust-.5));
    cap *= .35+.65*smoothstep(.30,.62,grain);
    col = mix(col,vec3(.34,.41,.46),min(cap,1.)*energy*uStorm*.40*(1.-smoothstep(2.,16.,footprint))*(1.-.7*uNight));
  }
  if (uFlash > .001) {
    vec3 toward = uFlashAt-vWorld;
    float range = length(toward);
    vec3 halfFlash = normalize(view+toward/range);
    float glance = pow(max(0.,dot(halfFlash,normal)),90.);
    col += vec3(.66,.74,1.)*uFlash*(.05+2.6*glance)/(1.+range*range/9.e6);
  }

  if (liveFoam > .01) {
    float lace = noise2(p*1.35+worldSlope*9.)*.6 + noise2(p*3.7-worldSlope*5.)*.4;
    float foam = smoothstep(.34,1.05,liveFoam*.95 + 1.1*(lace-.5) + .10)*smoothstep(.02,.25,liveFoam)
               * mix(1.,.55,smoothstep(.6,5.,footprint));
    vec3 lit = mix(vec3(.40,.50,.56),vec3(.92,.80,.68),illumination)*mix(1.,.55,uNight);
    col = mix(col,lit,.72*foam);
  }
  if (uNight > .5 && liveGlow > .01) {
    // Plankton light up where the water is disturbed.
    float swirl = noise2(p*.9+worldSlope*7.);
    float sparks = pow(noise2(p*3.3+uTime*.35),6.)*(1.-smoothstep(.12,.6,footprint));
    float lit = smoothstep(.06,.95,liveGlow+.30*(swirl-.5));
    col += vec3(.010,.95,1.05)*lit*(.30+.75*swirl) + vec3(.25,1.6,1.7)*sparks*lit*2.2;
  }

  col = mix(col,vec3(.30,.46,.57),1.-exp(-distanceToEye*.000035));
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
