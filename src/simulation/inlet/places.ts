import { terrainHeight } from "./terrain";

export type PlaceId = "memory" | "workshop" | "dock";

export interface Place {
  x: number;
  z: number;
  berth: { x: number; z: number };
  /** The paint on its walls. */
  color: number;
}

/** The three stations along the shore, and the water where an aircraft ties up at each. */
export const places: Record<PlaceId, Place> = {
  memory: {
    x: -292,
    z: 1800,
    berth: { x: -153, z: 1828 },
    color: 0x7da28a,
  },
  workshop: {
    x: 752,
    z: -1280,
    berth: { x: 636, z: -1252 },
    color: 0xc24e2e,
  },
  dock: {
    x: -1030,
    z: -1420,
    berth: { x: -1115, z: -1392 },
    color: 0xe9dfbe,
  },
};

/** How high the ground floor of a place stands, clear of the slope beneath it and of the water. */
export function floorHeight({ x, z }: Place) {
  return Math.max(3, terrainHeight(x, z), terrainHeight(x, z + 28));
}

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
