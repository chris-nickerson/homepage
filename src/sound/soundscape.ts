import { createAircraftAudio, type AircraftSound } from "./aircraft-audio";
import { createStormAudio } from "./storm-audio";

export class Soundscape {
  private ctx?: AudioContext;
  private master?: GainNode;
  private aircraft?: ReturnType<typeof createAircraftAudio>;
  private storm?: ReturnType<typeof createStormAudio>;
  private suspendTimer?: number;
  private lastBloom = -Infinity;
  private flowers = 0;
  private nextCall = 3;
  enabled = false;
  async toggle() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      const gain = (this.master = ctx.createGain());
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      this.aircraft = createAircraftAudio(ctx, gain);
      this.storm = createStormAudio(ctx, gain);
    }
    const ctx = this.ctx;
    clearTimeout(this.suspendTimer);
    try {
      await ctx.resume();
    } catch (error) {
      if (this.ctx === ctx) throw error;
      return false;
    }
    if (this.ctx !== ctx) return false;
    this.enabled = !this.enabled;
    this.master!.gain.setTargetAtTime(
      this.enabled ? 0.22 : 0,
      this.ctx.currentTime,
      this.enabled ? 0.28 : 0.04,
    );
    if (!this.enabled) {
      this.suspendTimer = window.setTimeout(() => {
        if (this.ctx === ctx && !this.enabled) void ctx.suspend();
      }, 320);
    }
    return this.enabled;
  }
  stop() {
    this.enabled = false;
    clearTimeout(this.suspendTimer);
    void this.ctx?.close();
    this.ctx = undefined;
    this.aircraft = undefined;
    this.storm = undefined;
    this.master = undefined;
  }
  thunder(distance: number, pan: number, strength: number) {
    if (this.enabled) this.storm?.thunder(distance, pan, strength);
  }
  groveReached() {
    this.chime([523.25, 659.25, 783.99], 0.1);
  }
  private chime(notes: number[], volume: number) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    for (const [i, hz] of notes.entries()) {
      const note = this.ctx.createOscillator(),
        envelope = this.ctx.createGain();
      note.type = "sine";
      note.frequency.value = hz;
      const at = now + i * 0.13;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(volume, at + 0.035);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
      note.connect(envelope).connect(this.master!);
      note.start(at);
      note.stop(at + 1.35);
      note.onended = () => {
        note.disconnect();
        envelope.disconnect();
      };
    }
  }
  private trumpet(distance: number, pan: number, time: number) {
    const ctx = this.ctx!;
    if (time < this.nextCall || distance > 800) return;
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
      delay = distance / 345;
    const level = 0.21 / (1 + (distance / 160) ** 1.7);
    const base = 326 + 44 * Math.sin(time * 1.07);
    voice.type = "sawtooth";
    filter.type = "lowpass";
    filter.frequency.value = 680 + 600 / (1 + distance / 100);
    stereo.pan.value = Math.max(-1, Math.min(1, pan)) * 0.85;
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
    voice
      .connect(filter)
      .connect(envelope)
      .connect(stereo)
      .connect(this.master!);
    voice.start(at);
    voice.stop(at + 0.52);
    voice.onended = () => {
      voice.disconnect();
      filter.disconnect();
      envelope.disconnect();
      stereo.disconnect();
    };
  }
  update(
    speed: number,
    paused: boolean,
    surface?: AircraftSound & {
      distance: number;
      pan: number;
      flowers: number;
      challenge: boolean;
      rain: number;
    },
  ) {
    const previousCount = this.flowers;
    if (surface) this.flowers = surface.flowers;
    if (!this.ctx) return;
    if (surface && this.enabled && !paused) {
      const { jet, flowers, time } = surface;
      this.aircraft!.update(speed, surface);
      this.storm!.update(surface.rain);
      if (jet && !surface.challenge && flowers > previousCount) {
        if (time - this.lastBloom > 2)
          this.chime([784, 1174.66, 1318.51], 0.048);
        this.lastBloom = time;
      }
      this.trumpet(surface.distance, surface.pan, surface.time);
    } else if (paused || !this.enabled) {
      this.aircraft!.pause();
    }
    const active = this.enabled && !paused;
    this.master!.gain.setTargetAtTime(
      active ? 0.22 : 0,
      this.ctx.currentTime,
      active ? 0.28 : 0.04,
    );
  }
}
