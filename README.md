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

Two query parameters help when working on the flight. `?seed=` with a number of up to ten digits fixes the departure point, the swans' route, the wind and the storm's timing, and `42`, `43` and `44` give the three different routes; without a seed, each visit draws a new one. `?fallback` skips the renderer and shows the static page that browsers without WebGL get.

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

The [architecture page](docs/architecture.md) lists the page's modules and the simulation's folders, and says what each one decides and what must not change by accident.

The [scripts](scripts/README.md) regenerate the baked images and check the build.

The site is static. Cloudflare Pages deploys `main`. Three.js ships with its [license notice](public/THIRD_PARTY_NOTICES.txt).
