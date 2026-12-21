import * as T from "three";
import { inletSun } from "./atmosphere";
import { screenVertex, viewDepthGLSL } from "./composite";
import { noiseGLSL } from "./shaders";
import { seededRandom } from "./terrain";

/** What every surface needs to know about the weather. One set of values, shared by reference. */
export const stormUniforms = () => ({
  uStorm: { value: 0 },
  uRain: { value: 0 },
  uWet: { value: 0 },
  uAfterglow: { value: 0 },
  uFlash: { value: 0 },
  uFlashAt: { value: new T.Vector3(0, 1200, 0) },
  /** 1 while the camera is under the deck, 0 once it has climbed through. */
  uBelow: { value: 1 },
});
export type StormUniforms = ReturnType<typeof stormUniforms>;

export const DECK_BASE = 1280;
const DECK_TOP = 2250;

/** Tiling billows: inverted cellular noise at two scales, eroded by smooth value noise. */
async function billows(pause: () => Promise<void>) {
  const n = 48;
  const random = seededRandom(9127);
  const octave = (cells: number) => ({
    cells,
    at: Float32Array.from({ length: cells ** 3 * 3 }, () => random()),
    value: Float32Array.from({ length: cells ** 3 }, () => random()),
  });
  const coarse = octave(4),
    fine = octave(9);
  const cellular = (o: typeof coarse, x: number, y: number, z: number) => {
    const c = o.cells;
    const px = x * c,
      py = y * c,
      pz = z * c;
    let nearest = 9;
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const ix = Math.floor(px) + i,
            iy = Math.floor(py) + j,
            iz = Math.floor(pz) + k;
          const m =
            ((((iz + c) % c) * c + ((iy + c) % c)) * c + ((ix + c) % c)) * 3;
          nearest = Math.min(
            nearest,
            (ix + o.at[m] - px) ** 2 +
              (iy + o.at[m + 1] - py) ** 2 +
              (iz + o.at[m + 2] - pz) ** 2,
          );
        }
    return Math.sqrt(nearest);
  };
  const data = new Uint8Array(n ** 3 * 2);
  for (let z = 0, i = 0; z < n; z++) {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++, i += 2) {
        const u = x / n,
          v = y / n,
          w = z / n;
        const body = 1 - cellular(coarse, u, v, w);
        const curl = 1 - cellular(fine, u, v, w);
        data[i] = Math.round(255 * Math.max(0, Math.min(1, body)));
        data[i + 1] = Math.round(255 * Math.max(0, Math.min(1, curl)));
      }
    if (z % 6 === 5) await pause();
  }
  const texture = new T.Data3DTexture(data, n, n, n);
  texture.format = T.RGFormat;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = texture.wrapT = texture.wrapR = T.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

type SceneUniforms = Record<
  "uDepth" | "uNearFar" | "uProjectionInverse" | "uCameraWorld" | "uCamera",
  T.IUniform
>;

/** The deck as a slab of raymarched cloud, with the rain that hangs below it. It swallows the summits,
 * can be flown through, and is lit from the inside by each discharge. It draws into the clouds'
 * reduced-resolution layer. */
export async function createStormSky(
  scene: T.Scene,
  low: boolean,
  view: SceneUniforms,
  storm: StormUniforms,
  pause: () => Promise<void>,
) {
  const { uDepth, uNearFar, uProjectionInverse, uCameraWorld, uCamera } = view;
  const uniforms = {
    ...storm,
    uDepth,
    uNearFar,
    uProjectionInverse,
    uCameraWorld,
    uCamera,
    uBillows: { value: await billows(pause) },
    uSun: { value: inletSun },
    uTime: { value: 0 },
    uSurvey: { value: 0 },
  };
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      defines: {
        STEPS: low ? 16 : 30,
        SHEETS: low ? 5 : 8,
        FOLDS: low ? 9 : 16,
      },
      vertexShader: screenVertex,
      fragmentShader: `
precision highp sampler3D;
uniform sampler2D uDepth;uniform sampler3D uBillows;uniform vec3 uCamera,uSun,uFlashAt;
uniform float uTime,uStorm,uRain,uFlash,uSurvey;
varying vec2 vUv;varying vec3 vRay;
${viewDepthGLSL}
const float BASE=${DECK_BASE}.,TOP=${DECK_TOP}.;
// How much of the storm is over this point. It opens toward the sun first and closes there last.
float cover(vec2 p){
  float sunward=smoothstep(-2500.,9500.,dot(p-uCamera.xz,normalize(uSun.xz)));
  return clamp(uStorm*1.75-.75*sunward,0.,1.);
}
// How thin the cloud is here, from the last density sample. Thin cloud lets more of the sky through.
float thin;
float density(vec3 p,bool detail){
  vec3 q=(p+vec3(uTime*13.,0.,uTime*4.))*vec3(.000155,.00036,.000155);
  vec2 a=textureLod(uBillows,q,0.).rg;
  float wide=textureLod(uBillows,q*.31+.37,0.).r;
  // The base sags where the cloud is thickest.
  float folds=textureLod(uBillows,q*2.6+.11,0.).r;
  float sag=260.*(wide-.45)+150.*(a.r-.5)+120.*(folds-.5);
  thin=smoothstep(.62,.30,.40*a.r+.22*wide+.38*folds);
  float h=(p.y-BASE+sag)/(TOP-BASE);
  if(h<=0.||h>=1.)return 0.;
  float crown=.12+.36*wide+.52*folds;
  if(detail)crown+=.17*(textureLod(uBillows,q*4.3,0.).g-.5);
  float form=smoothstep(0.,.07,h)*(1.-smoothstep(crown,crown+.16,h));
  float body=.62*a.r+.38*wide;
  float cut=mix(.98,.16,smoothstep(0.,.95,cover(p.xz)));
  float d=clamp((body*form-cut)/.32,0.,1.)*form;
  if(detail&&d>0.&&d<.95){
    float curl=textureLod(uBillows,q*3.7+vec3(0.,uTime*.0017,0.),0.).g;
    d=clamp((d-(1.-curl)*.42*(1.-d))/.80,0.,1.);
  }
  return d;
}
// The underside, as metres that it hangs below or rises above the base: long swells, bellies, then rags.
vec3 tile(vec2 p,float scale,float range){
  float lod=max(0.,log2(range*.0026*scale*48.));
  return vec3(textureLod(uBillows,vec3(p*scale,uTime*.0011+scale*37.).xzy,lod).rg,lod);
}
float hang(vec2 p,float range){
  vec2 q=p+vec2(uTime*13.,uTime*4.);
  float wide=tile(q,.00011,range).r;
  vec2 bend=(tile(q+900.,.00017,range).rg-.5)*620.;
  float swell=tile(q*vec2(.80,1.15)+bend,.00033,range).r;
  float belly=tile(q+bend*.55,.00092,range).r;
  float lump=tile(q+bend*.3,.0023,range).r;
  float rag=tile(q+bend*.2,.0058,range).r;
  float wisp=tile(q,.0150,range).r;
  return 420.*(wide-.5)+330.*(swell-.5)+125.*(belly-.5)+44.*(lump-.5)+15.*(rag-.5)+5.*(wisp-.5);
}
// The deck from underneath, as a surface: rgb is premultiplied, and the return value is its distance.
float underside(vec3 ro,vec3 rd,float surface,out vec4 seen){
  seen=vec4(0.);
  if(rd.y<.012)return 1.e6;
  float t=max(0.,(BASE-420.-ro.y)/rd.y),end=min((BASE+300.-ro.y)/rd.y,24000.);
  if(t>=end)return 1.e6;
  float stride=(end-t)/float(FOLDS),before=t,gap=1.;
  for(int i=0;i<FOLDS;i++){
    vec3 p=ro+rd*t;
    float next=BASE-hang(p.xz,t)-p.y;
    if(next<0.){t=mix(before,t,clamp(gap/(gap-next),0.,1.));break;}
    before=t;gap=next;t+=stride;
  }
  for(int i=0;i<2;i++){
    vec3 p=ro+rd*t;
    t+=clamp((BASE-hang(p.xz,t)-p.y)/max(rd.y,.12),-stride,stride)*.7;
  }
  vec3 p=ro+rd*t;
  float e=max(9.,t*.0035);
  float h=hang(p.xz,t),hx=hang(p.xz+vec2(e,0.),t),hz=hang(p.xz+vec2(0.,e),t);
  vec3 face=normalize(vec3(-(hx-h)/e,-1.,-(hz-h)/e));
  float full=cover(p.xz);
  // Where the deck is thin it parts, and the light behind comes through its edges.
  float body=.5+h/700.;
  float thick=clamp((body*.55+full*1.5-.78)/.50,0.,1.);
  // Summits sink into it gradually.
  float a=smoothstep(0.,.30,thick)*step(.001,full)*smoothstep(-160.,260.,surface-t);
  if(a<.004)return 1.e6;
  vec3 west=normalize(vec3(uSun.x,0.,uSun.z));
  float toward=max(0.,dot(normalize(rd.xz),west.xz));
  float far=1.-exp(-t*.00016);
  // The sun is under the edge of the deck and rakes along it, so every fold has a lit side.
  float rake=max(0.,dot(face,normalize(west+vec3(0.,-.16,0.))));
  float low=smoothstep(-.10,.42,h/430.);
  vec3 c=mix(vec3(.052,.080,.115),vec3(.008,.015,.027),low);
  c+=vec3(.030,.050,.074)*max(0.,face.x*.6+.2);
  float reach=(.10+1.25*pow(toward,2.5))*(.30+.70*far);
  c+=vec3(1.45,.46,.12)*rake*rake*reach*(.35+.65*low)*1.15;
  c+=vec3(.55,.19,.07)*pow(toward,6.)*far*.22;
  // Thin edges let the light through, most of all in front of the sun.
  float glowing=pow(1.-thick,2.2)*(.07+1.5*pow(max(0.,dot(rd,uSun)),5.))*(.35+1.3*max(0.,face.z*.5+.5));
  c+=vec3(1.75,.80,.31)*glowing*(.30+.70*(1.-low));
  vec3 off=p-uFlashAt;float near=length(off.xz);
  float flare=max(0.,dot(face,-normalize(off+vec3(0.,60.,0.))))*.7+.55;
  c+=vec3(.55,.66,1.12)*uFlash*flare*(3.0*exp(-near/520.)+.62*exp(-near/2100.))*(.55+.6*(1.-low));
  // Rain and distance take it back into the air.
  float veil=1.-exp(-t*(.000016+.000034*uRain));
  c=mix(c,mix(vec3(.05,.078,.112),vec3(.80,.36,.12),pow(toward,5.)),veil);
  a*=1.-smoothstep(15000.,24000.,t);
  seen=vec4(c*a,a);
  return t;
}
${noiseGLSL}
void main(){
  vec3 rd=normalize(vRay),ro=uCamera;
  float depth=texture2D(uDepth,vUv).r;
  float surface=depth<1.?length(vRay)*viewDepth(depth):1.e6;
  float jitter=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  vec4 sum=vec4(0.);
  float glow=0.;

  // Rain hanging between the base and the inlet, in sheets that lean with the wind.
  if(uRain>.01&&ro.y<BASE){
    float far=min(surface,9500.);
    if(rd.y>1e-4)far=min(far,(BASE+170.-ro.y)/rd.y);
    float stride=far/float(SHEETS),amount=0.;
    for(int i=0;i<SHEETS;i++){
      vec3 p=ro+rd*stride*(float(i)+.7);
      vec2 lean=p.xz+vec2(.34,.10)*p.y+vec2(uTime*15.,uTime*5.);
      float curtain=smoothstep(.40,.86,noise2(lean*.00125)*.65+noise2(lean*.0044)*.35);
      curtain*=1.-smoothstep(BASE-420.,BASE+120.,p.y);
      amount+=curtain*smoothstep(150.,1100.,length(p-ro));
      glow+=curtain*exp(-length(p-uFlashAt)/1100.);
    }
    float veil=1.-exp(-amount*stride*mix(.00042,.00016,smoothstep(0.,.22,rd.y))*uRain);
    float slit=exp(-max(rd.y,0.)*11.)*max(0.,dot(normalize(rd.xz+1e-5),normalize(uSun.xz)));
    vec3 tone=mix(vec3(.034,.056,.084),vec3(.70,.34,.125),slit*slit*slit*.75);
    sum=vec4((tone+vec3(.45,.55,.85)*uFlash*min(1.,glow*.22))*veil,veil);
  }

  // Well below the deck its underside is a surface. Close to it, inside and above, it is a volume.
  vec4 deck=vec4(0.);
  float inside=smoothstep(BASE-330.,BASE-170.,ro.y);
  if(inside<1.){
    vec4 seen;
    underside(ro,rd,surface,seen);
    deck=seen*(1.-inside);
  }
  float enter=0.,leave=0.;
  if(inside<=0.){
  }else if(abs(rd.y)>1e-4){
    vec2 t=(vec2(BASE-190.,TOP)-ro.y)/rd.y;
    enter=max(0.,min(t.x,t.y));leave=max(t.x,t.y);
  }else if(ro.y>BASE-190.&&ro.y<TOP)leave=16000.;
  leave=min(leave,min(surface,enter+9000.));
  if(leave>enter&&enter<17000.){
    float span=leave-enter,through=1.;
    vec3 lit=vec3(0.);float first=-1.;
    float before=0.;
    for(int i=0;i<STEPS;i++){
      // Short steps near the eye, long ones far away.
      float s=(float(i)+.25+.5*jitter)/float(STEPS);
      float along=span*s*mix(1.,s,.55);
      float stride=max(1.,along-before);before=along;
      vec3 p=ro+rd*(enter+along);
      float d=density(p,true);
      if(d>.004){
        if(first<0.)first=enter+along;
        float h=clamp((p.y-BASE)/(TOP-BASE),0.,1.);
        float light=thin;
        float above=density(p+vec3(0.,130.,0.),false);
        float sunward=density(p+uSun*vec3(260.,900.,260.),false);
        // Seen from above, the low sun rakes the billows.
        if(ro.y>BASE)sunward=.4*sunward+.8*density(p+uSun*170.,false)+.8*density(p+uSun*420.,false);
        float open=exp(-2.6*above-1.8*max(0.,.75-h)*uStorm);
        vec3 c=mix(vec3(.011,.015,.023),vec3(.20,.225,.265),open*(.35+.65*h));
        c+=vec3(.085,.105,.135)*light*light*(1.-.5*h);
        // The sun is below the edge of the deck, so it catches the folds from underneath.
        float low=pow(max(0.,dot(rd,uSun)),7.);
        c+=vec3(.95,.36,.12)*low*(.08+.92*light)*(1.-h)*.34;
        c+=vec3(1.30,.70,.34)*exp(-3.2*sunward)*smoothstep(.30,.95,h+(1.-uStorm)*.55)*.72;
        vec3 off=p-uFlashAt;off.y*=1.3;
        float reach=length(off);
        c+=vec3(.60,.70,1.08)*uFlash*(4.2*exp(-reach/420.)+.75*exp(-reach/1500.))*(1.1-.5*d);
        float a=1.-exp(-d*stride*.0068);
        lit+=through*a*c;through*=1.-a;
        if(through<.02)break;
      }
    }
    float a=1.-through;
    if(a>.001){
      // Far cloud sinks into the same air as the mountains.
      float air=1.-exp(-max(0.,first)*.000048);
      float west=pow(max(0.,dot(rd,uSun)),5.);
      lit=mix(lit,a*mix(vec3(.070,.090,.115),vec3(.44,.21,.095),west),air);
      a*=1.-smoothstep(11000.,17000.,first);
      lit*=1.-smoothstep(11000.,17000.,first);
      deck+=vec4(lit,a)*inside;
    }
  }
  // Behind the rain when seen from below, in front of it from above.
  sum=vec4(sum.rgb+deck.rgb*(1.-sum.a),sum.a+deck.a*(1.-sum.a));
  gl_FragColor=sum*(1.-uSurvey);
}`,
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  mesh.layers.set(1);
  mesh.visible = false;
  scene.add(mesh);
  return {
    update(time: number, camera: T.Vector3, survey: number) {
      uniforms.uTime.value = time;
      uniforms.uSurvey.value = survey;
      storm.uBelow.value =
        (1 -
          T.MathUtils.smoothstep(camera.y, DECK_BASE - 50, DECK_BASE + 650)) *
        (1 - survey);
      mesh.visible = storm.uStorm.value > 0.01 && survey < 0.98;
    },
  };
}
