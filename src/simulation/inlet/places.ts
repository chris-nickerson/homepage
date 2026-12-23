import * as T from "three";

export type PlaceId = "memory" | "workshop" | "dock";

/** The three stations along the shore, and the water where an aircraft ties up at each. */
export const places = {
  memory: {
    x: -292,
    z: 1800,
    berth: new T.Vector3(-153, 6.6, 1828),
    color: 0x7da28a,
  },
  workshop: {
    x: 752,
    z: -1280,
    berth: new T.Vector3(636, 6.6, -1252),
    color: 0xc24e2e,
  },
  dock: {
    x: -1030,
    z: -1420,
    berth: new T.Vector3(-1115, 6.6, -1392),
    color: 0xe9dfbe,
  },
} satisfies Record<
  PlaceId,
  {
    x: number;
    z: number;
    berth: T.Vector3;
    color: number;
  }
>;

/** The place whose berth is nearest, if one is within reach of an aircraft on the water. */
export function nearestPlace({ x, z }: { x: number; z: number }) {
  let nearest: PlaceId | undefined,
    distance = 450;
  for (const [id, { berth }] of Object.entries(places)) {
    const d = Math.hypot(berth.x - x, berth.z - z);
    if (d < distance) {
      distance = d;
      nearest = id as PlaceId;
    }
  }
  return nearest;
}
