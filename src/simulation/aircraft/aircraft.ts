import { createAirframe } from "./airframe";
import { buildBiplane } from "./biplane";
import { buildKestrel } from "./kestrel";
import { buildMonoplane } from "./monoplanes";
import { fleet, type AircraftId } from "../../fleet";

export function createAircraft(id: AircraftId) {
  const airframe = createAirframe(fleet[id].name);
  if (id === "kestrel") return buildKestrel(airframe);
  airframe.addFloats();
  airframe.addSprayBar();
  if (id === "survey") return buildBiplane(airframe);
  return buildMonoplane(airframe, id);
}
