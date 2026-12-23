/** Metres sound travels in a second. Thunder and the swans are heard late by the real delay. */
export const SPEED_OF_SOUND = 343;

function noise(ctx: AudioContext, seconds: number) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function createStormAudio(ctx: AudioContext, output: AudioNode) {
  const buffer = noise(ctx, 4);
  const rain = ctx.createBufferSource();
  rain.buffer = buffer;
  rain.loop = true;
  const patter = ctx.createBiquadFilter(),
    hiss = ctx.createBiquadFilter(),
    level = ctx.createGain();
  patter.type = "highpass";
  patter.frequency.value = 900;
  hiss.type = "lowpass";
  hiss.frequency.value = 5200;
  level.gain.value = 0;
  rain.connect(patter).connect(hiss).connect(level).connect(output);
  rain.start();
  return {
    update(amount: number) {
      level.gain.setTargetAtTime(amount * 0.34, ctx.currentTime, 0.4);
    },
    /** The channel is kilometres long, so its sound arrives spread out: a crack from the near end
     * when it is close, then a roll that air has filtered to a rumble. */
    thunder(distance: number, pan: number, strength: number) {
      const at = ctx.currentTime + distance / SPEED_OF_SOUND;
      const near = 1 / (1 + (distance / 1500) ** 2);
      const seconds = 3.2 + Math.min(4, distance / 1100);
      const source = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        envelope = ctx.createGain(),
        stereo = ctx.createStereoPanner();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = 0.55;
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(130 + 2400 * near, at);
      filter.frequency.exponentialRampToValueAtTime(75, at + seconds * 0.7);
      stereo.pan.value = Math.max(-1, Math.min(1, pan)) * 0.7;
      const peak = strength * (0.8 + 2.4 * near);
      envelope.gain.setValueAtTime(0.0001, at);
      let t = at + 0.02 + 0.1 * (1 - near);
      envelope.gain.exponentialRampToValueAtTime(peak, t);
      for (let i = 0; i < 6; i++) {
        t += (seconds / 7) * (0.6 + Math.random() * 0.8);
        const fade = Math.exp(-(t - at) / (seconds * 0.4));
        envelope.gain.exponentialRampToValueAtTime(
          Math.max(0.001, peak * fade * (0.3 + Math.random() * 0.9)),
          t,
        );
      }
      const end = t + 1.4;
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);
      const nodes = [source, filter, envelope, stereo];
      source.connect(filter).connect(envelope).connect(stereo).connect(output);
      source.start(at, Math.random() * 3);
      source.stop(end);
      source.onended = () => nodes.forEach((node) => node.disconnect());
    },
  };
}
