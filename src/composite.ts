import { stormOpening } from "./atmosphere";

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
 * Four depth-aware taps reject low-resolution samples across silhouettes.
 */
export const compositeFragment = `
uniform float uNight,uTime,uSunVisibility;
uniform vec3 uSun;
${stormOpening}
uniform sampler2D uImage,uClouds,uDepth;
uniform vec2 uCloudSize;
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
     c+=vec3(.82,.34,.102)*scattered;
   }
 }
 if (uNight<.5) {
   float halo=exp(-length(ray-uSun)*14.)*uSunVisibility;
   c+=vec3(.55,.251,.074)*beamDepth*sunbeams(ray,sunward);
   c+=vec3(.63,.263,.094)*halo*smoothstep(48.,660.,distanceTo);
 }
 vec4 clouds=texture2D(uClouds,vUv);
 if(any(greaterThan(clouds,vec4(.001)))){
 vec2 pixel=vUv*uCloudSize-.5,base=floor(pixel),f=fract(pixel);
 clouds=vec4(0.);float total=0.;
 for(int y=0;y<2;y++)for(int x=0;x<2;x++){
   vec2 offset=vec2(float(x),float(y));vec2 uv=(base+offset+.5)/uCloudSize;
   float nearby=texture2D(uDepth,uv).r;
   float weight=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y);
   weight*=exp(-abs(viewDepth(nearby)-z)/max(1.,z*.015));
   clouds+=texture2D(uClouds,uv)*weight;total+=weight;
 }
 clouds/=max(total,.00001);
 }
 if (uNight>.5) {
   float cloudLight=dot(clouds.rgb,vec3(.21,.72,.07));
   clouds.rgb=cloudLight*vec3(.35,.46,.66);
 }
 c=c*(1.-clouds.a)+clouds.rgb;
 float luminance=dot(c,vec3(.21,.72,.07));
 if(uNight>.5){
   float warmth=smoothstep(.035,.25,c.r-c.b)*smoothstep(.01,.15,c.r-c.g);
   vec3 moonlit=mix(c,vec3(luminance),.13)*vec3(.12,.17,.27);
   if(depth<1.) {
     float altitude=uCamera.y+delta.y;
     float alpine=smoothstep(380.,1470.,altitude);
     float local=(1.-smoothstep(120.,490.,distanceTo))*smoothstep(.21,1.6,altitude);
     moonlit+=(alpine*vec3(.086,.16,.24)+local*vec3(.17,.21,.25))*sqrt(max(c,vec3(0.)));
   }
   c=moonlit+vec3(.029,.053,.084)*sqrt(max(luminance,0.))
       +warmth*c*vec3(.83,.60,.31);
 } else {
   vec3 tint=mix(vec3(.81,.96,1.042),vec3(1.18,1.,.90),smoothstep(.04,.60,luminance));
   c=max(vec3(0.),mix(vec3(luminance),c,1.16)*tint);
 }
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
