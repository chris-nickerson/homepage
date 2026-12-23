/** What shaders in different folders share: GLSL functions, and uniforms passed by reference. */
import {
  Vector3,
  type DepthTexture,
  type Matrix4,
  type Vector2,
  type WebGLProgramParametersWithUniforms,
} from "three";

/** Gives a built-in material's fragment shader a value from each vertex: `declaration` is its type and
 * name, such as "vec2 vHull", and `value` the vertex expression it takes. */
export function passToFragment(
  shader: Pick<
    WebGLProgramParametersWithUniforms,
    "vertexShader" | "fragmentShader"
  >,
  declaration: string,
  value: string,
) {
  const name = declaration.split(" ")[1];
  shader.vertexShader =
    `varying ${declaration};\n` +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>\n${name} = ${value};`,
    );
  shader.fragmentShader = `varying ${declaration};\n` + shader.fragmentShader;
}

export const noiseGLSL = `
float hash21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
float fbm2(vec2 p){float n=0.,a=.5;for(int i=0;i<5;i++){n+=noise2(p)*a;p=p*2.03+vec2(13.4,7.9);a*=.5;}return n;}
`;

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

/** What every surface needs to know about the weather. One set of values, shared by reference. */
export const stormUniforms = () => ({
  uStorm: { value: 0 },
  uRain: { value: 0 },
  uWet: { value: 0 },
  uAfterglow: { value: 0 },
  uFlash: { value: 0 },
  uFlashAt: { value: new Vector3(0, 1200, 0) },
  /** 1 while the camera is under the deck, 0 once it has climbed through. */
  uBelow: { value: 1 },
});

export type StormUniforms = ReturnType<typeof stormUniforms>;
