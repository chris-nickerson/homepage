import { clamp } from "../math";

const FOLLOW_RATE = 14;
const FLING_DECAY = 10;
const limitTilt = (tilt: number) => clamp(tilt, -0.12, 0.65);

/** Dragging the scene orbits the chase camera around the aircraft and tilts it. Letting go
 * mid-swipe flings the orbit, which then coasts to a stop. */
export class LookAround {
  yaw = 0;
  tilt = 0;
  private yawTarget = 0;
  private tiltTarget = 0;
  private velocity = 0;
  /** How far a hand has moved a still view that has yet to follow it. */
  private hand?: { yaw: number; tilt: number };
  private pointer?: number;

  get dragging() {
    return this.pointer !== undefined;
  }

  /** Whether the view has been turned away from straight behind the aircraft. */
  get turned() {
    const yaw = Math.atan2(Math.sin(this.yawTarget), Math.cos(this.yawTarget));
    return Math.abs(yaw) > 0.08 || Math.abs(this.tiltTarget) > 0.025;
  }

  /** Follows drags on `host`. `onStill` runs after each move made while `still()`, so a paused frame can be redrawn. */
  listen(
    host: HTMLElement,
    signal: AbortSignal,
    still: () => boolean,
    onStill: () => void,
  ) {
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || this.dragging) return;
      this.pointer = e.pointerId;
      this.velocity = 0;
      host.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      let x = e.clientX,
        y = e.clientY,
        t = e.timeStamp;
      const move = (m: PointerEvent) => {
        if (m.pointerId !== this.pointer) return;
        const { yawTarget, tiltTarget } = this;
        // A drag across the full width turns the view about half a circle.
        this.drag(
          ((m.clientX - x) / Math.max(320, host.clientWidth)) * 3.2,
          ((m.clientY - y) / Math.max(400, host.clientHeight)) * 1.05,
          (m.timeStamp - t) / 1000,
        );
        x = m.clientX;
        y = m.clientY;
        t = m.timeStamp;
        if (still()) {
          this.hand = {
            yaw: this.yawTarget - yawTarget,
            tilt: this.tiltTarget - tiltTarget,
          };
          onStill();
        }
      };
      const up = (m: PointerEvent) => {
        if (m.pointerId !== this.pointer) return;
        // Only a pointer released while still moving flings the view.
        if (m.type !== "pointerup" || m.timeStamp - t > 90 || still())
          this.velocity = 0;
        this.pointer = undefined;
        host.removeEventListener("pointermove", move);
        host.removeEventListener("pointerup", up);
        host.removeEventListener("pointercancel", up);
        host.removeEventListener("lostpointercapture", up);
      };
      host.addEventListener("pointermove", move, { signal });
      host.addEventListener("pointerup", up, { signal });
      host.addEventListener("pointercancel", up, { signal });
      host.addEventListener("lostpointercapture", up, { signal });
    };
    host.addEventListener("pointerdown", down, { signal });
  }

  /** Turns the view by `yaw` and `tilt` radians over `seconds`, which sets the fling speed. */
  drag(yaw: number, tilt: number, seconds: number) {
    this.yawTarget += yaw;
    this.tiltTarget = limitTilt(this.tiltTarget + tilt);
    this.velocity = clamp(yaw / Math.max(0.001, seconds), -1.5, 1.5);
  }

  /** Turns a still view with the hand, and returns whether the hand had moved. */
  followHand() {
    const { hand } = this;
    if (!hand) return false;
    this.yaw += hand.yaw;
    this.tilt = limitTilt(this.tilt + hand.tilt);
    this.hand = undefined;
    return true;
  }

  /** Advances the fling and eases the view toward its target. `instant` jumps there. */
  update(dt: number, still: boolean, instant: boolean) {
    const ease = instant ? 1 : 1 - Math.exp(-dt * FOLLOW_RATE);
    this.yaw += (this.yawTarget - this.yaw) * ease;
    this.tilt += (this.tiltTarget - this.tilt) * ease;
    if (!this.dragging && !still && this.velocity) {
      const decay = Math.exp(-dt * FLING_DECAY);
      const coast = (this.velocity * (1 - decay)) / FLING_DECAY;
      this.yawTarget += coast;
      this.yaw += instant
        ? coast
        : (FOLLOW_RATE * coast - this.velocity * ease) /
          (FOLLOW_RATE - FLING_DECAY);
      this.velocity *= decay;
    }
  }

  /** Swings back behind the aircraft by the shorter way round. */
  reset() {
    this.yawTarget =
      this.yaw - Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.tiltTarget = 0;
    this.velocity = 0;
  }

  /** Forgets the view for a new leg; the next instant update faces forward. */
  clear() {
    this.yawTarget = this.tiltTarget = this.velocity = 0;
  }
}
