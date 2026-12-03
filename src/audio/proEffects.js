// Velstave's studio tools: a dynamic EQ (bands that cut only when their part of
// the sound gets loud), a tuner, a stereo analyzer and a spatial positioner.
// Original designs from standard techniques (RBJ biquads, envelope followers,
// normalised autocorrelation, mid/side correlation, HRTF panning); no
// third-party code. The tuner and the analyzer never change the sound.

const set = (ctx, param, v) => {
  if (!param || !Number.isFinite(v)) return;
  if (ctx instanceof OfflineAudioContext) param.value = v;
  else param.setTargetAtTime(v, ctx.currentTime, 0.015);
};
const P = (id, name, min, max, def, step = 0.01) => ({ id, name, min, max, default: def, step });

// ---------------------------------------------------------------- shared maths
/** RBJ peaking-EQ biquad, normalised: [b0, b1, b2, a1, a2]. */
export function peakingCoeffs(freq, q, gainDb, sr) {
  const A = 10 ** (gainDb / 40), w = (2 * Math.PI * Math.min(freq, sr * 0.49)) / sr, alpha = Math.sin(w) / (2 * Math.max(0.05, q)), c = Math.cos(w);
  const a0 = 1 + alpha / A;
  return [(1 + alpha * A) / a0, (-2 * c) / a0, (1 - alpha * A) / a0, (-2 * c) / a0, (1 - alpha / A) / a0];
}
/** RBJ band-pass (0 dB at the centre), the dynamic EQ's ear: [b0, b1, b2, a1, a2]. */
export function bandpassCoeffs(freq, q, sr) {
  const w = (2 * Math.PI * Math.min(freq, sr * 0.49)) / sr, alpha = Math.sin(w) / (2 * Math.max(0.05, q)), c = Math.cos(w), a0 = 1 + alpha;
  return [alpha / a0, 0, -alpha / a0, (-2 * c) / a0, (1 - alpha) / a0];
}
/** How far (dB) a dynamic band moves for a band level: down by (over)·(1 − 1/ratio), never past maxCut. */
export function dynamicGain(levelDb, threshold, ratio, maxCut) {
  const over = Math.max(0, levelDb - threshold);
  return -Math.min(Math.max(0, maxCut), over * (1 - 1 / Math.max(1, ratio)));
}
/** Magnitude (dB) of a peaking band at frequency f, for drawing the curve. */
export function peakingResponse(f, freq, q, gainDb, sr = 48000) {
  const [b0, b1, b2, a1, a2] = peakingCoeffs(freq, q, gainDb, sr);
  const w = (2 * Math.PI * f) / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = 1 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/**
 * The pitch of one voice or instrument in a block of samples (normalised
 * autocorrelation with parabolic refinement): { hz, clarity } or null when no
 * clear pitch is there.
 */
export function detectPitch(buf, sr, { minHz = 40, maxHz = 1500, minClarity = 0.8 } = {}) {
  const n = buf.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += buf[i] * buf[i];
  if (energy / n < 1e-6) return null;
  const minLag = Math.floor(sr / maxHz), maxLag = Math.min(Math.floor(sr / minHz), Math.floor(n / 2));
  const nsdf = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let acf = 0, m = 0;
    for (let i = 0; i + lag < n; i++) { acf += buf[i] * buf[i + lag]; m += buf[i] * buf[i] + buf[i + lag] * buf[i + lag]; }
    nsdf[lag] = m > 0 ? (2 * acf) / m : 0;
  }
  // the first peak that comes close to the highest one is the period (not an octave below it)
  let best = 0;
  for (let lag = minLag + 1; lag <= maxLag; lag++) best = Math.max(best, nsdf[lag]);
  if (best < minClarity) return null;
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    if (nsdf[lag] >= 0.9 * best && nsdf[lag] >= nsdf[lag - 1] && nsdf[lag] >= nsdf[lag + 1]) {
      const a = nsdf[lag - 1], b = nsdf[lag], c = nsdf[lag + 1], d = a - 2 * b + c;
      const shift = d ? (0.5 * (a - c)) / d : 0;
      return { hz: sr / (lag + shift), clarity: b };
    }
  }
  return null;
}
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Nearest note to a frequency and how far off it is: { name, octave, midi, cents }. */
export function noteOf(hz, reference = 440) {
  const exact = 69 + 12 * Math.log2(hz / reference);
  const midi = Math.round(exact);
  return { name: NOTES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1, midi, cents: Math.round((exact - midi) * 1000) / 10 };
}

/** Stereo picture of two channels: correlation (+1 mono, −1 out of phase), balance (dB, + = right) and width (side/mid). */
export function stereoStats(L, R) {
  let lr = 0, ll = 0, rr = 0, mm = 0, ss = 0;
  for (let i = 0; i < L.length; i++) {
    const l = L[i], r = R[i], m = (l + r) / 2, s = (l - r) / 2;
    lr += l * r; ll += l * l; rr += r * r; mm += m * m; ss += s * s;
  }
  const silent = ll + rr < 1e-9;
  return {
    correlation: silent ? 1 : ll && rr ? lr / Math.sqrt(ll * rr) : 0,
    balanceDb: silent ? 0 : 10 * Math.log10((rr + 1e-12) / (ll + 1e-12)),
    width: silent ? 0 : Math.sqrt(ss / (mm + ss)),
  };
}

// ---------------------------------------------------------------- dynamic EQ worklet
export const DYN_BANDS = 3;
const DYN_SOURCE = `
const peakingCoeffs = ${String(peakingCoeffs)};
const bandpassCoeffs = ${String(bandpassCoeffs)};
const dynamicGain = ${String(dynamicGain)};
const BANDS = ${DYN_BANDS};
const NAMES = [];
for (let b = 0; b < BANDS; b++) for (const k of ['on', 'f', 'q', 'g', 't', 'r', 'c']) NAMES.push('d' + b + k);
class VelstaveDynEq extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [...NAMES, 'attack', 'release'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' })); }
  constructor() {
    super();
    this.bands = Array.from({ length: BANDS }, () => ({ env: 0, dyn: 0, gain: null, eq: null, det: null, key: '', x: [[0, 0], [0, 0]], y: [[0, 0], [0, 0]], dx: [0, 0], dy: [0, 0] }));
    this.n = 0;
  }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    for (let c = 0; c < out.length; c++) { const src = inp[c] || inp[0]; if (src) out[c].set(src); else out[c].fill(0); }
    if (!inp.length) return true;
    const att = Math.exp(-1 / Math.max(1, p.attack[0] / 1000 * sr)), rel = Math.exp(-1 / Math.max(1, p.release[0] / 1000 * sr));
    const report = [];
    for (let b = 0; b < BANDS; b++) {
      const st = this.bands[b], v = (k) => p['d' + b + k][0];
      if (v('on') < 0.5) { st.dyn = 0; report.push({ level: -100, dyn: 0 }); continue; }
      const f = v('f'), q = v('q'), key = f + ':' + q;
      if (st.key !== key) { st.det = bandpassCoeffs(f, q, sr); st.key = key; st.gain = null; }
      // listen to this band (mono sum) and follow its level
      const [d0, d1, d2, da1, da2] = st.det;
      let peak = 0;
      for (let i = 0; i < len; i++) {
        let x = 0;
        for (let c = 0; c < inp.length; c++) x += inp[c][i];
        x /= inp.length;
        const y = d0 * x + d1 * st.dx[0] + d2 * st.dx[1] - da1 * st.dy[0] - da2 * st.dy[1];
        st.dx[1] = st.dx[0]; st.dx[0] = x; st.dy[1] = st.dy[0]; st.dy[0] = Math.abs(y) < 1e-20 ? 0 : y;
        const a = Math.abs(y);
        st.env = a > st.env ? a + (st.env - a) * att : a + (st.env - a) * rel;
        peak = Math.max(peak, st.env);
      }
      const level = 20 * Math.log10(st.env + 1e-12);
      st.dyn = dynamicGain(level, v('t'), v('r'), v('c'));
      const gain = v('g') + st.dyn;
      if (st.gain == null || Math.abs(gain - st.gain) > 0.02) { st.eq = peakingCoeffs(f, q, gain, sr); st.gain = gain; }
      const [b0, b1, b2, a1, a2] = st.eq;
      for (let c = 0; c < out.length; c++) {
        const o = out[c], x = st.x[c], yy = st.y[c];
        for (let i = 0; i < len; i++) {
          const s = o[i], y = b0 * s + b1 * x[0] + b2 * x[1] - a1 * yy[0] - a2 * yy[1];
          x[1] = x[0]; x[0] = s; yy[1] = yy[0]; yy[0] = Math.abs(y) < 1e-20 ? 0 : y;
          o[i] = yy[0];
        }
      }
      report.push({ level: 20 * Math.log10(peak + 1e-12), dyn: st.dyn });
    }
    if (++this.n >= 8) { this.port.postMessage({ bands: report }); this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-dyneq', VelstaveDynEq);
`;
const ready = new WeakMap();
async function dynEqNode(ctx) {
  if (!ready.has(ctx)) {
    const url = URL.createObjectURL(new Blob([DYN_SOURCE], { type: 'text/javascript' }));
    ready.set(ctx, ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)));
  }
  await ready.get(ctx);
  const node = new AudioWorkletNode(ctx, 'slatewave-dyneq', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  const live = {};
  node.port.onmessage = ({ data }) => Object.assign(live, data);
  return { node, live, param: (n) => node.parameters.get(n) };
}

const DYN_DEFAULTS = [
  { on: 1, f: 250, q: 1.2, g: 0, t: -12, r: 3, c: 6 },
  { on: 1, f: 2800, q: 1.5, g: 0, t: -12, r: 3, c: 6 },
  { on: 0, f: 7000, q: 2, g: 0, t: -12, r: 4, c: 8 },
];
function dynParams() {
  const ps = [];
  DYN_DEFAULTS.forEach((d, b) => {
    const n = `Band ${b + 1}`;
    ps.push(P(`d${b}on`, `${n} on`, 0, 1, d.on, 1), P(`d${b}f`, `${n} frequency Hz`, 30, 18000, d.f, 1), P(`d${b}q`, `${n} Q`, 0.3, 8, d.q), P(`d${b}g`, `${n} gain dB`, -12, 12, d.g, 0.1),
      P(`d${b}t`, `${n} threshold dB`, -60, 0, d.t, 0.5), P(`d${b}r`, `${n} ratio`, 1, 10, d.r, 0.1), P(`d${b}c`, `${n} max cut dB`, 0, 24, d.c, 0.5));
  });
  ps.push(P('attack', 'Attack ms', 0.5, 100, 5, 0.5), P('release', 'Release ms', 10, 1000, 120, 5), P('output', 'Output dB', -12, 12, 0, 0.1));
  return ps;
}

// ---------------------------------------------------------------- the four effects
export const PRO_EFFECTS = {
  'dynamic-eq': {
    name: 'Dynamic EQ', category: 'EQ',
    description: 'EQ bands that only cut when their part of the sound gets too loud: tame a harsh "ah", a boomy note or sharp sibilance only when it happens, and leave the rest alone.',
    params: dynParams(),
    presets: {
      'Tame Harsh Vocal': { d0on: 0, d1on: 1, d1f: 3200, d1q: 1.8, d1t: -32, d1r: 4, d1c: 8 },
      'Boomy Notes': { d0on: 1, d0f: 160, d0q: 2, d0t: -26, d0r: 4, d0c: 9, d1on: 0 },
      'De-ess Band': { d0on: 0, d1on: 0, d2on: 1, d2f: 7000, d2q: 2, d2t: -36, d2r: 6, d2c: 10 },
    },
    async build(ctx) {
      const input = ctx.createGain();
      const dyn = await dynEqNode(ctx);
      const out = ctx.createGain();
      const spectrum = ctx.createAnalyser();
      spectrum.fftSize = 4096;
      input.connect(dyn.node).connect(out);
      out.connect(spectrum);
      return {
        input, output: out, probes: { live: dyn.live, spectrum },
        update(p) {
          for (const d of dynParams()) if (d.id !== 'output') set(ctx, dyn.param(d.id), p[d.id] ?? d.default);
          set(ctx, out.gain, 10 ** ((p.output ?? 0) / 20));
        },
      };
    },
  },
  tuner: {
    name: 'Tuner', category: 'Tools',
    description: 'Shows the note being played or sung and how many cents sharp or flat it is. It does not change the sound; Mute silences the track while you tune.',
    params: [P('reference', 'Reference A Hz', 415, 466, 440, 0.5), P('mute', 'Mute while tuning', 0, 1, 0, 1)],
    build(ctx) {
      const input = ctx.createGain();
      const out = ctx.createGain();
      const an = ctx.createAnalyser();
      an.fftSize = 4096;
      input.connect(out);
      input.connect(an);
      return { input, output: out, probes: { an, sampleRate: ctx.sampleRate }, update(p) { set(ctx, out.gain, (p.mute ?? 0) > 0.5 ? 0 : 1); } };
    },
  },
  'stereo-analyzer': {
    name: 'Stereo Analyzer', category: 'Tools',
    description: 'A goniometer, correlation meter, balance and width readout of what passes through. It does not change the sound.',
    params: [P('hold', 'Peak hold s', 0, 5, 1.5, 0.1)],
    build(ctx) {
      const input = ctx.createGain();
      input.channelCount = 2; input.channelCountMode = 'explicit';
      const out = ctx.createGain();
      const split = ctx.createChannelSplitter(2);
      const anL = ctx.createAnalyser(), anR = ctx.createAnalyser();
      anL.fftSize = anR.fftSize = 2048;
      input.connect(out);
      input.connect(split); split.connect(anL, 0); split.connect(anR, 1);
      return { input, output: out, probes: { anL, anR }, update() {} };
    },
  },
  spatial: {
    name: 'Spatial', category: 'Stereo',
    description: 'Places the sound around the listener: in front, beside, behind, above, near or far. Uses head-related (HRTF) panning, distance loss and the dulling of far sounds by air. Best on headphones.',
    params: [
      P('azimuth', 'Direction °', -180, 180, 30, 1), P('elevation', 'Height °', -60, 60, 0, 1), P('distance', 'Distance m', 0.3, 30, 1.5, 0.1),
      P('air', 'Air absorption', 0, 1, 0.5), P('mix', 'Mix', 0, 1, 1), P('output', 'Output dB', -12, 12, 0, 0.1),
    ],
    presets: { 'Over the Shoulder': { azimuth: 140, elevation: 10, distance: 1 }, 'Far Away Left': { azimuth: -60, distance: 12, air: 0.8 }, 'Close Whisper Right': { azimuth: 90, distance: 0.4, air: 0 } },
    build(ctx) {
      const input = ctx.createGain();
      const dry = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain();
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 1; panner.rolloffFactor = 1; panner.maxDistance = 100;
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass'; air.Q.value = 20 * Math.log10(Math.SQRT1_2);
      const split = ctx.createChannelSplitter(2);
      const anL = ctx.createAnalyser(), anR = ctx.createAnalyser();
      anL.fftSize = anR.fftSize = 1024;
      input.connect(dry).connect(out);
      input.connect(panner).connect(air).connect(wet).connect(out);
      out.connect(split); split.connect(anL, 0); split.connect(anR, 1);
      const at = (param, v) => set(ctx, param, v);
      return {
        input, output: out, probes: { anL, anR },
        update(p) {
          const az = ((p.azimuth ?? 30) * Math.PI) / 180, el = ((p.elevation ?? 0) * Math.PI) / 180, d = p.distance ?? 1.5;
          // listener at the origin facing -z: +x is right, +y is up
          at(panner.positionX, Math.sin(az) * Math.cos(el) * d);
          at(panner.positionY, Math.sin(el) * d);
          at(panner.positionZ, -Math.cos(az) * Math.cos(el) * d);
          at(air.frequency, Math.max(1500, 20000 / (1 + (p.air ?? 0.5) * d * 0.4)));
          const mix = p.mix ?? 1;
          at(dry.gain, 1 - mix);
          at(wet.gain, mix);
          at(out.gain, 10 ** ((p.output ?? 0) / 20));
        },
      };
    },
  },
};
