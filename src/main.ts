import { bindFlightControls } from "./page/flight-controls";
import "./page/style.css";
import { animateEclipse } from "./page/eclipse";
import { placeContent } from "./page/profile";
import { populateProfile, renderStory } from "./page/profile-view";
import { fleet } from "./fleet";
import { createHangar, describeRelease, showAircraft } from "./page/hangar";
import { createAnnouncements } from "./page/announcements";
import { Soundscape } from "./page/sound/soundscape";
import { createPostcard } from "./page/postcard";
import { $, steersByTouch } from "./page/dom";
import {
  showControls,
  showInstruments,
  showPilot,
  showStatus,
} from "./page/panels";
import { createSheets } from "./page/sheets";
import type { Quality, Simulation } from "./simulation/simulation";
import type { PlaceId } from "./simulation/inlet/places";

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

animateEclipse();
const experience = $("experience"),
  sound = new Soundscape();
let sim: Simulation | undefined;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
/** Asking for less motion pauses the flight, even if the visitor changes their mind before it has loaded. */
let startPaused = reduced.matches;
let toastTimer = 0;
function toast(text: string) {
  $("toast").textContent = text;
  $("toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => $("toast").classList.remove("visible"),
    3500,
  );
}
const announcements = createAnnouncements(toast, sound);
populateProfile();
const hangar = createHangar((id) => {
  if (!sim) return;
  sim.selectAircraft(id);
  hangar.choose(id);
  closeSheet();
  const canDrop = !sim.arrival && !sim.landed && !sim.map;
  if (canDrop || (!sim.flight.assisted && !sim.arrival))
    $("scene").focus({ preventScroll: true });
  toast(
    sim.flight.jet && canDrop && !sim.paused
      ? steersByTouch()
        ? "Kestrel Bloom · Tap the flower to start planting."
        : "Kestrel Bloom · Hold Space to drop flowers."
      : fleet[id].name,
  );
});
const { openSheet, closeSheet, currentSheet } = createSheets({
  simulation: () => sim,
  sound,
  beforeOpen() {
    cancelTravel();
    releaseControls();
  },
  afterClose: updateUI,
});
$("skip").addEventListener("click", (event) => {
  event.preventDefault();
  openSheet("about");
  $("about-heading").focus();
});
function updateUI(refreshInstruments = true) {
  const focused = document.activeElement;
  showControls(sim);
  if (!sim) return;
  announcements.update(sim);
  showPilot(sim);
  if (refreshInstruments) updateInstruments(sim);
  showStatus(sim);
  // A button that has just gone away would take the focus with it, and the flight keys need the scene.
  if (focused?.closest("[hidden]")) $("scene").focus({ preventScroll: true });
}
function updateInstruments(sim: Simulation) {
  if (sound.enabled)
    sound.update(sim.flightSound(), sim.paused || document.hidden);
  showInstruments(sim);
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
  closeSheet();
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
      steersByTouch()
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
  const enabled = sim.release.toggle();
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
  openSheet("postcard");
  postcard.capture(sim.renderer.domElement, {
    aircraft: fleet[sim.aircraftId].name,
    altitude: sim.flight.position.y,
    night: sim.night,
  });
}
$("postcard-camera").addEventListener("click", takePostcard);
$("view").addEventListener("click", toggleView);
function toggleStorm() {
  if (!sim) return;
  sim.world.storm.toggle();
  announcements.stormToggled(sim);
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
});
function showSound(enabled: boolean) {
  $("sound").setAttribute("aria-pressed", String(enabled));
  const label = enabled ? "Sound on" : "Sound off";
  $("sound").setAttribute("aria-label", label);
  $("sound").querySelector("span")!.textContent = label;
}
$("sound").addEventListener("click", async () => {
  try {
    showSound(await sound.toggle());
    updateUI();
  } catch {
    toast("Sound isn’t available in this browser.");
  }
});
const chosenQuality = () => $<HTMLSelectElement>("quality").value as Quality;
$("quality").addEventListener("change", () => {
  sim?.setQuality(chosenQuality());
  updateUI();
});
$("grow").addEventListener("click", () => {
  if (!sim) return;
  sim.growing = !sim.growing;
  // Nothing grows while the flight is paused.
  if (sim.growing) sim.setPaused(false);
  updateUI();
});
$("reset-world").addEventListener("click", () => {
  sim?.clear();
  toast(sim?.flight.jet ? "Watershed and flowers reset." : "Watershed reset.");
  updateUI();
});
function readStory(id: PlaceId) {
  renderStory(id);
  $("story-visit").onclick = () => visit(id);
  openSheet("story");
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
// Steering after a mouse click also turns :focus-visible on, and would frame the whole flight. The ring
// is for a visitor who reached the scene from the keyboard, so it is decided once, as focus arrives.
$("scene").addEventListener("focus", ({ currentTarget }) => {
  const scene = currentTarget as HTMLElement;
  scene.classList.toggle("reached-by-key", scene.matches(":focus-visible"));
});
$("scene").addEventListener("blur", () =>
  $("scene").classList.remove("reached-by-key"),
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
  dialogOpen: () => !!currentSheet(),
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
  sound.setPaused(document.hidden || !!sim?.paused),
);
function setFlightAvailable(available: boolean) {
  document
    .querySelectorAll<
      HTMLButtonElement | HTMLSelectElement
    >("[data-flight-control], [data-visit]")
    .forEach((control) => (control.disabled = !available));
}
/** Leaves the static page. Its note says the browser lacks WebGL 2, unless the flight was `interrupted` by
 * something else. */
function fallback(interrupted = false) {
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
  if (["hangar", "rain-brief"].includes(currentSheet()?.id ?? "")) closeSheet();
  setFlightAvailable(false);
  showSound(false);
  updateUI();
  experience.classList.remove("flight-ready");
  experience.classList.add("fallback-mode");
  cancelTravel();
  $("story-visit").hidden = true;
  $("fallback-note").textContent = interrupted
    ? "Flying isn’t available right now. You can still read all three stories."
    : "Flying requires WebGL 2. You can still read all three stories.";
  $("fallback-note").hidden = false;
  $("world-status").textContent = "Static view";
  $("performance").textContent = "Flight unavailable";
  $("scene").hidden = true;
  if (focused?.closest(":disabled, [hidden], dialog:not([open])")) {
    const sheet = currentSheet();
    const nextFocus = sheet
      ? sheet.querySelector<HTMLButtonElement>(".close")
      : document.querySelector<HTMLButtonElement>(
          '.introduction [data-open="places"]',
        );
    nextFocus?.focus({ preventScroll: true });
  }
}
window.addEventListener("world-context-lost", () => {
  fallback(true);
  toast("The graphics context was interrupted. Static view is still here.");
});
reduced.addEventListener("change", (e) => {
  if (e.matches) {
    startPaused = true;
    sim?.setPaused(true);
    updateUI();
  }
});
// The controls have no words until here, and style.css hides them until the page is `profile-ready`.
describeRelease("survey");
showSound(false);
updateUI();
document.documentElement.classList.add("profile-ready");
requestAnimationFrame(() =>
  requestAnimationFrame(async () => {
    try {
      if (new URLSearchParams(location.search).has("fallback")) {
        fallback();
        return;
      }
      const { Simulation } = await import("./simulation/simulation");
      const started = await Simulation.create(
        $("scene"),
        startPaused,
        hangar.saved,
      );
      sim = started;
      experience.classList.add("flight-ready");
      // Safari restores the choice when the visitor comes back to the page.
      if (chosenQuality() !== "auto") sim.setQuality(chosenQuality());
      showAircraft(sim.aircraftId);
      sim.onUpdate = () => updateUI(false);
      sim.onInstruments = updateInstruments;
      sim.world.storm.onThunder = (distance, pan, strength) =>
        sound.thunder(distance, pan, strength);
      setFlightAvailable(true);
      if (startPaused && !sim.paused) sim.setPaused(true);
      if (currentSheet()) sim.hold(true);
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
      // Losing the graphics also stops the start, and the page has already said why.
      if (experience.classList.contains("fallback-mode")) return;
      const canvas = document.createElement("canvas");
      fallback(!!canvas.getContext("webgl2"));
    } finally {
      document.documentElement.classList.remove("awaiting-flight");
    }
  }),
);
