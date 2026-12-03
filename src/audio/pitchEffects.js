// Velstave's pitch effects, all running the one pitch engine in pitchCore.js
// inside an AudioWorklet: Pitch Glide (automatic tuning), Voice Motion
// (vibrato), Pitch Shifter and Formant Shifter. The worklet posts what it hears
// and does (detected pitch, target note, the pitch it sends out) so the editors
// draw real data, never an animation.
import { Psola, PSOLA_LATENCY, SCALES, SCALE_NAMES } from './pitchCore.js';

const PROCESSOR = `
const SCALES = ${JSON.stringify(SCALE_NAMES.map((n) => SCALES[n]))};
const PARAMS = ['key', 'scale', 'speed', 'strength', 'humanize', 'natural', 'formant', 'preserve', 'mix', 'rate', 'depth', 'delay', 'attack', 'shape', 'flatten', 'semis', 'fine'];
function inScale(n, key, scale) {
  const steps = SCALES[scale] || SCALES[0];
  return steps.includes((((n - key) % 12) + 12) % 12);
}
function nearest(midi, key, scale) {
  // a fixed number of candidates: never a loop whose end depends on the input
  const base = Math.floor(midi);
  let best = Math.round(midi), dist = Infinity;
  for (let d = -3; d <= 4; d++) {
    const n = base + d;
    if (inScale(n, key, scale) && Math.abs(n - midi) < dist) { dist = Math.abs(n - midi); best = n; }
  }
  return best;
}
class VelstavePitch extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return PARAMS.map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  }
  constructor(options) {
    super();
    this.mode = options.processorOptions?.mode || 'glide';
    this.p = new Psola(sampleRate, 2);
    this.p.o = -this.p.D;
    this.p.control = (a, P, s) => this.control(a, P, s);
    this.k = {};
    this.tmp = [new Float32Array(128), new Float32Array(128)];
    this.zero = new Float32Array(128);
    this.corr = 0; this.smooth = null; this.note = null; this.held = 0;
    this.lastS = -1e9; this.lastA = -1e9; this.ref = 0; this.age = 0; this.ph = 0; this.wob = 0; this.jit = 0; this.seed = 12345;
    this.info = null; this.infoAt = -1e9; this.sent = 0;
  }
  rand() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x7fffffff - 0.5; }
  control(a, P, s) {
    const k = this.k, sr = sampleRate;
    const midi = 69 + 12 * Math.log2(sr / P / 440);
    // a period that isn't a playable pitch (or a bad number) passes through unchanged
    if (!Number.isFinite(midi) || midi < 12 || midi > 120) return { ratio: 1, formant: 1 };
    const gap = a - this.lastA > 0.06 * sr;
    const dt = gap ? 0 : Math.max(0, Math.min(0.05, (s - this.lastS) / sr));
    this.lastA = a; this.lastS = s;
    let semis = 0, formantSemis = k.formant || 0;
    let target = null;
    if (this.mode === 'glide') {
      this.smooth = this.smooth == null || gap || !Number.isFinite(this.smooth) ? midi : this.smooth + (midi - this.smooth) * (1 - Math.exp(-dt / 0.12));
      // natural keeps the singer's vibrato and slides by correcting the slow pitch
      const basis = k.natural > 0.5 ? this.smooth : midi;
      const key = Math.round(k.key), scale = Math.round(k.scale);
      let note = this.note;
      if (gap || note == null || Math.abs(basis - note) > 0.65 || !inScale(note, key, scale)) note = nearest(basis, key, scale);
      if (note !== this.note || gap) { this.note = note; this.held = 0; } else this.held += dt;
      const want = (note - basis) * Math.max(0, Math.min(1, k.strength));
      // humanize: a held note is corrected more gently, so long notes keep life
      const speed = Math.max(0, k.speed) * (1 + Math.max(0, k.humanize) * 3 * Math.min(1, this.held / 0.4));
      // a new phrase starts from the sung pitch and glides in at the retune speed
      if (gap || !Number.isFinite(this.corr)) this.corr = speed < 1 ? want : 0;
      const step = speed < 1 ? 1 : 1 - Math.exp((-dt * 1000) / speed);
      this.corr += (want - this.corr) * step;
      semis = this.corr;
      target = note;
    } else if (this.mode === 'motion') {
      if (gap || Math.abs(midi - this.ref) > 1.2) { this.ref = midi; this.age = 0; this.ph = 0; }
      else this.age += dt;
      this.ref += (midi - this.ref) * (1 - Math.exp(-dt / 0.15));
      const ramp = Math.max(0, Math.min(1, (this.age - k.delay / 1000) / Math.max(0.001, k.attack / 1000)));
      const env = ramp * ramp * (3 - 2 * ramp);
      const natural = k.natural > 0.5;
      this.wob += dt * 2 * Math.PI * 0.37;
      if (natural) this.jit = Math.max(-0.08, Math.min(0.08, this.jit + this.rand() * 0.02));
      const rate = Math.max(0.1, k.rate) * (natural ? 1 + 0.06 * Math.sin(this.wob) + this.jit : 1);
      this.ph = (this.ph + 2 * Math.PI * rate * dt) % (2 * Math.PI);
      const sine = Math.sin(this.ph);
      const tri = (2 / Math.PI) * Math.asin(sine);
      const shape = Math.max(0, Math.min(1, k.shape));
      const wave = sine * (1 - shape) + tri * shape;
      const depth = (k.depth / 100) * (natural ? 1 + 0.12 * Math.sin(this.wob * 1.7) : 1);
      semis = -(midi - this.ref) * Math.max(0, Math.min(1, k.flatten)) + depth * env * wave;
      target = this.ref;
    } else if (this.mode === 'shift') {
      semis = k.semis + k.fine / 100;
    }
    const ratio = Math.pow(2, semis / 12);
    // PSOLA keeps formants where they are; without "preserve" they move with the pitch
    const formant = Math.pow(2, formantSemis / 12) * (k.preserve > 0.5 || this.mode === 'formant' ? 1 : ratio);
    this.info = { hz: sr / P, midi, target, out: midi + semis };
    this.infoAt = currentFrame;
    return { ratio, formant };
  }
  process(inputs, outputs, params) {
    const out = outputs[0];
    const len = out[0].length;
    for (const name of PARAMS) { const v = params[name][0]; this.k[name] = Number.isFinite(v) ? v : 0; }
    const inp = inputs[0];
    const L0 = inp && inp[0] ? inp[0] : this.zero;
    const R0 = inp && inp[1] ? inp[1] : L0;
    if (this.tmp[0].length !== len) this.tmp = [new Float32Array(len), new Float32Array(len)];
    if (!this.clean || this.clean[0].length !== len) this.clean = [new Float32Array(len), new Float32Array(len)];
    // A NaN or Infinity sample from upstream would spread through the grain buffers and then
    // through every filter after this effect, silencing the track for good: such samples are
    // replaced by silence (and clipped to a sane range) before they reach the pitch engine.
    let bad = 0;
    for (let c = 0; c < 2; c++) {
      const src = c ? R0 : L0, dst = this.clean[c];
      for (let i = 0; i < len; i++) { const v = src[i]; if (v > -8 && v < 8) dst[i] = v; else { dst[i] = Number.isFinite(v) ? (v > 0 ? 8 : -8) : 0; bad++; } }
    }
    if (bad) this.badIn = (this.badIn || 0) + bad;
    this.p.write(this.clean, len);
    this.p.read(this.tmp, len);
    const mix = Math.max(0, Math.min(1, this.k.mix));
    let broken = false;
    for (let c = 0; c < out.length; c++) {
      const wet = this.tmp[Math.min(c, 1)], o = out[c];
      for (let i = 0; i < len; i++) {
        const v = wet[i] * mix + this.p.dry(c, i, len) * (1 - mix);
        if (v > -16 && v < 16) o[i] = v; else { o[i] = 0; broken = true; }
      }
    }
    // the engine's own state went bad: start it again rather than staying silent or noisy
    if (broken) { this.p = new Psola(sampleRate, 2); this.p.o = -this.p.D; this.p.control = (a, P, s) => this.control(a, P, s); this.smooth = null; this.note = null; this.corr = 0; this.resets = (this.resets || 0) + 1; }
    this.sent += len;
    if (this.sent >= 1024) {
      this.sent = 0;
      const voiced = currentFrame - this.infoAt < 0.08 * sampleRate;
      const health = { badInput: this.badIn || 0, resets: this.resets || 0 };
      this.port.postMessage(voiced && this.info ? { voiced: true, ...this.info, ...health } : { voiced: false, ...health });
    }
    return true;
  }
}
registerProcessor('slatewave-pitch', VelstavePitch);
`;

/** The worklet module: the shared engine class plus the processor. */
// bound to the name the processor uses: a minified build renames the class itself
export const PITCH_SOURCE = `const Psola = ${String(Psola)};\n${PROCESSOR}`;

const ready = new WeakMap();
async function pitchNode(ctx, mode) {
  if (!ready.has(ctx)) {
    const url = URL.createObjectURL(new Blob([PITCH_SOURCE], { type: 'text/javascript' }));
    ready.set(ctx, ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)));
  }
  await ready.get(ctx);
  const node = new AudioWorkletNode(ctx, 'slatewave-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { mode } });
  // what the editor draws: the last report plus a short history
  const live = { voiced: false, history: [] };
  node.port.onmessage = ({ data }) => {
    Object.assign(live, data);
    live.history.push({ t: ctx.currentTime, ...data });
    if (live.history.length > 400) live.history.shift();
  };
  return { node, live };
}

const set = (ctx, param, v) => {
  if (ctx instanceof OfflineAudioContext) param.value = v;
  else param.setValueAtTime(v, ctx.currentTime);
};
const latency = (sr) => Math.ceil(PSOLA_LATENCY * sr) / sr;

function pitchEffect(mode, def) {
  return {
    ...def,
    latency,
    async build(ctx) {
      const { node, live } = await pitchNode(ctx, mode);
      const input = ctx.createGain();
      input.connect(node);
      return {
        input,
        output: node,
        probes: { live },
        update(p) {
          for (const prm of def.params) set(ctx, node.parameters.get(prm.id), p[prm.id] ?? prm.default);
          // parameters this effect doesn't show keep neutral values
          if (!def.params.some((x) => x.id === 'preserve')) set(ctx, node.parameters.get('preserve'), 1);
          if (!def.params.some((x) => x.id === 'mix')) set(ctx, node.parameters.get('mix'), 1);
        },
      };
    },
  };
}

export const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const PITCH_EFFECTS = {
  'pitch-glide': pitchEffect('glide', {
    name: 'Pitch Glide',
    category: 'Vocal',
    description: 'Automatic pitch correction for a single voice: pick the key and scale, then how fast and how strongly notes are pulled in. Natural keeps vibrato and slides; Robotic snaps instantly.',
    params: [
      { id: 'key', name: 'Key', min: 0, max: 11, step: 1, default: 0, options: KEY_NAMES },
      { id: 'scale', name: 'Scale', min: 0, max: SCALE_NAMES.length - 1, step: 1, default: 1, options: SCALE_NAMES.map((n) => n[0].toUpperCase() + n.slice(1)) },
      { id: 'speed', name: 'Retune speed ms', min: 0, max: 400, step: 1, default: 40 },
      { id: 'strength', name: 'Correction', min: 0, max: 1, step: 0.01, default: 1 },
      { id: 'humanize', name: 'Humanize', min: 0, max: 1, step: 0.01, default: 0.3 },
      { id: 'natural', name: 'Natural mode', min: 0, max: 1, step: 1, default: 1 },
      { id: 'formant', name: 'Formant shift st', min: -6, max: 6, step: 0.1, default: 0 },
      { id: 'preserve', name: 'Preserve formants', min: 0, max: 1, step: 1, default: 1 },
      { id: 'mix', name: 'Dry/wet', min: 0, max: 1, step: 0.01, default: 1 },
    ],
    presets: {
      'Natural Vocal': { speed: 60, strength: 0.85, humanize: 0.45, natural: 1, formant: 0, preserve: 1, mix: 1 },
      'Tight Pop': { speed: 15, strength: 1, humanize: 0.15, natural: 1, formant: 0, preserve: 1, mix: 1 },
      'Robot Snap': { speed: 0, strength: 1, humanize: 0, natural: 0, formant: 0, preserve: 1, mix: 1 },
      'Gentle Touch': { speed: 150, strength: 0.5, humanize: 0.6, natural: 1, formant: 0, preserve: 1, mix: 1 },
    },
  }),
  'voice-motion': pitchEffect('motion', {
    name: 'Voice Motion',
    category: 'Vocal',
    description: 'Vibrato for a single voice: rate, depth, when it starts and how it fades in on each note. Flatten removes the singer\'s own wobble first.',
    params: [
      { id: 'rate', name: 'Rate Hz', min: 2, max: 9, step: 0.1, default: 5.5 },
      { id: 'depth', name: 'Depth cents', min: 0, max: 150, step: 1, default: 40 },
      { id: 'delay', name: 'Onset delay ms', min: 0, max: 1000, step: 10, default: 250 },
      { id: 'attack', name: 'Fade-in ms', min: 0, max: 1500, step: 10, default: 400 },
      { id: 'shape', name: 'Shape (sine to triangle)', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'natural', name: 'Natural style', min: 0, max: 1, step: 1, default: 1 },
      { id: 'flatten', name: 'Flatten own vibrato', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'mix', name: 'Dry/wet', min: 0, max: 1, step: 0.01, default: 1 },
    ],
    presets: {
      'Classical Singer': { rate: 5.8, depth: 70, delay: 200, attack: 500, shape: 0, natural: 1, flatten: 0.3 },
      'Pop Ending': { rate: 5.2, depth: 35, delay: 450, attack: 300, shape: 0, natural: 1, flatten: 0 },
      'Steady Synthetic': { rate: 6, depth: 50, delay: 0, attack: 0, shape: 0.4, natural: 0, flatten: 1 },
      'Remove Vibrato': { depth: 0, flatten: 1, natural: 1 },
    },
  }),
  'pitch-shifter': pitchEffect('shift', {
    name: 'Pitch Shifter',
    category: 'Pitch',
    description: 'Moves a single voice or instrument up or down without changing its length. With formants preserved the voice keeps its character.',
    params: [
      { id: 'semis', name: 'Semitones', min: -12, max: 12, step: 1, default: 0 },
      { id: 'fine', name: 'Fine cents', min: -100, max: 100, step: 1, default: 0 },
      { id: 'formant', name: 'Formant shift st', min: -6, max: 6, step: 0.1, default: 0 },
      { id: 'preserve', name: 'Preserve formants', min: 0, max: 1, step: 1, default: 1 },
      { id: 'mix', name: 'Dry/wet', min: 0, max: 1, step: 0.01, default: 1 },
    ],
  }),
  'formant-shifter': pitchEffect('formant', {
    name: 'Formant Shifter',
    category: 'Pitch',
    description: 'Changes the size of the voice (deeper or smaller) without changing the notes.',
    params: [
      { id: 'formant', name: 'Formant shift st', min: -6, max: 6, step: 0.1, default: 3 },
      { id: 'mix', name: 'Dry/wet', min: 0, max: 1, step: 0.01, default: 1 },
    ],
  }),
};
