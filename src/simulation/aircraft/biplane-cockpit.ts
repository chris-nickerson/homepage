import * as T from "three";
import type { Airframe } from "./airframe";
import { surface } from "./shapes";

/** The hole in the top of the fuselage, an ellipse seen from above. The leather rim and the tub are
 * slightly smaller. The seat, stick, dash and windscreen are placed separately. */
export const cockpitOpening = {
  centerZ: 0.96,
  halfWidth: 0.6,
  halfLength: 1.07,
};

function instrumentPanel() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#1a292b";
  ctx.fillRect(0, 0, 512, 256);
  for (const [x, y, r] of [
    [112, 105, 62],
    [256, 95, 70],
    [400, 105, 62],
    [180, 211, 22],
    [330, 211, 22],
  ]) {
    ctx.fillStyle = "#b1b6aa";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#101d22";
    ctx.beginPath();
    ctx.arc(x, y, r - 5, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ctx.strokeStyle = "#ddd8b9";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.sin(a) * (r - 11), y + Math.cos(a) * (r - 11));
      ctx.lineTo(x + Math.sin(a) * (r - 17), y + Math.cos(a) * (r - 17));
      ctx.stroke();
    }
    ctx.strokeStyle = "#e7b37b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - r * 0.35, y - r * 0.49);
    ctx.stroke();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

function addWindscreen({ mesh, tube, metal }: Airframe) {
  const glass = new T.MeshPhysicalMaterial({
    color: 0x87c9d1,
    roughness: 0.09,
    metalness: 0.08,
    clearcoat: 1,
    transparent: true,
    opacity: 0.44,
    side: T.DoubleSide,
    depthWrite: false,
  });
  /** The point `angle` around the curve and `height` up it, from 0 at the base to 1 at the top. */
  function screenPoint(angle: number, height: number) {
    const s = Math.sin(angle),
      c = Math.cos(angle);
    return new T.Vector3(
      0.63 * s,
      0.96 - 0.18 * Math.abs(s) + height * 0.58 * c,
      -0.15 - 0.32 * c * (1 - height * 0.45),
    );
  }
  const screenPos: number[] = [],
    screenUV: number[] = [],
    screenIdx: number[] = [],
    top: T.Vector3[] = [],
    base: T.Vector3[] = [];
  for (let i = 0; i <= 32; i++) {
    const angle = (i / 32 - 0.5) * Math.PI;
    for (let j = 0; j <= 8; j++) {
      const height = j / 8;
      screenPos.push(...screenPoint(angle, height));
      screenUV.push(i / 32, height);
    }
    top.push(screenPoint(angle, 1));
    base.push(screenPoint(angle, 0));
  }
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 8; j++) {
      const a = i * 9 + j,
        b = a + 9;
      screenIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const windscreen = mesh(surface(screenPos, screenUV, screenIdx), glass);
  windscreen.castShadow = false;
  tube(top, 0.032, metal);
  tube(base, 0.024, metal);
}

/** The open cockpit, from its leather rim to the windscreen. The rim follows the fuselage's
 * `profile`. Returns the stick, which moves with the controls. */
export function addCockpit(airframe: Airframe, profile: T.CatmullRomCurve3) {
  const {
    root,
    mesh,
    rod,
    tube,
    ellipsoid,
    cream,
    metal,
    black,
    leather,
    wood,
  } = airframe;
  const { centerZ, halfWidth, halfLength } = cockpitOpening;
  const cockpitPoints: T.Vector3[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2,
      x = Math.cos(a) * (halfWidth - 0.025),
      z = centerZ + Math.sin(a) * (halfLength - 0.03);
    let lo = 0,
      hi = 1;
    for (let step = 0; step < 16; step++) {
      const mid = (lo + hi) * 0.5;
      if (profile.getPoint(mid).z < z) lo = mid;
      else hi = mid;
    }
    const section = profile.getPoint((lo + hi) * 0.5);
    cockpitPoints.push(
      new T.Vector3(
        x,
        0.05 + section.y * Math.sqrt(Math.max(0, 1 - (x / section.x) ** 2)),
        z,
      ),
    );
  }
  tube(cockpitPoints, 0.095, leather, true);
  const liningPositions: number[] = [],
    liningIndices: number[] = [];
  cockpitPoints.forEach((p, i) => {
    liningPositions.push(
      p.x * 0.99,
      p.y - 0.025,
      p.z,
      p.x * 0.84,
      0.48,
      centerZ + (p.z - centerZ) * 0.87,
    );
    const a = i * 2,
      b = ((i + 1) % cockpitPoints.length) * 2;
    liningIndices.push(a, b, a + 1, b, b + 1, a + 1);
  });
  // The lining is untextured, but every part merged into one mesh needs uv coordinates.
  const lining = surface(
    liningPositions,
    new Float32Array((liningPositions.length / 3) * 2),
    liningIndices,
  );
  mesh(lining, black);
  const tub = mesh(
    new T.SphereGeometry(1, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    black,
    0,
    0.78,
    centerZ,
  );
  tub.scale.set(halfWidth - 0.01, 0.48, halfLength - 0.03);
  // The tub is seen from inside. This makes every black part of the biplane double-sided.
  black.side = T.DoubleSide;
  ellipsoid(0, 0.52, 1.34, 0.42, 0.1, 0.39, leather);
  const seat = ellipsoid(0, 0.82, 1.68, 0.43, 0.42, 0.11, leather);
  seat.rotation.x = -0.12;
  for (const x of [-0.23, 0.23]) {
    const belt = mesh(
      new T.BoxGeometry(0.075, 0.025, 0.67),
      cream,
      x,
      0.65,
      1.22,
    );
    belt.rotation.x = -0.32;
  }
  mesh(new T.BoxGeometry(0.14, 0.035, 0.11), metal, 0, 0.64, 1.14);
  const stick = new T.Group();
  stick.position.set(0, 0.4, 0.68);
  root.add(stick);
  stick.add(rod([0, 0, 0], [0, 0.43, -0.1], 0.024, metal));
  ellipsoid(0, 0.45, -0.1, 0.075, 0.04, 0.035, black, stick);
  const gauges = instrumentPanel();
  const dash = mesh(
    new T.PlaneGeometry(0.92, 0.46),
    new T.MeshStandardMaterial({ map: gauges, roughness: 0.85 }),
    0,
    0.77,
    0.03,
  );
  dash.rotation.x = -0.2;
  tube(
    [
      new T.Vector3(-0.49, 0.58, 0.015),
      new T.Vector3(-0.45, 1.03, 0.015),
      new T.Vector3(0.45, 1.03, 0.015),
      new T.Vector3(0.49, 0.58, 0.015),
    ],
    0.025,
    wood,
  );
  addWindscreen(airframe);
  return stick;
}
