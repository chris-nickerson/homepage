import {
  IDLE_RPM,
  isJet,
  propellerRpm,
  type AircraftId,
  type PropellerId,
} from "../../fleet";
import { SPEED_OF_SOUND } from "./storm-audio";

export interface AircraftSound {
  aircraftId: AircraftId;
  /** Through the air in flight, and over the water once down, in m/s. */
  speed: number;
  bank: number;
  sink: number;
  loadFactor: number;
  stall: number;
  releasing: boolean;
  engineDistance: number;
  enginePan: number;
  /** Radial speed toward the listener in m/s. The chase camera travels with the aircraft. */
  closingSpeed: number;
  onWater: boolean;
  /** What the engine gives, from 0 to 1, and not where the throttle is set. */
  power: number;
  exposure: number;
  time: number;
}

/** The propellers heard on each aircraft that has them. */
const propellers: Record<PropellerId, "wood" | "metal" | "twin metal"> = {
  survey: "wood",
  alder: "metal",
  marlin: "twin metal",
};

const sampleRate = 22050;
const revolutionsPerSecond = 34;
const tau = 2 * Math.PI;

function loopBuffer(
  ctx: BaseAudioContext,
  channels: number,
  sample: (t: number) => number,
) {
  const seconds = 4,
    seam = Math.floor(sampleRate * 0.05);
  const buffer = ctx.createBuffer(channels, sampleRate * seconds, sampleRate);
  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = -seam; i < data.length; i++) {
      const value = sample(i / sampleRate);
      if (i < 0) data[data.length + i] = value;
      else if (i < data.length - seam) data[i] = value;
      else data[i] += ((value - data[i]) * (data.length - i)) / seam;
    }
  }
  return buffer;
}

function radial(ctx: BaseAudioContext, blades: number) {
  const twoBlade = blades === 2;
  return loopBuffer(ctx, 1, (t) => {
    const revolution =
      t * revolutionsPerSecond +
      0.12 * Math.sin(t * 5.1) +
      0.016 * Math.sin(t * 20.5);
    const blade = tau * revolution * blades;
    const pressure = 0.78 + 0.22 * Math.sin(tau * revolution);
    const prop =
      Math.sin(blade) +
      0.37 * Math.sin(2 * blade + 0.4) +
      0.14 * Math.sin(3 * blade + 0.8);
    const firing = (9 * revolution) / 2;
    const age = firing - Math.floor(firing);
    const pulse = Math.exp(-4 * age) * Math.sin(tau * age * 1.32);
    const uneven = 0.84 + 0.16 * Math.sin((5 * tau * Math.floor(firing)) / 9);
    const air = Math.random() - 0.5;
    return (
      (twoBlade ? 0.21 : 0.17) * pressure * prop +
      (twoBlade ? 0.48 : 0.39) * uneven * (pulse - 0.103) +
      air * (0.18 + 0.08 * Math.cos(blade) + 0.18 * pulse)
    );
  });
}

export function createAircraftAudio(ctx: BaseAudioContext, out: AudioNode) {
  const mix = ctx.createBiquadFilter();
  mix.type = "highpass";
  mix.frequency.value = 34;
  mix.Q.value = 0;
  mix.connect(out);
  let brown = 0;
  const air = loopBuffer(ctx, 2, () => {
    brown = 0.973 * brown + (Math.random() - 0.5) * 0.12;
    return brown;
  });
  function layer(
    buffer: AudioBuffer,
    type: BiquadFilterType,
    resonance: number,
    offset = 0,
  ) {
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter();
    const volume = ctx.createGain(),
      stereo = ctx.createStereoPanner();
    source.loop = true;
    source.buffer = buffer;
    filter.type = type;
    filter.Q.value = resonance;
    volume.gain.value = 0;
    source.connect(filter).connect(volume).connect(stereo).connect(mix);
    source.start(0, offset);
    return (
      now: number,
      level: number,
      hz: number,
      rate: number,
      pan: number,
    ) => {
      volume.gain.setTargetAtTime(level, now, 0.14);
      source.playbackRate.setTargetAtTime(rate, now, 0.19);
      filter.frequency.setTargetAtTime(hz, now, 0.16);
      stereo.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.12);
    };
  }
  const metal = radial(ctx, 3);
  const wood = layer(radial(ctx, 2), "lowpass", 1);
  const port = layer(metal, "lowpass", 1);
  const starboard = layer(metal, "lowpass", 1, 1.46);
  const wind = layer(air, "lowpass", 0);
  const wash = layer(air, "bandpass", 0.65, 1.79);
  const buffet = layer(air, "bandpass", 1.4, 0.29);
  const thrust = layer(air, "lowpass", 1, 2.5);
  const compressor = layer(air, "bandpass", 43, 1.17);
  const exhaust = layer(air, "bandpass", 0.72, 0.7);

  function splash(now: number, sink: number, level: number) {
    const source = ctx.createBufferSource(),
      lowpass = ctx.createBiquadFilter(),
      envelope = ctx.createGain();
    source.buffer = air;
    lowpass.frequency.setValueAtTime(190, now);
    lowpass.frequency.exponentialRampToValueAtTime(3100, now + 0.14);
    lowpass.frequency.exponentialRampToValueAtTime(410, now + 1.25);
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(
      level * (0.83 + Math.min(sink * 0.17, 1.35)),
      now + 0.057,
    );
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
    source.connect(lowpass).connect(envelope).connect(mix);
    source.start(now, 0, 1.5);
    source.onended = () => {
      source.disconnect();
      lowpass.disconnect();
      envelope.disconnect();
    };
  }

  let wasOnWater: boolean | undefined;
  return {
    pause() {
      wasOnWater = undefined;
    },
    update(flight: AircraftSound) {
      const now = ctx.currentTime;
      const {
        aircraftId: id,
        speed,
        bank,
        sink,
        engineDistance,
        enginePan,
        closingSpeed,
        loadFactor,
        stall,
        onWater,
        exposure,
        time,
        power,
      } = flight;
      const jet = isJet(id);
      const doppler =
        SPEED_OF_SOUND / (SPEED_OF_SOUND - 62 * Math.tanh(closingSpeed / 62));
      const near = Math.min(1.12, 225 / (90 + engineDistance));
      const pan = enginePan * 0.76;
      const load = onWater ? 0 : Math.min(1, Math.abs(loadFactor - 1) / 3);
      const flow = Math.min(1.5, speed / 63);
      const gust =
        0.92 + 0.05 * Math.sin(time * 1.45) + 0.03 * Math.cos(time * 2.89);
      const revs = Math.sqrt(Math.max(0, power));
      const spinning = onWater ? Math.min(1, power * 9) : 1;
      const motor = near * spinning * (0.28 + 0.58 * revs + 0.08 * load);
      const rpm = jet ? 0 : propellerRpm(id, power, onWater);
      const rate =
        (doppler * Math.max(IDLE_RPM, rpm)) / (60 * revolutionsPerSecond);
      const cutoff = (360 + 1100 * power) * (0.42 + 0.58 * near);
      const propeller = jet ? undefined : propellers[id];
      const twin = propeller === "twin metal";
      wood(now, propeller === "wood" ? motor : 0, cutoff * 0.76, rate, pan);
      port(
        now,
        propeller === "metal" ? motor : twin ? motor * 0.64 : 0,
        cutoff,
        rate * (twin ? 0.998 : 1),
        pan - (twin ? 0.31 : 0),
      );
      starboard(now, twin ? motor * 0.64 : 0, cutoff, rate * 1.002, pan + 0.31);

      const spool = jet ? motor : 0;
      thrust(now, spool * gust, 255 + power * 615, 0.78 + 0.41 * revs, pan);
      compressor(now, spool * 5.5, (305 + 725 * revs) * doppler, 1, pan);
      exhaust(
        now,
        spool * (0.38 + power),
        680 + power * 1400,
        0.89 + 0.33 * revs,
        pan,
      );
      wind(
        now,
        (0.17 + (0.37 * flow + 0.18 * exposure + 0.11 * load) * near) * gust,
        310 + flow * 1150,
        1 + 0.11 * flow,
        bank * 0.18,
      );
      buffet(
        now,
        onWater ? 0 : (0.46 * load + 1.34 * stall) * near,
        70 + 40 * flow,
        0.92 + 0.25 * stall,
        bank * 0.29,
      );
      const wake = onWater ? (0.36 + exposure) * Math.min(1, speed / 18) : 0;
      const spray = flight.releasing && !jet ? 0.63 : 0;
      wash(
        now,
        (wake + spray) * near,
        spray ? 1450 : 840,
        1 + 0.16 * flow,
        pan,
      );
      if (wasOnWater === false && onWater) splash(now, sink, near);
      wasOnWater = onWater;
    },
  };
}
