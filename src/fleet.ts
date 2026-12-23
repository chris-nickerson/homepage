export const fleet = {
  survey: {
    name: "Survey Biplane",
    maxRpm: 1920,
    description:
      "Quick to bank and happy at low speed. Try tracing the shoreline.",
  },
  kestrel: {
    name: "Kestrel Bloom",
    description:
      "Fast, tight turns. This scarlet jet plants flowers across the inlet.",
  },
  alder: {
    name: "Alder Courier",
    maxRpm: 2140,
    description:
      "Gentle turns and a long glide. A good choice for your first landing.",
  },
  marlin: {
    name: "Marlin Twin",
    maxRpm: 2280,
    description:
      "Two engines and a heavier feel. Start each turn a little earlier.",
  },
} as const;
export type AircraftId = keyof typeof fleet;

/** The Kestrel is the one jet: it has no propeller, and drops flowers where the others release water. */
export type JetId = "kestrel";
export type PropellerId = Exclude<AircraftId, JetId>;

export function isJet(id: AircraftId): id is JetId {
  return id === "kestrel";
}

export const IDLE_RPM = 650;

export function propellerRpm(
  id: PropellerId,
  throttle: number,
  onWater: boolean,
) {
  if (onWater && throttle < 0.01) return 0;
  return IDLE_RPM + (fleet[id].maxRpm - IDLE_RPM) * Math.sqrt(throttle);
}

export function isAircraftId(value: unknown): value is AircraftId {
  return typeof value === "string" && Object.hasOwn(fleet, value);
}
