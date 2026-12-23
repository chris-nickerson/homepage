import type { Soundscape } from "./sound/soundscape";
import type { Simulation } from "../simulation/simulation";
import type { StormPhase } from "../simulation/sky/storm-cycle";

const stormMessages: Partial<Record<StormPhase, string>> = {
  gathering: "Rain’s on the way.",
  breaking: "The storm is moving off.",
  afterglow: "After rain.",
};

type Flying = Pick<Simulation, "flight" | "landed" | "paused" | "rainRun"> & {
  world: { storm: Pick<Simulation["world"]["storm"], "cycle"> };
};

/** Tells the visitor once about each grove, change of weather and landing. It remembers what has been
 * said, so `update` can run as often as the page is redrawn. */
export function createAnnouncements(
  toast: (text: string) => void,
  sound: Pick<Soundscape, "groveReached">,
) {
  let grove = -1;
  let landing = 0;
  let storm: StormPhase = "clear";
  /** The storm the page opens under passes without comment. */
  let stormCalled = false;

  function announceGrove({ rainRun: run, flight }: Flying) {
    // A fresh run empties the groves, and each can then be announced again.
    if (!run.complete) grove = -1;
    else if (run.active && grove !== run.index) {
      grove = run.index;
      sound.groveReached();
      toast(`${run.grove.name} is ${flight.jet ? "in bloom" : "taking root"}.`);
    }
  }
  function announceStorm(sim: Flying) {
    const { phase } = sim.world.storm.cycle;
    if (sim.paused || phase === storm) return;
    storm = phase;
    const message = stormMessages[phase];
    if (stormCalled && message) toast(message);
  }
  function announceLanding({ landed, flight }: Flying) {
    if (!landed || flight.landingCount === landing) return;
    landing = flight.landingCount;
    const sink = flight.touchdownSink;
    toast(
      `${sink < 1.5 ? "Soft landing" : sink < 3 ? "Nice landing" : "On the floats"} · ${sink.toFixed(1)} m/s at touchdown`,
    );
  }

  return {
    update(sim: Flying) {
      // There is one toast, so when several things happen together the last of these shows.
      announceGrove(sim);
      announceStorm(sim);
      announceLanding(sim);
    },
    /** The visitor called a storm, or sent one away. While paused, says that the weather is waiting. */
    stormToggled(sim: Flying) {
      stormCalled = true;
      if (!sim.paused) return;
      storm = sim.world.storm.cycle.phase;
      toast(
        sim.world.storm.cycle.active
          ? "Resume the simulation to bring in the rain."
          : "Resume the simulation to clear the sky.",
      );
    },
  };
}
