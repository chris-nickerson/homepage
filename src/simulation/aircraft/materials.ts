import * as T from "three";
import { slopeNormalGLSL } from "../glsl";

/** A fresh set for each aircraft, because each recolors its own. */
export function createMaterials() {
  const enamel = new T.MeshPhysicalMaterial({
    color: 0xb63d26,
    roughness: 0.39,
    metalness: 0.045,
    clearcoat: 0.72,
    clearcoatRoughness: 0.21,
  });
  const cream = new T.MeshStandardMaterial({
    color: 0xe8dfc5,
    roughness: 0.72,
  });
  const petrol = new T.MeshStandardMaterial({
    color: 0x183d43,
    roughness: 0.37,
    metalness: 0.32,
  });
  const metal = new T.MeshStandardMaterial({
    color: 0xbac6c5,
    roughness: 0.3,
    metalness: 0.82,
  });
  const brass = new T.MeshStandardMaterial({
    color: 0xc0a478,
    roughness: 0.34,
    metalness: 0.75,
  });
  const black = new T.MeshStandardMaterial({
    color: 0x16232a,
    roughness: 0.65,
  });
  const leather = new T.MeshStandardMaterial({
    color: 0x62392a,
    roughness: 0.78,
  });
  const wood = new T.MeshStandardMaterial({
    color: 0x84502d,
    roughness: 0.43,
    metalness: 0.05,
  });
  wood.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vWood;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vWood=position;",
    );
    shader.fragmentShader = "varying vec3 vWood;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float grain=sin(vWood.x*55.+sin(vWood.y*3.)*.7);diffuseColor.rgb*=.94+.06*grain;
    `,
    );
  };
  const fabric = cream.clone();
  fabric.color.setHex(0xeadbb8);
  fabric.roughness = 0.49;
  fabric.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec2 vFabric;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vFabric=uv;",
    );
    shader.fragmentShader =
      `
      varying vec2 vFabric;
      float fabricBand(float x, float from, float to, float feather) {
        return smoothstep(from-feather,from+feather,x) - smoothstep(to-feather,to+feather,x);
      }
      ${slopeNormalGLSL}
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float x = abs(vFabric.x), t = vFabric.y;
      float bow = sin(t * 3.14159);
      float spar = 1.-smoothstep(.018,.048,abs(t-.30));
      float spanPhase = vFabric.x * .64;
      float underTape = abs(fract(spanPhase)-.5);
      float detailFade = 1.-smoothstep(.10,.62,fwidth(spanPhase));
      float tape = (1.-smoothstep(.012,.039,underTape))*detailFade;
      float feather = max(.012, .5*fwidth(vFabric.x));
      float paint = fabricBand(x,8.74,10.37,feather);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.43,.035,.016),paint);
      float line = fabricBand(x,8.562,8.638,feather) + fabricBand(x,10.48,10.52,feather);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.045,.05),clamp(line,0.,1.));
      diffuseColor.rgb *= 1. - .11*tape*bow;
    `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      float camber = .073 * cos(spanPhase*6.283185) * bow;
      normal = slopeNormal(normal, -vViewPosition,
        detailFade*vec2(dFdx(camber),dFdy(camber)));`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_pars_fragment>",
      `#include <lights_physical_pars_fragment>
      float openFabric;
      void lightFabric(IncidentLight light, vec3 position, vec3 n, vec3 viewDir,
        vec3 coatNormal, PhysicalMaterial material, inout ReflectedLight reflected) {
        RE_Direct(light, position, n, viewDir, coatNormal, material, reflected);
        float wrap = clamp(.36-dot(n, light.direction), 0., 1.);
        float forward = pow(max(0., dot(-light.direction, viewDir)), 3.);
        reflected.directDiffuse += light.color * vec3(.37,.23,.087) *
          wrap * (.13+.87*forward) * openFabric;
      }
      #undef RE_Direct
      #define RE_Direct lightFabric`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      `openFabric = (1.-.65*tape)*(1.-.38*spar)*(1.-.96*clamp(paint+line,0.,1.));
      #include <lights_fragment_begin>`,
    );
  };
  return {
    enamel,
    cream,
    petrol,
    metal,
    brass,
    black,
    leather,
    wood,
    fabric,
  };
}
export type Materials = ReturnType<typeof createMaterials>;
