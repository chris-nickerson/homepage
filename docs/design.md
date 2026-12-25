# Design notes

The inlet gives the portfolio a place to explore, but it must never stand between a visitor and the writing. These notes record the decisions that follow from that, and why. The field station, workshop and dock are fictional.

## The page works before the flight does

The renderer and three.js are most of the site's JavaScript and the inlet takes a moment to build, so the profile does not wait for them. `main.ts` fills in the profile and wires the dialogs, then imports `simulation.ts` after the first paint. An illustrated eclipse covers the scene while it loads and dissolves into the first live frame; the introduction, **Get to know me** and the skip link sit above it and work throughout.

Every way the flight can fail ends on the same static page: a relief chart behind the profile, with the flight controls disabled and a note that says so, which names WebGL 2 only when the browser lacks it. That page appears if WebGL 2 is missing or the GPU context is lost at any point. A slow download is different: if the renderer is still loading after eight seconds, the chart replaces the eclipse while the page keeps loading, and the flight takes over when it is ready. Without JavaScript, the page shows a short bio and profile links.

Reduced motion keeps the eclipse still and opens the simulation paused. Sound starts only from a visitor's click.

## Startup without long tasks

`Simulation.create` builds the inlet in steps and yields to the page between them (`startup.ts`), so a tap on **Get to know me** during startup is handled at once. It also compiles shader programs before the first frame and polls them between steps, which lets drivers with parallel compilation do that work off the main thread. Three.js keys a program on its render target and on whether shadows are enabled, so each scene is compiled into the target it draws into, and shadows are never switched off. Above 45 m the shadow map is not redrawn and its strength is zero. Switching shadows off there would give materials a second program, which an aircraft chosen in the hangar would have to compile on its first approach.

The sky panorama loads while the inlet is built. If it arrives in time, the first lighting bake uses it directly. A slower connection gets the procedural sky until the image arrives. The shadow map is also drawn once at startup so the first touchdown stays smooth.

## Flight, landing and the camera

The opening flight begins in a shallow bank. The autopilot steers an S-turn under the swans using the same controls as the pilot. Over 15 seconds the camera eases from a close view of the aircraft to its cruising distance. The glide follows the simulation clock so reading a story pauses it. On tall screens the horizontal field of view limits how close the lens can get while keeping both wingtips in frame.

Physics runs at 60 Hz. The renderer interpolates between the last two physics poses (`flight-presentation.ts`). The one-tick delay keeps motion even on faster displays and keeps the floats above the water at touchdown. A new visit, a rain run or a trip across the edge of the map resets that history.

Each aircraft has a fictional performance profile in `aerodynamics.ts`. In a turn, the bank tilts the lift vector, and the extra lift needed to hold altitude costs speed. At low airspeed the controls reduce the available bank. Pulling too hard in a climb can still stall the wing. The flight instruments show airspeed in flight and speed across the water when the floats are down.

The model uses [NASA Glenn’s lift equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) and a quadratic [induced drag term](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/induced-drag-coefficient/). The stick commands bank and flight path. Automatic trim, terrain clearance and a gentle flare on practice approaches help first-time pilots. The engine takes time to reach the selected power. The propeller animation and sound share the same RPM curve.

On a practice approach the camera follows the path over the water, so the berth stays in view as the nose turns into the wind. Advancing power past 60% cancels the approach and restores free flight.

On contact, `Flight` switches to buoyancy and water drag. Bank and pitch affect when the floats touch. The sink rate controls the spray and splash. As the floats lift clear on takeoff, the nose turns gradually into the airflow. **Fly in** uses a separate guided approach from 190 m away so the story opens in about six seconds.

**Flyby** puts the camera ahead and to one side of the aircraft for one pass. The pitch shift follows the aircraft’s velocity toward that fixed listener. Returning to the chase camera or opening the map cannot trigger a false change in pitch. Press **R** to return to the chase view early.

## One wind field

`valley-wind.ts` derives exposure and rising air from the same terrain grid as everything else. The water shader, the falling water, the flight model and the sound all read it, so a sheltered cove is calm to look at, to fly through and to hear.

The watershed is a 128 × 128 grid that moves surface water downhill, absorbs some into the soil and grows vegetation where it stays wet. Soil moisture is saved in `localStorage`. Two open tabs could overwrite each other's progress, so each save first checks that the stored snapshot is the one this tab last saw; if not, the tab adopts the newer one and drops its unsaved changes. A snapshot from a newer version of the site is left alone: the tab keeps flying on its own soil and stops saving. **Reset the watershed** replaces whatever is stored (`watershed-store.ts`).

## Flowers on land and water

The Kestrel scatters two streams of petals. The camera follows the fall until the first blooms open. Each landing plants a pair of flowers, and completing a grove starts a wave of blossoms from its centre. Flower runs use the same three groves as rain runs. The score accounts for the different release rates, so both aircraft types need about the same time over the grove. Flowers add no water to the watershed.

The garden keeps the latest 2,048 flowers in eight patches. Each patch shares the same geometry, and the renderer skips patches outside the view. A visit changes the terrain mesh near a destination, so the garden samples the new surface under each root. The map counts all flowers planted during the visit. Resetting the watershed also clears the garden.

## A rainbow from the optics

The double rainbow opposite the clearing is computed rather than painted. `rainbow.ts` integrates Airy's theory of the rainbow over wavelength, a spread of drop sizes and the disk of the sun, then converts the spectrum to colour. The result puts red outside violet on the primary bow, reverses it on the secondary, and leaves Alexander's dark band between them. The table takes long enough to compute that it would hold up the page, so a worker builds it during startup.

The bow is drawn on a column of rain that stays on the far side of the inlet from the camera. Rays that miss the column return early, so the shower costs little when it is out of view. The water shader traces the same column along the reflected ray, so the inlet mirrors the bow.

## After the rain, and calling it back

The page opens in the last seconds of a storm. One bolt strikes, the deck tears open toward the sun, and within ten seconds the inlet is lit, with water running off the cliffs. That is what the name means, so it is the first thing a visitor sees. With reduced motion the page opens on the moment after instead. The opening storm passes without a message, because the visitor did not ask for it. **Call the rain** brings one back.

`storm-cycle.ts` holds five quantities: cloud cover, rainfall, water on the rock, streamflow and charge. Each relaxes toward whatever drives it, so a storm can be called or cleared at any moment without a jump. The streams rise after the rain and run on once it has stopped.

**Lightning is limited for safety.** Flashes that fill the view more than three times a second can trigger seizures. Strikes are at least 2.4 seconds apart, the light of each brightens only once, and reduced motion dims the flash to a fifth. A flash also ends at once when the visitor pauses, leaves the tab, switches between day and night or jumps to another view, and it fades as the map opens. Nothing brightens it again before the next strike. Real lightning flickers; this does not.

Swinging the view off a flash and back would also show it twice. A flash therefore dims when the camera turns faster than 0.2 radians a second, and it is out at 0.6. The turn is measured from the aircraft: the heading and bank that the camera follows are taken out (`relative` in `camera-framing.ts`). So a drag, a flypast, the map and any camera move added later all count, and ordinary flying leaves a flash alone. A new window size ends a flash at once. The aircraft turns back too little within a flash to show much of it twice. The water may reflect the brighter flash for up to two more frames. This keeps a second flash small and does not rule out every one. A flash counts when it covers a quarter of any block ten degrees across. Of the drags, flypasts and hard turns filmed in a browser, the jet's hard turns came closest to that.

A bolt grows from its tips (`lightning.ts`). Each tip keeps its heading, is pulled down the field and bent by uneven air, and now and then splits. A branch leaves at a sharp angle with less charge, so it tapers out. Near the land the tips lean toward high ground, which is why peaks are struck. An earlier version grew on a lattice by dielectric breakdown. It was closer to the physics and looked like coral. Every third discharge is a crawler, which spreads along the underside of the cloud. The bolt is drawn at full resolution into a target of its own, and the smaller mip levels of that target are its glare. The thunder is delayed by the distance to the strike.

The waterfalls follow the land. `cascades.ts` floods the terrain upward from the sea with a priority queue, which gives every cell a way down, then adds up the hillside that drains through each one. Bigger catchments make wider falls. Neighbouring streams are thinned out so that a cliff carries a few falls that read as water, with spray where they drop steeply.

From below, the cloud deck is a surface, not a volume. Six octaves of noise give it folds, and the sun, low under the far edge of the deck, rakes across them. Within a few hundred metres of the base it becomes a raymarched slab that can be flown through. Cover is lost toward the sun first, so the break opens where the light is. The flash lights the land in the composite pass, using normals recovered from the depth buffer, so no material needs another light. Above the deck there is no rain, and lightning shows only as a glow inside the cloud.

Storm rain tops up ground the pilot has already watered. Dry hillsides stay dry on the map, which still shows where the aircraft has been. Gusts fade below 70 m to keep a landing in the rain fair.

## Live water

A square of water about 300 m across, around the aircraft, is simulated on the GPU (`live-water.ts`). Floats, propwash, released water and the whale press on it; wakes and rings follow from the wave equation. In deep water long waves outrun short ones, which is what spreads a wake into feathers. That relation is not a derivative, so it is applied as a small convolution, as in Tessendorf's iWave. Waves shorter than about eight cells travel within a fifth of their true speed; longer ones run slow because the kernel cannot see them whole.

Everything that presses on the water also raises a ring around itself, so the volume stays the same and no dent is left behind. The solver stops when the water has been left alone for 24 seconds. Phones use a coarser grid.

## Night flight

**Night flight** relights the same scene with moonlight, an aurora, the landing light and the station lamps. The lights and materials exist in both modes, with zero intensity by day, because three.js recompiles programs when the number of lights changes, and doing that mid-flight freezes the view while they build. The lamps and windows are attached to their buildings, so their reflections stay put as the pilot turns.

## Rendering choices

- Clouds and distant rain render at reduced resolution and are composited with four depth-aware taps against the full-resolution scene, or up to sixteen during a storm, so mountain edges stay sharp.
- The near clip plane is 8 m, comfortably inside the chase camera's distance, to keep depth precision for distant shorelines.
- Equal-size terrain tiles share an index buffer unless the tile omits hidden lake bed. The original height grid still drives the shoreline and flower placement. A higher-detail patch is built around the destination of each visit.
- The same surface heights determine when a ridge cuts off the sunbeams. Each reflection mirrors the camera’s bank, and a camera cut refreshes the water immediately.
- Pixel ratio adapts to frame time and, where the browser exposes it, GPU timer queries (`adaptive-quality.ts`).

## Assets

The terrain, aircraft, swans, buildings, trees and sound are generated in code. The scripts in `scripts/` bake the eclipse illustrations, the fallback chart, and the hangar previews. The sky panorama (`src/simulation/sky/storm-sky.webp`) was generated with OpenAI's image model and blended at the seam.
