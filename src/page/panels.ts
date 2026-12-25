import type { Simulation } from "../simulation/simulation";
import { $, setText, steersByTouch } from "./dom";
import { placeContent } from "./profile";

/** Shows the controls and panels that fit what the flight is doing, or that there is none. A button whose
 * words change to its next action is marked `on`, since "Resume, pressed" would say the opposite. */
export function showControls(sim?: Simulation) {
  const experience = $("experience");
  const flight = sim?.flight,
    arrival = sim?.arrival,
    map = !!sim?.map,
    landed = !!sim?.landed;
  const pilot = !!flight && !flight.assisted;
  const approaching = !!flight?.approach;
  experience.classList.toggle("visiting", !!arrival);
  experience.classList.toggle("piloting", pilot);
  experience.classList.toggle(
    "free-flight",
    pilot && !landed && !approaching && !sim.rainRun.active,
  );
  experience.classList.toggle("map-view", map);
  experience.classList.toggle("planting", !!sim?.view.trackingFlowers);
  document.querySelector(".introduction")!.toggleAttribute("inert", pilot);
  $("pilot-help").hidden = !pilot;
  $("touch-controls").hidden = !pilot || map;
  setText(
    $("fly").querySelector("span")!,
    pilot ? "You’re flying" : "Go flying",
  );
  $("watershed-panel").hidden = !map;
  $("view").classList.toggle("on", map);
  setText(
    $("view").querySelector("span")!,
    map ? "Back to flight" : "Watershed",
  );
  $("grow").classList.toggle("on", !!sim?.growing);
  setText($("growth-label"), sim?.growing ? "Normal speed" : "Watch it grow");
  $("place-panel").hidden = !arrival || arrival.stage === "approach";
  $("autopilot").hidden = arrival ? arrival.stage !== "approach" : !pilot;
  setText($("autopilot"), arrival ? "Back to the sky" : "Let it fly");
  experience.classList.toggle("on-water", landed);
  experience.classList.toggle(
    "settled-water",
    landed &&
      !!flight &&
      flight.waterTime > 7 &&
      !flight.shoreBlocked &&
      !flight.takingOff,
  );
  experience.classList.toggle("landing-approach", approaching);
  $("reset-view").hidden = !sim?.view.look.turned;
  $("flyby").hidden = !sim?.canFlyby || sim.view.look.turned || sim.paused;
  const camera = sim?.flyby ? "Chase" : "Flyby";
  $("flyby").classList.toggle("on", !!sim?.flyby);
  $("flyby").setAttribute("aria-label", `${camera} camera`);
  setText($("flyby").querySelector("b")!, camera);
  setText($("speed-label"), flight?.onWater ? "Water speed" : "Airspeed");
  $("pilot-power").hidden = !!arrival || map || !pilot;
  $("landing-panel").hidden = !!arrival || map || (!landed && !approaching);
  showRainRun(sim);
  const paused = !!sim?.paused,
    releasing = !!sim?.release.requested;
  $("night-flight").setAttribute("aria-pressed", String(!!sim?.night));
  $("storm").classList.toggle("on", !!sim?.world.storm.cycle.active);
  setText(
    $("storm").querySelector("span")!,
    sim?.world.storm.cycle.active ? "Clear the sky" : "Call the rain",
  );
  $("pause").classList.toggle("on", paused);
  $("pause").setAttribute(
    "aria-label",
    paused ? "Resume simulation" : "Pause simulation",
  );
  setText($("pause").querySelector("span")!, paused ? "Resume" : "Pause");
  $("water").setAttribute("aria-pressed", String(releasing));
  setText(
    $("water").querySelector("span")!,
    flight?.jet
      ? releasing
        ? "Dropping flowers"
        : "Drop flowers"
      : releasing
        ? "Water flowing"
        : "Release water",
  );
}

/** Shows the throttle and how a landing on the water is going. */
export function showPilot(sim: Simulation) {
  const { flight, landed } = sim;
  $<HTMLInputElement>("throttle").value = String(
    Math.round(flight.throttle * 100),
  );
  setText($("power-value"), `${Math.round(flight.throttle * 100)}%`);
  $("takeoff").hidden = !landed;
  $<HTMLButtonElement>("takeoff").disabled = flight.takingOff;
  setText($("takeoff"), flight.takingOff ? "Gathering speed…" : "Take off");
  const nearby = sim.nearestLandingPlace();
  $("landing-story").hidden = !landed || !nearby || flight.speed > 12;
  setText(
    $("landing-story"),
    nearby ? placeContent[nearby].action : "Read the story",
  );
  setText(
    $("landing-kicker"),
    landed
      ? nearby
        ? placeContent[nearby].name
        : "The inlet"
      : "Your approach · " + placeContent[flight.approach ?? "memory"].name,
  );
  setText(
    $("landing-title"),
    landed
      ? flight.takingOff
        ? "Back to the sky."
        : "On the water."
      : "Set it down gently.",
  );
  setText(
    $("landing-guidance"),
    landed
      ? flight.shoreBlocked
        ? "Shallow water ahead. Steer back toward the inlet."
        : flight.takingOff
          ? "Full power. Let the floats run, then lift away."
          : steersByTouch()
            ? "Power idled. Use the stick to steer."
            : "Use A / D to steer. Add power to taxi."
      : flight.position.y < 26
        ? "Gently lift the nose. Let the floats meet the water."
        : "Keep the wings level. Ease the nose down toward the open water.",
  );
}

/** Shows the readings that follow the aircraft. */
export function showInstruments(simulation: Simulation) {
  const { flight, presentation } = simulation;
  if (simulation.map || simulation.arrival) return;
  const speed = flight.onWater ? flight.speed : flight.airspeed;
  setText($("altitude"), String(Math.round(presentation.position.y)));
  setText($("airspeed"), String(Math.round(speed * 1.94384)));
  $("compass-needle").style.transform = `rotate(${presentation.heading}rad)`;
  if (flight.assisted) return;
  const vertical = Math.round(flight.velocity.y);
  setText($("vertical-speed"), (vertical > 0 ? "+" : "") + vertical);
  setText($("load-factor"), flight.loadFactor.toFixed(1));
  $("horizon-roll").style.transform = `rotate(${presentation.bank}rad)`;
  $("horizon-pitch").style.transform =
    `translateY(${Math.max(-22, Math.min(22, presentation.pitch * 52))}px)`;
}

export function showStatus(sim: Simulation) {
  const { flight, arrival, map, landed } = sim;
  setText(
    $("world-status"),
    arrival
      ? arrival.stage === "approach"
        ? "On final approach · " + placeContent[arrival.place].name
        : "On the water · " + placeContent[arrival.place].name
      : landed
        ? flight.takingOff
          ? "Taking off · you can still steer"
          : "On the water · you have the controls"
        : sim.paused
          ? "Paused"
          : map
            ? "Watershed map"
            : !flight.assisted
              ? flight.stall > 0.24
                ? "Ease the stick forward"
                : "You have the controls"
              : "Automatic flight",
  );
  if (map) {
    setText($("watered"), sim.watershed.wateredCells.toString());
    $("flower-metric").hidden = !flight.jet && !sim.release.bloomCount;
    setText($("flowers"), sim.release.bloomCount.toLocaleString());
    setText(
      $("released"),
      Math.round(sim.watershed.delivered).toLocaleString(),
    );
    setText(
      $("persistence-note"),
      sim.storageAvailable
        ? "Soil moisture is saved on this device."
        : "This browser can’t save soil moisture between visits.",
    );
  }
  setText(
    $("performance"),
    `${sim.paused ? "Paused" : Math.round(sim.fps) + " fps"} · ${sim.world.treeCount.toLocaleString()} trees · ${sim.renderer.getPixelRatio().toFixed(2)}× render scale`,
  );
}

function showRainRun(sim?: Simulation) {
  const active = !!sim?.rainRun.active;
  $("experience").classList.toggle("rain-running", active);
  if (!sim || !active || sim.map) {
    for (const id of ["rain-panel", "water-aim", "grove-label"])
      $(id).hidden = true;
    return;
  }
  $("rain-panel").hidden = false;
  const run = sim.rainRun,
    jet = sim.flight.jet;
  setText($("rain-count"), `Grove ${run.index + 1} of ${run.delivered.length}`);
  setText(
    $("rain-name"),
    run.finished
      ? jet
        ? "All three groves in bloom"
        : "All three groves watered"
      : run.grove.name,
  );
  setText(
    $("rain-instruction"),
    run.complete
      ? jet
        ? "This grove is in bloom."
        : "This grove has enough water."
      : run.missed
        ? "You passed the grove. Try another pass."
        : sim.release.active
          ? jet
            ? "Dropping flowers."
            : "Releasing water."
          : run.aimed
            ? `Right here. Hold Space or ${jet ? "Bloom" : "Spray"}.`
            : "Bring the small cross into the outlined grove.",
  );
  const percent = Math.round(run.progress * 100);
  $("rain-progress-fill").style.width = `${percent}%`;
  $("rain-progress").setAttribute("aria-valuenow", String(percent));
  setText($("rain-percent"), `${percent}% ${jet ? "in bloom" : "watered"}`);
  $("rain-next").hidden = !run.complete;
  setText(
    $("rain-next"),
    run.finished ? "Land at the field station" : "Next grove",
  );
  $("rain-retry").hidden = run.complete || !run.missed;
  const guide = sim.rainGuide();
  const place = (
    id: string,
    { visible, x, y }: typeof guide.aim,
    wanted: boolean,
  ) => {
    $(id).hidden = !wanted || !visible;
    $(id).style.left = `${x}px`;
    $(id).style.top = `${y}px`;
  };
  place("water-aim", guide.aim, !(jet && run.complete));
  place("grove-label", guide.grove, guide.distance >= 350 && !run.complete);
  $("water-aim").classList.toggle("on-target", run.aimed);
  setText($("grove-label-name"), run.grove.name);
  setText($("grove-distance"), `${Math.round(guide.distance / 10) * 10} m`);
}
