import * as T from "three";
import { noiseGLSL, type StormUniforms } from "../glsl";
import { inletMoon, inletSun, sunlightGLSL } from "../inlet/light";
import { WATER_SIZE } from "../inlet/terrain";
import type { ValleyWind } from "../inlet/valley-wind";
import { landscapeGLSL } from "../inlet/landscape";
import { showerGLSL } from "../sky/shower";
import { LiveWater } from "./live-water";
import { createWaveSlopeTexture } from "./wave-slopes";

/** The haze in the reflection, which the water sees from below. */
const DAY_HAZE = 0xb7b1aa;
const NIGHT_HAZE = 0x4d5c75;

const waterVertex = `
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

const waterFragment = `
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
${sunlightGLSL}
${noiseGLSL}
${showerGLSL}
${landscapeGLSL}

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
  vec4 land = landscapeAt(p);
  float depth = max(0., -groundHeight(land));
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

/** The water, which mirrors the inlet and carries the live waves around the aircraft. */
export function createWaterSurface(
  scene: T.Scene,
  {
    low,
    landscape,
    wind,
    storm,
    night,
  }: {
    low: boolean;
    landscape: T.Texture;
    wind: ValleyWind;
    storm: StormUniforms;
    night: { value: number };
  },
) {
  const reflection = new T.WebGLRenderTarget(
    low ? 512 : 1024,
    low ? 256 : 512,
    { type: T.HalfFloatType, depthTexture: new T.DepthTexture(1, 1) },
  );
  const liveWater = new LiveWater(low, landscape);
  const material = new T.ShaderMaterial({
    vertexShader: waterVertex,
    fragmentShader: waterFragment,
    lights: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      ...storm,
      uLive: { value: liveWater.texture },
      uLiveFrame: { value: liveWater.frame },
      uLiveTexel: { value: liveWater.texel },
      uWaves: { value: createWaveSlopeTexture() },
      uLandscape: { value: landscape },
      uWindAxis: { value: new T.Vector2(wind.east, wind.south) },
      uTime: { value: 0 },
      uNight: night,
      uMoon: { value: inletMoon },
      uReflection: { value: reflection.texture },
      uReflectionDepth: { value: reflection.depthTexture },
      uReflectionInverse: { value: new T.Matrix4() },
      uSun: { value: inletSun },
      uTextureMatrix: { value: new T.Matrix4() },
      uReflectReady: { value: 0 },
    },
  });
  const mesh = new T.Mesh(
    new T.PlaneGeometry(WATER_SIZE, WATER_SIZE),
    material,
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.2;
  mesh.receiveShadow = true;
  scene.add(mesh);
  const reflectionFog = new T.FogExp2(DAY_HAZE, 0.000094);
  const reflectedCamera = new T.PerspectiveCamera();
  const texMatrix = new T.Matrix4();
  const clipPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const clipVec = new T.Vector4();
  const q = new T.Vector4();
  const reflectDirection = new T.Vector3(),
    reflectTarget = new T.Vector3();
  const reflectPlane = new T.Plane();
  /** Draws the inlet from below the surface, for the water to mirror. */
  function reflect(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
    reflectedCamera.copy(camera);
    reflectedCamera.position.y = -camera.position.y;
    const direction = reflectDirection;
    camera.getWorldDirection(direction);
    direction.y = -direction.y;
    reflectedCamera.up.setFromMatrixColumn(camera.matrixWorld, 1);
    reflectedCamera.up.y *= -1;
    reflectedCamera.lookAt(
      reflectTarget.copy(reflectedCamera.position).add(direction),
    );
    reflectedCamera.updateMatrixWorld();
    // Oblique near plane prevents submerged terrain reflecting above the surface.
    const plane = reflectPlane
      .copy(clipPlane)
      .applyMatrix4(reflectedCamera.matrixWorldInverse);
    clipVec.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const proj = reflectedCamera.projectionMatrix;
    const e = proj.elements;
    q.set(
      (Math.sign(clipVec.x) + e[8]) / e[0],
      (Math.sign(clipVec.y) + e[9]) / e[5],
      -1,
      (1 + e[10]) / e[14],
    );
    clipVec.multiplyScalar(2 / clipVec.dot(q));
    e[2] = clipVec.x;
    e[6] = clipVec.y;
    e[10] = clipVec.z + 1 - 0.002;
    e[14] = clipVec.w;
    texMatrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(reflectedCamera.projectionMatrix)
      .multiply(reflectedCamera.matrixWorldInverse);
    material.uniforms.uTextureMatrix.value.copy(texMatrix);
    material.uniforms.uReflectionInverse.value.copy(texMatrix).invert();
    const previous = renderer.getRenderTarget();
    mesh.visible = false;
    renderer.setRenderTarget(reflection);
    const directFog = scene.fog;
    scene.fog = reflectionFog;
    try {
      renderer.render(scene, reflectedCamera);
    } finally {
      scene.fog = directFog;
      renderer.setRenderTarget(previous);
      mesh.visible = true;
    }
    material.uniforms.uReflectReady.value = 1;
  }
  return {
    level: mesh.position.y,
    /** Adds what the water reflects from another layer. Only before its program is compiled. */
    addUniforms(uniforms: Record<string, T.IUniform>) {
      Object.assign(material.uniforms, uniforms);
    },
    liveWater,
    reflect,
    resizeReflection(width: number, height: number) {
      const scale = Math.min(0.65, 1024 / width, 768 / height);
      reflection.setSize(
        Math.max(128, Math.round(width * scale)),
        Math.max(128, Math.round(height * scale)),
      );
    },
    /** Moves the live waves with the aircraft. */
    follow(renderer: T.WebGLRenderer, { x, z }: T.Vector3, heading: number) {
      liveWater.update(renderer, x, z, heading);
      material.uniforms.uLive.value = liveWater.texture;
    },
    update(time: number) {
      material.uniforms.uTime.value = time;
    },
    setNight(isNight: boolean) {
      reflectionFog.color.setHex(isNight ? NIGHT_HAZE : DAY_HAZE);
    },
  };
}
