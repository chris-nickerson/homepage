import * as T from "three";
import { inletSun } from "./atmosphere";
import {
  compositeFragment,
  screenVertex,
  type SceneUniforms,
} from "./composite";
import type { Lightning } from "./lightning";
import type { StormUniforms } from "./storm-sky";

type Pass = { scene: T.Scene; camera: T.Camera; target: T.WebGLRenderTarget };

/** Draws the inlet at full resolution, any lightning bolt into its own target, and the clouds and the
 * shower at a reduced resolution, then composites them by depth onto the canvas. */
export class RenderPipeline {
  /** What the cloud pass draws. The camera sees only layer 1 during that pass, so its meshes use it. */
  readonly clouds = new T.Scene();
  /** The camera and the inlet's depth, for shaders in the cloud pass. */
  readonly view: SceneUniforms;
  private readonly inletTarget = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  private readonly cloudTarget = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
  });
  private readonly screen = new T.Scene();
  private readonly screenCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly clearColor = new T.Color();
  private readonly uniforms = {
    uImage: { value: this.inletTarget.texture },
    uClouds: { value: this.cloudTarget.texture },
    uSun: { value: inletSun },
    uSunVisibility: { value: 1 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uBolt: { value: null as T.Texture | null },
    uBoltSize: { value: new T.Vector2() },
  };
  constructor(
    private readonly renderer: T.WebGLRenderer,
    private readonly camera: T.PerspectiveCamera,
    storm: StormUniforms,
    low: boolean,
  ) {
    // Half-float sample counts can differ from the default framebuffer's capabilities.
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const samples = Array.from(
      gl.getInternalformatParameter(
        gl.RENDERBUFFER,
        gl.RGBA16F,
        gl.SAMPLES,
      ) as Int32Array,
    )
      .filter((n) => n > 0 && n <= 4)
      .sort((a, b) => a - b);
    this.inletTarget.samples = (low ? samples[0] : samples.at(-1)) ?? 0;
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    this.view = {
      uDepth: { value: this.inletTarget.depthTexture! },
      uCloudSize: { value: new T.Vector2() },
      uNearFar: { value: new T.Vector2(camera.near, camera.far) },
      uProjectionInverse: { value: camera.projectionMatrixInverse },
      uCameraWorld: { value: camera.matrixWorld },
      uCamera: { value: camera.position },
    };
    this.screen.add(
      new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.ShaderMaterial({
          uniforms: { ...this.uniforms, ...this.view, ...storm },
          vertexShader: screenVertex,
          fragmentShader: compositeFragment,
          depthTest: false,
          depthWrite: false,
        }),
      ),
    );
  }
  resize(width: number, height: number, coarse: boolean) {
    const scale = coarse ? 0.5 : 0.6;
    this.inletTarget.setSize(width, height);
    this.cloudTarget.setSize(
      Math.ceil(width * scale),
      Math.ceil(height * scale),
    );
    this.view.uCloudSize.value.set(
      this.cloudTarget.width,
      this.cloudTarget.height,
    );
  }
  /** Compiles the programs the first frames use without blocking the page, on drivers with
   * parallel compilation. Three keys a program on its render target (offscreen targets skip tone
   * mapping) and on whether shadows are on, which the simulation turns off at altitude, so each scene
   * is compiled into the target it draws into, the inlet with shadows both off and on. The wait
   * polls here rather than in `compileAsync`, whose timer outlives a lost context and the
   * renderer disposed with it. `pause` rejects once startup has been stopped. */
  async compile(
    inlet: T.Scene,
    water: Pass,
    pause: (delay?: number) => Promise<void>,
  ) {
    const { renderer, camera } = this;
    type Program = { isReady(): boolean };
    const programs = new Set<Program>();
    const compile = async (scene: T.Scene, camera: T.Camera) => {
      for (const material of renderer.compile(scene, camera)) {
        const { currentProgram } = renderer.properties.get(material) as {
          currentProgram: Program;
        };
        programs.add(currentProgram);
      }
      await pause();
    };
    renderer.setRenderTarget(this.inletTarget);
    for (const shadows of [false, true]) {
      renderer.shadowMap.enabled = shadows;
      await compile(inlet, camera);
    }
    renderer.setRenderTarget(this.cloudTarget);
    camera.layers.set(1);
    await compile(this.clouds, camera);
    camera.layers.set(0);
    renderer.setRenderTarget(water.target);
    await compile(water.scene, water.camera);
    renderer.setRenderTarget(null);
    await compile(this.screen, this.screenCamera);
    // A lost context calls every program ready before it announces itself, so wait for the event,
    // which ends startup here instead of after the flight is shown.
    const gl = renderer.getContext();
    do {
      await pause(10);
      for (const program of programs)
        if (program.isReady()) programs.delete(program);
    } while (programs.size || gl.isContextLost());
  }
  /** `sunVisibility` is how much of the sun the lens sees, which the composite ignores at night. */
  draw(
    inlet: T.Scene,
    lightning: Lightning,
    light: { time: number; night: boolean; sunVisibility: number },
  ) {
    const { renderer, camera, uniforms } = this;
    uniforms.uTime.value = light.time;
    uniforms.uNight.value = Number(light.night);
    uniforms.uSunVisibility.value = light.sunVisibility;
    renderer.setRenderTarget(this.inletTarget);
    renderer.render(inlet, camera);
    // Transparent cloud and shower radiance is accumulated at its own resolution, then
    // reconstructed against the full-resolution scene depth in the composite.
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.setClearColor(0x000000, 0);
    lightning.draw(renderer, camera);
    uniforms.uBolt.value = lightning.target.texture;
    uniforms.uBoltSize.value.set(
      lightning.mesh.visible ? lightning.target.width : 0,
      lightning.target.height,
    );
    renderer.setRenderTarget(this.cloudTarget);
    camera.layers.set(1);
    renderer.render(this.clouds, camera);
    camera.layers.set(0);
    renderer.setClearColor(this.clearColor, alpha);
    renderer.setRenderTarget(null);
    renderer.render(this.screen, this.screenCamera);
  }
}
