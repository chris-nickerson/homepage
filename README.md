# After Rain

The source of [chrisnickerson.dev](https://chrisnickerson.dev), Chris Nickerson's portfolio. The page opens over an alpine inlet as a storm breaks. **Get to know me** leads to three short stories. **Go flying** hands you the controls.

Try the same turn in the Survey Biplane and Marlin Twin. The biplane banks quickly, while the heavier twin takes longer to roll. In free flight, turn on sound and tap **Flyby** or press **V** to hear the plane go past.

Open **?** and choose **Practice a water landing** to start on final approach to the dock. Lift the nose gently just above the water. To go around, raise power past 60% before touchdown.

Press **Call the rain**, or **T** while flying, to bring a storm up the inlet. Waterfalls start on the cliffs, lightning finds the high ground, and the rainbow is brightest once it has passed. Climb through the cloud to see the peaks standing out of it.

The three floatplanes water the hillsides. Choose **Kestrel Bloom** in the **Hangar** to fly a jet that plants wildflowers on land and lilies on water. Hold **Space** or **Bloom** for a short pass, or toggle **Drop flowers** for a continuous trail. For a challenge, open **?** and choose **Try a flower run**.

![The inlet at the opening of the page](docs/inlet.webp)

The terrain, aircraft, swans, buildings, trees, weather and rainbow are generated in the browser with [three.js](https://threejs.org), and the sound with the Web Audio API. The [design notes](docs/design.md) explain the main decisions.

## Run it

Use the Node version in `.node-version`.

```sh
npm ci
npm run dev
```

The dev server also listens on your local network, so the Network URL it prints opens the site on a phone.

Two query parameters help when working on the flight. `?seed=42`, `43` or `44` fixes the departure point and the swans' route; without a seed, each visit draws a new one. `?fallback` skips the renderer and shows the static page that browsers without WebGL get.

## Check a change

```sh
npm test              # simulation, persistence and page tests, in Node
npm run build         # type-check everything, then build dist/
npm run format        # Prettier
npm run test:e2e      # browser tests in Chromium and WebKit, against a production build
```

CI runs the format check, `npm test` and `npm run build` on every pull request.

The browser tests render the inlet on the GPU, so they run locally rather than in CI. Install the browsers once with `npx playwright install chromium webkit`. `e2e/inlet-views.spec.ts` compares five views against `e2e/inlet-views.png`; if a rendering change is intended, replace the tile it names.

## Find your way around

- `index.html` holds every element of the page, the workshop stories and the no-JavaScript copy. The biography and links are in `src/profile.ts`.
- `src/main.ts` runs the page: dialogs, controls, and `updateUI`, which redraws the panels from the simulation about three times a second. `tests/page-contract.test.ts` checks that the ids and data attributes the code and the browser tests look up exist.
- `src/hangar.ts` builds the hangar's cards, remembers the chosen aircraft and sets the wording that depends on it.
- `src/announcements.ts` tells the visitor once about each grove, change of weather and landing.
- `src/simulation.ts` builds the inlet without blocking the page, then steps the physics at a fixed 60 Hz and renders each frame.
- `src/render-pipeline.ts` draws the inlet and the clouds into their own targets and composites them (`src/composite.ts`). It also compiles their programs at startup.
- `src/flight.ts` is manual and automatic flight, including landing on and taking off from the water. `src/aerodynamics.ts` defines each aircraft’s performance. `src/arrival.ts` is the guided approach to a berth.
- `src/kestrel.ts` builds the jet. `src/flowers.ts` tracks falling petals and roots each plant on the rendered surface. The shaders in `src/flower-materials.ts` animate growth.
- `src/terrain.ts` defines the height of the land. `src/world.ts` builds the terrain, forest, water and sky from it.
- `src/hydrology.ts` moves water across the watershed, and `src/watershed-store.ts` saves it in `localStorage`.
- `src/inlet-storm.ts` runs the storm over the inlet: it steps the weather, chooses where lightning falls and shows both. `src/storm.ts` is the life of a storm. `src/storm-sky.ts` raymarches its cloud, `src/lightning.ts` grows each bolt, `src/cascades.ts` finds where the waterfalls run, and `src/rain.ts` and `src/storm-audio.ts` do the rest.
- `src/map-overlay.ts` draws the flight's trail and the ring around the aircraft on the watershed map.
- `src/live-water.ts` solves the waves around the aircraft on the GPU.
- `src/rainbow.ts` computes the rainbow's colours; `src/shower.ts` and `src/shaders.ts` draw it.
- The [scripts](scripts/README.md) regenerate the baked images.

The site is static. Cloudflare Pages deploys `main`. Three.js ships with its [license notice](public/THIRD_PARTY_NOTICES.txt).
