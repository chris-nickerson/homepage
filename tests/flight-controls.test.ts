import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { bindFlightControls } from "../src/page/flight-controls";
import type { Simulation } from "../src/simulation/simulation";

const buttons = ["M", "P", "R", "T", "V"];

/** The flight's keys on a stand-in page that has only the flight view, a link and a button for each letter.
 * The body has the focus when nothing else does. */
function listen(t: TestContext) {
  const done: string[] = [];
  const hidden = new Set<string>();
  /** What is true as a key goes down, such as `ctrlKey`, or `sheet` for an open one. */
  const during: Record<string, boolean> = {};
  const element = (name: string) => ({
    name,
    closest: () => (buttons.includes(name) ? {} : null),
    getClientRects: () => (hidden.has(name) ? [] : [{}]),
    focus: () => focus(name),
    addEventListener() {},
    querySelector: () => ({ style: {} }),
  });
  const page = Object.fromEntries(
    ["scene", "body", "link", ...buttons].map((name) => [name, element(name)]),
  );
  const listeners: Record<string, (event: object) => void> = {};
  const document = {
    activeElement: page.scene,
    body: page.body,
    addEventListener() {},
  };
  const focus = (name: string) => (document.activeElement = page[name]);
  Object.assign(globalThis, {
    document,
    window: {
      addEventListener: (type: string, listener: () => void) =>
        (listeners[type] = listener),
    },
    HTMLInputElement: class {},
  });
  t.after(() => {
    for (const name of ["document", "window", "HTMLInputElement"])
      Reflect.deleteProperty(globalThis, name);
  });
  const sim = {
    arrival: undefined as object | undefined,
    flight: { assisted: true },
    input: {},
    release: { hold: () => done.push("release") },
    resetView: () => done.push("R"),
  };
  const act = (name: string) => () => void done.push(name);
  const scene = page.scene as unknown as HTMLElement;
  bindFlightControls({
    simulation: () => sim as unknown as Simulation,
    dialogOpen: () => !!during.sheet,
    setPilot: (pilot) => done.push(pilot ? "steer" : "let go"),
    togglePause: act("P"),
    toggleView: () => {
      done.push("M");
      hidden.add("V");
    },
    flyby: act("V"),
    toggleStorm: act("T"),
    takePostcard: act("C"),
    scene,
    joystick: scene,
    spray: scene,
  });
  return {
    sim,
    hidden,
    during,
    focus,
    focused: () => document.activeElement.name,
    /** What pressing these keys does. */
    press(...keys: string[]) {
      done.length = 0;
      for (const key of keys)
        listeners.keydown({ key, code: key, preventDefault() {}, ...during });
      return done;
    },
  };
}

test("a button's key works from the flight and from any button", (t) => {
  const { sim, focus, press } = listen(t);
  for (const name of ["scene", ...buttons]) {
    focus(name);
    assert.deepEqual(press("p", "r", "t", "v", "m"), ["P", "R", "T", "V", "M"]);
    assert.deepEqual(press("c", "Escape"), ["C", "let go"]);
  }
  sim.arrival = {};
  assert.deepEqual(press("t"), ["T"], "the weather at a place");
});

test("a letter does nothing in a shortcut, while held, or away from the flight", (t) => {
  const { during, focus, press } = listen(t);
  for (const name of ["ctrlKey", "metaKey", "altKey", "repeat", "sheet"]) {
    during[name] = true;
    assert.deepEqual(press("p", "c"), [], name);
    during[name] = false;
  }
  focus("link");
  assert.deepEqual(press("p"), [], "link");
});

test("V starts a flyby after the view is turned, and R ends one", (t) => {
  const { hidden, press } = listen(t);
  // Flyby is hidden while the view is turned, and Reset view while it isn't.
  hidden.add("V").add("R");
  assert.deepEqual(press("v", "r"), ["V", "R"]);
});

test("steering keys and Space leave a focused button alone", (t) => {
  const { focus, press } = listen(t);
  focus("P");
  assert.deepEqual(press(" ", "w", "ArrowUp", "="), []);
  focus("scene");
  assert.deepEqual(press(" ", "w"), ["release", "steer"]);
});

test("steering keys do nothing at a place", (t) => {
  const { sim, focus, press } = listen(t);
  sim.arrival = {};
  for (const name of ["scene", "body"]) {
    focus(name);
    assert.deepEqual(press("w"), [], name);
  }
});

test("a key that hides the focused button hands focus to the flight", (t) => {
  const { hidden, focus, focused, press } = listen(t);
  focus("P");
  press("m");
  assert.equal(focused(), "P");
  hidden.clear();
  focus("V");
  press("m");
  assert.equal(focused(), "scene");
});
