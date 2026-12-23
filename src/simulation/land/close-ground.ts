import * as T from "three";
import { terrainHeight, WATER_SIZE } from "../inlet/terrain";
import type { createGround } from "./ground";
import { gridHeight, omitLakeBed, terrainTiles } from "./height-grid";
import { shoreline } from "./shore";
import { smoothstep } from "../math";

/** A finer patch of ground, with its own shoreline, for the place a visitor is about to see up close. */
export function createCloseGround(
  scene: T.Scene,
  low: boolean,
  ground: Awaited<ReturnType<typeof createGround>>,
) {
  const { heightAt: coarse, detailCenter, detailRadius } = ground;
  let patch: T.Group | undefined, patchCoast: T.Mesh | undefined;
  let heightAt = coarse;
  const patchMaterial = ground.material.clone();
  patchMaterial.customProgramCacheKey = ground.material.customProgramCacheKey;
  patchMaterial.onBeforeCompile = (shader, renderer) => {
    ground.material.onBeforeCompile(shader, renderer);
    shader.uniforms.uIsDetail.value = 1;
  };
  /** Moves the detail to a new place, or takes it away. */
  function focus(x?: number, z?: number) {
    heightAt = coarse;
    if (patchCoast) {
      scene.remove(patchCoast);
      patchCoast.geometry.dispose();
      (patchCoast.material as T.Material).dispose();
      patchCoast = undefined;
    }
    if (patch) {
      scene.remove(patch);
      for (const tile of patch.children as T.Mesh[]) tile.geometry.dispose();
      patch = undefined;
    }
    if (x === undefined || z === undefined) {
      detailRadius.value = 0;
      return;
    }
    const size = 820,
      segments = low ? 180 : 340;
    const g = new T.PlaneGeometry(size, size, segments, segments);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0, z);
    const a = g.getAttribute("position");
    for (let i = 0; i < a.count; i++) {
      const xx = a.getX(i),
        zz = a.getZ(i),
        edge = smoothstep(
          size * 0.38,
          size * 0.5,
          Math.max(Math.abs(xx - x), Math.abs(zz - z)),
        );
      a.setY(i, T.MathUtils.lerp(terrainHeight(xx, zz), coarse(xx, zz), edge));
    }
    g.computeVertexNormals();
    if (low) {
      patch = terrainTiles(g, patchMaterial, segments / 4);
    } else {
      const mesh = new T.Mesh(g, patchMaterial);
      mesh.receiveShadow = true;
      patch = new T.Group().add(mesh);
    }
    for (const tile of patch.children as T.Mesh[])
      omitLakeBed(tile.geometry, WATER_SIZE);
    scene.add(patch);
    patchCoast = shoreline(g, detailCenter, detailRadius, true);
    scene.add(patchCoast);
    detailCenter.value.set(x, z);
    detailRadius.value = size * 0.5 - 0.2;
    const detail = gridHeight(g);
    heightAt = (xx, zz) =>
      Math.max(Math.abs(xx - x), Math.abs(zz - z)) < detailRadius.value
        ? detail(xx, zz)
        : coarse(xx, zz);
  }
  return {
    focus,
    /** The height of the ground as it is drawn, wherever the patch is. */
    heightAt: (x: number, z: number) => heightAt(x, z),
    update(time: number) {
      if (patchCoast)
        (patchCoast.material as T.ShaderMaterial).uniforms.uTime.value = time;
    },
  };
}
