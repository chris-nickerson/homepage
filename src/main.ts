import { bindFlightControls } from "./flight-controls";
import "./style.css";
import { animateEclipse } from "./eclipse";
import { placeContent, populateProfile, renderStory } from "./profile-view";
import { fleet, isAircraftId, type AircraftId } from "./fleet";
import { Soundscape } from "./audio";
import { createPostcard } from "./postcard";
import type { Quality, Simulation } from "./simulation";
import type { StormPhase } from "./storm";
import type { PlaceId } from "./places";

/** The browser tests in e2e/ read the flight and set up landings through this hook. */
export interface FlightHook {
  stats(): ReturnType<Simulation["stats"]>;
  practiceLanding(id: PlaceId): void;
}
declare global {
  interface Window {
    __AFTER_RAIN__?: FlightHook;
  }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
animateEclipse();
const experience = $("experience"),
  sound = new Soundscape();
let sim: Simulation | undefined;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let toastTimer = 0;
let dialogSession:
  | { dialog: HTMLDialogElement; pauseOnClose: boolean }
  | undefined;
let announcedGrove = -1;
let announcedLanding = 0;
function toast(text: string) {
  $("toast").textContent = text;
  $("toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => $("toast").classList.remove("visible"),
    3500,
  );
}
populateProfile();
const aircraftKey = "chris-home.aircraft";
let chosenAircraft: AircraftId = "survey";
try {
  const saved = localStorage.getItem(aircraftKey);
  if (isAircraftId(saved)) chosenAircraft = saved;
} catch {
  /* The hangar also works without local storage. */
}
const hangarOptions = $("hangar-options");
for (const [id, model] of Object.entries(fleet)) {
  const card = document.createElement("button");
  card.type = "button";
  card.dataset.aircraft = id;
  card.setAttribute("aria-pressed", String(id === chosenAircraft));
  const preview = document.createElement("img");
  preview.src = `${import.meta.env.BASE_URL}images/aircraft-${id}.webp`;
  preview.alt = "";
  preview.loading = "lazy";
  preview.width = 560;
  preview.height = 340;
  const caption = document.createElement("span");
  const name = document.createElement("strong");
  name.textContent = model.name;
  const description = document.createElement("small");
  description.textContent = model.description;
  caption.append(name, description);
  if (id === "kestrel") {
    const flower = $("water")
      .querySelector("svg")!
      .cloneNode(true) as SVGSVGElement;
    flower.querySelector("use")!.setAttribute("href", "./icons.svg#flower");
    name.prepend(flower);
  }
  card.append(preview, caption);
  hangarOptions.append(card);
}
function showAircraft() {
  const jet = chosenAircraft === "kestrel";
  experience.classList.toggle("kestrel", jet);
  $("scene").setAttribute(
    "aria-label",
    `${fleet[chosenAircraft].name} over an alpine inlet`,
  );
  $("water")
    .querySelector("use")!
    .setAttribute("href", jet ? "./icons.svg#flower" : "./icons.svg#drop");
  $("touch-water").setAttribute(
    "aria-label",
    jet ? "Hold to drop flowers" : "Hold to release water",
  );
  $("touch-water").textContent = jet ? "Bloom" : "Spray";
  $("release-key").textContent = jet ? "flowers" : "water";
  $("watershed-intro").textContent = jet
    ? "Follow your flight path to find the wildflowers and lilies you planted on this visit."
    : "Water the hillside and you can watch the runoff make its way down to the inlet.";
  $("rain-invitation").textContent = jet
    ? "Try a flower run"
    : "Try a rain run";
  $("rain-heading").textContent = jet ? "The flower run" : "The rain run";
  $("rain-brief")
    .querySelector(".close")!
    .setAttribute("aria-label", jet ? "Close flower run" : "Close rain run");
  $("run-goal").textContent = jet
    ? "See if you can bring all three groves into bloom."
    : "See if you can water all three groves from the plane.";
  $("run-drop").replaceChildren(
    Object.assign(document.createElement("span"), {
      textContent: jet ? "Drop flowers" : "Release water",
    }),
    jet
      ? " Hold Space or Bloom. Flowers count when they take root in the grove."
      : " Hold Space or Spray. Drops count when they hit the grove.",
  );
  $("start-run").textContent = jet
    ? "Start the flower run"
    : "Start the rain run";
  document
    .querySelector(".rain-progress")!
    .setAttribute("aria-label", jet ? "Grove in bloom" : "Grove watered");
}
hangarOptions.addEventListener("click", (event) => {
  const card = (event.target as HTMLElement).closest("button");
  const id = card?.dataset.aircraft;
  if (!sim || !isAircraftId(id)) return;
  sim.selectAircraft(id);
  chosenAircraft = id;
  try {
    localStorage.setItem(aircraftKey, id);
  } catch {
    /* Session selection remains active. */
  }
  hangarOptions
    .querySelectorAll("button")
    .forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.aircraft === id),
      ),
    );
  showAircraft();
  closeDialog();
  const canDrop = !sim.arrival && !sim.landed && !sim.map;
  if (canDrop || (!sim.flight.assisted && !sim.arrival))
    $("scene").focus({ preventScroll: true });
  toast(
    sim.flight.jet && canDrop && !sim.paused
      ? matchMedia("(pointer: coarse)").matches
        ? "Kestrel Bloom · Tap the flower to start planting."
        : "Kestrel Bloom · Hold Space to drop flowers."
      : fleet[id].name,
  );
});
function closeDialog() {
  if (!dialogSession) return;
  const { dialog, pauseOnClose } = dialogSession;
  dialogSession = undefined;
  dialog.close();
  sim?.setPaused(pauseOnClose);
  updateUI();
}
function openDialog(id: string) {
  cancelTravel();
  releaseControls();
  const dialog = $(id) as HTMLDialogElement;
  const pauseOnClose =
    dialogSession?.pauseOnClose ?? sim?.paused ?? reduced.matches;
  dialogSession?.dialog.close();
  dialogSession = { dialog, pauseOnClose };
  sim?.setPaused(true);
  sound.update(sim?.flight.speed ?? 50, true);
  dialog.showModal();
  dialog.scrollTop = 0;
}
document
  .querySelectorAll<HTMLButtonElement>("[data-open]")
  .forEach((button) =>
    button.addEventListener("click", () => openDialog(button.dataset.open!)),
  );
const sheets = document.querySelectorAll<HTMLDialogElement>("dialog.sheet");
sheets.forEach((dialog) => {
  dialog.querySelector(".close")!.addEventListener("click", closeDialog);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        closeDialog();
    }
  });
  dialog.addEventListener("close", () => {
    // Replacing one sheet queues its close event after the next sheet opens.
    if (dialogSession?.dialog === dialog && !dialog.open) closeDialog();
  });
});
$("skip").addEventListener("click", (event) => {
  event.preventDefault();
  openDialog("about");
  $("about-heading").focus();
});
function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}
function updateUI(refreshInstruments = true) {
  const flight = sim?.flight,
    arrival = sim?.arrival,
    map = !!sim?.map,
    landed = !!sim?.landed;
  const pilot = !!flight && !flight.assisted;
  experience.classList.toggle("visiting", !!arrival);
  experience.classList.toggle("piloting", pilot);
  experience.classList.toggle("map-view", map);
  experience.classList.toggle("planting", !!sim?.trackingFlowers);
  document.querySelector(".introduction")!.toggleAttribute("inert", pilot);
  $("pilot-help").toggleAttribute("hidden", !pilot);
  $("touch-controls").toggleAttribute("hidden", !pilot || map);
  setText(
    $("fly").querySelector("span")!,
    pilot ? "You’re flying" : "Go flying",
  );
  $("watershed-panel").toggleAttribute("hidden", !map);
  $("view").setAttribute("aria-pressed", String(map));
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
  $("reset-view").toggleAttribute("hidden", !sim?.lookingAround);
  $("flyby").toggleAttribute(
    "hidden",
    !sim?.canFlyby || sim.lookingAround || sim.paused,
  );
  $("flyby").setAttribute("aria-pressed", String(!!sim?.flyby));
  setText($("flyby").querySelector("b")!, sim?.flyby ? "Chase" : "Flyby");
  $("pilot-power").toggleAttribute("hidden", !!arrival || map || !pilot);
  $("landing-panel").toggleAttribute(
    "hidden",
    !!arrival || map || (!landed && !sim?.manualApproach),
  );
  updateRainUI();
  const paused = !!sim?.paused,
    releasing = !!sim?.releaseRequested;
  $("night-flight").setAttribute("aria-pressed", String(!!sim?.night));
  $("storm").setAttribute("aria-pressed", String(!!sim?.storm.active));
  setText(
    $("storm").querySelector("span")!,
    sim?.storm.active ? "Clear the sky" : "Call the rain",
  );
  if (!paused) announceStorm();
  $("pause").setAttribute("aria-pressed", String(paused));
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
  if (!sim || !flight) return;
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
  if (landed && flight.landingCount !== announcedLanding) {
    announcedLanding = flight.landingCount;
    const sink = flight.touchdownSink.toFixed(1);
    toast(
      `${flight.touchdownSink < 1.5 ? "Soft landing" : flight.touchdownSink < 3 ? "Nice landing" : "On the floats"} · ${sink} m/s at touchdown`,
    );
  }
  setText($("speed-label"), flight.onWater ? "Water speed" : "Airspeed");
  if (refreshInstruments) updateInstruments(sim);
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
      !flight.jet && !sim.bloomCount,
    );
    setText($("flowers"), sim.bloomCount.toLocaleString());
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
function updateInstruments(simulation: Simulation) {
  const { flight, presentation } = simulation;
  const speed = flight.onWater ? flight.speed : flight.airspeed;
  if (sound.enabled)
    sound.update(
      speed,
      simulation.paused || document.hidden,
      simulation.soundPosition(),
    );
  if (simulation.map || simulation.arrival) return;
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
function updateRainUI() {
  const active = !!sim?.rainRun.active,
    hidden = !active || !!sim?.map;
  $("rain-panel").hidden = hidden;
  experience.classList.toggle("rain-running", active);
  $("water-aim").hidden = hidden;
  $("grove-label").hidden = hidden;
  if (!sim || !active) return;
  const run = sim.rainRun,
    jet = sim.flight.jet;
  if (run.complete && announcedGrove !== run.index) {
    announcedGrove = run.index;
    sound.groveReached();
    toast(`${run.grove.name} is ${jet ? "in bloom" : "taking root"}.`);
  }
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
  else if (sim.releasing)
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
let travelTimer: number | undefined;
function cancelTravel() {
  if (travelTimer === undefined) return;
  clearTimeout(travelTimer);
  travelTimer = undefined;
  $("travel-veil").classList.remove("cover");
}
function travel(move: (simulation: Simulation) => void) {
  if (!sim || travelTimer !== undefined) return;
  closeDialog();
  $("travel-veil").classList.add("cover");
  const timer = window.setTimeout(
    () => {
      if (!sim) return;
      move(sim);
      updateUI();
      requestAnimationFrame(() => {
        if (travelTimer === timer) cancelTravel();
      });
    },
    reduced.matches ? 0 : 380,
  );
  travelTimer = timer;
}
function startRainRun(index = 0, fresh = false) {
  return travel((simulation) => {
    if (fresh) announcedGrove = -1;
    simulation.startRainRun(index, fresh);
    setPilot(true);
  });
}
$("start-run").addEventListener("click", () => startRainRun(0, true));
$("practice-landing").addEventListener("click", () =>
  travel((simulation) => {
    simulation.practiceLanding("dock");
    setPilot(true);
  }),
);
$("rain-next").addEventListener("click", () => {
  if (!sim) return;
  if (sim.rainRun.finished) visit("memory");
  else startRainRun(sim.rainRun.index + 1);
});
$("rain-retry").addEventListener("click", () => {
  if (sim) startRainRun(sim.rainRun.index);
});
$("end-run").addEventListener("click", () => setPilot(false));
function setPilot(pilot: boolean) {
  if (!sim) return;
  if (sim.landed && !pilot) {
    sim.flight.setThrottle(0);
    releaseControls();
    sim.resetView();
    updateUI();
    return;
  }
  if (sim.arrival) {
    depart();
    return;
  }
  if (!pilot) releaseHeldControls();
  sim.setPilot(pilot);
  if (pilot) {
    sim.setPaused(false);
    if (sim.map) sim.setMap(false);
    $("scene").focus({ preventScroll: true });
    toast(
      matchMedia("(pointer:coarse)").matches
        ? "Push the stick up to lower the nose. Pull down to raise it."
        : "W or ↑ lowers the nose. S or ↓ raises it. A / D to bank.",
    );
  }
  updateUI();
}
function flyby() {
  if (!sim?.canFlyby || sim.paused) return;
  sim.toggleFlyby();
  $("scene").focus({ preventScroll: true });
  updateUI();
}
$("flyby").addEventListener("click", flyby);
function toggleView() {
  if (!sim || sim.arrival) return;
  sim.setMap(!sim.map);
  updateUI();
}
function togglePause() {
  if (!sim) return;
  sim.setPaused(!sim.paused);
  updateUI();
}
function toggleRelease() {
  if (!sim || sim.arrival || sim.flight.onWater) return;
  const enabled = sim.toggleRelease();
  if (enabled && sim.paused)
    toast(
      sim.flight.jet
        ? "Resume the flight to drop flowers."
        : "Resume the simulation to release water.",
    );
  else if (enabled && !sim.flight.jet)
    toast("Aim for the hillside to water it.");
  if (!sim.map) $("scene").focus({ preventScroll: true });
  updateUI();
}
$("autopilot").addEventListener("click", () => setPilot(false));
$("fly").addEventListener("click", () => setPilot(true));
const postcard = createPostcard();
function takePostcard() {
  if (!sim) return;
  openDialog("postcard");
  postcard.capture(sim.renderer.domElement, {
    aircraft: fleet[chosenAircraft].name,
    altitude: sim.flight.position.y,
    night: sim.night,
  });
}
$("postcard-camera").addEventListener("click", takePostcard);
$("view").addEventListener("click", toggleView);
const stormToasts: Partial<Record<StormPhase, string>> = {
  gathering: "Rain’s on the way.",
  breaking: "The storm is moving off.",
  afterglow: "After rain.",
};
let announcedStorm: StormPhase = "clear";
/** The storm the page opens under passes without comment. */
let stormCalled = false;
function announceStorm() {
  const phase = sim?.storm.phase ?? "clear";
  if (phase === announcedStorm) return;
  announcedStorm = phase;
  const message = stormToasts[phase];
  if (stormCalled && message) toast(message);
}
function toggleStorm() {
  if (!sim) return;
  const coming = sim.toggleStorm();
  stormCalled = true;
  if (sim.paused) {
    announcedStorm = sim.storm.phase;
    toast(
      coming
        ? "Resume the simulation to bring in the rain."
        : "Resume the simulation to clear the sky.",
    );
  }
  updateUI();
}
$("storm").addEventListener("click", toggleStorm);
$("night-flight").addEventListener("click", () => {
  if (!sim) return;
  sim.setNight(!sim.night);
  updateUI();
});
$("pause").addEventListener("click", togglePause);
$("water").addEventListener("click", toggleRelease);
$("fullscreen").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await experience.requestFullscreen();
  } catch {
    toast("Full screen is not available in this browser.");
  }
});
document.addEventListener("fullscreenchange", () => {
  const active = Boolean(document.fullscreenElement);
  $("fullscreen").setAttribute("aria-pressed", String(active));
  $("fullscreen").setAttribute(
    "aria-label",
    active ? "Exit full screen" : "Enter full screen",
  );
});
function showSound(enabled: boolean) {
  $("sound").setAttribute("aria-pressed", String(enabled));
  $("sound").setAttribute(
    "aria-label",
    enabled ? "Disable sound" : "Enable sound",
  );
  $("sound").querySelector("span")!.textContent = enabled
    ? "Sound on"
    : "Sound off";
}
$("sound").addEventListener("click", async () => {
  try {
    showSound(await sound.toggle());
    updateUI();
  } catch {
    toast("Sound isn’t available in this browser.");
  }
});
$("quality").addEventListener("change", (e) => {
  sim?.setQuality((e.target as HTMLSelectElement).value as Quality);
  updateUI();
});
$("grow").addEventListener("click", () => {
  if (!sim) return;
  sim.growing = !sim.growing;
  $("grow").setAttribute("aria-pressed", String(sim.growing));
  $("growth-label").textContent = sim.growing
    ? "Normal speed"
    : "Watch it grow";
  if (sim.paused) {
    sim.setPaused(false);
    updateUI();
  }
});
$("reset-world").addEventListener("click", () => {
  sim?.clear();
  toast(sim?.flight.jet ? "Watershed and flowers reset." : "Watershed reset.");
  updateUI();
});
function readStory(id: PlaceId) {
  renderStory(id);
  $("story-visit").onclick = () => visit(id);
  openDialog("story");
}
function visit(id: PlaceId) {
  return travel((simulation) => {
    simulation.visit(id);
    const c = placeContent[id];
    $("place-title").textContent = c.title;
    $("place-subtitle").textContent = c.subtitle;
    $("place-copy").textContent = c.copy;
    $("place-read").textContent = c.action;
    $("scene").focus({ preventScroll: true });
  });
}
function depart() {
  return travel((simulation) => simulation.depart());
}
$("reset-view").addEventListener("click", () => {
  sim?.resetView();
  $("scene").focus({ preventScroll: true });
});
$("takeoff").addEventListener("click", () => {
  sim?.flight.requestTakeoff();
  sim?.setPaused(false);
  $("scene").focus({ preventScroll: true });
  updateUI();
});
$("landing-story").addEventListener("click", () => {
  const id = sim?.nearestLandingPlace();
  if (id) readStory(id);
});
$("throttle").addEventListener("input", () => {
  if (sim) {
    sim.flight.setThrottle(Number($<HTMLInputElement>("throttle").value) / 100);
    updateUI();
  }
});
$("throttle").addEventListener("pointerup", () =>
  $("scene").focus({ preventScroll: true }),
);
$("place-read").addEventListener("click", () => {
  if (sim?.arrival) readStory(sim.arrival.place);
});
$("leave-place").addEventListener("click", depart);
document
  .querySelectorAll<HTMLButtonElement>("[data-visit]")
  .forEach((b) =>
    b.addEventListener("click", () => visit(b.dataset.visit as PlaceId)),
  );
document
  .querySelectorAll<HTMLButtonElement>("[data-story]")
  .forEach((b) =>
    b.addEventListener("click", () => readStory(b.dataset.story as PlaceId)),
  );
// The flight keys need the scene focused, so a click or tap on a control hands focus back. Doing it
// before the control acts means a sheet it opens returns focus to the scene too. A key press has no
// `detail`, and keeps its place among the controls.
experience.addEventListener(
  "click",
  (event) => {
    if (
      event.detail &&
      sim &&
      !sim.arrival &&
      (event.target as Element).closest("button")
    )
      $("scene").focus({ preventScroll: true });
  },
  { capture: true },
);
const { releaseControls, releaseHeldControls } = bindFlightControls({
  simulation: () => sim,
  dialogOpen: () => !!dialogSession,
  setPilot,
  togglePause,
  toggleView,
  flyby,
  toggleStorm,
  takePostcard,
  scene: $("scene"),
  joystick: $("joystick"),
  spray: $("touch-water"),
});
document.addEventListener("visibilitychange", () =>
  sound.update(sim?.flight.speed ?? 50, document.hidden || !!sim?.paused),
);
function setFlightAvailable(available: boolean) {
  document
    .querySelectorAll<
      HTMLButtonElement | HTMLSelectElement
    >("[data-flight-control], [data-visit]")
    .forEach((control) => (control.disabled = !available));
}
function fallback() {
  const focused = document.activeElement;
  if (sim) {
    sim.stop();
    const finalStats = sim.stats();
    window.__AFTER_RAIN__ = {
      stats: () => structuredClone(finalStats),
      practiceLanding: () => {},
    };
    sim = undefined;
  }
  sound.stop();
  if (
    dialogSession &&
    ["hangar", "rain-brief"].includes(dialogSession.dialog.id)
  )
    closeDialog();
  setFlightAvailable(false);
  showSound(false);
  updateUI();
  experience.classList.remove("flight-ready");
  experience.classList.add("fallback-mode");
  cancelTravel();
  $("story-visit").hidden = true;
  $("fallback-note").hidden = false;
  $("world-status").textContent = "Static view";
  $("performance").textContent = "Graphics unavailable";
  $("scene").hidden = true;
  if (focused?.closest(":disabled, [hidden], dialog:not([open])")) {
    const nextFocus = dialogSession
      ? dialogSession.dialog.querySelector<HTMLButtonElement>(".close")
      : document.querySelector<HTMLButtonElement>(
          '.introduction [data-open="places"]',
        );
    nextFocus?.focus({ preventScroll: true });
  }
}
window.addEventListener("world-context-lost", () => {
  fallback();
  toast("The graphics context was interrupted. Static view is still here.");
});
reduced.addEventListener("change", (e) => {
  if (e.matches) {
    if (dialogSession) dialogSession.pauseOnClose = true;
    sim?.setPaused(true);
    updateUI();
  }
});
document.documentElement.classList.add("profile-ready");
requestAnimationFrame(() =>
  requestAnimationFrame(async () => {
    try {
      if (new URLSearchParams(location.search).has("fallback")) {
        fallback();
        return;
      }
      const { Simulation } = await import("./simulation");
      const started = await Simulation.create(
        $("scene"),
        reduced.matches,
        chosenAircraft,
      );
      sim = started;
      experience.classList.add("flight-ready");
      showAircraft();
      sim.onUpdate = () => updateUI(false);
      sim.onInstruments = updateInstruments;
      sim.onThunder = (distance, pan, strength) =>
        sound.thunder(distance, pan, strength);
      setFlightAvailable(true);
      if (dialogSession || (reduced.matches && !sim.paused))
        sim.setPaused(true);
      updateUI();
      window.__AFTER_RAIN__ = {
        stats: () => started.stats(),
        practiceLanding: (id) => {
          if (!sim) return;
          sim.practiceLanding(id);
          setPilot(true);
        },
      };
    } catch (error) {
      console.error("The world could not start:", error);
      fallback();
    } finally {
      document.documentElement.classList.remove("awaiting-flight");
    }
  }),
);
