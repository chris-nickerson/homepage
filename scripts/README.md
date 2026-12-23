# Scripts

These scripts regenerate the baked images. Run them from the repository root after `npm ci`, and commit what they write. The Python scripts need NumPy and Pillow; the ones that sample the terrain call into `src/simulation/inlet/terrain.ts` through Node.

| Script                                      | Writes                                                       | Run it after changing                               |
| ------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------- |
| `python3 scripts/paint-eclipse.py`          | `public/images/moonwater.webp` and `moonwater-portrait.webp` | the illustration or `src/page/eclipse-framing.json` |
| `python3 scripts/bake-flight-chart.py`      | `public/images/inlet-chart.webp`, the no-WebGL chart         | the terrain                                         |
| `npx tsx scripts/render-hangar-previews.ts` | `public/images/aircraft-*.webp`                              | an aircraft model                                   |

The chart covers eight world metres per pixel, with the world origin at pixel (810, 400); `index.html` places its markers on that grid. The hangar previews render in Chromium, so they need `npx playwright install chromium`.

`npm test` checks the chart markers in `index.html` against each place's position in `src/simulation/inlet/places.ts`. Moving a place means moving its chart marker.
