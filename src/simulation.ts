import { inletSun } from "./atmosphere";
import { bakeInletEnvironment, setInletSkyPanorama } from "./inlet-sky";
import { CameraFraming } from "./camera-framing";
import { WatershedStore } from "./watershed-store";
import { AdaptiveQuality } from "./adaptive-quality";
import { Migration, inletRoute } from "./migration";
import { Whale } from "./whale";
import { flightSeed } from "./valley-wind";
import * as T from "three";
import { FlightPresentation } from "./flight-presentation";
import { RenderMetrics } from "./render-metrics";
import { compositeFragment, screenVertex } from "./composite";
import { Shower } from "./shower";
import { Flight, type FlightInput } from "./flight";
import { SAVE_KEY, Watershed } from "./hydrology";
import { createWorld } from "./world";
import { nextTask } from "./startup";
import { createAircraft } from "./aircraft";
import type { AircraftId } from "./fleet";
import { createWeather, Runoff } from "./weather";
import { createRivers } from "./rivers";
import { createPlaces, places, type PlaceId } from "./places";
import { RainRun, createGroves } from "./rainrun";
import { SurfaceSpray } from "./surface-spray";
import { DROPS_PER_SECOND, WaterRelease } from "./water-release";
import {
  FLOWERS_PER_SECOND,
  FlowerRelease,
  predictFlowerImpact,
} from "./flowers";
import { WingVapor } from "./wing-vapor";
import { Arrival } from "./arrival";
import { LookAround } from "./look-around";
import { seededRandom, terrainHeight } from "./terrain";
import { StormCycle } from "./storm";
import { DECK_BASE, createStormSky, stormUniforms } from "./storm-sky";
import { Lightning, type Strike } from "./lightning";
import { createCascades } from "./cascades";
import { Rain } from "./rain";
import { FLOAT_HEIGHT } from "./float-contact";

export type Quality = "auto" | "high" | "low";

export class Simulation {
  readonly seed = flightSeed(location.search, Math.random);
  migration!: Migration;
  private whale!: Whale;
  readonly flight = new Flight();
  readonly presentation = new FlightPresentation();
  readonly watershed = new Watershed();
  readonly renderer: T.WebGLRenderer;
  renderMetrics!: RenderMetrics;
  readonly scene = new T.Scene();
  // Eight units preserves distant coast depth precision, well inside the chase-camera standoff.
  readonly camera = new T.PerspectiveCamera(49, 1, 8, 35000);
  readonly input: FlightInput = { roll: 0, pitch: 0, throttle: 0 };
  arrival?: Arrival;
  manualApproach?: PlaceId;
  surfaceSpray!: SurfaceSpray;
  water!: WaterRelease;
  private flowers?: FlowerRelease;
  private vapor?: WingVapor;
  private flowerView = 0;
  private lastPetals = -Infinity;
  get bloomCount() {
    return this.flowers?.bloomCount ?? 0;
  }
  get trackingFlowers() {
    return this.flowerView > 0.1;
  }
  landmarks!: ReturnType<typeof createPlaces>;
  rivers!: ReturnType<typeof createRivers>;
  weather!: ReturnType<typeof createWeather>;
  runoff!: Runoff;
  world!: Awaited<ReturnType<typeof createWorld>>;
  shower!: Shower;
  readonly storm = new StormCycle(this.seed);
  private readonly weatherUniforms = stormUniforms();
  private readonly stormRandom = seededRandom(this.seed ^ 0x2b7e);
  private stormSky!: Awaited<ReturnType<typeof createStormSky>>;
  private cascades!: Awaited<ReturnType<typeof createCascades>>;
  private lightning!: Lightning;
  private rain!: Rain;
  private strikes = 0;
  /** Reports each discharge, so the sound of it can follow. */
  onThunder?: (distance: number, pan: number, strength: number) => void;
  aircraft!: ReturnType<typeof createAircraft>;
  private readonly hangar = new Map<
    AircraftId,
    ReturnType<typeof createAircraft>
  >();
  readonly rainRun = new RainRun();
  groves!: ReturnType<typeof createGroves>;
  paused = false;
  night = false;
  map = false;
  private releaseHeld = false;
  private burstUntil = -Infinity;
  private releaseToggled = false;
  holdRelease(held: boolean) {
    if (held && !this.releaseHeld && this.flight.jet && !this.paused)
      this.burstUntil = this.elapsed + 0.24;
    this.releaseHeld = held;
  }
  get releaseRequested() {
    return (
      this.releaseToggled || this.releaseHeld || this.elapsed < this.burstUntil
    );
  }
  toggleRelease() {
    this.releaseToggled = !this.releaseToggled;
    return this.releaseToggled;
  }
  stopRelease() {
    this.burstUntil = -Infinity;
    this.releasing = this.releaseToggled = this.releaseHeld = false;
  }
  releasing = false;
  low = false;
  growing = false;
  groundTime = 0;
  ready = false;
  private readonly storage = new WatershedStore(
    () => localStorage,
    () => document.hasFocus(),
  );
  get storageAvailable() {
    return this.storage.available;
  }
  quality: Quality = "auto";
  fps = 60;
  frames = 0;
  elapsed = 0;
  onUpdate?: (s: Simulation) => void;
  onInstruments?: (s: Simulation) => void;
  private instrumentTick = -1;
  private lifetime = new AbortController();
  private frame = 0;
  private last = 0;
  private accumulator = 0;
  private hydroClock = 0;
  private saveClock = 0;
  private uiClock = 0;
  private readonly framing = new CameraFraming(this.camera);
  private readonly look = new LookAround();
  private readonly listenerRight = new T.Vector3();
  private readonly soundOffset = new T.Vector3();
  private readonly viewport = new T.Vector2();
  private surfaceMix = 0;
  private readonly adaptiveQuality = new AdaptiveQuality();
  private route!: T.Line;
  private routePoints = new Float32Array(6000 * 3);
  private routeCount = 0;
  private routeClock = 0;
  private marker!: T.Mesh;
  private viewMix = 0;
  private basePixelRatio = 1;
  private opaqueTarget = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  private cloudTarget = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
  });
  private readonly landingLight = new T.SpotLight(0xffdba2, 0, 360, 0.22, 0.78);
  private environments = new Map<boolean, T.WebGLRenderTarget>();
  private panorama?: T.Texture;
  private screenMaterial!: T.ShaderMaterial;
  private clearColor = new T.Color();
  // Three's setSize leaves a depth texture at its old size. If the water samples the reflection's
  // depth before the reflection is drawn again, three uploads it at that size, and the reflection's
  // framebuffer is then incomplete. Drawing the reflection first sizes it from the target.
  private refreshReflection = false;
  private readonly cloudScene = new T.Scene();
  private screenScene = new T.Scene();
  private screenCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  static async create(
    host: HTMLElement,
    reduced: boolean,
    aircraftId: AircraftId,
  ) {
    const simulation = new Simulation(host, reduced, aircraftId);
    await simulation.start();
    return simulation;
  }
  private constructor(
    private host: HTMLElement,
    reduced: boolean,
    public aircraftId: AircraftId,
  ) {
    this.low =
      matchMedia("(max-width: 700px)").matches ||
      (navigator.hardwareConcurrency || 8) <= 4;
    this.paused = reduced;
    this.renderer = new T.WebGLRenderer({
      // Only the final full-screen quad draws directly to the canvas.
      antialias: false,
      depth: false,
      alpha: false,
      powerPreference: "high-performance",
    });
  }
  private async start() {
    const { signal } = this.lifetime;
    this.stopOnContextLoss();
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      this.renderMetrics = new RenderMetrics(gl);
      this.loadPanorama();
      // Half-float sample counts can differ from the default framebuffer's capabilities.
      const samples = Array.from(
        gl.getInternalformatParameter(
          gl.RENDERBUFFER,
          gl.RGBA16F,
          gl.SAMPLES,
        ) as Int32Array,
      )
        .filter((n) => n > 0 && n <= 4)
        .sort((a, b) => a - b);
      this.opaqueTarget.samples = (this.low ? samples[0] : samples.at(-1)) ?? 0;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = T.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.outputColorSpace = T.SRGBColorSpace;
      this.renderer.toneMapping = T.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.94;
      this.basePixelRatio = Math.min(devicePixelRatio, this.low ? 1.35 : 1.6);
      this.renderer.setPixelRatio(this.basePixelRatio);
      const screenUniforms = {
        uImage: { value: this.opaqueTarget.texture },
        uClouds: { value: this.cloudTarget.texture },
        uDepth: { value: this.opaqueTarget.depthTexture },
        uCloudSize: { value: new T.Vector2() },
        uNearFar: { value: new T.Vector2(this.camera.near, this.camera.far) },
        uProjectionInverse: { value: this.camera.projectionMatrixInverse },
        uCameraWorld: { value: this.camera.matrixWorld },
        uCamera: { value: this.camera.position },
        uSun: { value: inletSun },
        uSunVisibility: { value: 1 },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uBolt: { value: null as T.Texture | null },
        uBoltSize: { value: new T.Vector2() },
        ...this.weatherUniforms,
      };
      const screenMaterial = (this.screenMaterial = new T.ShaderMaterial({
        uniforms: screenUniforms,
        vertexShader: screenVertex,
        fragmentShader: compositeFragment,
        depthTest: false,
        depthWrite: false,
      }));
      this.screenScene.add(
        new T.Mesh(new T.PlaneGeometry(2, 2), screenMaterial),
      );
      this.renderer.domElement.setAttribute("aria-hidden", "true");
      this.storage.refresh(this.watershed);
      await this.yieldUnlessStopped();
      this.aircraft = createAircraft(this.aircraftId);
      this.landingLight.position.set(-2.8, -0.6, -7.5);
      this.landingLight.target.position.set(0, -0.23, -1);
      this.landingLight.add(this.landingLight.target);
      this.aircraft.root.add(this.landingLight);
      this.hangar.set(this.aircraftId, this.aircraft);
      await this.yieldUnlessStopped();
      this.world = await createWorld(
        this.scene,
        this.low,
        this.watershed,
        this.seed,
        this.weatherUniforms,
        () => this.yieldUnlessStopped(),
      );
      this.shower = new Shower(
        inletSun,
        this.world.sunlight.color,
        screenUniforms,
        () => {
          if (this.paused && this.ready) this.render();
        },
      );
      Object.assign(this.world.water.material.uniforms, this.shower.uniforms);
      this.flight.valley = this.world.wind;
      this.flight.surfaceHeight = this.world.surfaceHeight;
      this.flight.enterInlet(inletRoute(this.seed).start, "turn");
      this.migration = new Migration(this.world.wind, this.low);
      this.whale = new Whale(this.world.wind, this.low);
      this.scene.add(this.whale.root);
      this.scene.add(this.migration.birds.mesh);
      if (this.migration.wakes) this.scene.add(this.migration.wakes.mesh);
      await this.yieldUnlessStopped();
      if (this.panorama) setInletSkyPanorama(this.world.sky, this.panorama);
      this.useEnvironment();
      this.scene.environmentIntensity = 0.8;
      this.scene.add(this.aircraft.root);
      await this.yieldUnlessStopped();
      this.landmarks = createPlaces(this.scene);
      this.rivers = createRivers(this.scene);
      this.weather = createWeather(
        this.cloudScene,
        this.low,
        this.weatherUniforms,
      );
      const pause = () => this.yieldUnlessStopped();
      this.stormSky = await createStormSky(
        this.cloudScene,
        this.low,
        screenUniforms,
        this.weatherUniforms,
        pause,
      );
      this.cascades = await createCascades(
        this.scene,
        this.world.surfaceHeight,
        this.weatherUniforms,
        pause,
      );
      this.lightning = new Lightning(
        this.scene,
        this.opaqueTarget.depthTexture,
        this.seed,
        terrainHeight,
      );
      screenUniforms.uBolt.value = this.lightning.target.texture;
      this.rain = new Rain(this.scene, this.low, this.weatherUniforms);
      this.cloudScene.add(this.shower.mesh);
      this.runoff = new Runoff(this.scene);
      this.groves = createGroves(this.scene, this.rainRun);
      this.surfaceSpray = new SurfaceSpray(this.scene);
      this.water = new WaterRelease(this.scene, (x, z) => {
        this.watershed.deposit(x, z, 1.0);
        this.rainRun.deposit(x, z, 1.0);
        if (terrainHeight(x, z) < 0 && Math.random() < 0.35)
          this.world.liveWater.press(x, z, 1.4, -70, 6);
      });
      this.configureAircraft();
      const rg = new T.BufferGeometry();
      rg.setAttribute("position", new T.BufferAttribute(this.routePoints, 3));
      rg.setDrawRange(0, 0);
      this.route = new T.Line(
        rg,
        new T.LineBasicMaterial({
          color: 0xf6c995,
          transparent: true,
          opacity: 0.7,
          depthTest: false,
        }),
      );
      this.route.visible = false;
      this.route.frustumCulled = false;
      this.scene.add(this.route);
      this.marker = new T.Mesh(
        new T.RingGeometry(36, 43, 40),
        new T.MeshBasicMaterial({
          color: 0xffd8a0,
          side: T.DoubleSide,
          depthTest: false,
        }),
      );
      this.marker.rotation.x = -Math.PI / 2;
      this.marker.visible = false;
      this.scene.add(this.marker);
      this.resize();
      this.storm.arriveAtTheEnd(this.paused);
      this.resetPresentation();
      await this.compilePrograms();
      this.resize();
      this.updateCamera(1, true);
      this.storage.refresh(this.watershed);
      this.runoff.update(this.watershed);
      // Prepare the shadow framebuffer and landing material programs at startup.
      // Otherwise their allocation lands in the first frame after float contact.
      this.render(true);
      this.host.append(this.renderer.domElement);
      const options = { signal };
      this.look.listen(
        this.host,
        signal,
        () => this.paused,
        () => {
          this.updateCamera(0, true);
          this.render();
        },
      );
      this.host.addEventListener("dblclick", () => this.resetView(), options);
      window.addEventListener("resize", this.resize, options);
      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.hidden) {
            this.save();
            cancelAnimationFrame(this.frame);
            this.frame = 0;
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
            this.refreshRunoff();
        },
        options,
      );
      window.addEventListener("blur", () => this.save("blur"), options);
      window.addEventListener("pagehide", () => this.save(), options);
      this.ready = true;
      this.frame = requestAnimationFrame(this.animate);
    } catch (error) {
      this.release();
      this.renderer.forceContextLoss();
      throw error;
    }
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
  /** Compiles the programs the first frames use without blocking the page, on drivers with
   * parallel compilation. Three keys a program on its render target (offscreen targets skip tone
   * mapping) and on whether shadows are on, which `render` turns off at altitude, so each scene is
   * compiled into the target it draws into, the inlet with shadows both off and on. The wait
   * polls here rather than in `compileAsync`, whose timer outlives a lost context and the
   * renderer disposed with it. */
  private async compilePrograms() {
    const { renderer } = this;
    type Program = { isReady(): boolean };
    const programs = new Set<Program>();
    const compile = async (scene: T.Scene, camera: T.Camera) => {
      for (const material of renderer.compile(scene, camera)) {
        const { currentProgram } = renderer.properties.get(material) as {
          currentProgram: Program;
        };
        programs.add(currentProgram);
      }
      await this.yieldUnlessStopped();
    };
    renderer.setRenderTarget(this.opaqueTarget);
    for (const shadows of [false, true]) {
      renderer.shadowMap.enabled = shadows;
      await compile(this.scene, this.camera);
    }
    renderer.setRenderTarget(this.cloudTarget);
    this.camera.layers.set(1);
    await compile(this.cloudScene, this.camera);
    this.camera.layers.set(0);
    const { program } = this.world.liveWater;
    renderer.setRenderTarget(program.target);
    await compile(program.scene, program.camera);
    renderer.setRenderTarget(null);
    await compile(this.screenScene, this.screenCamera);
    // A lost context calls every program ready before it announces itself, so wait for the event,
    // which ends startup here instead of after the flight is shown.
    const gl = renderer.getContext();
    do {
      await this.yieldUnlessStopped(10);
      for (const program of programs)
        if (program.isReady()) programs.delete(program);
    } while (programs.size || gl.isContextLost());
  }
  selectAircraft(id: AircraftId) {
    if (id === this.aircraftId) return;
    this.stopRelease();
    this.vapor?.clear();
    const next = this.hangar.get(id) ?? createAircraft(id);
    this.hangar.set(id, next);
    next.root.position.copy(this.aircraft.root.position);
    next.root.quaternion.copy(this.aircraft.root.quaternion);
    this.scene.remove(this.aircraft.root);
    next.root.add(this.landingLight);
    this.scene.add(next.root);
    this.aircraft = next;
    this.aircraftId = id;
    this.configureAircraft();
    this.updateAircraft(0);
    this.updateCamera(0, true);
    this.render();
  }
  private configureAircraft() {
    this.flight.aircraftId = this.aircraftId;
    this.flowerView = 0;
    this.lastPetals = -Infinity;
    if (!this.flight.jet) return;
    this.vapor ??= new WingVapor(this.scene);
    this.flowers ??= new FlowerRelease(
      this.scene,
      (x, z) => {
        const run = this.rainRun;
        if (!run.active || run.complete) return;
        run.deposit(x, z, DROPS_PER_SECOND / FLOWERS_PER_SECOND);
        if (run.complete) this.flowers!.bloomGrove(run.grove);
      },
      this.world.surfaceHeight,
      this.world.water.position.y,
    );
  }
  private updateAircraft(dt: number) {
    this.aircraft.update(dt, {
      bank: this.presentation.bank,
      pitch: this.presentation.pitch,
      steer: this.flight.controls.roll,
      stickPitch: this.flight.controls.pitch,
      speed: this.flight.airspeed,
      loadFactor: this.flight.loadFactor,
      throttle: this.flight.power,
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
    this.opaqueTarget.setSize(size.x, size.y);
    this.lightning.target.setSize(size.x, size.y);
    this.world.resizeReflection(size.x, size.y);
    this.refreshReflection = true;
    const scale = this.low || this.quality === "low" ? 0.5 : 0.6;
    this.cloudTarget.setSize(
      Math.ceil(size.x * scale),
      Math.ceil(size.y * scale),
    );
    this.screenMaterial.uniforms.uCloudSize.value.set(
      this.cloudTarget.width,
      this.cloudTarget.height,
    );
    if (this.paused && this.ready) {
      if (sizeChanged) {
        this.viewMix = Number(this.map);
        this.updateCamera(0, true);
      }
      this.render();
    }
  };
  get flyby() {
    return this.framing.passing;
  }
  get canFlyby() {
    return (
      !this.flight.assisted &&
      !this.map &&
      !this.rainRun.active &&
      !this.arrival &&
      !this.flight.onWater &&
      !this.manualApproach
    );
  }
  toggleFlyby() {
    if (!this.canFlyby || this.paused) return;
    if (this.flyby) this.framing.stopPass();
    else {
      this.look.clear();
      this.framing.beginPass(
        this.presentation.position,
        this.flight.velocity,
        this.elapsed,
        this.presentation.bank,
      );
    }
    this.updateCamera(0, true);
  }
  get lookingAround() {
    return this.look.turned;
  }
  resetView() {
    const passing = this.flyby;
    this.framing.stopPass();
    this.look.reset();
    if (passing && !this.paused) this.updateCamera(0, true);
    if (this.paused) {
      this.updateCamera(0, true);
      this.render();
    }
  }
  practiceLanding(id: PlaceId) {
    const p = places[id];
    this.endLeg();
    this.manualApproach = id;
    this.flight.enterManualApproach(p.berth, p.x);
    this.input.roll = this.input.pitch = this.input.throttle = 0;
    this.cutTo(p);
  }
  /** The pilot is on the water under their own control. A guided arrival is afloat without being landed. */
  get landed() {
    return this.flight.onWater && !this.arrival;
  }
  nearestLandingPlace(): PlaceId | undefined {
    if (!this.landed) return;
    let nearest: PlaceId | undefined,
      distance = 450;
    for (const [id, p] of Object.entries(places)) {
      const d = Math.hypot(
        p.berth.x - this.flight.position.x,
        p.berth.z - this.flight.position.z,
      );
      if (d < distance) {
        distance = d;
        nearest = id as PlaceId;
      }
    }
    return nearest;
  }
  setMap(value: boolean) {
    this.map = value;
    this.route.visible = value;
    this.marker.visible = value;
    if (this.paused) {
      this.viewMix = value ? 1 : 0;
      this.updateCamera(1, true);
      this.render();
    }
  }
  setPaused(value: boolean) {
    this.paused = value;
    this.last = 0;
    // Redraw the frame that stays on screen, so a bow caught mid-fade settles in full.
    if (value && this.ready && !this.lifetime.signal.aborted) this.render();
  }
  setPilot(value: boolean) {
    this.flight.assisted = !value;
    if (!value) {
      this.rainRun.stop();
      this.manualApproach = undefined;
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
    if (this.storage.save(this.watershed, reason)) this.refreshRunoff();
  }
  private refreshRunoff() {
    if (!this.ready) return;
    this.runoff.update(this.watershed);
    if (this.paused) this.render();
  }
  clear() {
    this.stopRelease();
    this.water.clear();
    this.lastPetals = -Infinity;
    this.flowerView = 0;
    this.watershed.clear();
    this.flowers?.clear();
    this.storage.save(this.watershed, "reset");
    this.refreshRunoff();
  }
  /** Calls the storm in, or sends one away early. Returns whether one is on its way. */
  toggleStorm() {
    if (this.storm.active) this.storm.dismiss();
    else {
      this.strikes = 0;
      this.storm.call();
    }
    return this.storm.active;
  }
  private stepStorm(dt: number) {
    if (this.storm.step(dt)) this.discharge();
    this.lightning.step(dt);
    this.flight.storm = this.storm.wind;
  }
  private discharge() {
    // Strikes fall ahead of the camera, where the pilot can see them. In landscape most fall on the
    // right, clear of the introduction.
    const { camera } = this;
    const ahead = camera.getWorldDirection(new T.Vector3());
    const half = Math.atan(
      Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * camera.aspect,
    );
    const crawler = this.strikes++ % 3 === 2;
    const origin = new T.Vector3();
    for (let attempt = 0; attempt < 8; attempt++) {
      const across =
        camera.aspect > 1.2
          ? -0.3 + 1.05 * this.stormRandom()
          : 1.3 * (this.stormRandom() - 0.5);
      const bearing = Math.atan2(ahead.x, -ahead.z) + across * half;
      const range = (crawler ? 2600 : 1500) + this.stormRandom() * 1900;
      origin.set(
        camera.position.x + Math.sin(bearing) * range,
        DECK_BASE + (crawler ? -210 : 60),
        camera.position.z - Math.cos(bearing) * range,
      );
      if (this.inSight(origin.x, crawler ? origin.y : 350, origin.z)) break;
    }
    this.lightning.brightness = matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0.2
      : 1;
    this.lightning.strike(origin, crawler, (strike) => this.thunder(strike));
  }
  /** Whether no mountain stands between the camera and a point. */
  private inSight(x: number, y: number, z: number) {
    const from = this.camera.position;
    for (let i = 1; i < 32; i++) {
      const t = i / 32;
      const ground = terrainHeight(
        from.x + (x - from.x) * t,
        from.z + (z - from.z) * t,
      );
      if (ground > from.y + (y - from.y) * t) return false;
    }
    return true;
  }
  private thunder({ light, ground }: Strike) {
    const offset = light.clone().sub(this.camera.position);
    const right = new T.Vector3().setFromMatrixColumn(
      this.camera.matrixWorld,
      0,
    );
    const distance = offset.length();
    this.onThunder?.(distance, offset.dot(right) / distance, ground ? 1 : 0.55);
  }
  /** Everything that touches the inlet pushes on the same water. */
  private pressWater() {
    const { flight } = this;
    const water = this.world.liveWater;
    const { x, y, z } = flight.position;
    const cos = Math.cos(flight.heading),
      sin = Math.sin(flight.heading);
    const press = (
      right: number,
      ahead: number,
      radius: number,
      push: number,
      foam: number,
    ) =>
      water.press(
        x + cos * right + sin * ahead,
        z + sin * right - cos * ahead,
        radius,
        push,
        foam,
      );
    if (flight.onWater) {
      const { speed } = flight;
      const landing =
        flight.waterTime < 0.1 ? 12 + 9 * flight.touchdownSink : 0;
      if (speed > 0.5 || landing)
        for (const side of [-4.3, 4.3]) {
          const plough = Math.min(1, (speed / 9) ** 2);
          const push = -plough * 24 - landing;
          press(side, 4, 2.2, push, plough * 0.7 + landing * 0.05);
          press(side, -5, 1.9, plough * 14, plough * 2.6);
        }
    } else {
      const height = y - FLOAT_HEIGHT;
      if (height < 42 && terrainHeight(x, z) < 0) {
        // The downwash that holds the aircraft up reaches the water when it flies low.
        const wash = Math.exp(-height / 12);
        for (const side of [-7, 7])
          press(side, -4, 4.2, -17 * wash, 1.1 * wash * wash);
      }
    }
    // Its splash only shows inside the square of live water, which reaches 275 m from the aircraft.
    const whale = this.whale.root.position;
    if (Math.hypot(whale.x - x, whale.z - z) < 320)
      this.whale.press(this.elapsed, water);
    water.tick();
  }
  private step(dt: number) {
    this.elapsed += dt;
    this.stepStorm(dt);
    this.rainRun.update(
      this.flight,
      this.flight.jet ? predictFlowerImpact : undefined,
    );
    if (this.arrival) this.arrival.step(dt, this.flight);
    else if (this.flight.step(dt, this.input) === "boundary-reset") {
      this.endLeg();
      this.cutTo();
    }
    if (!this.flight.onWater && !this.flight.onApproach)
      this.manualApproach = undefined;
    this.surfaceSpray.update(dt, this.flight, this.flight.onWater);
    this.pressWater();
    if (this.flight.onWater) {
      this.stopRelease();
      this.rainRun.stop();
    }
    this.releasing =
      !this.arrival && !this.flight.onWater && this.releaseRequested;
    if (this.releasing) {
      if (this.flight.jet) {
        this.flowers!.emit(dt, this.flight);
      } else this.water.emit(dt, this.flight);
    }
    this.water.update(dt, this.flight.wind);
    if (this.flight.jet && this.flowers?.falling)
      this.lastPetals = this.elapsed;
    this.flowers?.update(dt, this.flight.wind, Number(this.night));
    this.hydroClock += dt;
    if (this.hydroClock >= 0.2) {
      const groundDelta = this.hydroClock * (this.growing ? 12 : 1);
      if (this.storm.rain > 0.05)
        this.watershed.rain(this.storm.rain * groundDelta * 0.12);
      for (let t = 0; t < groundDelta; t += 0.2)
        this.watershed.step(Math.min(0.2, groundDelta - t));
      this.groundTime += groundDelta;
      this.runoff.update(this.watershed);
      this.hydroClock = 0;
    }
    this.routeClock += dt;
    if (this.routeClock > 0.8) {
      this.routeClock = 0;
      if (this.routeCount >= 6000) {
        this.routePoints.copyWithin(0, 3);
        this.routeCount = 5999;
      }
      const i = this.routeCount++ * 3;
      this.routePoints[i] = this.flight.position.x;
      this.routePoints[i + 1] = Math.max(
        terrainHeight(this.flight.position.x, this.flight.position.z) + 8,
        8,
      );
      this.routePoints[i + 2] = this.flight.position.z;
      this.route.geometry.getAttribute("position").needsUpdate = true;
      this.route.geometry.setDrawRange(0, this.routeCount);
    }
    this.saveClock += dt;
    if (this.saveClock > 12) {
      this.save();
      this.saveClock = 0;
    }
  }
  startRainRun(index = 0, fresh = false) {
    this.endLeg();
    this.rainRun.start(this.flight, index, fresh);
    this.water.clear();
    this.cutTo(this.rainRun.grove);
  }
  rainGuide() {
    const g = this.rainRun.grove;
    return {
      aim: this.project(this.rainRun.impact),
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
  /** A guided arrival, a pilot's approach to a berth, and a rain run exclude one another. */
  private endLeg() {
    this.rainRun.stop();
    this.arrival = undefined;
    this.manualApproach = undefined;
  }
  /** Shows a new leg from its first frame. The camera, map, and trail restart so nothing is drawn between the old place and the new one. */
  private cutTo(focus?: { x: number; z: number }) {
    this.paused = false;
    this.stopRelease();
    this.vapor?.clear();
    this.flowers?.clearFalling();
    this.surfaceSpray.clear();
    this.world.liveWater.clear();
    this.lastPetals = -Infinity;
    this.flowerView = 0;
    this.world.focus(focus?.x, focus?.z);
    this.flowers?.refreshGround();
    this.setMap(false);
    this.viewMix = 0;
    this.routeCount = 0;
    this.route.geometry.setDrawRange(0, 0);
    this.look.clear();
    this.framing.stopPass();
    this.resetPresentation();
    this.updateCamera(1, true);
  }
  private resetPresentation() {
    this.accumulator = 0;
    this.presentation.reset(this.flight);
    this.aircraft.root.position.copy(this.presentation.position);
    this.aircraft.root.quaternion.copy(this.presentation.quaternion);
    this.updateAircraft(0);
  }
  private updateCamera(dt: number, instant = false) {
    if (instant) this.refreshReflection = true;
    const p = this.presentation.position;
    const { look } = this;
    look.update(dt, this.paused, instant);
    this.surfaceMix +=
      (Number(this.flight.onWater) - this.surfaceMix) *
      (instant ? 1 : 1 - Math.exp(-dt * 0.85));
    const passing = this.flyby;
    if (passing && (look.dragging || !this.canFlyby)) this.framing.stopPass();
    const following =
      this.flight.assisted ||
      this.flight.onApproach ||
      this.rainRun.active ||
      this.map ||
      this.lookingAround ||
      this.flight.onWater
        ? 0
        : 1 - this.flowerView;
    this.framing.lens(
      this.host.clientWidth,
      dt,
      this.flight.airspeed,
      this.presentation.bank,
      following,
      instant,
    );
    if (passing) {
      if (this.framing.pass(p, this.elapsed, this.host.clientHeight)) return;
      instant = true;
      this.refreshReflection = true;
      this.framing.lens(
        this.host.clientWidth,
        0,
        this.flight.airspeed,
        this.presentation.bank,
        following,
        true,
      );
    }
    if (this.arrival) {
      this.framing.arrival(p, {
        arrival: this.arrival,
        landmark: this.landmarks.roots[this.arrival.place].position,
        width: this.host.clientWidth,
        height: this.host.clientHeight,
        orbit: look.yaw,
        tilt: look.tilt,
        ease: instant ? 1 : 1 - Math.exp(-dt * 0.8),
      });
      return;
    }
    this.viewMix += (Number(this.map) - this.viewMix) * Math.min(1, dt * 1.8);
    const tracking =
      this.elapsed - this.lastPetals < 1.45 &&
      !this.flight.onWater &&
      (!this.rainRun.active || this.rainRun.complete);
    this.flowerView = T.MathUtils.damp(
      this.flowerView,
      Number(tracking),
      tracking ? 2.3 : 1.6,
      dt,
    );
    if (this.flowerView < 0.001) this.flowerView = 0;
    const { velocity } = this.flight;
    const bearing = this.flight.onApproach
      ? Math.atan2(velocity.x, -velocity.z)
      : this.presentation.heading;
    this.framing.follow(p, {
      heading: bearing + look.yaw,
      assisted: this.flight.assisted,
      inletTime: this.flight.inletTime,
      tilt: look.tilt,
      surfaceMix: this.surfaceMix,
      mapMix: this.viewMix,
      rainRunActive: this.rainRun.active,
      jet: this.flight.jet,
      climb: this.flight.velocity.y * following,
      flowerView: this.flowerView,
      width: this.host.clientWidth,
      height: this.host.clientHeight,
      ease: instant ? 1 : 1 - Math.exp(-dt * (look.dragging ? 14 : 5)),
    });
    (this.scene.fog as T.FogExp2).density = 0.000024 - this.viewMix * 0.00001;
  }
  private showWeather(time: number) {
    const { storm, weatherUniforms: u } = this;
    // The survey map reads the ground, so the weather clears out of its way.
    const seen = 1 - this.viewMix;
    u.uStorm.value = storm.cover < 0.003 ? 0 : storm.cover * seen;
    u.uRain.value = storm.rain < 0.003 ? 0 : storm.rain * seen;
    u.uWet.value = storm.wet;
    u.uAfterglow.value = storm.afterglow * seen;
    u.uFlash.value = this.lightning.flash * seen;
    u.uFlashAt.value.copy(this.lightning.light);
    this.scene.environmentIntensity = 0.8 * (1 - 0.45 * storm.cover);
    this.world.setStorm(u.uStorm.value * u.uBelow.value);
    const { x: width, y: height } = this.renderer.getDrawingBufferSize(
      this.viewport,
    );
    // From above the deck, or over the map, only the glow inside the cloud shows.
    if (u.uBelow.value < 0.5) this.lightning.mesh.visible = false;
    this.stormSky.update(time, this.camera.position, this.viewMix);
    this.cascades.update(time, storm.discharge, this.viewMix);
    this.rain.update(
      time,
      this.camera,
      this.flight.wind,
      width,
      height,
      this.night,
    );
  }
  private render(prepareLanding = false) {
    this.renderMetrics.begin();
    if (this.marker.visible) {
      const { x, z } = this.presentation.position;
      this.marker.position.set(x, Math.max(0, terrainHeight(x, z)) + 15, z);
    }
    const shadowStrength =
      prepareLanding || this.arrival || this.flight.onWater
        ? 1
        : 1 - T.MathUtils.smoothstep(this.presentation.position.y, 25, 45);
    this.world.sunlight.shadow.intensity = 0.68 * shadowStrength;
    this.renderer.shadowMap.enabled = shadowStrength > 0;
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled;
    const visualTime = Math.max(0, this.elapsed - 1 / 60 + this.accumulator);
    if (this.flight.jet && this.vapor) {
      if (this.flight.onWater || this.arrival) this.vapor.clear();
      else
        this.vapor.update(
          this.aircraft.root,
          visualTime,
          this.presentation.bank,
          this.night,
          this.flowerView,
          this.flight.wind,
        );
    }
    this.groves.update(this.elapsed, this.flight.jet);
    this.screenMaterial.uniforms.uTime.value = visualTime;
    if (!this.night)
      this.screenMaterial.uniforms.uSunVisibility.value =
        this.world.sunVisibility(this.camera.position) *
        (1 -
          T.MathUtils.smoothstep(this.storm.cover, 0.35, 0.95) *
            this.weatherUniforms.uBelow.value);
    this.showWeather(visualTime);
    this.migration.update(visualTime);
    this.whale.update(visualTime, this.presentation.position);
    this.world.updateSun(this.presentation.position);
    this.world.moveWater(
      this.renderer,
      this.presentation.position,
      this.presentation.heading,
    );
    this.world.update(visualTime, this.viewMix);
    this.runoff.animate(visualTime, this.viewMix);
    this.rivers.update(visualTime, this.watershed.delivered);
    this.landmarks.update(visualTime, this.presentation.position);
    this.weather.update(visualTime);
    this.shower.update(
      visualTime,
      this.camera.position,
      this.viewMix,
      this.paused,
      this.night,
      (1 - this.storm.cover) * (1 + 0.4 * this.storm.afterglow),
    );
    if (
      this.frames % (this.low || this.quality === "low" ? 3 : 2) === 0 ||
      this.paused ||
      this.refreshReflection
    ) {
      // Rain is drawn around the camera, not around its reflection.
      const raining = this.rain.mesh.visible;
      this.rain.mesh.visible = false;
      this.lightning.reflected.visible = this.lightning.mesh.visible;
      this.world.reflect(this.renderer, this.camera);
      this.lightning.reflected.visible = false;
      this.rain.mesh.visible = raining;
      this.refreshReflection = false;
    }
    this.renderer.setRenderTarget(this.opaqueTarget);
    this.renderer.render(this.scene, this.camera);
    this.weather.prepare(
      this.opaqueTarget.depthTexture!,
      this.camera,
      this.cloudTarget.width,
      this.cloudTarget.height,
    );
    // Transparent cloud and shower radiance is accumulated at its own resolution, then
    // reconstructed against the full-resolution scene depth in the composite.
    const alpha = this.renderer.getClearAlpha();
    this.renderer.getClearColor(this.clearColor);
    this.renderer.setClearColor(0x000000, 0);
    this.lightning.draw(this.renderer, this.camera);
    (this.screenMaterial.uniforms.uBoltSize.value as T.Vector2).set(
      this.lightning.mesh.visible ? this.lightning.target.width : 0,
      this.lightning.target.height,
    );
    this.renderer.setRenderTarget(this.cloudTarget);
    this.camera.layers.set(1);
    this.renderer.render(this.cloudScene, this.camera);
    this.camera.layers.set(0);
    this.renderer.setClearColor(this.clearColor, alpha);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.screenScene, this.screenCamera);
    this.renderMetrics.end();
  }
  private animate = (now: number) => {
    if (this.lifetime.signal.aborted) return;
    this.frame = requestAnimationFrame(this.animate);
    if (document.hidden) return;
    const rawDelta = this.last ? (now - this.last) / 1000 : 1 / 60,
      delta = Math.min(rawDelta, 0.1);
    this.last = now;
    if (!this.paused) {
      this.accumulator += delta;
      let steps = 0;
      while (this.accumulator >= 1 / 60 && steps < 6) {
        this.presentation.beforeStep(this.flight);
        this.accumulator -= 1 / 60;
        this.step(1 / 60);
        steps++;
      }
      this.presentation.sample(this.flight, this.accumulator * 60);
      this.aircraft.root.position.copy(this.presentation.position);
      this.aircraft.root.quaternion.copy(this.presentation.quaternion);
      this.updateAircraft(delta);
      this.updateCamera(delta);
      this.adaptiveQuality.record(rawDelta);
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
      this.render();
      const tick = Math.floor(Math.round(this.elapsed * 60) / 2);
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
  private aircraftBounds() {
    const points = [];
    for (const x of [-23, 23])
      for (const y of [-8, 8])
        for (const z of this.flight.jet ? [-20, 16] : [-13, 13])
          points.push(
            new T.Vector3(x, y, z)
              .applyQuaternion(this.aircraft.root.quaternion)
              .add(this.aircraft.root.position)
              .project(this.camera),
          );
    return {
      left: Math.min(...points.map((p) => p.x)),
      right: Math.max(...points.map((p) => p.x)),
      top: Math.max(...points.map((p) => p.y)),
      bottom: Math.min(...points.map((p) => p.y)),
    };
  }
  soundPosition() {
    const right = this.listenerRight.setFromMatrixColumn(
      this.camera.matrixWorld,
      0,
    );
    const delta = this.soundOffset.subVectors(
      this.migration.caller,
      this.presentation.position,
    );
    const distance = delta.length();
    const pan = delta.dot(right) / Math.max(1, distance);
    const towardEngine = this.soundOffset.subVectors(
      this.presentation.position,
      this.camera.position,
    );
    const engineDistance = towardEngine.length();
    towardEngine.normalize();
    return {
      aircraftId: this.aircraftId,
      bank: this.flight.bank,
      sink: this.flight.touchdownSink,
      loadFactor: this.flight.loadFactor,
      stall: this.flight.stall,
      releasing: this.releasing,
      engineDistance,
      enginePan: towardEngine.dot(right),
      closingSpeed: this.flyby ? -this.flight.velocity.dot(towardEngine) : 0,
      distance,
      pan,
      time: this.elapsed,
      jet: this.flight.jet,
      flowers: this.bloomCount,
      challenge: this.rainRun.active,
      rain: this.storm.rain,
      exposure: this.flight.exposure,
      water: this.flight.onWater,
      throttle: this.flight.power,
    };
  }
  private loadPanorama() {
    new T.TextureLoader().load(
      new URL("./storm-sky.webp", import.meta.url).href,
      (panorama) => {
        if (this.lifetime.signal.aborted) {
          panorama.dispose();
          return;
        }
        this.panorama = panorama;
        if (!this.scene.environment) return;
        setInletSkyPanorama(this.world.sky, panorama);
        this.releaseEnvironments();
        this.useEnvironment();
        this.refreshReflection = true;
        if (this.paused && this.ready) this.render();
      },
    );
  }
  private releaseEnvironments() {
    for (const target of this.environments.values()) target.dispose();
    this.environments.clear();
  }
  private useEnvironment() {
    let target = this.environments.get(this.night);
    if (!target) {
      target = bakeInletEnvironment(this.renderer, this.panorama, this.night);
      this.environments.set(this.night, target);
    }
    this.scene.environment = target.texture;
  }
  setNight(value: boolean) {
    if (value === this.night) return;
    this.night = value;
    this.refreshReflection = true;
    this.updateAircraft(0);
    this.screenMaterial.uniforms.uNight.value = Number(value);
    this.world.setNight(value);
    this.flowers?.update(0, this.flight.wind, Number(value));
    this.landmarks.setNight(value);
    this.landingLight.intensity = value ? 56000 : 0;
    this.useEnvironment();
    if (this.paused) this.render();
  }
  /** The state the browser tests in e2e/ read. */
  stats() {
    return {
      ready: this.ready,
      skyReady: Boolean(this.panorama),
      night: this.night,
      storm: {
        phase: this.storm.phase,
        cover: this.storm.cover,
        rain: this.storm.rain,
        discharge: this.storm.discharge,
        strikes: this.strikes,
        streams: this.cascades.streams,
      },
      paused: this.paused,
      aircraftId: this.aircraftId,
      seed: this.seed,
      pixelRatio: this.renderer.getPixelRatio(),
      rainbow: this.shower.stats((p) => this.project(p), this.camera.position),
      rainRun: this.rainRun.stats(),
      arrival: this.arrival
        ? { place: this.arrival.place, stage: this.arrival.stage }
        : null,
      manualApproach: this.manualApproach ?? null,
      assisted: this.flight.assisted,
      onWater: this.flight.onWater,
      position: this.flight.position.toArray(),
      heading: this.flight.heading,
      flyby: this.flyby,
      bank: this.flight.bank,
      pitch: this.flight.pitch,
      airspeed: this.flight.airspeed,
      groundSpeed: this.flight.speed,
      power: this.flight.power,
      stall: this.flight.stall,
      loadFactor: this.flight.loadFactor,
      throttle: this.flight.throttle,
      look: { yaw: this.look.yaw, dragging: this.look.dragging },
      aircraftBounds: this.aircraftBounds(),
      camera: {
        view: this.camera.matrixWorldInverse.toArray(),
        projection: this.camera.projectionMatrix.toArray(),
      },
      route: {
        visible: this.route.visible,
        recent: Array.from(
          this.routePoints.subarray(
            Math.max(0, this.routeCount - 16) * 3,
            this.routeCount * 3,
          ),
        ),
      },
      delivered: this.watershed.delivered,
      bloomCount: this.bloomCount,
      storageAvailable: this.storageAvailable,
      elapsed: this.elapsed,
      groundTime: this.groundTime,
    };
  }
  stop() {
    if (this.lifetime.signal.aborted) return;
    this.release();
    this.save();
  }
  private release() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.releaseEnvironments();
    this.panorama?.dispose();
    cancelAnimationFrame(this.frame);
    this.ready = false;
    this.renderer.domElement.remove();
    this.renderer.dispose();
  }
}
