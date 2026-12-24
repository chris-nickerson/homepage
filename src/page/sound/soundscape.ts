import { isJet } from "../../fleet";
import { createAircraftAudio, type AircraftSound } from "./aircraft-audio";
import { createStormAudio, SPEED_OF_SOUND } from "./storm-audio";

/** What the flight sounds like from the camera. */
interface FlightSound extends AircraftSound {
  /** Metres from the aircraft to the calling swan. */
  swanDistance: number;
  swanPan: number;
  flowers: number;
  /** A rain or flower run, which sounds its own success. */
  challenge: boolean;
  rain: number;
}

function openOutput() {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  return {
    ctx,
    master,
    aircraft: createAircraftAudio(ctx, master),
    storm: createStormAudio(ctx, master),
  };
}

export class Soundscape {
  /** Opened by the first click on the sound button, and closed when the flight stops. */
  private output?: ReturnType<typeof openOutput>;
  private suspendTimer?: number;
  private lastBloom = -Infinity;
  /** The flowers planted by the last update. The first update after the sound comes on only counts them,
   * so that those planted in silence don't chime. */
  private flowers = Infinity;
  private nextCall = 3;
  enabled = false;
  async toggle() {
    const output = (this.output ??= openOutput());
    const { ctx } = output;
    clearTimeout(this.suspendTimer);
    try {
      await ctx.resume();
    } catch (error) {
      if (this.output === output) throw error;
      return false;
    }
    if (this.output !== output) return false;
    this.enabled = !this.enabled;
    this.flowers = Infinity;
    this.setPaused(false);
    if (!this.enabled) {
      this.suspendTimer = window.setTimeout(() => {
        if (this.output === output && !this.enabled) void ctx.suspend();
      }, 320);
    }
    return this.enabled;
  }
  stop() {
    this.enabled = false;
    clearTimeout(this.suspendTimer);
    void this.output?.ctx.close();
    this.output = undefined;
  }
  thunder(distance: number, pan: number, strength: number) {
    if (this.enabled) this.output?.storm.thunder(distance, pan, strength);
  }
  groveReached() {
    this.chime([523.25, 659.25, 783.99], 0.1);
  }
  private chime(notes: number[], volume: number) {
    if (!this.output || !this.enabled) return;
    const { ctx, master } = this.output;
    const now = ctx.currentTime;
    for (const [i, hz] of notes.entries()) {
      const note = ctx.createOscillator(),
        envelope = ctx.createGain();
      note.type = "sine";
      note.frequency.value = hz;
      const at = now + i * 0.13;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(volume, at + 0.035);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
      note.connect(envelope).connect(master);
      note.start(at);
      note.stop(at + 1.35);
      note.onended = () => {
        note.disconnect();
        envelope.disconnect();
      };
    }
  }
  private trumpet(
    { ctx, master }: ReturnType<typeof openOutput>,
    { swanDistance, swanPan, time }: FlightSound,
  ) {
    if (time < this.nextCall || swanDistance > 800) return;
    this.nextCall =
      (time > 65 ? 9 : 0) +
      time +
      3.3 +
      2.8 * (0.5 + 0.5 * Math.sin(time * 3.4));
    const voice = ctx.createOscillator(),
      filter = ctx.createBiquadFilter();
    const envelope = ctx.createGain(),
      stereo = ctx.createStereoPanner();
    const now = ctx.currentTime,
      delay = swanDistance / SPEED_OF_SOUND;
    const level = 0.21 / (1 + (swanDistance / 160) ** 1.7);
    const base = 326 + 44 * Math.sin(time * 1.07);
    voice.type = "sawtooth";
    filter.type = "lowpass";
    filter.frequency.value = 680 + 600 / (1 + swanDistance / 100);
    stereo.pan.value = swanPan * 0.85;
    const at = now + delay;
    envelope.gain.value = 0.0001;
    for (const [offset, length, strength, hz] of [
      [0, 0.15, 0.58, base],
      [0.19, 0.32, 1, base * 1.09],
    ]) {
      const t = at + offset;
      voice.frequency.setValueAtTime(hz * 0.83, t);
      voice.frequency.exponentialRampToValueAtTime(hz, t + 0.045);
      voice.frequency.exponentialRampToValueAtTime(hz * 0.86, t + length);
      envelope.gain.setValueAtTime(0.0001, t);
      envelope.gain.exponentialRampToValueAtTime(level * strength, t + 0.045);
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + length);
    }
    voice.connect(filter).connect(envelope).connect(stereo).connect(master);
    voice.start(at);
    voice.stop(at + 0.52);
    voice.onended = () => {
      voice.disconnect();
      filter.disconnect();
      envelope.disconnect();
      stereo.disconnect();
    };
  }
  update(flight: FlightSound, paused: boolean) {
    const { output } = this;
    const previousCount = this.flowers;
    this.flowers = flight.flowers;
    if (output && this.enabled && !paused) {
      const { flowers, time } = flight;
      output.aircraft.update(flight);
      output.storm.update(flight.rain);
      if (
        isJet(flight.aircraftId) &&
        !flight.challenge &&
        flowers > previousCount
      ) {
        if (time - this.lastBloom > 2)
          this.chime([784, 1174.66, 1318.51], 0.048);
        this.lastBloom = time;
      }
      this.trumpet(output, flight);
    }
    this.setPaused(paused);
  }
  /** Fades everything out while the flight waits, and back in when it carries on. */
  setPaused(paused: boolean) {
    if (!this.output) return;
    const { ctx, master, aircraft } = this.output;
    const active = this.enabled && !paused;
    if (!active) aircraft.pause();
    master.gain.setTargetAtTime(
      active ? 0.22 : 0,
      ctx.currentTime,
      active ? 0.28 : 0.04,
    );
  }
}
