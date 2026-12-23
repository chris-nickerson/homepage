import * as T from "three";
import { inletSun } from "../inlet/light";
import { seededRandom } from "../math";
import type { SceneUniforms, StormUniforms } from "../glsl";

/** Raymarched cloud volumes, self-shadowed toward the sun, with density from a generated 3D noise texture. */
export function createClouds(
  scene: T.Scene,
  low: boolean,
  view: SceneUniforms,
  storm: StormUniforms,
) {
  const random = seededRandom(442);
  const n = 48,
    data = new Uint8Array(n * n * n);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(random() * 255);
  const noise = new T.Data3DTexture(data, n, n, n);
  noise.format = T.RedFormat;
  noise.minFilter = T.LinearFilter;
  noise.magFilter = T.LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping;
  noise.unpackAlignment = 1;
  noise.needsUpdate = true;
  const vertex = `varying vec3 vLocal;void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
  const fragment = `precision highp sampler3D;uniform mat4 projectionMatrix;uniform mat4 modelMatrix;uniform sampler2D uDepth;uniform vec2 uResolution;uniform mat4 uProjectionInverse;uniform mat4 uCameraWorld;uniform sampler3D uNoise;uniform mat4 uInverse;uniform float uTime;uniform vec3 uLightRay;uniform float uStorm,uFlash;varying vec3 vLocal;
 float density(vec3 p){
  vec3 q=p*vec3(2.5,2.,2.5)+vec3(uTime*.004,0.,uTime*.001);
  float f=texture(uNoise,q*.12).r*.57+texture(uNoise,q*.29+4.).r*.28+texture(uNoise,q*.67+8.).r*.15;
  float a=length((p-vec3(-.17,-.05,.04))*vec3(3.4,3.2,3.2));
  float b=length((p-vec3(.08,.07,-.04))*vec3(3.1,2.8,3.1));
  float c=length((p-vec3(.27,-.06,.03))*vec3(4.5,4.2,3.9));
  float lobe=min(a,min(b,c));
  float edge=1.-smoothstep(.50,1.12,lobe+(.5-f)*1.1);
  float feather=(1.-smoothstep(.39,.5,abs(p.x)))*(1.-smoothstep(.39,.5,abs(p.y)))*(1.-smoothstep(.39,.5,abs(p.z)));
  return smoothstep(.36,.66,f)*edge*feather*.76;
 }
 void main(){
  vec3 ro=(uInverse*vec4(cameraPosition,1.)).xyz,rd=normalize(vLocal-ro);vec3 inv=1./rd;vec3 a=(-.5-ro)*inv,b=(.5-ro)*inv;vec3 mn=min(a,b),mx=max(a,b);float entry=max(max(mn.x,mn.y),mn.z),exitT=min(min(mx.x,mx.y),mx.z);entry=max(0.,entry);
  vec2 screenUV=gl_FragCoord.xy/uResolution;float opaqueDepth=texture2D(uDepth,screenUV).r;
  vec4 vp=uProjectionInverse*vec4(screenUV*2.-1.,opaqueDepth*2.-1.,1.);vp/=vp.w;
  vec3 opaqueLocal=(uInverse*uCameraWorld*vp).xyz;float opaqueT=dot(opaqueLocal-ro,rd);exitT=min(exitT,opaqueT);
  if(exitT<entry)discard;
  float stepSize=(exitT-entry)/float(STEPS);float t=entry+stepSize*.5;vec4 acc=vec4(0.);
  for(int i=0;i<STEPS;i++){
   vec3 p=ro+rd*t;float d=density(p);
   if(d>.008){float shade=density(p+.13*uLightRay)*.65+density(p+.27*uLightRay)*.35;float light=exp(-shade*4.5);vec3 c=mix(mix(vec3(.19,.23,.32),vec3(1.07,.82,.60),light),vec3(.055,.07,.09)+.07*light,uStorm)+vec3(.30,.35,.5)*uFlash*uStorm;float alpha=1.-exp(-d*stepSize*10.*(1.-uStorm));acc.rgb+=(1.-acc.a)*alpha*c;acc.a+=(1.-acc.a)*alpha;if(acc.a>.98)break;}
   t+=stepSize;
  }
  if(acc.a<.005)discard;gl_FragColor=vec4(acc.rgb/max(acc.a,.001),acc.a);

 }`;
  const clouds: T.Mesh[] = [];
  const placements = [
    [-2720, 1160, -2160, 3250, 480, 1530],
    [2350, 1640, -3370, 3300, 550, 1840],
    [-1800, 950, -5200, 2100, 650, 1800],
    [3900, 950, 1400, 2300, 650, 1800],
    [-4200, 1130, 1700, 2000, 700, 1700],
    [800, 1650, -6700, 3400, 650, 1900],
  ];
  for (const [x, y, z, sx, sy, sz] of placements) {
    const mat = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        uStorm: storm.uStorm,
        uFlash: storm.uFlash,
        uLightRay: {
          value: new T.Vector3(
            inletSun.x / sx,
            inletSun.y / sy,
            inletSun.z / sz,
          ).normalize(),
        },
        uNoise: { value: noise },
        uInverse: { value: new T.Matrix4() },
        uTime: { value: 0 },
        uDepth: view.uDepth,
        uResolution: view.uCloudSize,
        uProjectionInverse: view.uProjectionInverse,
        uCameraWorld: view.uCameraWorld,
      },
      defines: { STEPS: low ? 28 : 48 },
      side: T.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const cloud = new T.Mesh(new T.BoxGeometry(1, 1, 1), mat);
    cloud.position.set(x, y, z);
    cloud.scale.set(sx, sy, sz);
    cloud.updateMatrixWorld();
    mat.uniforms.uInverse.value.copy(cloud.matrixWorld).invert();
    cloud.layers.set(1);
    scene.add(cloud);
    clouds.push(cloud);
  }
  function update(time: number) {
    // The storm deck takes these clouds in.
    const gone = storm.uStorm.value > 0.98;
    clouds.forEach((c, i) => {
      c.visible = !gone;
      (c.material as T.ShaderMaterial).uniforms.uTime.value = time + i * 100;
    });
  }
  return { update };
}
