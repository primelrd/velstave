// Example external plugin for Velstave (JavaScript plugin module format).
// The default export receives the AudioContext and returns audio nodes plus
// optional parameters; load it from "Load web plugin" in the Plugin Manager.
export default function create(ctx) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const amp = ctx.createGain();
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  lfo.frequency.value = 5;
  depth.gain.value = 0.25;
  amp.gain.value = 0.75;
  lfo.connect(depth).connect(amp.gain);
  input.connect(amp).connect(output);
  lfo.start();
  return {
    name: 'Tremolo',
    input,
    output,
    params: [
      { id: 'rate', name: 'Rate Hz', min: 0.5, max: 16, default: 5, step: 0.1 },
      { id: 'depth', name: 'Depth', min: 0, max: 1, default: 0.5, step: 0.01 },
      { id: 'shape', name: 'Sine/Square', min: 0, max: 1, default: 0, step: 1 },
    ],
    setParam(id, v) {
      if (id === 'rate') lfo.frequency.value = v;
      if (id === 'depth') {
        depth.gain.value = v / 2;
        amp.gain.value = 1 - v / 2;
      }
      if (id === 'shape') lfo.type = v >= 0.5 ? 'square' : 'sine';
    },
    dispose() {
      lfo.stop();
    },
  };
}
