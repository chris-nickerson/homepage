import type { Simulation } from "../simulation/simulation";

interface FlightControls {
  simulation: () => Simulation | undefined;
  dialogOpen: () => boolean;
  setPilot: (pilot: boolean) => void;
  togglePause: () => void;
  toggleView: () => void;
  flyby: () => void;
  toggleStorm: () => void;
  takePostcard: () => void;
  scene: HTMLElement;
  joystick: HTMLElement;
  spray: HTMLElement;
}

const shows = (el: Element | null) => !!el?.getClientRects().length;

export function bindFlightControls({
  simulation,
  dialogOpen,
  setPilot,
  togglePause,
  toggleView,
  flyby,
  toggleStorm,
  takePostcard,
  scene,
  joystick,
  spray,
}: FlightControls) {
  const keys = new Map<string, string>();
  const steeringKeys = [
    "a",
    "d",
    "s",
    "w",
    "arrowup",
    "arrowdown",
    "arrowleft",
    "arrowright",
  ];
  const controlKeys = [...steeringKeys, "=", "-"];
  const shortcuts = new Map([
    ["m", toggleView],
    ["p", togglePause],
    ["r", () => simulation()?.resetView()],
    ["t", toggleStorm],
    ["v", flyby],
  ]);
  let stick: { pointer: number; roll: number; pitch: number } | undefined;
  let sprayPointer: number | undefined;
  let spaceDown = false;
  const knob = joystick.querySelector("i")!;
  function updateSteering() {
    const sim = simulation();
    if (!sim) return;
    const held = new Set(keys.values());
    sim.input.roll =
      stick?.roll ??
      Number(held.has("d") || held.has("arrowright")) -
        Number(held.has("a") || held.has("arrowleft"));
    sim.input.pitch =
      stick?.pitch ??
      Number(held.has("s") || held.has("arrowdown")) -
        Number(held.has("w") || held.has("arrowup"));
    sim.input.throttle = Number(held.has("=")) - Number(held.has("-"));
  }
  function updateRelease() {
    const sim = simulation();
    sim?.release.hold(spaceDown || sprayPointer !== undefined, sim.paused);
  }
  function letGoOfControls() {
    keys.clear();
    spaceDown = false;
    if (stick && joystick.hasPointerCapture(stick.pointer))
      joystick.releasePointerCapture(stick.pointer);
    if (sprayPointer !== undefined && spray.hasPointerCapture(sprayPointer))
      spray.releasePointerCapture(sprayPointer);
    stick = undefined;
    sprayPointer = undefined;
    knob.style.transform = "";
    updateRelease();
    updateSteering();
  }
  window.addEventListener("keydown", (e) => {
    const sim = simulation();
    if (
      dialogOpen() ||
      !sim ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.target instanceof HTMLInputElement
    )
      return;
    const k = e.key.toLowerCase();
    if (k === "c" && !e.repeat) {
      takePostcard();
      return;
    }
    if (k === "escape") {
      setPilot(false);
      return;
    }
    if (
      document.activeElement === document.body &&
      steeringKeys.includes(k) &&
      sim.flight.assisted &&
      !sim.arrival &&
      !sim.map
    )
      setPilot(true);
    const focused = document.activeElement;
    if (focused !== scene && !focused?.closest("button")) return;
    const shortcut = shortcuts.get(k);
    if (shortcut) {
      // A letter stands in for its button, so it works only while the button shows. R also ends a flyby,
      // which has no Reset view button.
      const button = document.querySelector(
        `[aria-keyshortcuts="${e.key.toUpperCase()}"]`,
      );
      if (e.repeat || (k !== "r" && !shows(button))) return;
      shortcut();
      // The key can hide the button that has the focus.
      if (!shows(focused)) scene.focus({ preventScroll: true });
      return;
    }
    // Steering takes the controls, so it needs the scene. A visitor moving through the buttons keeps their
    // place, and Space presses the button.
    if (focused !== scene || sim.arrival) return;
    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k))
      e.preventDefault();
    if (e.repeat) return;
    if (k === " ") {
      spaceDown = true;
      updateRelease();
    }
    if (controlKeys.includes(k)) {
      if (sim.flight.assisted) {
        // Taking over closes the map, so a stray key there leaves the flight alone.
        if (sim.map) return;
        setPilot(true);
      }
      keys.set(e.code || k, k);
      updateSteering();
    }
  });

  window.addEventListener("keyup", (event) => {
    if (event.key === "Meta") {
      // macOS sends no keyup for a key released while Command is held.
      keys.clear();
      spaceDown = false;
      updateSteering();
      updateRelease();
      return;
    }
    if (event.code) {
      if (keys.delete(event.code)) updateSteering();
    } else {
      for (const [code, key] of keys) {
        if (key === event.key.toLowerCase()) keys.delete(code);
      }
      updateSteering();
    }
    if (event.key === " " && spaceDown) {
      spaceDown = false;
      updateRelease();
    }
  });
  function letGoAndStopRelease() {
    letGoOfControls();
    simulation()?.release.stop();
  }
  window.addEventListener("blur", letGoAndStopRelease);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) letGoAndStopRelease();
  });

  function moveStick(event: PointerEvent) {
    if (!stick || stick.pointer !== event.pointerId) return;
    const r = joystick.getBoundingClientRect();
    stick.roll = Math.max(
      -1,
      Math.min(1, (event.clientX - r.left - r.width / 2) / 40),
    );
    stick.pitch = Math.max(
      -1,
      Math.min(1, (event.clientY - r.top - r.height / 2) / 40),
    );
    knob.style.transform = `translate(${stick.roll * 32}px,${stick.pitch * 32}px)`;
    updateSteering();
  }
  joystick.addEventListener("pointerdown", (event) => {
    if (stick || !simulation()) return;
    joystick.setPointerCapture(event.pointerId);
    stick = { pointer: event.pointerId, roll: 0, pitch: 0 };
    moveStick(event);
  });
  joystick.addEventListener("pointermove", moveStick);
  spray.addEventListener("pointerdown", (event) => {
    if (!simulation() || sprayPointer !== undefined) return;
    spray.setPointerCapture(event.pointerId);
    sprayPointer = event.pointerId;
    updateRelease();
  });
  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const) {
    joystick.addEventListener(type, (event) => {
      if (event.pointerId !== stick?.pointer) return;
      stick = undefined;
      knob.style.transform = "";
      updateSteering();
    });
    spray.addEventListener(type, (event) => {
      if (event.pointerId !== sprayPointer) return;
      sprayPointer = undefined;
      updateRelease();
    });
  }
  return { letGoAndStopRelease, letGoOfControls };
}
