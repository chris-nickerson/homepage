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

Two query parameters help when working on the flight. `?seed=` with a number of up to ten digits fixes the departure point, the swans' route and the wind, and `42`, `43` and `44` give the three different routes; without a seed, each visit draws a new one. `?fallback` skips the renderer and shows the static page that browsers without WebGL get.

## Check a change

```sh
npm test              # simulation, persistence and page tests, in Node
npm run build         # type-check everything, then build dist/ and check it
npm run format        # Prettier
npm run test:e2e      # browser tests in Chromium and WebKit, against a production build
```

CI runs the format check, `npm test` and `npm run build` on every pull request.

The browser tests render the inlet on the GPU, so they run locally rather than in CI. Install the browsers once with `npx playwright install chromium webkit`. `e2e/inlet-views.spec.ts` compares five views against `e2e/inlet-views.png`; if a rendering change is intended, replace the tile it names.

## Find your way around

`index.html` holds the page, the workshop stories and the no-JavaScript copy. Behind it, `src/` has two halves:

- `src/page/` is what a visitor reads, presses and hears. It works on its own and never waits for three.js. The biography, the links and what the page says of each place are in `profile.ts`, and the hangar's cards in `hangar.ts`.
- `src/simulation/` is the inlet and the flight over it, which load after the page.

`src/main.ts` starts the page and then the flight, and carries what a visitor asks for from one to the other. `src/fleet.ts` lists the four aircraft for both. The page may name the simulation's types but never loads its code, and the simulation knows nothing of the page.

In `src/simulation/`, each folder answers one question:

| Folder      | What it decides                                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inlet/`    | The facts of the place: the height of the land, the wind, the light, the forest's extent, the landmarks and the routes through it. Everything else is built on these. |
| `flight/`   | How each aircraft flies, lands on the water and takes off again.                                                                                                      |
| `aircraft/` | How each aircraft looks, with its lights, vapor and spray, and how it presses on the water.                                                                           |
| `release/`  | What an aircraft drops: water, flowers, and the runs that use them.                                                                                                   |
| `land/`     | Rock, forest, streams, buildings and the soil that remembers being watered.                                                                                           |
| `water/`    | The surface of the inlet and the waves on it.                                                                                                                         |
| `sky/`      | Clouds, storms, lightning, rain and the rainbow, and the light the inlet takes from them.                                                                             |
| `wildlife/` | The swans and the whale.                                                                                                                                              |
| `view/`     | Where the camera goes, and how a frame is drawn, measured and kept fast.                                                                                              |

The modules beside them put the folders together or serve them all:

- `world.ts` is the inlet as it would be without an aircraft. It builds the land, the water, the sky and the wildlife, and sets them for each frame, by day and by night. New scenery is added here.
- `simulation.ts` is the flight's clock. It starts everything without blocking the page, steps the physics at a fixed 60 Hz and draws each frame.
- `startup.ts` picks the flight's seed and lets the page respond while the inlet is built.
- `math.ts` and `glsl.ts` hold the arithmetic and shader code that several folders share.

Imports between folders never form a loop. `land/` and `sky/` build only on the facts in `inlet/`, and neither knows of the other. Where they meet, as when a storm fills the waterfalls, `world.ts` carries it across. `tests/structure.test.ts` checks all of this, and the line between the two halves.

The [scripts](scripts/README.md) regenerate the baked images.

The site is static. Cloudflare Pages deploys `main`. Three.js ships with its [license notice](public/THIRD_PARTY_NOTICES.txt).
