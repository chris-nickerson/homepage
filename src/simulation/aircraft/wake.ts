import type { Flight } from "../flight/flight";
import { FLOAT_HEIGHT, FLOAT_OFFSET } from "../flight/float-contact";
import { terrainHeight } from "../inlet/terrain";
import type { LiveWater } from "../water/live-water";

/** Presses the aircraft on the water for one tick: its floats once down, and its downwash when low. */
export function pressWake(flight: Flight, water: LiveWater) {
  const { x, y, z } = flight.position;
  const cos = Math.cos(flight.heading),
    sin = Math.sin(flight.heading);
  const press = (
    right: number,
    ahead: number,
    radius: number,
    push: number,
    foam: number,
  ) =>
    water.press(
      x + cos * right + sin * ahead,
      z + sin * right - cos * ahead,
      radius,
      push,
      foam,
    );
  if (flight.onWater) {
    const { speed } = flight;
    const landing = flight.waterTime < 0.1 ? 12 + 9 * flight.touchdownSink : 0;
    if (speed > 0.5 || landing)
      for (const side of [-FLOAT_OFFSET, FLOAT_OFFSET]) {
        const plough = Math.min(1, (speed / 9) ** 2);
        const push = -plough * 24 - landing;
        press(side, 4, 2.2, push, plough * 0.7 + landing * 0.05);
        press(side, -5, 1.9, plough * 14, plough * 2.6);
      }
  } else {
    const height = y - FLOAT_HEIGHT;
    if (height < 42 && terrainHeight(x, z) < 0) {
      // The downwash that holds the aircraft up reaches the water when it flies low.
      const wash = Math.exp(-height / 12);
      for (const side of [-7, 7])
        press(side, -4, 4.2, -17 * wash, 1.1 * wash * wash);
    }
  }
}
