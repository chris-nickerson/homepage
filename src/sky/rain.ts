import * as T from "three";
import { inletSun } from "../inlet/light";
import type { StormUniforms } from "./storm-sky";
import { seededRandom } from "../inlet/terrain";

const BOX = 84;
/** Large drops fall at about this speed; anything much bigger breaks up. */
const TERMINAL_VELOCITY = 9;
/** A streak is the distance a drop crosses while the shutter is open. */
const SHUTTER = 1 / 42;

/** Rain around the camera. The same few thousand drops wrap through a box that moves with the view, so
 * flying into the rain bends it toward you and makes it longer, as it does through a windscreen. */
export class Rain {
  readonly mesh: T.Mesh;
  private readonly uniforms;
  private readonly fallen = new T.Vector3();
  private readonly velocity = new T.Vector3();
  private readonly lastCamera = new T.Vector3(NaN);
  private readonly cameraVelocity = new T.Vector3();
  private readonly forward = new T.Vector3();
  private lastTime = 0;
  constructor(scene: T.Scene, low: boolean, storm: StormUniforms) {
    const count = low ? 4000 : 14000;
    const random = seededRandom(55);
    const drop = new Float32Array(count * 4);
    for (let i = 0; i < drop.length; i++) drop[i] = random();
    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute("drop", new T.InstancedBufferAttribute(drop, 4));
    geometry.instanceCount = count;
    this.uniforms = {
      ...storm,
      uFallen: { value: this.fallen },
      uStreak: { value: new T.Vector3() },
      uCenter: { value: new T.Vector3() },
      uViewport: { value: new T.Vector2(1, 1) },
      uNight: { value: 0 },
      uSun: { value: inletSun },
    };
    this.mesh = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexShader: `
attribute vec4 drop;
uniform vec3 uFallen,uStreak,uCenter;uniform vec2 uViewport;uniform float uRain;
varying float vAlpha,vAcross,vAlong,vWarm;
uniform vec3 uSun;
void main(){
  vec3 p=mod(drop.xyz*${BOX}.+uFallen-uCenter,${BOX}.)-${BOX / 2}.+uCenter;
  vec4 a=projectionMatrix*viewMatrix*vec4(p,1.);
  vec4 b=projectionMatrix*viewMatrix*vec4(p-uStreak*(.7+.6*drop.w),1.);
  vec2 along=(b.xy/b.w-a.xy/a.w)*uViewport;
  float pixels=length(along);along=pixels>1e-3?along/pixels:vec2(0.,1.);
  vec4 c=mix(a,b,position.y);
  float width=max(1.,uViewport.y*.012/a.w);
  c.xy+=vec2(-along.y,along.x)*position.x*width/uViewport*c.w;
  float range=length(p-cameraPosition);
  vAcross=position.x;vAlong=position.y;
  // Drops between the camera and the sun light up.
  vWarm=pow(max(0.,dot(normalize(p-cameraPosition),uSun)),7.);
  vAlpha=(1.-smoothstep(${(BOX * 0.3).toFixed(1)},${(BOX * 0.5).toFixed(1)},length(p-uCenter)))*smoothstep(8.,13.,range)
        *min(1.,26./max(range,1.))*step(drop.w*.999,uRain);
  gl_Position=vAlpha<=0.||min(a.w,b.w)<8.?vec4(2.,2.,2.,1.):c;
}`,
        fragmentShader: `
uniform float uFlash,uNight,uBelow;varying float vAlpha,vAcross,vAlong,vWarm;
void main(){
  float body=max(0.,1.-vAcross*vAcross)*smoothstep(0.,.18,vAlong)*(1.-smoothstep(.35,1.,vAlong)*.75);
  vec3 c=mix(mix(vec3(.30,.38,.47),vec3(1.05,.66,.36),vWarm),vec3(.24,.34,.52),uNight)+vec3(.7,.8,1.1)*uFlash;
  gl_FragColor=vec4(c,body*vAlpha*smoothstep(.80,.99,uBelow)*(.50+.3*uFlash));
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }
  update(
    time: number,
    camera: T.PerspectiveCamera,
    wind: T.Vector3,
    width: number,
    height: number,
    night: boolean,
  ) {
    const dt = time - this.lastTime;
    this.lastTime = time;
    // There is no rain above the clouds that make it.
    const visible =
      this.uniforms.uRain.value > 0.01 && this.uniforms.uBelow.value > 0.8;
    this.mesh.visible = visible;
    if (!visible) {
      this.lastCamera.set(NaN, NaN, NaN);
      return;
    }
    this.velocity.set(wind.x * 1.6, -TERMINAL_VELOCITY, wind.z * 1.6);
    if (dt > 0 && dt < 0.2) {
      this.cameraVelocity
        .subVectors(camera.position, this.lastCamera)
        .divideScalar(dt);
      // A cut is not motion.
      if (!(this.cameraVelocity.length() < 160))
        this.cameraVelocity.set(0, 0, 0);
      this.fallen.addScaledVector(this.velocity, dt);
      for (const axis of ["x", "y", "z"] as const)
        this.fallen[axis] = T.MathUtils.euclideanModulo(this.fallen[axis], BOX);
    }
    this.lastCamera.copy(camera.position);
    this.uniforms.uStreak.value
      .subVectors(this.velocity, this.cameraVelocity)
      .multiplyScalar(SHUTTER)
      .clampLength(0.15, 2.6);
    this.uniforms.uCenter.value
      .copy(camera.position)
      .addScaledVector(camera.getWorldDirection(this.forward), BOX * 0.42);
    this.uniforms.uViewport.value.set(width, height);
    this.uniforms.uNight.value = Number(night);
  }
}
