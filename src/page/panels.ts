import type { Simulation } from "../simulation/simulation";
import { $, setText } from "./dom";
import { placeContent } from "./profile-view";

/** Shows the controls and panels that fit what the flight is doing, or that there is none. A button whose
 * words change to its next action is marked `on`, since "Resume, pressed" would say the opposite. */
export function showControls(sim?: Simulation) {
  const experience = $("experience");
  const flight = sim?.flight,
    arrival = sim?.arrival,
    map = !!sim?.map,
    landed = !!sim?.landed;
  const pilot = !!flight && !flight.assisted;
  experience.classList.toggle("visiting", !!arrival);
  experience.classList.toggle("piloting", pilot);
  experience.classList.toggle("map-view", map);
  experience.classList.toggle("planting", !!sim?.view.trackingFlowers);
  document.querySelector(".introduction")!.toggleAttribute("inert", pilot);
  $("pilot-help").toggleAttribute("hidden", !pilot);
  $("touch-controls").toggleAttribute("hidden", !pilot || map);
  setText(
    $("fly").querySelector("span")!,
    pilot ? "You’re flying" : "Go flying",
  );
  $("watershed-panel").toggleAttribute("hidden", !map);
  $("view").classList.toggle("on", map);
  setText(
    $("view").querySelector("span")!,
    map ? "Back to flight" : "Watershed",
  );
  $("place-panel").toggleAttribute(
    "hidden",
    !arrival || arrival.stage === "approach",
  );
  $("autopilot").toggleAttribute(
    "hidden",
    arrival ? arrival.stage !== "approach" : !pilot,
  );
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
  experience.classList.toggle(
    "landing-approach",
    !!sim?.manualApproach && !landed,
  );
  $("reset-view").toggleAttribute("hidden", !sim?.view.look.turned);
  $("flyby").toggleAttribute(
    "hidden",
    !sim?.canFlyby || sim.view.look.turned || sim.paused,
  );
  const camera = sim?.flyby ? "Chase" : "Flyby";
  $("flyby").classList.toggle("on", !!sim?.flyby);
  $("flyby").setAttribute("aria-label", `${camera} camera`);
  setText($("flyby").querySelector("b")!, camera);
  $("pilot-power").toggleAttribute("hidden", !!arrival || map || !pilot);
  $("landing-panel").toggleAttribute(
    "hidden",
    !!arrival || map || (!landed && !sim?.manualApproach),
  );
  showRainRun(sim);
  const paused = !!sim?.paused,
    releasing = !!sim?.release.requested;
  $("night-flight").setAttribute("aria-pressed", String(!!sim?.night));
  $("storm").classList.toggle("on", !!sim?.storm.cycle.active);
  setText(
    $("storm").querySelector("span")!,
    sim?.storm.cycle.active ? "Clear the sky" : "Call the rain",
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
  if (document.activeElement !== $("throttle"))
    $<HTMLInputElement>("throttle").value = String(
      Math.round(flight.throttle * 100),
    );
  setText($("power-value"), `${Math.round(flight.throttle * 100)}%`);
  $("takeoff").toggleAttribute("hidden", !landed);
  $<HTMLButtonElement>("takeoff").disabled = flight.takingOff;
  setText($("takeoff"), flight.takingOff ? "Gathering speed…" : "Take off");
  const nearby = sim.nearestLandingPlace();
  $("landing-story").toggleAttribute(
    "hidden",
    !landed || !nearby || flight.speed > 12,
  );
  setText(
    $("landing-story"),
    nearby ? placeContent[nearby].action : "Read the story",
  );
  setText(
    $("landing-kicker"),
    landed
      ? nearby
        ? placeContent[nearby].title
        : "The inlet"
      : "Your approach · " + placeContent[sim.manualApproach ?? "memory"].title,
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
          : matchMedia("(pointer: coarse)").matches
            ? "Power idled. Use the stick to steer."
            : "Use A / D to steer. Add power to taxi."
      : flight.position.y < 26
        ? "Gently lift the nose. Let the floats meet the water."
        : "Keep the wings level. Ease the nose down toward the open water.",
  );
  setText($("speed-label"), flight.onWater ? "Water speed" : "Airspeed");
}

/** Shows the readings that change with every frame. */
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
        ? "On final approach · " + placeContent[arrival.place].title
        : "On the water · " + placeContent[arrival.place].title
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
    $("flower-metric").toggleAttribute(
      "hidden",
      !flight.jet && !sim.release.bloomCount,
    );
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
  const active = !!sim?.rainRun.active,
    hidden = !active || !!sim?.map;
  $("rain-panel").hidden = hidden;
  $("experience").classList.toggle("rain-running", active);
  $("water-aim").hidden = hidden;
  $("grove-label").hidden = hidden;
  if (!sim || !active) return;
  const run = sim.rainRun,
    jet = sim.flight.jet;
  $("rain-count").textContent = `Grove ${run.index + 1} of 3`;
  $("rain-name").textContent = run.finished
    ? jet
      ? "All three groves in bloom"
      : "All three groves watered"
    : run.grove.name;
  const instruction = $("rain-instruction");
  if (run.complete)
    instruction.textContent = jet
      ? "This grove is in bloom."
      : "This grove has enough water.";
  else if (run.missed)
    instruction.textContent = "You passed the grove. Try another pass.";
  else if (sim.release.active)
    instruction.textContent = jet ? "Dropping flowers." : "Releasing water.";
  else if (run.aimed)
    instruction.textContent = `Right here. Hold Space or ${jet ? "Bloom" : "Spray"}.`;
  else
    instruction.textContent = "Bring the small cross into the outlined grove.";
  const percent = Math.round(run.progress * 100);
  $("rain-progress-fill").style.width = `${percent}%`;
  document
    .querySelector(".rain-progress")!
    .setAttribute("aria-valuenow", String(percent));
  $("rain-percent").textContent = `${percent}% ${jet ? "in bloom" : "watered"}`;
  $("rain-next").hidden = !run.complete;
  $("rain-next").textContent = run.finished
    ? "Land at the field station"
    : "Next grove";
  $("rain-retry").hidden = run.complete || !run.missed;
  const guide = sim.rainGuide();
  for (const [id, p] of [
    ["water-aim", guide.aim],
    ["grove-label", guide.grove],
  ] as const) {
    $(id).hidden =
      !p.visible ||
      sim.map ||
      (id === "grove-label" &&
        (guide.distance < 350 ||
          run.complete ||
          matchMedia("(max-width: 560px)").matches)) ||
      (id === "water-aim" && jet && run.complete);
    $(id).style.left = `${p.x}px`;
    $(id).style.top = `${p.y}px`;
  }
  $("water-aim").classList.toggle("on-target", run.aimed);
  $("grove-label-name").textContent = run.complete
    ? "Taking root"
    : run.grove.name;
  $("grove-distance").textContent = `${Math.round(guide.distance / 10) * 10} m`;
}
