import * as T from "three";
import { smoothstep } from "../math";
import type { Materials } from "./materials";
import { surface, type Shapes } from "./shapes";

/** Two floats with their struts and deck fittings, each `offset` model units from the centerline. */
export function addFloats(
  { mesh, rod, tube }: Shapes,
  { petrol, metal, brass }: Materials,
  offset: number,
) {
  for (const side of [-1, 1]) {
    rod([side * 1, -0.5, -1.9], [side * offset, -2.7, -1.45], 0.095, metal);
    rod([side * 0.7, -0.4, 1.25], [side * offset, -2.7, 1.25], 0.085, metal);
    rod([side * offset, -2.7, -1.45], [side * 0.7, -0.4, 1.25], 0.03, petrol);
  }
  rod([-offset, -2.68, -1.45], [offset, -2.68, -1.45], 0.065, metal);
  rod([-offset, -2.68, 1.25], [offset, -2.68, 1.25], 0.065, metal);
  // Chine-sided float hulls with a planing step, upswept bow and tapered stern.
  const floatMetal = new T.MeshStandardMaterial({
    color: 0xc5cbc8,
    roughness: 0.31,
    metalness: 0.72,
  });
  floatMetal.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying float vPanel;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vPanel=uv.y*6.5;",
      );
    shader.fragmentShader =
      "varying float vPanel;\n" +
      shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        float edge = abs(fract(vPanel+.5)-.5);
        float join = 1.-smoothstep(.007,.007+max(.007,fwidth(vPanel)),edge);
        float resolved = 1.-smoothstep(.08,.4,fwidth(vPanel));
        diffuseColor.rgb *= 1.-.22*join*resolved;
        roughnessFactor += (.035*cos(floor(vPanel)*3.)+.16*join)*resolved;`,
      );
  };
  for (const side of [-1, 1]) {
    const sections = [
      [-4.45, 0.025, 0.28],
      [-4.0, 0.26, 0.16],
      [-3.25, 0.49, 0.02],
      [-1.5, 0.57, 0],
      [0.45, 0.57, 0],
      [0.52, 0.56, 0.2],
      [2.5, 0.4, 0.25],
      [3.8, 0.12, 0.33],
      [4.05, 0.025, 0.34],
    ];
    const cross = [
      [0, 0.31],
      [0.82, 0.28],
      [1, 0.04],
      [0.75, -0.22],
      [0, -0.5],
      [-0.75, -0.22],
      [-1, 0.04],
      [-0.82, 0.28],
    ];
    const pos: number[] = [],
      idx: number[] = [],
      uv: number[] = [];
    for (const [z, w, lift] of sections)
      for (let k = 0; k < cross.length; k++) {
        const [x, y] = cross[k];
        pos.push(
          side * offset + x * w,
          -3.05 +
            0.39 * (1 - smoothstep(-4.45, -3.8, z)) +
            (y + (y < 0 ? lift : lift * 0.4)) * smoothstep(-4.45, -3.8, z),
          z,
        );
        uv.push(k / 8, (z + 4.45) / 8.5);
      }
    for (let j = 0; j < sections.length - 1; j++)
      for (let k = 0; k < 8; k++) {
        const a = j * 8 + k,
          b = j * 8 + ((k + 1) % 8);
        idx.push(a, a + 8, b, b, a + 8, b + 8);
      }
    mesh(surface(pos, uv, idx), floatMetal);
    const edge = sections.map(
      ([z, w, lift]) =>
        new T.Vector3(side * offset + w * 0.85, -2.77 + lift * 0.4, z),
    );
    tube(edge, 0.022, petrol);
    const inner = sections.map(
      ([z, w, lift]) =>
        new T.Vector3(side * offset - w * 0.85, -2.77 + lift * 0.4, z),
    );
    tube(inner, 0.022, petrol);
    mesh(
      new T.BoxGeometry(0.56, 0.025, 3.9),
      petrol,
      side * offset,
      -2.72,
      -0.45,
    );
    for (const z of [-1.45, 1.25])
      mesh(new T.BoxGeometry(0.44, 0.075, 0.4), metal, side * offset, -2.68, z);
    for (const z of [-2.65, 2.7]) {
      const eye = mesh(
        new T.TorusGeometry(0.09, 0.019, 6, 12),
        brass,
        side * offset,
        -2.66,
        z,
      );
      eye.rotation.y = Math.PI / 2;
    }
    for (const z of [-2.2, -1.2, -0.2, 0.8])
      rod(
        [side * offset - 0.24, -2.7, z],
        [side * offset + 0.24, -2.7, z],
        0.014,
        metal,
      );
  }
}
