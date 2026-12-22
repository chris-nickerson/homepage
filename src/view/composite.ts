import type { DepthTexture, Matrix4, Vector2, Vector3 } from "three";
import { stormOpening } from "../inlet/light";
import { noiseGLSL } from "../shaders";

/** The scene camera, the depth it drew and the size of the cloud layer, shared by reference between the
 * composite and everything drawn into that layer. */
export type SceneUniforms = {
  uDepth: { value: DepthTexture };
  uCloudSize: { value: Vector2 };
  uNearFar: { value: Vector2 };
  uProjectionInverse: { value: Matrix4 };
  uCameraWorld: { value: Matrix4 };
  uCamera: { value: Vector3 };
};

/** Optical depth of the valley haze along `delta` from a viewer at `height`.
 * An analytic integral through a height-dependent atmosphere, stable for horizontal rays. */
export const hazeGLSL = `
float hazeDepth(vec3 delta,float height){
 float h=clamp(delta.y/520.,-24.,24.);
 float integral=abs(h)<.01?1.-h*.5:(1.-exp(-h))/h;
 return length(delta)*.000095*exp(-max(0.,height)/520.)*integral;
}`;

/** Full-screen passes over the scene: `vRay` is the view ray scaled to unit view depth,
 * so scene depth only has to be linearised to reach the surface. */
export const screenVertex = `uniform mat4 uProjectionInverse,uCameraWorld;varying vec2 vUv;varying vec3 vRay;void main(){vUv=uv;vRay=mat3(uCameraWorld)*(uProjectionInverse*vec4(position.xy,1.,1.)).xyz;gl_Position=vec4(position.xy,0.,1.);}`;

/** Linear view depth from a sample of the scene depth texture. */
export const viewDepthGLSL = `
uniform vec2 uNearFar;
float viewDepth(float d){return uNearFar.x*uNearFar.y/(uNearFar.y-d*(uNearFar.y-uNearFar.x));}`;

/** Clouds, the shower and its bow stay linear and premultiplied until this one display transform.
 * Four depth-aware taps reject low-resolution samples across silhouettes. The storm deck is marched with
 * dithered steps, so it takes sixteen, which average the dither away.
 */
export const compositeFragment = `
uniform float uNight,uTime,uSunVisibility,uStorm,uRain,uAfterglow,uFlash,uBelow;
uniform vec3 uFlashAt;
uniform vec3 uSun;
${stormOpening}
uniform sampler2D uImage,uClouds,uDepth;
uniform vec2 uCloudSize,uBoltSize;
uniform sampler2D uBolt;
uniform vec3 uCamera;
varying vec2 vUv;varying vec3 vRay;
${hazeGLSL}
${viewDepthGLSL}
float sunbeams(vec3 ray,float sunward) {
 float falloff=uSunVisibility*smoothstep(.876,.995,sunward);
 if(falloff<=0.) return 0.;
 vec3 right=normalize(vec3(-uSun.z,0.,uSun.x));
 vec2 offset=vec2(dot(ray,right),dot(ray,cross(uSun,right)));
 float spread=length(offset);
 float fan=offset.x/max(.01,spread)+.031*sin(uTime*.063);
 float gaps=.48+.25*sin(12.*fan-.6)+.16*sin(29.*fan+.2)+.085*sin(69.*fan);
 float veil=.90+.08*sin(fan*105.+uTime*.067)+.04*sin(fan*207.);
 float rays=smoothstep(.06,1.04,gaps)*veil;
 return rays*smoothstep(.005,.09,offset.y)*falloff;
}
// Bilinear, easing to a cubic B-spline as the deck builds.
float tapWeight(float d){
 d=abs(d);
 float near=max(0.,1.-d),wide=d<1.?2./3.-d*d+.5*d*d*d:max(0.,2.-d);
 if(d>=1.)wide=wide*wide*wide/6.;
 return mix(near,wide,smoothstep(0.,.3,uStorm)*(1.-.72*uBelow));
}
// The bolt, and its glare from progressively smaller copies of it.
vec3 boltLight(vec2 uv){
 vec3 light=textureLod(uBolt,uv,0.).rgb,glow=vec3(0.);
 float weight=.085;
 for(int i=2;i<8;i++){
   float lod=float(i);
   vec2 e=.8*exp2(lod)/uBoltSize;
   vec3 ring=textureLod(uBolt,uv+e*vec2(.38,.92),lod).rgb+textureLod(uBolt,uv+e*vec2(-.92,.38),lod).rgb
            +textureLod(uBolt,uv+e*vec2(-.38,-.92),lod).rgb+textureLod(uBolt,uv+e*vec2(.92,-.38),lod).rgb;
   glow+=ring*.25*weight*mix(vec3(.80,.86,1.),vec3(.36,.42,1.),lod/7.);
   weight*=1.16;
 }
 return light+glow;
}
${noiseGLSL}
// Falling rain beyond the drops that are drawn one by one: three shells of streaks around the camera.
float curtains(vec3 ray,float distanceTo){
 float level=length(ray.xz),turn=atan(ray.x,-ray.z),sum=0.;
 if(level<.25)return 0.;
 for(int i=0;i<3;i++){
   float shell=float(i),range=70.*pow(2.3,shell);
   float height=ray.y/level*range;
   vec2 q=vec2(turn*(210.+90.*shell)+height*(.42+.1*shell),0.);
   float lane=floor(q.x),chance=hash21(vec2(lane,shell*17.));
   float fall=(height+uTime*(34.+10.*chance))/(13.+9.*shell)+chance*31.;
   float drop=hash21(vec2(lane,floor(fall)+shell*7.));
   float streak=smoothstep(0.,.25,fract(fall))*(1.-smoothstep(.45,.95,fract(fall)));
   float thin=1.-abs(fract(q.x)-.5)*2.;
   sum+=step(1.-.34*uRain,drop)*streak*smoothstep(.62,1.,thin)*(.5+.5*drop)
       *smoothstep(range*.8,range*1.3,distanceTo)*(1.-.22*shell);
 }
 return sum;
}
void main(){
 float depth=texture2D(uDepth,vUv).r;
 vec3 c=texture2D(uImage,vUv).rgb;
 float z=viewDepth(depth);
 vec3 delta=vRay*z;float distanceTo=length(delta);
 vec3 ray=delta/distanceTo;
 float sunward=max(dot(ray,uSun),0.);
 float beamDepth=1.;
 if(depth<1.) {
   float optical=hazeDepth(delta,uCamera.y);
   float towardSun=pow(sunward,11.);
   vec3 haze=uNight>.5
      ?mix(vec3(.16,.26,.37),vec3(.55,.45,.38),towardSun)
      :mix(vec3(.067,.154,.30),vec3(.32,.21,.206),towardSun);
   float air=1.-exp(-min(optical,1.8));
   c=mix(c,haze,air);
   beamDepth=air*(2.-air);
   if (uNight<.5) {
     float range=min(distanceTo,7800.);
     float shafts=0., valleyFog=0.;
     float thickness=78.+abs(ray.y)*range*.10;
     vec3 stride=ray*(.25*range);
     vec3 samplePoint=uCamera+.5*stride;
     for (int i=0; i<4; i++) {
       float curl=sin(dot(samplePoint.xz,vec2(.0026,-.0013))+uTime*.018);
       float layer=(samplePoint.y-132.-56.*curl)/thickness;
       float bank=exp(-layer*layer)*78./thickness;
       valleyFog+=bank;
       float mist=exp(-max(samplePoint.y,0.)/345.);
       shafts+=sunlightAt(samplePoint,uSun,uTime)*(.83*mist+.58*bank);
       samplePoint+=stride;
     }
     c=mix(c,haze,1.-exp(-valleyFog*range*.000011));
     float scattered=(1.-exp(-shafts*.25*range*.00015))*(.14+.86*pow(sunward,5.));
     // The deck cuts the shafts off. Once it opens, the washed air is full of them.
     c+=vec3(.82,.34,.102)*scattered*(1.-smoothstep(.35,.95,uStorm))*(1.+1.5*uAfterglow+1.6*uStorm);
   }
 }
 if (uNight<.5) {
   float halo=exp(-length(ray-uSun)*14.)*uSunVisibility;
   c+=vec3(.55,.251,.074)*beamDepth*sunbeams(ray,sunward);
   c+=vec3(.63,.263,.094)*halo*smoothstep(48.,660.,distanceTo);
 }
 // The weather is under the deck. Summits and aircraft above it stay in the sun.
 float under=uStorm*(1.-smoothstep(1500.,2150.,uCamera.y+delta.y));
 vec2 level=normalize(ray.xz+1e-5);
 // Light comes in low under the far edge of the deck, so the rain toward the sun glows.
 float toSlit=pow(max(0.,dot(level,normalize(uSun.xz))),6.)*exp(-max(0.,ray.y)*5.)*exp(-max(0.,uCamera.y-160.)/420.);
 if(under>.001&&depth<1.) {
   float gray=dot(c,vec3(.21,.72,.07));
   // What is close keeps its colour; distance is where the weather is.
   float away=smoothstep(60.,900.,distanceTo);
   vec3 dim=mix(c*vec3(.66,.70,.76),mix(vec3(gray),c,.62)*vec3(.34,.46,.58)+vec3(.002,.005,.009),away);
   c=mix(c,dim,under*(1.-.65*uNight));
   float wall=1.-exp(-distanceTo*(.00002+.000085*uRain));
   vec3 veil=mix(vec3(.034,.058,.088),vec3(.62,.29,.105),toSlit*(1.-uNight));
   c=mix(c,veil*(1.+uNight),wall*under);
 }
 if(uFlash>.001&&depth<1.) {
   // The surface comes back out of the depth buffer, so a flash costs no light in any material.
   vec3 at=uCamera+delta;
   vec3 face=cross(dFdx(at),dFdy(at));
   face=dot(face,face)>0.?normalize(face):vec3(0.,1.,0.);
   if(dot(face,ray)>0.)face=-face;
   vec3 toward=uFlashAt-at;float range=length(toward);
   float lit=.22+.95*max(0.,dot(face,toward/range));
   c+=(c*2.7+vec3(.006,.008,.012))*vec3(.74,.84,1.12)*uFlash*lit/(1.+range*range/5.5e6);
 }
 vec4 clouds=texture2D(uClouds,vUv);
 if(any(greaterThan(clouds,vec4(.001)))){
 vec2 pixel=vUv*uCloudSize-.5,base=floor(pixel),f=fract(pixel);
 clouds=vec4(0.);float total=0.;
 int margin=uStorm>0.?1:0;
 for(int y=-margin;y<2+margin;y++)for(int x=-margin;x<2+margin;x++){
   vec2 offset=vec2(float(x),float(y));vec2 uv=(base+offset+.5)/uCloudSize;
   float nearby=texture2D(uDepth,uv).r;
   float weight=tapWeight(offset.x-f.x)*tapWeight(offset.y-f.y);
   weight*=exp(-abs(viewDepth(nearby)-z)/max(1.,z*.015));
   clouds+=texture2D(uClouds,uv)*weight;total+=weight;
 }
 clouds/=max(total,.00001);
 }
 if (uNight>.5) {
   float cloudLight=dot(clouds.rgb,vec3(.21,.72,.07));
   clouds.rgb=cloudLight*vec3(.35,.46,.66);
 }
 // The sun is bright enough to burn through the last hundredth of a closed deck.
 if(uStorm>0.)c*=1.-smoothstep(.80,.985,clouds.a);
 c=c*(1.-clouds.a)+clouds.rgb;
 float rainHere=uRain*smoothstep(.80,.99,uBelow);
 if(rainHere>.02){
   vec3 lit=mix(vec3(.10,.135,.18),vec3(.95,.52,.24),toSlit*.8*(1.-uNight))+vec3(.8,.9,1.2)*uFlash;
   c+=lit*curtains(ray,depth<1.?distanceTo:1.e5)*rainHere*.17;
 }
 float luminance=dot(c,vec3(.21,.72,.07));
 if(uNight>.5){
   float warmth=smoothstep(.035,.25,c.r-c.b)*smoothstep(.01,.15,c.r-c.g);
   vec3 moonlit=mix(c,vec3(luminance),.13)*vec3(.12,.17,.27);
   if(depth<1.) {
     float altitude=uCamera.y+delta.y;
     float alpine=smoothstep(380.,1470.,altitude)*(1.-clouds.a);
     float local=(1.-smoothstep(120.,490.,distanceTo))*smoothstep(.21,1.6,altitude);
     moonlit+=(alpine*vec3(.086,.16,.24)+local*vec3(.17,.21,.25))*sqrt(max(c,vec3(0.)));
   }
   c=moonlit+vec3(.029,.053,.084)*sqrt(max(luminance,0.))
       +warmth*c*vec3(.83,.60,.31);
 } else {
   vec3 tint=mix(vec3(.81,.96,1.042),vec3(1.18,1.,.90),smoothstep(.04,.60,luminance));
   c=max(vec3(0.),mix(vec3(luminance),c,1.16)*tint);
 }
 if(uBoltSize.x>.5)c+=boltLight(vUv);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
