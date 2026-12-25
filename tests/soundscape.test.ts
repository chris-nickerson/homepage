import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Soundscape } from "../src/page/sound/soundscape";

/** Counts the notes and buffers started on a stand-in for the browser's audio. */
function listen(t: TestContext) {
  const heard = { notes: 0, buffers: 0 };
  const param = () =>
    new Proxy({} as Record<string, unknown>, {
      get: () => () => {},
      set: () => true,
    });
  const node = (start = () => {}) => ({
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    playbackRate: param(),
    connect: (next: unknown) => next,
    start,
    stop() {},
  });
  class Context {
    sampleRate = 100;
    currentTime = 0;
    destination = {};
    resume = async () => {};
    suspend = async () => {};
    createGain = () => node();
    createBiquadFilter = () => node();
    createStereoPanner = () => node();
    createBufferSource = () => node(() => heard.buffers++);
    createOscillator = () => node(() => heard.notes++);
    createBuffer = (_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    });
  }
  Object.assign(globalThis, {
    AudioContext: Context,
    window: { setTimeout: () => 0 },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "AudioContext");
    Reflect.deleteProperty(globalThis, "window");
  });
  return heard;
}

const jet = {
  aircraftId: "kestrel" as const,
  speed: 60,
  bank: 0,
  sink: 0,
  loadFactor: 1,
  stall: 0,
  releasing: false,
  engineDistance: 20,
  enginePan: 0,
  closingSpeed: 0,
  onWater: false,
  power: 0.6,
  exposure: 0,
  time: 10,
  swanDistance: 5000,
  swanPan: 0,
  flowers: 0,
  challenge: false,
  rain: 0,
};

test("only flowers that bloom while the sound is on chime", async (t) => {
  const heard = listen(t);
  const sound = new Soundscape();
  await sound.toggle();
  sound.update({ ...jet, flowers: 40 }, false);
  assert.equal(heard.notes, 0);
  sound.update({ ...jet, flowers: 42 }, false);
  assert.equal(heard.notes, 3);
  await sound.toggle();
  await sound.toggle();
  sound.update({ ...jet, flowers: 60, time: 20 }, false);
  assert.equal(heard.notes, 3);
});

// The page tells the sound about the flight after every change, so sometimes twice in one frame.
test("hearing the same moment again makes no new sound", async (t) => {
  const heard = listen(t);
  const sound = new Soundscape();
  await sound.toggle();
  sound.update(jet, false);
  const before = { ...heard };
  const touchdown = { ...jet, flowers: 2, swanDistance: 100, onWater: true };
  sound.update(touchdown, false);
  const [chime, call, splash] = [3, 1, 1];
  const after = {
    notes: before.notes + chime + call,
    buffers: before.buffers + splash,
  };
  assert.deepEqual(heard, after);
  sound.update(touchdown, false);
  assert.deepEqual(heard, after);
});

test("a flower that blooms as a sheet opens chimes when it closes", async (t) => {
  const heard = listen(t);
  const sound = new Soundscape();
  await sound.toggle();
  sound.update({ ...jet, flowers: 40 }, false);
  sound.update({ ...jet, flowers: 42 }, true);
  assert.equal(heard.notes, 0);
  sound.update({ ...jet, flowers: 42 }, false);
  assert.equal(heard.notes, 3);
});
