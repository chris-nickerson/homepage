import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { WORLD_SIZE } from "../inlet/terrain";
import { seededRandom } from "../math";

export function canopyFootprints(
  trees: { x: number; z: number; r: number; h: number }[],
  sun: T.Vector3,
) {
  const side = 768;
  const mask = new Uint8Array(side * side);
  const scale = side / WORLD_SIZE;
  for (const tree of trees) {
    const length = Math.min(3.2, 0.62 / sun.y) * tree.h;
    const rootX = (tree.x / WORLD_SIZE + 0.5) * side - 0.5;
    const rootZ = (tree.z / WORLD_SIZE + 0.5) * side - 0.5;
    const dx = -sun.x * length * scale;
    const dz = -sun.z * length * scale;
    const span = Math.max(dx * dx + dz * dz, Number.EPSILON);
    const radius = 0.7 + tree.r * scale;
    const minZ = Math.max(0, Math.floor(Math.min(rootZ, rootZ + dz) - radius));
    const maxZ = Math.min(
      side - 1,
      Math.floor(Math.max(rootZ, rootZ + dz) + radius),
    );
    const minX = Math.max(0, Math.floor(Math.min(rootX, rootX + dx) - radius));
    const maxX = Math.min(
      side - 1,
      Math.floor(Math.max(rootX, rootX + dx) + radius),
    );
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const t = T.MathUtils.clamp(
          ((x - rootX) * dx + (z - rootZ) * dz) / span,
          0,
          1,
        );
        const xDiff = (x - rootX - dx * t) / radius,
          zDiff = (z - rootZ - dz * t) / radius;
        const opacity =
          Math.max(0, 1 - xDiff * xDiff - zDiff * zDiff) * (0.54 - 0.32 * t);
        const i = z * side + x;
        mask[i] += Math.round((255 - mask[i]) * opacity);
      }
    }
  }
  const map = new T.DataTexture(mask, side, side, T.RedFormat);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** The UVs cover one tree. The instance shader selects its column in the three-tree atlas. */
export function createCanopy() {
  const canvas = document.createElement("canvas");
  canvas.width = 384 * 3;
  canvas.height = 768;
  const ctx = canvas.getContext("2d")!;
  const sunlit = ["#88a16a", "#9fb077", "#739362"];
  const shaded = ["#224031", "#314b3e", "#1d4032"];
  const mid = ["#416647", "#4c7147", "#53774c"];
  for (let variant = 0; variant < 3; variant++) {
    ctx.save();
    ctx.translate(variant * 384, 0);
    ctx.beginPath();
    ctx.rect(2, 0, 380, 768);
    ctx.clip();
    const random = seededRandom(92 + variant * 171);
    ctx.fillStyle = "#473a31";
    ctx.beginPath();
    ctx.moveTo(188, 767);
    ctx.lineTo(192, 3);
    ctx.lineTo(196, 767);
    ctx.fill();
    const core = ctx.createLinearGradient(0, 20, 0, 705);
    core.addColorStop(0, "#677b53");
    core.addColorStop(1, "#243e31");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(192, 8);
    ctx.lineTo(192 + 73, 712);
    ctx.lineTo(192 - 73, 712);
    ctx.fill();
    ctx.lineCap = "round";
    const tiers = [20, 22, 17][variant];
    for (let row = tiers; row >= 0; row--) {
      const age = row / tiers;
      const radius =
        5 +
        Math.pow(age, variant === 1 ? 1.22 : 0.93) *
          (variant === 2 ? 138 : 166);
      const spread = radius * (row % 3 === 0 ? 1 : 0.65 + random() * 0.26);
      for (const side of [-1, 1]) {
        const height = 25 + age * 626 + (random() - 0.5) * 19;
        const reach = spread * (0.83 + random() * 0.17);
        const sag = (25 + age * 54) * (0.7 + random() * 0.45);
        const upturn = sag * (0.15 + random() * 0.35);
        const light = random();
        const sprays = 4 + Math.floor(reach * 0.32);
        for (let i = 0; i <= sprays; i++) {
          const t = i / sprays;
          const x = 192 + reach * t * side;
          const y = height + t * (sag - t * upturn);
          const size =
            (7 + 24 * Math.sqrt(age)) *
            (1 - t * 0.52) *
            (0.75 + random() * 0.54);
          for (let k = 0; k < 6; k++) {
            const dy = (3.5 - k) * 0.32;
            const palette =
              k < 3 ? shaded : k === 5 && light + random() > 1 ? sunlit : mid;
            ctx.strokeStyle = palette[Math.floor(random() * palette.length)];
            ctx.lineWidth = 1.5 + size * (0.135 + random() * 0.15);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(
              x + side * size * (0.4 + 0.8 * random()),
              y + size * dy * (0.68 + random() * 0.8),
            );
            ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  const planes: T.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new T.PlaneGeometry(2, 1);
    g.translate(0, 0.5, 0);
    g.rotateY((i * Math.PI) / 3);
    planes.push(g);
  }
  const geometry = mergeGeometries(planes);
  return { geometry, texture };
}

/** Shares instance transforms with the atlas canopy. X and Z scale by crown radius, Y by tree height. */
export function createNearCanopy() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!,
    random = seededRandom(381);
  const spineAt = (x: number) => {
    const u = x / 504;
    return 128 - 66 * u + 87 * u * u;
  };
  const barkX = 10,
    barkY = 128;
  ctx.lineCap = "round";
  ctx.fillStyle = "#d8d0bc";
  ctx.fillRect(barkX - 10, barkY - 10, 20, 20);
  ctx.strokeStyle = "#b6ad98";
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let x = 0; x <= 504; x += 12) ctx.lineTo(x, spineAt(x));
  ctx.stroke();
  for (let k = 0; k < 30; k++) {
    const x = 5 + k * 16;
    const spine = spineAt(x);
    for (const side of [-1, 1]) {
      const reach = (1 - k / 30) ** 0.57 * (63 + 54 * random());
      const fork = 24 + random() * 30;
      ctx.strokeStyle = "#babcaa";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, spine);
      ctx.lineTo(x + fork, spine + side * reach);
      ctx.stroke();
      for (let j = 0; j < 16; j++) {
        const t = j / 16;
        const xx = x + t * fork;
        const yy = spine + side * reach * t;
        const light = Math.round(145 + t * 53 + random() * 54);
        ctx.strokeStyle = `rgb(${light},${light},${light})`;
        ctx.lineWidth = 2.6 + random() * 2;
        ctx.beginPath();
        ctx.moveTo(xx + 11 + random() * 13, yy + side * (3 + random() * 8));
        ctx.lineTo(xx, yy);
        ctx.lineTo(xx - 4 - random() * 9, yy + side * (2 + random() * 7));
        ctx.stroke();
      }
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  const positions: number[] = [],
    uvs: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  for (let tier = 0; tier < 14; tier++) {
    const age = 1 - tier / 13;
    const y = 0.97 - age * 0.79;
    const radius =
      0.035 + age ** 0.92 * (tier % 3 === 0 ? 0.97 : 0.71 + 0.21 * random());
    for (let branch = 0; branch < 7; branch++) {
      const angle = (branch * Math.PI * 2) / 7 + tier * 2.399,
        dx = Math.cos(angle),
        dz = Math.sin(angle);
      const reach = radius * (0.68 + random() * 0.41),
        spread = (0.23 + random() * 0.1) * (0.17 + age * 0.83);
      const branchY = y + (random() - 0.5) * 0.034;
      const roll = (random() - 0.5) * 1.7,
        droop = 0.009 + age * (0.044 + random() * 0.051);
      for (let plane = 0; plane < 2; plane++) {
        const offset = positions.length / 3;
        const angleAround = roll + (plane * Math.PI) / 2;
        const width = Math.cos(angleAround) * spread * 0.49;
        const height = Math.sin(angleAround) * spread * 0.266;
        for (const [t, side] of [
          [0, -1],
          [1, -1],
          [0, 1],
          [1, 1],
        ]) {
          const sideways = width * side;
          positions.push(
            dx * t * reach - dz * sideways,
            branchY - t * droop + height * side,
            dz * t * reach + dx * sideways,
          );
          uvs.push(t, side * 0.5 + 0.5);
          const light = 0.5 + y * 0.65 + random() * 0.2 + t * 0.55;
          colors.push(
            (0.098 + t * 0.034) * light,
            0.186 * light,
            0.087 * light,
          );
        }
        indices.push(
          offset,
          offset + 1,
          offset + 2,
          offset + 2,
          offset + 1,
          offset + 3,
        );
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const trunk = new T.CylinderGeometry(0.008, 0.041, 1.04, 6);
  trunk.translate(0, 0.48, 0);
  const trunkUV = trunk.getAttribute("uv");
  const trunkColor = new Float32Array(trunkUV.count * 3);
  for (let i = 0; i < trunkUV.count; i++) {
    trunkUV.setXY(i, barkX / canvas.width, 1 - barkY / canvas.height);
    trunkColor.set([0.13, 0.09, 0.047], i * 3);
  }
  trunk.setAttribute("color", new T.BufferAttribute(trunkColor, 3));
  const geometry = mergeGeometries([g, trunk]);
  g.dispose();
  trunk.dispose();
  return { geometry, texture };
}
