import * as T from "three";

/** The two wingtip vectors stay live as the wings flex. The third light is the dorsal beacon. */
export function navigationLights(tips: T.Vector3[], beacon: T.Vector3) {
  const quad = new T.PlaneGeometry(2, 2);
  const geometry = new T.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.attributes = quad.attributes;
  geometry.instanceCount = 3;
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { lamps: { value: [...tips, beacon] }, time: { value: 0 } },
    vertexShader: `
      uniform vec3 lamps[3];
      uniform float time;
      varying vec2 point;
      varying vec3 tint;
      void main(){
        vec3 lamp=lamps[gl_InstanceID];
        vec4 eye=modelViewMatrix*vec4(lamp,1.);
        point=position.xy;
        float radius=clamp(-eye.z*.013,1.35,3.);
        eye.xy+=point*radius;
        eye.z+=.42;
        tint=lamp.x<0. ? vec3(3.2,.075,.018) : vec3(.025,5.6,1.52);
        if(gl_InstanceID==2){
          float pulse=pow(max(0.,cos(time*3.7)),5.);
          tint=vec3(2.7,.16,.035)*(.055+.945*pulse);
        }
        tint*=1.-smoothstep(340.,680.,-eye.z);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 point;
      varying vec3 tint;
      void main(){
        float d=dot(point,point);
        float core=exp(-95.*d);
        float halo=.17*exp(-12.*d)+.027*exp(-4.5*d);
        gl_FragColor=vec4(tint*(core+halo),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const lights = new T.Mesh(geometry, material);
  lights.name = "Navigation lights";
  lights.frustumCulled = false;
  lights.visible = false;
  return lights;
}
