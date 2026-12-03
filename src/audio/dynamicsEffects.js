// Band Control (multiband dynamics), Mix Glue (bus compressor) and Velvet
// Level (smooth leveller): Velstave's own designs on its own compressor
// worklets (nativeEffects.js). Each has a different job and a measurably
// different response; scripts/audio-render-cases.js checks the curves.
import { dynamicsNode } from './dynamicsCore.js';

const set = (ctx, param, v) => {
  if (ctx instanceof OfflineAudioContext) param.value = v;
  else param.setTargetAtTime(v, ctx.currentTime, 0.01);
};
const db = (v) => 10 ** (v / 20);
// Web Audio reads lowpass/highpass Q in dB: Butterworth (Q 0.707) is -3.01 dB
const BUTTERWORTH_DB = 20 * Math.log10(Math.SQRT1_2);

/** Linkwitz-Riley 4th-order split: two Butterworth stages per side. */
function lr4(ctx, type) {
  const a = ctx.createBiquadFilter();
  const b = ctx.createBiquadFilter();
  for (const f of [a, b]) { f.type = type; f.Q.value = BUTTERWORTH_DB; }
  a.connect(b);
  return { input: a, output: b, filters: [a, b] };
}

export const BANDS = 3;
const BAND_NAMES = ['Low', 'Mid', 'High'];
const BAND_DEFAULTS = [
  { t: -24, r: 3, a: 20, rl: 200, g: 0 },
  { t: -22, r: 2.5, a: 10, rl: 150, g: 0 },
  { t: -26, r: 3, a: 3, rl: 100, g: 0 },
];

function bandParams() {
  const ps = [
    { id: 'f1', name: 'Low / mid crossover Hz', min: 40, max: 1000, step: 1, default: 200 },
    { id: 'f2', name: 'Mid / high crossover Hz', min: 800, max: 12000, step: 10, default: 3000 },
  ];
  BAND_DEFAULTS.forEach((d, b) => {
    const n = BAND_NAMES[b];
    ps.push({ id: `t${b}`, name: `${n} threshold`, min: -60, max: 0, step: 0.5, default: d.t });
    ps.push({ id: `r${b}`, name: `${n} ratio`, min: 1, max: 10, step: 0.1, default: d.r });
    ps.push({ id: `a${b}`, name: `${n} attack ms`, min: 0.5, max: 100, step: 0.5, default: d.a });
    ps.push({ id: `rl${b}`, name: `${n} release ms`, min: 20, max: 1000, step: 5, default: d.rl });
    ps.push({ id: `g${b}`, name: `${n} gain`, min: -12, max: 12, step: 0.1, default: d.g });
    ps.push({ id: `s${b}`, name: `${n} solo`, min: 0, max: 1, step: 1, default: 0 });
    ps.push({ id: `x${b}`, name: `${n} bypass`, min: 0, max: 1, step: 1, default: 0 });
  });
  ps.push({ id: 'output', name: 'Output', min: -12, max: 12, step: 0.1, default: 0 });
  return ps;
}

export const GLUE_RATIOS = [1.5, 2, 4, 10];
export const GLUE_ATTACKS = [0.1, 0.3, 1, 3, 10, 30];
export const GLUE_RELEASES = [0.1, 0.3, 0.6, 1.2, 'Auto'];

export const DYNAMICS_EFFECTS = {
  'band-control': {
    name: 'Band Control',
    category: 'Dynamics',
    description: 'Three-band compressor: low, mid and high are controlled on their own, so a boomy note or a harsh word is tamed without squashing everything. Drag the crossovers; solo a band to hear it.',
    params: bandParams(),
    presets: {
      'Vocal Smooth': { f1: 250, f2: 4000, t0: -26, r0: 3, t1: -22, r1: 2, t2: -30, r2: 3.5, a2: 2, rl2: 80 },
      'Tame Boom': { f1: 180, f2: 3000, t0: -30, r0: 5, a0: 15, rl0: 250, r1: 1, r2: 1 },
      'Mix Polish': { f1: 150, f2: 5000, t0: -22, r0: 2, t1: -20, r1: 1.6, t2: -24, r2: 2, g2: 1 },
    },
    async build(ctx) {
      const input = ctx.createGain();
      const out = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.8;
      input.connect(analyser);
      // split at f1, then the upper part again at f2; the low band goes through an
      // all-pass at f2 so all three sum back flat when nothing is compressed
      const lowLp = lr4(ctx, 'lowpass');
      const upHp = lr4(ctx, 'highpass');
      const midLp = lr4(ctx, 'lowpass');
      const highHp = lr4(ctx, 'highpass');
      const allpass = ctx.createBiquadFilter();
      allpass.type = 'allpass';
      allpass.Q.value = Math.SQRT1_2;
      input.connect(lowLp.input);
      input.connect(upHp.input);
      lowLp.output.connect(allpass);
      upHp.output.connect(midLp.input);
      upHp.output.connect(highHp.input);
      const sources = [allpass, midLp.output, highHp.output];
      const dyns = await Promise.all(sources.map(() => dynamicsNode(ctx)));
      const gains = sources.map(() => ctx.createGain());
      sources.forEach((src, b) => src.connect(dyns[b].node).connect(gains[b]).connect(out));
      return {
        input,
        output: out,
        probes: { analyser, meters: dyns.map((d) => d.meter) },
        update(p) {
          const f1 = Math.max(20, Math.min(p.f1, ctx.sampleRate * 0.45));
          const f2 = Math.max(f1 * 1.5, Math.min(p.f2, ctx.sampleRate * 0.45));
          for (const f of [...lowLp.filters, ...upHp.filters]) set(ctx, f.frequency, f1);
          for (const f of [...midLp.filters, ...highHp.filters]) set(ctx, f.frequency, f2);
          set(ctx, allpass.frequency, f2);
          const anySolo = [0, 1, 2].some((b) => p[`s${b}`] > 0.5);
          dyns.forEach((d, b) => {
            const bypass = p[`x${b}`] > 0.5;
            set(ctx, d.param('threshold'), p[`t${b}`]);
            set(ctx, d.param('ratio'), bypass ? 1 : p[`r${b}`]);
            set(ctx, d.param('attack'), p[`a${b}`] / 1000);
            set(ctx, d.param('release'), p[`rl${b}`] / 1000);
            set(ctx, d.param('knee'), 6);
            const heard = !anySolo || p[`s${b}`] > 0.5;
            set(ctx, gains[b].gain, heard ? db(bypass ? 0 : p[`g${b}`]) : 0);
          });
          set(ctx, out.gain, db(p.output));
        },
      };
    },
  },
  'mix-glue': {
    name: 'Mix Glue',
    category: 'Dynamics',
    description: 'Bus compressor that pulls a group of sounds (backing vocals, drums, the whole mix) together: smooth RMS detection, both channels linked, stepped ratio / attack / release and an Auto release that follows the music.',
    params: [
      { id: 'threshold', name: 'Threshold', min: -40, max: 0, step: 0.5, default: -16 },
      { id: 'ratio', name: 'Ratio', min: 0, max: GLUE_RATIOS.length - 1, step: 1, default: 1, options: GLUE_RATIOS.map((r) => `${r}:1`) },
      { id: 'attack', name: 'Attack', min: 0, max: GLUE_ATTACKS.length - 1, step: 1, default: 3, options: GLUE_ATTACKS.map((a) => `${a} ms`) },
      { id: 'release', name: 'Release', min: 0, max: GLUE_RELEASES.length - 1, step: 1, default: 4, options: GLUE_RELEASES.map((r) => (r === 'Auto' ? 'Auto' : `${r} s`)) },
      { id: 'makeup', name: 'Makeup', min: 0, max: 20, step: 0.5, default: 0 },
      { id: 'sidechain', name: 'Sidechain HPF Hz', min: 0, max: 300, step: 5, default: 60 },
    ],
    presets: {
      'Gentle Glue': { threshold: -14, ratio: 1, attack: 4, release: 4, makeup: 1.5 },
      'Drum Bus Punch': { threshold: -20, ratio: 2, attack: 4, release: 1, makeup: 4 },
      'Vocal Stack': { threshold: -18, ratio: 1, attack: 3, release: 2, makeup: 2.5, sidechain: 120 },
      'Mix Bus 2 dB': { threshold: -10, ratio: 1, attack: 5, release: 4, makeup: 1, sidechain: 60 },
    },
    async build(ctx) {
      const input = ctx.createGain();
      const dyn = await dynamicsNode(ctx);
      const inMeter = ctx.createAnalyser();
      inMeter.fftSize = 2048;
      input.connect(inMeter);
      input.connect(dyn.node);
      const outMeter = ctx.createAnalyser();
      outMeter.fftSize = 2048;
      dyn.node.connect(outMeter);
      return {
        input,
        output: dyn.node,
        probes: { meter: dyn.meter, inMeter, outMeter },
        update(p) {
          const rel = GLUE_RELEASES[Math.round(p.release)] ?? 'Auto';
          set(ctx, dyn.param('threshold'), p.threshold);
          set(ctx, dyn.param('ratio'), GLUE_RATIOS[Math.round(p.ratio)] ?? 2);
          set(ctx, dyn.param('attack'), (GLUE_ATTACKS[Math.round(p.attack)] ?? 3) / 1000);
          set(ctx, dyn.param('release'), rel === 'Auto' ? 1.2 : rel);
          set(ctx, dyn.param('autoRelease'), rel === 'Auto' ? 1 : 0);
          set(ctx, dyn.param('rms'), 1);
          set(ctx, dyn.param('knee'), 4);
          set(ctx, dyn.param('makeup'), p.makeup);
          set(ctx, dyn.param('detectHp'), p.sidechain);
        },
      };
    },
  },
  'velvet-level': {
    name: 'Velvet Level',
    category: 'Dynamics',
    description: 'Smooth leveller: barely touches quiet passages, holds loud ones more firmly the harder they push, and lets go slowly after long phrases. Drive adds warm, rounded harmonics.',
    params: [
      { id: 'threshold', name: 'Threshold', min: -40, max: 0, step: 0.5, default: -20 },
      { id: 'curve', name: 'Softness', min: 1, max: 20, step: 0.5, default: 6 },
      { id: 'attack', name: 'Attack ms', min: 5, max: 200, step: 1, default: 30 },
      { id: 'release', name: 'Recovery s', min: 0.3, max: 5, step: 0.1, default: 1.5 },
      { id: 'drive', name: 'Drive', min: 0, max: 1, step: 0.01, default: 0.2 },
      { id: 'output', name: 'Output', min: -12, max: 12, step: 0.1, default: 0 },
    ],
    presets: {
      'Silky Vocal': { threshold: -22, curve: 6, attack: 30, release: 1.5, drive: 0.2, output: 2 },
      'Warm Bass': { threshold: -24, curve: 4, attack: 50, release: 1, drive: 0.45, output: 1 },
      'Mix Velvet': { threshold: -14, curve: 10, attack: 60, release: 2.5, drive: 0.15, output: 1 },
    },
    async build(ctx) {
      const input = ctx.createGain();
      const dyn = await dynamicsNode(ctx, 'slatewave-velvet');
      const inMeter = ctx.createAnalyser();
      inMeter.fftSize = 2048;
      input.connect(inMeter);
      input.connect(dyn.node);
      return {
        input,
        output: dyn.node,
        probes: { meter: dyn.meter, inMeter },
        update(p) {
          set(ctx, dyn.param('threshold'), p.threshold);
          set(ctx, dyn.param('curve'), p.curve);
          set(ctx, dyn.param('attack'), p.attack / 1000);
          set(ctx, dyn.param('release'), p.release);
          set(ctx, dyn.param('drive'), p.drive);
          set(ctx, dyn.param('output'), p.output);
        },
      };
    },
  },
};

/** Velvet Level's static curve (dB reduction for a level `over` dB above threshold). */
export const velvetReduction = (over, softness) => (over <= 0 ? 0 : -(over * over) / (Math.max(1, softness) + over));
