import * as T from "three";
import type { AircraftId } from "../../fleet";
import { smoothstep } from "../math";
import { PropellerMotion, type AircraftState } from "./aircraft-motion";
import type { Materials } from "./materials";
import type { Shapes } from "./shapes";

export interface PropellerPlan {
  id: Exclude<AircraftId, "kestrel">;
  x: number;
  y: number;
  z: number;
  scale?: number;
  blades?: number;
  bladeMaterial?: T.MeshStandardMaterial;
  hubMaterial?: T.Material;
}

/** A hub with its blades, which fade into a blurred disc as they speed up. */
export function createPropeller(
  { mesh, ellipsoid }: Shapes,
  { wood, enamel, brass }: Materials,
  {
    id,
    x,
    y,
    z,
    scale = 1,
    blades = 2,
    bladeMaterial = wood,
    hubMaterial = enamel,
  }: PropellerPlan,
) {
  const propeller = new T.Group();
  propeller.position.set(x, y, z);
  propeller.scale.setScalar(scale);
  const rotor = new T.Group();
  propeller.add(rotor);
  const paint = bladeMaterial.clone();
  paint.onBeforeCompile = bladeMaterial.onBeforeCompile;
  paint.transparent = true;
  const bladeShape = new T.Shape();
  bladeShape.moveTo(-0.13, 0.12);
  bladeShape.bezierCurveTo(-0.36, 0.7, -0.34, 1.65, -0.1, 2.35);
  bladeShape.bezierCurveTo(0.03, 2.55, 0.24, 2.33, 0.27, 2.12);
  bladeShape.bezierCurveTo(0.31, 1.4, 0.17, 0.64, 0.13, 0.12);
  bladeShape.closePath();
  const bladeGeo = new T.ExtrudeGeometry(bladeShape, {
    depth: 0.065,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.035,
    bevelThickness: 0.025,
    curveSegments: 24,
  });
  for (let i = 0; i < blades; i++) {
    const blade = mesh(bladeGeo, paint, 0, 0, 0, rotor);
    blade.rotation.z = (i / blades) * Math.PI * 2;
    blade.rotation.y = 0.1;
  }
  const spinner = mesh(
    new T.ConeGeometry(0.27, 0.48, 32),
    hubMaterial,
    0,
    0,
    -0.23,
    propeller,
  );
  spinner.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ellipsoid(
      Math.sin(a) * 0.19,
      Math.cos(a) * 0.19,
      -0.06,
      0.028,
      0.028,
      0.035,
      brass,
      propeller,
    );
  }
  const blurMaterial = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      shutter: { value: 0 },
      opacity: { value: 0 },
      spacing: { value: (Math.PI * 2) / blades },
      paint: { value: paint.color },
    },
    vertexShader: `
        varying vec2 p;
        void main(){
          p=uv*2.-1.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
    fragmentShader: `
        varying vec2 p;
        uniform float shutter, opacity, spacing;
        uniform vec3 paint;
        void main(){
          float r=length(p);
          float bladeWidth=.16/max(.21,r);
          float theta=atan(-p.x,p.y)+shutter*.5;
          float angle=abs(mod(theta+spacing*.5,spacing)-spacing*.5);
          float arc=1.-smoothstep(shutter*.5-bladeWidth,shutter*.5+bladeWidth,angle);
          float density=bladeWidth / max(shutter,bladeWidth) * arc;
          density=mix(density,bladeWidth / spacing,smoothstep(spacing*.72,spacing,shutter));
          float edge=smoothstep(.1,.24,r)*(1.-smoothstep(.924,1.,r));
          vec3 tint=mix(paint,vec3(1.,.78,.42),smoothstep(.86,.93,r));
          gl_FragColor=vec4(tint,edge*opacity*min(.85,density));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
  });
  const disc = mesh(
    new T.CircleGeometry(2.48, 64),
    blurMaterial,
    0,
    0,
    -0.07,
    propeller,
  );
  disc.castShadow = false;
  disc.visible = false;
  const motor = new PropellerMotion(id, Math.sign(x));
  return {
    hub: propeller,
    update(dt: number, state: AircraftState) {
      motor.update(dt, state);
      propeller.rotation.z = motor.angle;
      const blur = smoothstep(8, 51, motor.speed);
      rotor.visible = blur < 1;
      paint.opacity = 1 - blur;
      disc.visible = blur > 0;
      blurMaterial.uniforms.opacity.value = blur;
      blurMaterial.uniforms.shutter.value = motor.speed / 88;
    },
  };
}
