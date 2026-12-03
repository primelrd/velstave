// Velstave's own effects built from native Web Audio nodes (filters and
// compressors), so they cost little and sound the same live and in export.
// Each type has flat numeric params (saved with the project, automatable later)
// and a build(ctx) that returns { input, output, update(params), probes }.
// Original designs: general audio-engineering techniques, no third-party code.
import { PITCH_EFFECTS } from './pitchEffects.js';
import { DYNAMICS_EFFECTS } from './dynamicsEffects.js';
import { FX_EFFECTS } from './fxEffects.js';
import { PRO_EFFECTS } from './proEffects.js';
import { installFactoryPresets } from './factoryPresets.js';
import { dynamicsNode } from './dynamicsCore.js';

export { dynamicsNode, DYNAMICS_SOURCE } from './dynamicsCore.js';

export const EQ_BANDS = 6;
const BAND_TYPES = ['highpass', 'lowshelf', 'peaking', 'peaking', 'highshelf', 'lowpass'];
const BAND_DEFAULTS = [
  { freq: 30, gain: 0, q: 0.71, on: 0 },
  { freq: 120, gain: 0, q: 0.71, on: 1 },
  { freq: 400, gain: 0, q: 1, on: 1 },
  { freq: 2500, gain: 0, q: 1, on: 1 },
  { freq: 9000, gain: 0, q: 0.71, on: 1 },
  { freq: 18000, gain: 0, q: 0.71, on: 0 },
];

function eqParams() {
  const ps = [];
  BAND_DEFAULTS.forEach((b, i) => {
    ps.push({ id: `b${i}on`, name: `Band ${i + 1} on`, min: 0, max: 1, step: 1, default: b.on });
    ps.push({ id: `b${i}f`, name: `Band ${i + 1} frequency`, min: 20, max: 20000, step: 1, default: b.freq });
    ps.push({ id: `b${i}g`, name: `Band ${i + 1} gain`, min: -18, max: 18, step: 0.1, default: b.gain });
    ps.push({ id: `b${i}q`, name: `Band ${i + 1} Q`, min: 0.2, max: 12, step: 0.01, default: b.q });
  });
  ps.push({ id: 'output', name: 'Output', min: -18, max: 18, step: 0.1, default: 0 });
  return ps;
}

const BUTTERWORTH_DB = 20 * Math.log10(Math.SQRT1_2);
/** The value Web Audio wants for a filter's Q: dB for lowpass/highpass, plain Q otherwise. */
export const filterQ = (type, q) => (type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(Math.max(0.05, q)) : q);

const set = (ctx, param, v) => {
  if (ctx instanceof OfflineAudioContext) param.value = v;
  else param.setTargetAtTime(v, ctx.currentTime, 0.01);
};

/** The EQ's filters as plain settings, for the curve the UI draws. */
export function eqBandsOf(params) {
  return BAND_TYPES.map((type, i) => ({ type, on: (params[`b${i}on`] ?? BAND_DEFAULTS[i].on) > 0.5, freq: params[`b${i}f`] ?? BAND_DEFAULTS[i].freq, gain: params[`b${i}g`] ?? BAND_DEFAULTS[i].gain, q: params[`b${i}q`] ?? BAND_DEFAULTS[i].q }));
}

export const NATIVE_EFFECTS = {
  'spectrum-eq': {
    name: 'Spectrum EQ',
    category: 'EQ',
    description: 'Six-band parametric EQ with a low cut and high cut. Drag the points on the curve; the live spectrum shows what is coming out.',
    params: eqParams(),
    build(ctx) {
      const input = ctx.createGain();
      const filters = BAND_TYPES.map((type) => { const f = ctx.createBiquadFilter(); f.type = type; return f; });
      const bypass = BAND_TYPES.map(() => ctx.createGain());
      const out = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.8;
      // each band is either the filter or a straight wire (switching keeps the chain intact)
      let node = input;
      const stages = filters.map((f, i) => {
        const merge = ctx.createGain();
        const wire = ctx.createGain();
        node.connect(f).connect(bypass[i]).connect(merge);
        node.connect(wire).connect(merge);
        node = merge;
        return { wire, wet: bypass[i] };
      });
      node.connect(out);
      out.connect(analyser);
      return {
        input,
        output: out,
        probes: { analyser, filters },
        update(p) {
          eqBandsOf(p).forEach((b, i) => {
            set(ctx, filters[i].frequency, Math.max(20, Math.min(ctx.sampleRate * 0.45, b.freq)));
            set(ctx, filters[i].gain, b.gain);
            // lowpass/highpass Q is in dB in Web Audio; bells and shelves use plain Q
            set(ctx, filters[i].Q, filterQ(b.type, b.q));
            set(ctx, stages[i].wet.gain, b.on ? 1 : 0);
            set(ctx, stages[i].wire.gain, b.on ? 0 : 1);
          });
          set(ctx, out.gain, 10 ** ((p.output ?? 0) / 20));
        },
      };
    },
  },
  'peak-catcher': {
    name: 'Peak Catcher',
    category: 'Dynamics',
    description: 'Fast peak compressor for vocals and drums. Push the input into the threshold; the trace shows each peak being caught.',
    params: [
      { id: 'input', name: 'Input', min: -12, max: 24, step: 0.5, default: 0 },
      { id: 'threshold', name: 'Threshold', min: -50, max: 0, step: 0.5, default: -18 },
      { id: 'ratio', name: 'Ratio', min: 1, max: 20, step: 0.5, default: 4 },
      { id: 'attack', name: 'Attack ms', min: 0.1, max: 50, step: 0.1, default: 1 },
      { id: 'release', name: 'Release ms', min: 20, max: 1000, step: 5, default: 120 },
      { id: 'knee', name: 'Knee dB', min: 0, max: 20, step: 0.5, default: 3 },
      { id: 'makeup', name: 'Makeup', min: 0, max: 24, step: 0.5, default: 0 },
      { id: 'sidechain', name: 'Sidechain HPF Hz', min: 0, max: 400, step: 5, default: 80 },
    ],
    presets: {
      'Gentle Vocal Peaks': { input: 0, threshold: -16, ratio: 3, attack: 3, release: 150, knee: 6, makeup: 2 },
      'Fast Percussion Control': { input: 0, threshold: -20, ratio: 8, attack: 0.3, release: 60, knee: 2, makeup: 4 },
      'Vocal Presence': { input: 4, threshold: -22, ratio: 4, attack: 1, release: 100, knee: 3, makeup: 3 },
      'Transparent Leveling': { input: 0, threshold: -24, ratio: 2, attack: 10, release: 300, knee: 10, makeup: 2 },
    },
    async build(ctx) {
      const input = ctx.createGain();
      const dyn = await dynamicsNode(ctx);
      const inMeter = ctx.createAnalyser();
      inMeter.fftSize = 1024;
      const outMeter = ctx.createAnalyser();
      outMeter.fftSize = 1024;
      input.connect(inMeter);
      input.connect(dyn.node);
      dyn.node.connect(outMeter);
      return {
        input,
        output: dyn.node,
        probes: { meter: dyn.meter, inMeter, outMeter },
        update(p) {
          set(ctx, input.gain, 10 ** ((p.input ?? 0) / 20));
          set(ctx, dyn.param('threshold'), p.threshold ?? -18);
          set(ctx, dyn.param('ratio'), p.ratio ?? 4);
          set(ctx, dyn.param('attack'), (p.attack ?? 1) / 1000);
          set(ctx, dyn.param('release'), (p.release ?? 120) / 1000);
          set(ctx, dyn.param('knee'), p.knee ?? 3);
          set(ctx, dyn.param('makeup'), p.makeup ?? 0);
          set(ctx, dyn.param('detectHp'), p.sidechain ?? 80);
        },
      };
    },
  },
  'soft-s': {
    name: 'Soft S',
    category: 'Vocal',
    description: 'Split-band de-esser: only the sibilant band is turned down when it gets harsh, the rest of the voice is untouched. Listen solos what it hears.',
    params: [
      { id: 'freq', name: 'Frequency', min: 3000, max: 12000, step: 10, default: 6500 },
      { id: 'threshold', name: 'Threshold', min: -50, max: 0, step: 0.5, default: -28 },
      { id: 'amount', name: 'Max reduction', min: 0, max: 24, step: 0.5, default: 12 },
      { id: 'release', name: 'Release ms', min: 20, max: 400, step: 5, default: 80 },
      { id: 'listen', name: 'Listen', min: 0, max: 1, step: 1, default: 0 },
    ],
    async build(ctx) {
      const input = ctx.createGain();
      // Linkwitz-Riley crossover (two 2nd-order Butterworth stages per side): the
      // bands sum back to a flat response when nothing is being reduced
      const lp1 = ctx.createBiquadFilter(); const lp2 = ctx.createBiquadFilter();
      const hp1 = ctx.createBiquadFilter(); const hp2 = ctx.createBiquadFilter();
      // Web Audio reads lowpass/highpass Q in dB: Butterworth (Q 0.707) is -3.01 dB
      for (const f of [lp1, lp2]) { f.type = 'lowpass'; f.Q.value = BUTTERWORTH_DB; }
      for (const f of [hp1, hp2]) { f.type = 'highpass'; f.Q.value = BUTTERWORTH_DB; }
      const dyn = await dynamicsNode(ctx);
      set(ctx, dyn.param('attack'), 0.0005);
      set(ctx, dyn.param('knee'), 4);
      const comp = dyn.node;
      const lowGain = ctx.createGain();
      const out = ctx.createGain();
      const bandMeter = ctx.createAnalyser();
      bandMeter.fftSize = 2048;
      input.connect(lp1).connect(lp2).connect(lowGain).connect(out);
      input.connect(hp1).connect(hp2).connect(comp).connect(out);
      hp2.connect(bandMeter);
      return {
        input,
        output: out,
        probes: { meter: dyn.meter, bandMeter, inputNode: input },
        update(p) {
          const f = p.freq ?? 6500;
          for (const x of [lp1, lp2, hp1, hp2]) set(ctx, x.frequency, f);
          set(ctx, dyn.param('threshold'), p.threshold ?? -28);
          // the ratio sets how far the band can be pulled down at most
          const amount = p.amount ?? 12;
          set(ctx, dyn.param('ratio'), amount <= 0.01 ? 1 : Math.min(20, 1 + amount / 2));
          set(ctx, dyn.param('release'), (p.release ?? 80) / 1000);
          set(ctx, lowGain.gain, (p.listen ?? 0) > 0.5 ? 0 : 1);
        },
      };
    },
  },
};

Object.assign(NATIVE_EFFECTS, PITCH_EFFECTS, DYNAMICS_EFFECTS, FX_EFFECTS, PRO_EFFECTS);
installFactoryPresets(NATIVE_EFFECTS, null);

export function nativeInstance(type) {
  const def = NATIVE_EFFECTS[type];
  return {
    id: `plg_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`,
    kind: 'native',
    nativeType: type,
    version: 1,
    name: def.name,
    enabled: true,
    mix: 1,
    params: Object.fromEntries(def.params.map((p) => [p.id, p.default])),
  };
}
