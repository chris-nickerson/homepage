import { SkyLight } from "./sky/sky-light";
import { createLens } from "./view/camera-framing";
import { FlightCamera } from "./view/flight-camera";
import { SAVE_KEY, WatershedStore } from "./land/watershed-store";
import { AdaptiveQuality } from "./view/adaptive-quality";
import { inletRoute } from "./inlet/routes";
import { flightSeed, nextTask } from "./startup";
import * as T from "three";
import { FlightPresentation } from "./flight/flight-presentation";
import { RenderMetrics } from "./view/render-metrics";
import { RenderPipeline } from "./view/render-pipeline";
import { Flight, type FlightInput } from "./flight/flight";
import { Watershed } from "./land/watershed";
import { createWorld } from "./world";
import { createAircraft } from "./aircraft/aircraft";
import type { AircraftId } from "../fleet";
import { nearestPlace, places, type PlaceId } from "./inlet/places";
import { RainRun, createGroves } from "./release/rain-run";
import { SurfaceSpray } from "./aircraft/surface-spray";
import { Release } from "./release/release";
import { pressWake } from "./aircraft/wake";
import { WingVapor } from "./aircraft/wing-vapor";
import { Arrival } from "./flight/arrival";
import { terrainHeight } from "./inlet/terrain";
import { Listener } from "./view/listener";
import { MapOverlay } from "./view/map-overlay";
import { stormUniforms } from "./glsl";
import { smoothstep, TICK } from "./math";

/** Seconds of water moving over the land in one pass of the watershed. */
const GROUND_STEP = 0.2;

export type Quality = "auto" | "high" | "low";

/** The flight's clock. The page reads and steers it through the public members, and the browser tests
 * in e2e/ also reach the private ones. */
export class Simulation {
  readonly flight = new Flight();
  readonly input: FlightInput = { roll: 0, pitch: 0, throttle: 0 };
  readonly presentation = new FlightPresentation();
  readonly watershed = new Watershed();
  readonly rainRun = new RainRun();
  arrival?: Arrival;
  release!: Release;
  world!: Awaited<ReturnType<typeof createWorld>>;
  readonly renderer: T.WebGLRenderer;
  /** The visitor's own choice, which an open sheet leaves alone. */
  private pausedByVisitor: boolean;
  private held = false;
  night = false;
  map = false;
  growing = false;
  fps = 60;
  onUpdate?: (s: Simulation) => void;
  onInstruments?: (s: Simulation) => void;
  private readonly seed = flightSeed(location.search, Math.random);
  private readonly storage = new WatershedStore(
    () => localStorage,
    () => document.hasFocus(),
  );
  private readonly scene = new T.Scene();
  private readonly camera = createLens();
  readonly view = new FlightCamera(this.camera);
  private readonly listener = new Listener(this.camera);
  private aircraft!: ReturnType<typeof createAircraft>;
  private readonly hangar = new Map<
    AircraftId,
    ReturnType<typeof createAircraft>
  >();
  private vapor?: WingVapor;
  private surfaceSpray!: SurfaceSpray;
  private readonly landingLight = new T.SpotLight(0xffdba2, 0, 360, 0.22, 0.78);
  private groves!: ReturnType<typeof createGroves>;
  private skyLight!: SkyLight;
  private mapOverlay!: MapOverlay;
  private pipeline!: RenderPipeline;
  private renderMetrics!: RenderMetrics;
  private readonly adaptiveQuality = new AdaptiveQuality();
  private readonly low: boolean;
  private quality: Quality = "auto";
  private basePixelRatio = 1;
  private readonly lifetime = new AbortController();
  private ready = false;
  private frame = 0;
  private frames = 0;
  private last = 0;
  private accumulator = 0;
  private elapsed = 0;
  private groundTime = 0;
  private groundClock = 0;
  private saveClock = 0;
  private uiClock = 0;
  private instrumentTick = -1;
  // Three's setSize leaves a depth texture at its old size. If the water samples the reflection's
  // depth before the reflection is drawn again, three uploads it at that size, and the reflection's
  // framebuffer is then incomplete. Drawing the reflection first sizes it from the target.
  private refreshReflection = false;
  static async create(
    host: HTMLElement,
    paused: boolean,
    aircraftId: AircraftId,
  ) {
    const simulation = new Simulation(host, paused, aircraftId);
    await simulation.start();
    return simulation;
  }
  private constructor(
    private host: HTMLElement,
    paused: boolean,
    aircraftId: AircraftId,
  ) {
    this.flight.aircraftId = aircraftId;
    this.low =
      matchMedia("(max-width: 700px)").matches ||
      (navigator.hardwareConcurrency || 8) <= 4;
    this.pausedByVisitor = paused;
    this.renderer = new T.WebGLRenderer({
      // Only the final full-screen quad draws directly to the canvas.
      antialias: false,
      depth: false,
      alpha: false,
      powerPreference: "high-performance",
    });
  }
  get paused() {
    return this.pausedByVisitor || this.held;
  }
  get aircraftId() {
    return this.flight.aircraftId;
  }
  get storageAvailable() {
    return this.storage.available;
  }
  private async start() {
    const pause = (delay?: number) => this.yieldUnlessStopped(delay);
    this.stopOnContextLoss();
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      this.renderMetrics = new RenderMetrics(gl);
      this.skyLight = new SkyLight(this.renderer, this.scene, () => {
        this.refreshReflection = true;
        this.redrawIfPaused();
      });
      const storm = stormUniforms();
      this.pipeline = new RenderPipeline(
        this.renderer,
        this.camera,
        storm,
        this.low,
      );
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = T.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.basePixelRatio = Math.min(devicePixelRatio, this.low ? 1.35 : 1.6);
      this.renderer.setPixelRatio(this.basePixelRatio);
      this.renderer.domElement.setAttribute("aria-hidden", "true");
      this.storage.refresh(this.watershed);
      await pause();
      this.aircraft = createAircraft(this.aircraftId);
      this.landingLight.position.set(-2.8, -0.6, -7.5);
      this.landingLight.target.position.set(0, -0.23, -1);
      this.landingLight.add(this.landingLight.target);
      this.aircraft.root.add(this.landingLight);
      this.hangar.set(this.aircraftId, this.aircraft);
      await pause();
      this.world = await createWorld(
        {
          scene: this.scene,
          camera: this.camera,
          renderer: this.renderer,
          pipeline: this.pipeline,
          uniforms: storm,
          skyLight: this.skyLight,
          watershed: this.watershed,
          seed: this.seed,
          low: this.low,
          still: this.paused,
        },
        pause,
      );
      this.scene.add(this.aircraft.root);
      this.flight.valley = this.world.wind;
      this.flight.surfaceHeight = this.world.surfaceHeight;
      this.flight.enterInlet(inletRoute(this.seed).start, "turn");
      this.groves = createGroves(this.scene, this.rainRun);
      this.surfaceSpray = new SurfaceSpray(this.scene);
      this.release = new Release(
        this.scene,
        this.world,
        this.flight,
        this.watershed,
        this.rainRun,
      );
      this.configureAircraft();
      this.mapOverlay = new MapOverlay(this.scene);
      this.resize();
      this.resetPresentation();
      await this.pipeline.compile(
        this.scene,
        this.world.water.liveWater.program,
        pause,
      );
      // The window may have changed size while the programs compiled.
      this.resize();
      this.updateCamera();
      this.storage.refresh(this.watershed);
      // Draw the shadow map once now. Otherwise allocating it and compiling its programs lands in the
      // first frame below 45 m.
      this.render(true);
      this.host.append(this.renderer.domElement);
      this.listen();
      this.ready = true;
      this.frame = requestAnimationFrame(this.animate);
    } catch (error) {
      this.tearDown();
      this.renderer.forceContextLoss();
      throw error;
    }
  }
  /** Follows the visitor's hand, window, tab and storage until the flight stops. */
  private listen() {
    const { signal } = this.lifetime;
    const options = { signal };
    this.view.look.listen(
      this.host,
      signal,
      () => this.paused,
      () => this.reframeIfPaused(),
    );
    this.host.addEventListener("dblclick", () => this.resetView(), options);
    window.addEventListener("resize", this.resize, options);
    document.addEventListener(
      "visibilitychange",
      () => {
        // A tab hidden during startup comes back with its first frame still queued.
        cancelAnimationFrame(this.frame);
        if (document.hidden) {
          this.save();
          this.endFlash();
        } else {
          this.last = 0;
          this.frame = requestAnimationFrame(this.animate);
        }
      },
      options,
    );
    window.addEventListener(
      "storage",
      (event) => {
        if (
          (event.key === SAVE_KEY || event.key === null) &&
          this.storage.refresh(this.watershed)
        )
          this.redrawIfPaused();
      },
      options,
    );
    window.addEventListener("blur", () => this.save("blur"), options);
    window.addEventListener("pagehide", () => this.save(), options);
  }
  private stopOnContextLoss() {
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        this.stop();
        window.dispatchEvent(new Event("world-context-lost"));
      },
      { signal: this.lifetime.signal },
    );
  }
  private async yieldUnlessStopped(delay?: number) {
    await (delay === undefined
      ? nextTask()
      : new Promise((resolve) => setTimeout(resolve, delay)));
    this.lifetime.signal.throwIfAborted();
  }
  selectAircraft(id: AircraftId) {
    if (id === this.aircraftId) return;
    this.release.stop();
    this.vapor?.clear();
    const next = this.hangar.get(id) ?? createAircraft(id);
    this.hangar.set(id, next);
    next.root.position.copy(this.aircraft.root.position);
    next.root.quaternion.copy(this.aircraft.root.quaternion);
    this.scene.remove(this.aircraft.root);
    next.root.add(this.landingLight);
    this.scene.add(next.root);
    this.aircraft = next;
    this.flight.aircraftId = id;
    this.configureAircraft();
    this.updateAircraft(0);
    this.updateCamera();
    this.render();
  }
  private configureAircraft() {
    this.view.leaveFlowers();
    if (this.flight.jet) this.vapor ??= new WingVapor(this.scene);
    this.release.load();
  }
  private updateAircraft(dt: number) {
    this.aircraft.update(dt, {
      bank: this.presentation.bank,
      steer: this.flight.controls.roll,
      stickPitch: this.flight.controls.pitch,
      speed: this.flight.airspeed,
      loadFactor: this.flight.loadFactor,
      power: this.flight.power,
      time: this.elapsed,
      night: this.night,
      onWater: this.flight.onWater,
    });
  }
  resize = () => {
    const w = this.host.clientWidth,
      h = this.host.clientHeight;
    const size = this.renderer.getSize(new T.Vector2());
    const sizeChanged = size.x !== w || size.y !== h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.getDrawingBufferSize(size);
    this.pipeline.resize(size.x, size.y, this.low || this.quality === "low");
    this.world.resize(size.x, size.y);
    this.refreshReflection = true;
    // A new window size crops the scene differently at once, which could show a flash a second time.
    if (sizeChanged) this.endFlash();
    if (this.paused && this.ready) {
      if (sizeChanged) {
        this.view.settleMap(this.map);
        this.updateCamera();
      }
      this.render();
    }
  };
  get flyby() {
    return this.view.passing;
  }
  get canFlyby() {
    return (
      !this.flight.assisted &&
      !this.map &&
      !this.rainRun.active &&
      !this.arrival &&
      !this.flight.onWater &&
      !this.flight.approach
    );
  }
  toggleFlyby() {
    if (!this.canFlyby || this.paused) return;
    if (this.flyby) this.view.stopPass();
    else this.view.beginPass(this.presentation, this.flight, this.elapsed);
    this.updateCamera();
  }
  resetView() {
    const passing = this.flyby;
    this.view.reset();
    if (passing && !this.paused) this.updateCamera();
    this.reframeIfPaused();
  }
  practiceLanding(id: PlaceId) {
    this.endLeg();
    this.flight.enterManualApproach(id);
    this.cutTo(places[id]);
  }
  /** The pilot is on the water under their own control. A guided arrival is afloat without being landed. */
  get landed() {
    return this.flight.onWater && !this.arrival;
  }
  nearestLandingPlace() {
    return this.landed ? nearestPlace(this.flight.position) : undefined;
  }
  setMap(value: boolean) {
    this.map = value;
    // The storm comes back into view as the map closes.
    if (!value) this.endFlash();
    this.mapOverlay.show(value);
    if (this.paused) this.view.settleMap(value);
    this.reframeIfPaused();
  }
  setPaused(value: boolean) {
    this.pausedByVisitor = value;
    this.redrawIfPaused();
  }
  /** Stops the flight behind an open sheet. */
  hold(value: boolean) {
    this.held = value;
    this.redrawIfPaused();
  }
  /** Draws a paused flight at once, because nothing else will and a postcard copies the canvas straight
   * after. A flash ends in that frame, and a bow caught mid-fade settles in full. */
  private redrawIfPaused() {
    if (this.paused && this.ready) this.render();
  }
  /** Moves the camera of a paused flight straight to its new view, and draws it. */
  private reframeIfPaused() {
    if (this.paused) this.updateCamera();
    this.redrawIfPaused();
  }
  /** Hands the controls to the pilot, or back to the autopilot. The autopilot can't steer on the water, so
   * letting go there only idles the engine. */
  setPilot(value: boolean) {
    if (!value && this.landed) this.flight.setThrottle(0);
    else {
      this.flight.assisted = !value;
      if (!value) {
        this.rainRun.stop();
        this.flight.approach = undefined;
      }
    }
    this.resetView();
  }
  setQuality(value: Quality) {
    this.adaptiveQuality.reset();
    this.quality = value;
    this.world.setLowPower(value === "low");
    this.renderer.setPixelRatio(
      value === "low"
        ? 0.8
        : value === "high"
          ? Math.min(devicePixelRatio, 2)
          : this.basePixelRatio,
    );
    this.resize();
  }
  save(reason: "periodic" | "blur" = "periodic") {
    if (this.storage.save(this.watershed, reason)) this.redrawIfPaused();
  }
  clear() {
    this.release.clear();
    this.watershed.clear();
    this.view.leaveFlowers();
    this.storage.save(this.watershed, "reset");
    this.redrawIfPaused();
  }
  /** Everything that touches the inlet pushes on the same water. */
  private pressWater() {
    const water = this.world.water.liveWater;
    const { position } = this.flight;
    pressWake(this.flight, water);
    // Its splash only shows inside the square of live water, which reaches 275 m from the aircraft.
    const whale = this.world.whale.root.position;
    if (Math.hypot(whale.x - position.x, whale.z - position.z) < 320)
      this.world.whale.press(this.elapsed, water);
    water.tick();
  }
  /** The storm sets the wind before the flight moves. The spray, the wake and the release then start from
   * where the aircraft has got to, and the soil takes up what the release has just dropped. */
  private step(dt: number) {
    this.elapsed += dt;
    this.world.storm.step(dt);
    this.flight.storm = this.world.storm.cycle.wind;
    this.rainRun.update(this.flight, this.release.predictImpact);
    if (this.arrival) this.arrival.step(dt, this.flight);
    else if (this.flight.step(dt, this.input) === "boundary-reset") {
      this.endLeg();
      this.cutTo();
    }
    this.surfaceSpray.update(dt, this.flight);
    this.pressWater();
    if (this.flight.onWater) this.rainRun.stop();
    this.release.step(dt, this.elapsed, !!this.arrival, this.night);
    this.groundClock += dt;
    if (this.groundClock >= GROUND_STEP) {
      const groundDelta = this.groundClock * (this.growing ? 12 : 1);
      const { rain } = this.world.storm.cycle;
      if (rain > 0.05) this.watershed.rain(rain * groundDelta * 0.12);
      const passes = Math.round(groundDelta / GROUND_STEP);
      for (let i = 0; i < passes; i++)
        this.watershed.step(groundDelta / passes);
      this.groundTime += groundDelta;
      this.groundClock = 0;
    }
    this.mapOverlay.step(dt, this.flight.position);
    this.saveClock += dt;
    if (this.saveClock > 12) {
      this.save();
      this.saveClock = 0;
    }
  }
  startRainRun(index: number, fresh: boolean) {
    this.endLeg();
    this.rainRun.start(this.flight, index, fresh);
    this.rainRun.update(this.flight, this.release.predictImpact);
    this.release.clearWater();
    this.cutTo(this.rainRun.grove);
  }
  rainGuide() {
    const g = this.rainRun.grove;
    return {
      aim: this.project(this.rainRun.mark),
      grove: this.project(
        new T.Vector3(g.x, terrainHeight(g.x, g.z) + 20, g.z),
      ),
      distance: Math.hypot(
        this.flight.position.x - g.x,
        this.flight.position.z - g.z,
      ),
    };
  }
  project(point: T.Vector3) {
    const p = point.clone().project(this.camera);
    return {
      x: (p.x * 0.5 + 0.5) * this.host.clientWidth,
      y: (0.5 - p.y * 0.5) * this.host.clientHeight,
      visible:
        p.z > -1 && p.z < 1 && Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.92,
    };
  }
  visit(id: PlaceId) {
    this.endLeg();
    this.arrival = new Arrival(id, this.flight);
    this.cutTo(places[id]);
  }
  depart() {
    this.endLeg();
    this.flight.enterInlet(inletRoute(this.seed).start);
    this.cutTo();
  }
  /** A guided arrival, a practice approach and a rain run exclude one another. Every new leg also resets
   * the flight, which ends an approach. */
  private endLeg() {
    this.rainRun.stop();
    this.arrival = undefined;
  }
  /** Shows a new leg from its first frame. The camera, map, and trail restart so nothing is drawn between the old place and the new one. */
  private cutTo(focus?: { x: number; z: number }) {
    this.pausedByVisitor = false;
    this.release.cut();
    this.vapor?.clear();
    this.surfaceSpray.clear();
    this.world.water.liveWater.clear();
    this.world.storm.lightning.cut();
    this.world.focus(focus?.x, focus?.z);
    this.release.refreshGround();
    this.setMap(false);
    this.mapOverlay.restart();
    this.view.cut();
    this.resetPresentation();
    this.updateCamera();
  }
  private resetPresentation() {
    this.accumulator = 0;
    this.presentation.reset(this.flight);
    this.aircraft.root.position.copy(this.presentation.position);
    this.aircraft.root.quaternion.copy(this.presentation.quaternion);
    this.updateAircraft(0);
  }
  /** Moves the camera on by `dt` seconds, or straight to where it is going without them. */
  private updateCamera(dt?: number) {
    const jumped = this.view.update(dt, {
      flight: this.flight,
      presentation: this.presentation,
      arrival: this.arrival,
      landmarks: this.world.buildings.roots,
      rainRun: this.rainRun,
      map: this.map,
      paused: this.paused,
      canPass: this.canFlyby,
      elapsed: this.elapsed,
      sincePetals: this.release.sincePetals,
      width: this.host.clientWidth,
      height: this.host.clientHeight,
    });
    // The page can place its marks and sounds by the camera before the next frame is drawn.
    this.camera.updateMatrixWorld();
    if (jumped) this.endFlash();
  }
  /** Puts out any lightning, in the reflection too. After a sudden change of view, or time in another
   * tab, what is left of a flash could look like a second one. */
  private endFlash() {
    this.world.storm.lightning.show(0);
    this.refreshReflection = true;
  }
  /** Draws a frame, once the camera has moved. `world.show` comes first: it sets the scene for the
   * reflection and the picture, and draws the live waves that the picture shows. */
  private render(drawShadows = false) {
    this.renderMetrics.begin();
    this.mapOverlay.follow(this.presentation.position);
    const shadowStrength =
      drawShadows || this.arrival || this.flight.onWater
        ? 1
        : 1 - smoothstep(25, 45, this.presentation.position.y);
    this.world.sunlight.shadow.intensity = 0.68 * shadowStrength;
    // Above 45 m the shadow map is left as it was and has no strength. `shadowMap.enabled` stays on
    // because turning it off would give materials a second program to compile in flight.
    this.renderer.shadowMap.needsUpdate = shadowStrength > 0;
    const visualTime = Math.max(0, this.elapsed - TICK + this.accumulator);
    if (this.flight.jet && this.vapor) {
      if (this.flight.onWater || this.arrival) this.vapor.clear();
      else
        this.vapor.update(
          this.aircraft.root,
          visualTime,
          this.presentation.bank,
          this.night,
          this.view.flowerView,
          this.flight.wind,
        );
    }
    this.groves.update(this.elapsed, this.flight.jet);
    const { lightning } = this.world.storm;
    const hadBolt = lightning.mesh.visible;
    this.world.show(
      visualTime,
      {
        position: this.presentation.position,
        heading: this.presentation.heading,
        wind: this.flight.wind,
      },
      this.view.survey,
      this.paused,
    );
    if (
      this.frames % (this.low || this.quality === "low" ? 3 : 2) === 0 ||
      this.paused ||
      this.refreshReflection ||
      // A reflection that took up a flash late would brighten the view a second time.
      lightning.brightening ||
      // One kept after the bolt has gone would show it again when the view swings back.
      (hadBolt && !lightning.mesh.visible)
    ) {
      this.world.reflect();
      this.refreshReflection = false;
    }
    this.pipeline.draw(this.scene, lightning, {
      time: visualTime,
      night: this.night,
      sunVisibility: this.world.sunVisibility(),
    });
    this.renderMetrics.end();
  }
  private animate = (now: number) => {
    if (this.lifetime.signal.aborted) return;
    this.frame = requestAnimationFrame(this.animate);
    if (document.hidden) return;
    // The first frame, and the first after time in another tab, count no time. Otherwise switching tabs
    // quickly would run the storm ahead of the clock and bring its flashes closer together.
    const rawDelta = this.last ? (now - this.last) / 1000 : 0,
      delta = Math.min(rawDelta, 0.1);
    this.last = now;
    if (!this.paused) {
      this.accumulator += delta;
      let steps = 0;
      while (this.accumulator >= TICK && steps < 6) {
        this.presentation.beforeStep(this.flight);
        this.accumulator -= TICK;
        this.step(TICK);
        steps++;
      }
      this.presentation.sample(this.flight, this.accumulator / TICK);
      this.aircraft.root.position.copy(this.presentation.position);
      this.aircraft.root.quaternion.copy(this.presentation.quaternion);
      this.updateAircraft(delta);
      const { quaternion } = this.camera,
        before = quaternion.clone();
      this.updateCamera(delta);
      if (rawDelta) this.adaptiveQuality.record(rawDelta);
      if (this.quality === "auto") {
        const current = this.renderer.getPixelRatio();
        const next = this.adaptiveQuality.nextRatio(
          current,
          this.basePixelRatio,
          () => this.renderMetrics.gpu(),
        );
        if (next !== current) {
          this.renderer.setPixelRatio(next);
          this.world.setLowPower(
            next < current || next < this.basePixelRatio * 0.95,
          );
          this.resize();
        }
      }
      // As a sheet closes, the page slides the scene back into place. To the eye that is a quick turn too.
      const sliding = this.host.getAnimations().length > 0;
      if (delta)
        this.world.storm.lightning.turn(
          sliding ? Infinity : before.angleTo(quaternion) / delta,
        );
      this.render();
      const tick = Math.floor(Math.round(this.elapsed / TICK) / 2);
      if (tick !== this.instrumentTick) {
        this.instrumentTick = tick;
        this.onInstruments?.(this);
      }
      this.frames++;
    }
    this.uiClock += rawDelta;
    if (this.uiClock > 0.3) {
      this.uiClock = 0;
      this.fps = 1000 / this.adaptiveQuality.meanFrameMs;
      this.onUpdate?.(this);
    }
  };
  /** What the soundscape needs to know about the flight. */
  flightSound() {
    return {
      ...this.listener.hear(
        this.presentation.position,
        this.flight.velocity,
        this.world.migration.caller,
        this.flyby,
      ),
      aircraftId: this.aircraftId,
      speed: this.flight.onWater ? this.flight.speed : this.flight.airspeed,
      bank: this.flight.bank,
      sink: this.flight.touchdownSink,
      loadFactor: this.flight.loadFactor,
      stall: this.flight.stall,
      releasing: this.release.active,
      time: this.elapsed,
      flowers: this.release.bloomCount,
      challenge: this.rainRun.active,
      rain: this.world.storm.cycle.rain,
      exposure: this.flight.exposure,
      onWater: this.flight.onWater,
      power: this.flight.power,
    };
  }
  setNight(value: boolean) {
    if (value === this.night) return;
    this.night = value;
    this.endFlash();
    this.updateAircraft(0);
    this.world.setNight(value);
    this.release.setNight(value);
    this.landingLight.intensity = value ? 56000 : 0;
    this.redrawIfPaused();
  }
  /** The state the browser tests in e2e/ read. */
  stats() {
    return {
      ready: this.ready,
      skyReady: this.skyLight.ready,
      night: this.night,
      storm: {
        phase: this.world.storm.cycle.phase,
        cover: this.world.storm.cycle.cover,
        rain: this.world.storm.cycle.rain,
        strikes: this.world.storm.strikes,
      },
      paused: this.paused,
      aircraftId: this.aircraftId,
      seed: this.seed,
      pixelRatio: this.renderer.getPixelRatio(),
      rainbow: this.world.shower.stats(),
      rainRun: this.rainRun.stats(),
      arrival: this.arrival
        ? { place: this.arrival.place, stage: this.arrival.stage }
        : null,
      manualApproach: this.flight.approach ?? null,
      assisted: this.flight.assisted,
      onWater: this.flight.onWater,
      position: this.flight.position.toArray(),
      heading: this.flight.heading,
      flyby: this.flyby,
      bank: this.flight.bank,
      throttle: this.flight.throttle,
      look: {
        yaw: this.view.look.yaw,
        dragging: this.view.look.dragging,
      },
      aircraft: this.aircraft.root.matrixWorld.toArray(),
      camera: {
        view: this.camera.matrixWorldInverse.toArray(),
        projection: this.camera.projectionMatrix.toArray(),
      },
      route: this.mapOverlay.stats(),
      delivered: this.watershed.delivered,
      bloomCount: this.release.bloomCount,
      storageAvailable: this.storageAvailable,
      elapsed: this.elapsed,
      groundTime: this.groundTime,
    };
  }
  stop() {
    if (this.lifetime.signal.aborted) return;
    this.tearDown();
    this.save();
  }
  private tearDown() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.skyLight?.dispose();
    cancelAnimationFrame(this.frame);
    this.ready = false;
    this.renderer.domElement.remove();
    this.renderer.dispose();
  }
}
