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
export function propellerRpm(
  id: Exclude<AircraftId, "kestrel">,
  throttle: number,
  onWater: boolean,
) {
  if (onWater && throttle < 0.01) return 0;
  return 650 + (fleet[id].maxRpm - 650) * Math.sqrt(throttle);
}

export function isAircraftId(value: unknown): value is AircraftId {
  return typeof value === "string" && Object.hasOwn(fleet, value);
}
