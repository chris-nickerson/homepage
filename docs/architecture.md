# Architecture

The site is a portfolio with a 3D inlet behind it that a visitor can fly through. One rule shapes everything: **reading never depends on flying.** The site is static files, with no application server.

## Two halves

- **The page** (`index.html`, `src/page/`) is what a visitor reads, presses and hears.
- **The simulation** (`src/simulation/`) is the inlet and the flight over it. It downloads after the first paint, with three.js, the 3D library.

`src/main.ts` joins them. It turns presses into calls on one live `Simulation`, and sets the throttle, takeoff, release, storm and growth directly. Two modules of the page also act on it: `flight-controls.ts` passes on the steering, the power keys and a held release, and `sheets.ts` holds the flight while a dialog is open. The simulation answers through callbacks and a `world-context-lost` event, and the page reads its state. The page imports only the simulation's types, so it never waits for three.js, and the simulation imports nothing from the page. `src/fleet.ts` lists the four aircraft for both.

If the flight cannot start, or the browser takes its graphics away, it stops for good and `main.ts` shows a chart.

## The page

| Module                          | What it decides                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                    | Structure, the workshop stories, the copy shown without JavaScript, and words no script changes                                                   |
| `profile.ts`, `profile-view.ts` | The biography, links, places and stories                                                                                                          |
| `hangar.ts`                     | The hangar's cards, which aircraft is saved, and the icon and fixed words that depend on what it drops                                            |
| `sheets.ts`                     | Which dialog is open, one at a time. `profile-view.ts` opens a trip photo over its story                                                          |
| `flight-controls.ts`            | What the keys, the on-screen stick and the spray button do                                                                                        |
| `panels.ts`                     | What the controls, panels and instruments show as the flight changes. `main.ts` fills in the arrival panel, and the sound and full-screen buttons |
| `announcements.ts`              | When a grove, a change of weather or a landing is announced, and which of those messages wins                                                     |
| `postcard.ts`                   | The picture a visitor keeps                                                                                                                       |
| `sound/`                        | Everything heard                                                                                                                                  |
| `style.css`                     | How the page looks and fits each screen. `postcard.css` does the same for the postcard                                                            |
| `eclipse.ts`                    | The illustration shown while the flight loads                                                                                                     |
| `dom.ts`                        | Nothing of its own: it holds small helpers that the others share                                                                                  |

## The simulation

| Folder      | What it decides                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `inlet/`    | The facts of the place: land height, wind, light, the forest's extent, landmarks, routes. Everything else is built on these |
| `flight/`   | How each aircraft flies, lands on the water and takes off again                                                             |
| `aircraft/` | How each aircraft looks and moves its parts, its lights, vapor and spray, and how it presses on the water                   |
| `release/`  | What an aircraft drops, water or flowers, and the runs that use it                                                          |
| `land/`     | Rock, forest, streams, buildings, and the soil that remembers water                                                         |
| `water/`    | The surface and its waves                                                                                                   |
| `sky/`      | Clouds, storms, lightning, rain, the rainbow, and the light the inlet takes from them                                       |
| `wildlife/` | The swans and the whale                                                                                                     |
| `view/`     | Where the camera goes, including where a visitor drags it, and how a frame is drawn, measured and kept fast                 |

`world.ts` builds the inlet without an aircraft and sets it for each frame, by day and by night; new scenery is added there. `simulation.ts` starts everything without blocking the page, changes the kind of flying, steps the physics and draws. `startup.ts` picks the seed and lets the page respond while the inlet is built. `math.ts` and `glsl.ts` hold the arithmetic and shader code that several folders share.

Imports between folders never form a loop. Of the other folders, `land/` and `sky/` use only `inlet/`; where they meet, a module beside the folders carries the value across. `world.ts` takes a storm's water to the waterfalls, and `simulation.ts` takes its rain to the soil and its wind to the flight. `tests/structure.test.ts` checks the imports.

## Problems solved once

**Time.** Physics runs in steps of 1/60 s, and drawing blends the last two. One frame advances the flight by at most 0.1 s. "Watch it grow" runs only the soil faster.

**Pause.** The flight is paused when the visitor has paused it _or_ a sheet holds it, so closing a sheet has nothing to restore. Asking for reduced motion counts as the visitor's pause, even while the flight loads. A paused flight redraws at once when something visible changes.

**Kinds of flying.** A guided arrival, a practice approach and a rain run exclude one another. `Flight.approach` alone says which place a practice approach is for. Touching down, going around, letting the aircraft fly itself or starting another kind of flying ends it.

**Jumps.** Every move to another place goes through `cutTo`: a visit and the return from it, a practice approach, each try at a rain run's grove, and a trip across the edge of the map. It resets the camera, the trail, the waves, any lightning and the blending, and ends the visitor's pause.

**Flashes.** Bright flashes can trigger seizures. Strikes are at least 2.4 s apart in one tab: the code waits 2.6 s of flight between them, to allow for uneven frames. The light of a strike brightens once. How bright it may be is set before anything draws or reflects it, and only falls until the next strike. Reduced motion dims it to a fifth. A quick turn of the view dims it or puts it out, whatever causes the turn, and it fades as the map opens. It ends at once when the flight pauses, the tab is hidden, the window changes size, the map closes, day or night begins, the view jumps, or the scene slides back as a side sheet closes. A browser may still show its last picture for a frame or two when a visitor comes back to the tab, and if they left in the middle of a flash, that picture is lit. Drawing a dark frame as the tab hides, or hiding the canvas, made no difference in Chromium. The bolt's own glow is kept short for the same reason, and once its middle leaves a side of the view it stays gone. Swinging the view away from a flash and back can still show it twice, but these limits keep the second sight small. `storm-cycle.ts` holds the wait between strikes. `inlet-storm.ts` and `simulation.ts` say when a strike must dim or end, and `lightning.ts` does it.

**Night.** Night changes the values of the scene's light sources and materials, and shows some meshes that are hidden by day, such as the lamps' glow and the navigation lights. It never adds a light source.

**Chance.** The departure point, the swans' route, the wind and the storm's timing repeat for a given seed. A visit that begins with reduced motion on skips the opening storm, and where a bolt falls also depends on the view. Scenery has its own random streams, so a new tree cannot change a storm. Spray and drops do not repeat.

**Saved state.** The browser's `localStorage` keeps the soil's moisture (`after-rain.watershed.v1`) and the aircraft (`chris-home.aircraft`), and the site works without either. Before saving soil, a tab checks that the stored copy is the one it last saw. If another tab has changed it, the tab adopts that copy and drops its own unsaved changes. If a later version of the site saved it, the tab keeps flying on its own soil and stops saving. **Reset the watershed** replaces whatever is stored, and nothing else overwrites a later version's save.

**Words.** Each has one home. Where a script chooses them, `index.html` leaves the element empty, except for the scene's label, status lines and readings. The copy shown without JavaScript has its own short bio.

## What must not change by accident

- **The approved look.** Colors, light, shapes and motion are the owner's decision. Shader code and tuned numbers may be reorganized while the reference views in `e2e/inlet-views.png` still match.
- **The owner's voice.** Reword the biography, stories and labels only with the owner.
- **Addresses.** `?seed=` opens the same flight again and `?fallback` shows the page without one. Browser tests read `window.__AFTER_RAIN__`.

## Odd things, and what forces them

- **The shadow feature stays on, and unused lights stay at zero.** Three.js builds new shaders when shadows are switched on or off, or when the number of lights changes, and the view freezes while they build.
- **The project waits for shaders itself.** The library's own wait goes on after the graphics are lost.
- **The reflection is redrawn first after a resize.** Its depth texture otherwise keeps its old size and the scene goes black.
- **A postcard is copied in the same task that draws it.** The browser clears the frame afterwards.
- **Keys are cleared when Command is released.** macOS does not report the other keys let go.
- **`404.html` must be published, and the library's file must not return to its old name.** Without that page, the host can store the homepage under a missing file's name for a year. It happened to that name.

## Checks

CI checks the formatting, runs the Node tests, type-checks the TypeScript, builds the site and checks the built files. Browser tests need a GPU, so they run on the maintainer's machine.

The [design notes](design.md) explain the flight, weather, water and light. The [README](../README.md) says how to run the site.
