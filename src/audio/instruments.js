// The built-in synthesizer, drum kit and sample players. Synth and drums are
// synthesized live with Web Audio nodes; samples are the user's own audio
// files. The same code plays in realtime and in the offline bounce.
import { getNoiseBuffer, midiToFreq } from './dsp.js';
import { MODEL_PATCHES, modelVoice } from './modelInstruments.js';

export const DRUM_ROWS = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'hat', label: 'Hi-hat' },
  { id: 'openhat', label: 'Open hat' },
  { id: 'clap', label: 'Clap' },
  { id: 'perc', label: 'Perc' },
];

// Two detuned oscillators plus a sine sub an octave down, through a
// low-pass filter with its own envelope, into an amplitude envelope.
export const DEFAULT_SYNTH = {
  wave: 'sawtooth',
  attack: 0.006,
  decay: 0.28,
  sustain: 0.55,
  release: 0.28,
  cutoff: 2400,
  resonance: 1.6,
  detune: 7,
  gain: 0.45,
  sub: 0.2,
  filterEnv: 0.35,
};

// The requested starter bank is explicit so its names stay stable in projects
// and the sound selector. Earlier patches remain available below.
export const REQUESTED_SYNTH_PRESETS = {
  // modelled instruments (modelInstruments.js); songs that chose the older patches keep them
  'Grand Piano': { patch: 'grand', attack: 0.003, decay: 1.8, sustain: 0.16, release: 0.35, cutoff: 7500, gain: 0.55, detune: 0, sub: 0 },
  'Electric Piano (Rhodes)': { patch: 'rhodes', attack: 0.004, decay: 1.4, sustain: 0.3, release: 0.4, cutoff: 6500, gain: 0.55, detune: 0, sub: 0 },
  'Church/Jazz Organ': { patch: 'organ-warm', attack: 0.008, decay: 0.1, sustain: 1, release: 0.08, cutoff: 8500, gain: 0.45, detune: 0, sub: 0 },
  'Warm Strings': { patch: 'strings', attack: 0.24, decay: 0.6, sustain: 0.8, release: 0.8, cutoff: 3200, gain: 0.35, detune: 8, sub: 0 },
  'Pluck Synth': { wave: 'sawtooth', attack: 0.002, decay: 0.24, sustain: 0.015, release: 0.16, cutoff: 1400, resonance: 3, gain: 0.48, detune: 3, sub: 0.1, filterEnv: 0.9 },
  'Dreamy Pad': { wave: 'sawtooth', attack: 0.5, decay: 1, sustain: 0.72, release: 1.8, cutoff: 1400, resonance: 1, gain: 0.36, detune: 11, sub: 0.12, filterEnv: 0.25 },
  '808 Sub Bass': { patch: '808', attack: 0.002, decay: 1.1, sustain: 0.4, release: 0.26, cutoff: 650, gain: 0.65, detune: 0, sub: 0 },
  'Synth Bass': { wave: 'sawtooth', attack: 0.003, decay: 0.22, sustain: 0.5, release: 0.12, cutoff: 520, resonance: 2, gain: 0.48, detune: 0, sub: 0.55, filterEnv: 0.6 },
  'Acoustic/Clean Guitar': { patch: 'guitar-clean', attack: 0.002, decay: 0.8, sustain: 0.05, release: 0.25, cutoff: 4800, gain: 0.55, detune: 0, sub: 0 },
};

export const SYNTH_PRESETS = {
  ...REQUESTED_SYNTH_PRESETS,
  'Soft Felt Piano': { patch: 'felt', release: 0.5, gain: 0.6 },
  'Lo-fi Keys': { patch: 'lofi-keys', release: 0.45, gain: 0.55 },
  'Warm Organ': { patch: 'organ-warm', release: 0.1, gain: 0.42 },
  'Mellow Guitar': { patch: 'guitar-mellow', release: 0.3, gain: 0.6 },
  Marimba: { patch: 'marimba', release: 0.4, gain: 0.55 },
  Vibraphone: { patch: 'vibes', release: 0.9, gain: 0.5 },
  'Acoustic Piano': { patch: 'piano', attack: 0.003, decay: 1.8, sustain: 0.16, release: 0.32, cutoff: 7500, gain: 0.5, detune: 0, sub: 0 },
  'Electric Piano': { patch: 'electric', attack: 0.004, decay: 1.4, sustain: 0.3, release: 0.5, cutoff: 6500, gain: 0.55, detune: 0, sub: 0 },
  'Drawbar Organ': { patch: 'organ', attack: 0.008, decay: 0.1, sustain: 1, release: 0.08, cutoff: 8500, gain: 0.4, detune: 0, sub: 0 },
  'Nylon Guitar': { patch: 'guitar', attack: 0.002, decay: 0.7, sustain: 0.03, release: 0.15, cutoff: 4000, gain: 0.5, detune: 0, sub: 0 },
  'Chamber Strings': { patch: 'strings', attack: 0.16, decay: 0.3, sustain: 0.8, release: 0.5, cutoff: 3900, gain: 0.38, detune: 8, sub: 0 },
  'Studio Brass': { patch: 'brass', attack: 0.035, decay: 0.2, sustain: 0.7, release: 0.14, cutoff: 2400, gain: 0.38, detune: 4, sub: 0, filterEnv: 0.5 },
  'Concert Flute': { patch: 'flute', attack: 0.07, decay: 0.15, sustain: 0.85, release: 0.18, cutoff: 6000, gain: 0.48, detune: 0, sub: 0 },
  'Crystal Bell': { patch: 'bell', attack: 0.002, decay: 2.4, sustain: 0, release: 1.1, cutoff: 10000, gain: 0.45, detune: 0, sub: 0 },
  '808 Bass': { patch: '808', attack: 0.002, decay: 0.8, sustain: 0.25, release: 0.2, cutoff: 1000, gain: 0.7, detune: 0, sub: 0 },
  'Warm Sub Bass': { wave: 'triangle', attack: 0.004, decay: 0.18, sustain: 0.85, release: 0.12, cutoff: 520, resonance: 1.2, detune: 0, gain: 0.6, sub: 0.8, filterEnv: 0.25 },
  'Punchy Bass': { wave: 'sawtooth', attack: 0.003, decay: 0.16, sustain: 0.5, release: 0.1, cutoff: 380, resonance: 6, detune: 3, gain: 0.5, sub: 0.5, filterEnv: 0.7 },
  'Lush Keys': { wave: 'triangle', attack: 0.006, decay: 0.9, sustain: 0.35, release: 0.7, cutoff: 3200, resonance: 0.9, detune: 8, gain: 0.5, sub: 0.1, filterEnv: 0.3 },
  'Velvet Pad': { wave: 'sawtooth', attack: 0.7, decay: 1.2, sustain: 0.8, release: 1.6, cutoff: 1500, resonance: 1, detune: 14, gain: 0.38, sub: 0.15, filterEnv: 0.15 },
  'Clean Pluck': { wave: 'square', attack: 0.002, decay: 0.22, sustain: 0, release: 0.2, cutoff: 1800, resonance: 4, detune: 4, gain: 0.45, sub: 0.1, filterEnv: 0.85 },
  'Bright Lead': { wave: 'sawtooth', attack: 0.01, decay: 0.25, sustain: 0.7, release: 0.3, cutoff: 3600, resonance: 3, detune: 9, gain: 0.42, sub: 0.15, filterEnv: 0.4 },
};

export const DEFAULT_KIT = { tune: 0, decay: 1, volume: 0.9, samples: {} };

export const KIT_PRESETS = {
  Punchy: { tune: 0, decay: 1, volume: 0.9 },
  Tight: { tune: 2, decay: 0.7, volume: 0.9 },
  Boom: { tune: -3, decay: 1.5, volume: 0.95 },
  'Lo-fi': { tune: -1, decay: 0.85, volume: 0.8 },
};

/**
 * Start one synth voice. Returns { release(when), stopNow() } so held notes
 * (keyboard input) can be released later; scheduled notes pass `duration`.
 */
export function synthVoice(ctx, dest, p, pitch, when, velocity = 0.8, duration = null) {
  if (MODEL_PATCHES.includes(p?.patch)) return modelVoice(ctx, dest, p, pitch, when, velocity, duration);
  p = { ...DEFAULT_SYNTH, ...p };
  const t = Math.max(when, ctx.currentTime);
  const freq = midiToFreq(pitch);
  const out = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = p.resonance;
  const amp = ctx.createGain();
  amp.gain.value = 0;

  const oscs = [];
  // Partials at or above ~45 % of the sample rate can't be represented: Web
  // Audio clamps them to the Nyquist edge (inaudible energy that still loads the
  // master limiter, or aliasing). High notes simply leave those partials out.
  const nyquistSafe = (ctx.sampleRate || 44100) * 0.45;
  const addOsc = (type, ratio, level, cents = 0) => {
    if (freq * ratio * 2 ** (Math.abs(cents) / 1200) >= nyquistSafe) return null;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq * ratio;
    o.detune.value = cents;
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g).connect(filter);
    oscs.push(o);
    return o;
  };
  // Dedicated harmonic structures keep modeled patches distinct instead of
  // presenting nine names for the same two-oscillator sound. These are local
  // synthesis models; imported sample instruments use playSample below.
  const harmonic = (partials, type = 'sine') => partials.forEach(([ratio, gain]) => addOsc(type, ratio, gain));
  if (p.patch === 'piano') harmonic([[1, 0.68], [2, 0.2], [3.002, 0.08], [4.008, 0.03], [7.02, 0.01]]);
  else if (p.patch === 'electric') harmonic([[1, 0.7], [2, 0.16], [3.99, 0.1], [6.98, 0.04]]);
  else if (p.patch === 'organ') harmonic([[0.5, 0.16], [1, 0.37], [1.5, 0.08], [2, 0.2], [3, 0.1], [4, 0.06], [6, 0.03]]);
  else if (p.patch === 'guitar') harmonic([[1, 0.62], [2, 0.22], [3, 0.1], [4, 0.04], [5, 0.02]]);
  else if (p.patch === 'strings') { addOsc('sawtooth', 1, 0.4, -8); addOsc('sawtooth', 1, 0.4, 8); addOsc('triangle', 2, 0.2); }
  else if (p.patch === 'brass') { addOsc('sawtooth', 1, 0.65, -3); addOsc('square', 1, 0.25, 3); addOsc('sine', 2, 0.1); }
  else if (p.patch === 'flute') harmonic([[1, 0.88], [2, 0.1], [3, 0.02]]);
  else if (p.patch === 'bell') harmonic([[1, 0.55], [2.76, 0.23], [5.4, 0.14], [8.93, 0.08]]);
  else if (p.patch === '808') {
    const o = addOsc('sine', 1, 0.94);
    o?.frequency.setValueAtTime(Math.min(freq * 2.2, nyquistSafe), t);
    o?.frequency.exponentialRampToValueAtTime(freq, t + 0.055);
    addOsc('triangle', 2, 0.06);
  } else {
    const detunes = p.detune > 0 ? [-p.detune, p.detune] : [0];
    for (const d of detunes) addOsc(p.wave, 1, 1 / detunes.length, d);
  }
  if (p.sub > 0) {
    const s = ctx.createOscillator();
    s.type = 'sine';
    s.frequency.value = freq / 2;
    const g = ctx.createGain();
    g.gain.value = p.sub;
    s.connect(g).connect(filter);
    oscs.push(s);
  }
  filter.connect(amp);
  amp.connect(out);
  out.gain.value = p.gain * velocity;
  out.connect(dest);

  const atk = Math.max(0.002, p.attack);
  const sus = Math.max(0.0001, p.sustain);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(1, t + atk);
  amp.gain.setTargetAtTime(sus, t + atk, Math.max(0.01, p.decay) / 3);
  // filter envelope: opens up to four octaves above the cutoff, then settles
  const top = Math.min(18000, p.cutoff * Math.pow(2, 4 * p.filterEnv));
  filter.frequency.setValueAtTime(p.cutoff, t);
  filter.frequency.linearRampToValueAtTime(top, t + atk);
  filter.frequency.setTargetAtTime(p.cutoff, t + atk, Math.max(0.02, p.decay) / 2.5);
  oscs.forEach((o) => o.start(t));

  let released = false;
  const release = (at) => {
    if (released) return;
    released = true;
    const r = Math.max(at, ctx.currentTime);
    // Preserve the envelope's level when a short note ends during its attack.
    // Cancelling the future attack ramp alone would leave the gain at zero.
    const age = Math.max(0, r - t);
    const heldLevel = age < atk ? age / atk : sus + (1 - sus) * Math.exp(-(age - atk) / (Math.max(0.01, p.decay) / 3));
    amp.gain.cancelScheduledValues(r);
    if (age <= atk) amp.gain.linearRampToValueAtTime(heldLevel, r);
    else amp.gain.setValueAtTime(heldLevel, r);
    amp.gain.setTargetAtTime(0, r, Math.max(0.01, p.release) / 4);
    oscs.forEach((o) => o.stop(r + Math.max(0.05, p.release) * 1.6 + 0.05));
    oscs[0].onended = () => out.disconnect();
  };
  if (duration != null) release(t + duration);
  return {
    release,
    stopNow: () => {
      try {
        oscs.forEach((o) => o.stop());
      } catch {
        /* already stopped */
      }
    },
  };
}

// ---------- samples ----------
/**
 * What a melodic sampler plays for a MIDI note. Normally the whole sample,
 * transposed from its root key; in chop mode each key from the root upward
 * plays one slice at its own pitch (null = no slice on that key).
 */
export function samplerNote(s, pitch) {
  const root = s.root ?? 60;
  if (s.chop && s.slices?.length) {
    const start = s.start ?? 0, end = s.end ?? 1;
    const edges = [start, ...s.slices.filter((x) => x > start && x < end).sort((a, b) => a - b), end];
    const i = pitch - root;
    if (i < 0 || i >= edges.length - 1) return null;
    return { settings: { ...s, start: edges[i], end: edges[i + 1], loop: false }, rate: 1 };
  }
  return { settings: s, rate: Math.pow(2, (pitch - root) / 12) };
}

const reversedCache = new WeakMap();

/** The same audio, backwards (cached per buffer). */
export function reversedBuffer(buffer) {
  let r = reversedCache.get(buffer);
  if (!r) {
    r = new AudioBuffer({ length: buffer.length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const src = buffer.getChannelData(c);
      const dst = r.getChannelData(c);
      for (let i = 0, n = src.length; i < n; i++) dst[i] = src[n - 1 - i];
    }
    reversedCache.set(buffer, r);
  }
  return r;
}

export const DEFAULT_SAMPLE = { pitch: 0, start: 0, end: 1, reverse: false, loop: false, gain: 1, attack: 0.003, decay: 0.2, sustain: 1, release: 0.2, root: 60 };

/**
 * Play a user sample. `s` holds the sample settings (pitch in semitones,
 * start/end as fractions of the file, reverse, loop, ADSR, gain). `rate` adds
 * extra transposition (used by the sampler for each key). Returns a voice.
 */
export function playSample(ctx, dest, buffer, s, when, { rate = 1, velocity = 1, duration = null, adsr = false, onEnded = null } = {}) {
  s = { ...DEFAULT_SAMPLE, ...s };
  const t = Math.max(when, ctx.currentTime);
  const buf = s.reverse ? reversedBuffer(buffer) : buffer;
  const d = buffer.duration;
  const a = Math.min(s.start, s.end - 0.001) * d;
  const b = Math.max(s.end, s.start + 0.001) * d;
  // trimming refers to the original file, so mirror it when reversed
  const segStart = s.reverse ? d - b : a;
  const segLen = Math.max(0.005, b - a);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate * Math.pow(2, s.pitch / 12);
  const g = ctx.createGain();
  const level = s.gain * velocity;
  src.connect(g).connect(dest);

  const realLen = segLen / src.playbackRate.value;
  if (s.loop) {
    src.loop = true;
    src.loopStart = segStart;
    src.loopEnd = segStart + segLen;
    src.start(t, segStart);
  } else {
    src.start(t, segStart, segLen);
  }

  if (adsr) {
    const atk = Math.max(0.002, s.attack);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + atk);
    g.gain.setTargetAtTime(level * Math.max(0.0001, s.sustain), t + atk, Math.max(0.01, s.decay) / 3);
  } else {
    g.gain.setValueAtTime(level, t);
  }

  let released = false;
  const release = (at) => {
    if (released) return;
    released = true;
    const r = Math.max(at, ctx.currentTime);
    const rel = adsr ? Math.max(0.01, s.release) : 0.01;
    const age = Math.max(0, r - t);
    const atk = Math.max(0.002, s.attack);
    const sustain = Math.max(0.0001, s.sustain);
    const heldLevel = !adsr ? level : level * (age < atk ? age / atk : sustain + (1 - sustain) * Math.exp(-(age - atk) / (Math.max(0.01, s.decay) / 3)));
    g.gain.cancelScheduledValues(r);
    if (adsr && age <= atk) g.gain.linearRampToValueAtTime(heldLevel, r);
    else g.gain.setValueAtTime(heldLevel, r);
    g.gain.setTargetAtTime(0, r, rel / 4);
    try {
      src.stop(r + rel * 1.6 + 0.02);
    } catch {
      /* already stopped */
    }
  };
  if (duration != null) release(t + duration);
  else if (!s.loop && !adsr) {
    // one-shot: a 5 ms fade at the trimmed end avoids a click
    g.gain.setValueAtTime(level, t + Math.max(0, realLen - 0.005));
    g.gain.linearRampToValueAtTime(0, t + realLen);
  }
  src.onended = () => { g.disconnect(); onEnded?.(); };
  return {
    release,
    stopNow: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}

// ---------- drums ----------
/** Play one drum hit at `when`. A row with an assigned sample plays that sample. */
export function drumHit(ctx, dest, row, when, kit = DEFAULT_KIT, velocity = 1, buffers = null) {
  const settings = kit.rows?.[row] || {};
  const anySolo = Object.values(kit.rows || {}).some((r) => r.solo);
  if (settings.mute || (anySolo && !settings.solo)) return { stopNow() {} };
  const rowOut = ctx.createGain();
  rowOut.gain.value = settings.volume ?? 1;
  const rowPan = ctx.createStereoPanner();
  rowPan.pan.value = settings.pan ?? 0;
  rowOut.connect(rowPan).connect(dest);
  const rowDest = rowOut;
  const sample = kit.samples?.[row];
  const sampleBuf = sample?.bufferId && buffers?.get(sample.bufferId);
  if (sampleBuf) {
    const voice = playSample(ctx, rowDest, sampleBuf, { ...sample, pitch: (sample.pitch || 0) + (kit.tune || 0) + (settings.tune || 0) }, when, { velocity: velocity * (kit.volume ?? 0.9), adsr: true, duration: Math.max(0.03, Math.min(4, sample.gate ?? 0.25)), onEnded: () => { rowOut.disconnect(); rowPan.disconnect(); } });
    const stop = voice.stopNow;
    voice.stopNow = () => { stop(); rowOut.disconnect(); rowPan.disconnect(); };
    return voice;
  }

  const t = Math.max(when, ctx.currentTime);
  const tune = Math.pow(2, ((kit.tune || 0) + (settings.tune || 0)) / 12);
  const dec = kit.decay ?? 1;
  const sources = [];
  const out = ctx.createGain();
  out.gain.value = (kit.volume ?? 0.9) * velocity;
  out.connect(rowDest);

  const env = (g, peak, start, decay, attack = 0.001) => {
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
  };
  const noise = (filters, peak, decay, start = t) => {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    let node = src;
    for (const [type, f, q] of filters) {
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f * (type === 'highpass' ? 1 : tune);
      flt.Q.value = q;
      node = node.connect(flt);
    }
    const g = ctx.createGain();
    env(g, peak, start, decay);
    node.connect(g).connect(out);
    src.start(start, (start * 7.31) % 1);
    src.stop(start + decay + 0.03);
    sources.push(src);
    return src;
  };
  const tone = (type, f0, f1, sweep, peak, decay, target = out) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0 * tune, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * tune), t + sweep);
    const g = ctx.createGain();
    env(g, peak, t, decay);
    o.connect(g).connect(target);
    o.start(t);
    o.stop(t + decay + 0.03);
    sources.push(o);
    return o;
  };
  // six detuned square waves at inharmonic ratios: the classic metallic hat
  const metal = (decay, peak) => {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 10000;
    bp.Q.value = 0.8;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    env(g, peak, t, decay);
    bp.connect(hp).connect(g).connect(out);
    let last;
    for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 40 * r * tune;
      o.connect(bp);
      o.start(t);
      o.stop(t + decay + 0.03);
      sources.push(o);
      last = o;
    }
    return last;
  };

  let last;
  switch (row) {
    case 'kick': {
      // soft-clipped body for weight, plus a short beater click for attack
      const sat = ctx.createWaveShaper();
      // Web Audio maps input x to curve index (n - 1)(x + 1) / 2: an odd length
      // puts silence exactly on tanh(0) = 0. (The old 256-point curve gave every
      // kick a small DC offset, which piled up across a whole export.)
      const curve = new Float32Array(257);
      for (let i = 0; i < 257; i++) curve[i] = Math.tanh(((i * 2) / 256 - 1) * 1.8);
      sat.curve = curve;
      sat.connect(out);
      last = tone('sine', 175, 46, 0.09, 1, 0.55 * dec, sat);
      tone('triangle', 1700, 220, 0.015, 0.35, 0.025);
      noise([['highpass', 2800, 0.7]], 0.25, 0.012);
      break;
    }
    case 'snare':
      tone('triangle', 190, 165, 0.04, 0.7, 0.12 * dec);
      tone('sine', 330, 300, 0.03, 0.35, 0.08 * dec);
      last = noise([['highpass', 1500, 0.7], ['bandpass', 3400, 0.6]], 0.95, 0.21 * dec);
      noise([['highpass', 5200, 0.7]], 0.4, 0.016);
      break;
    case 'hat':
      last = metal(0.05 * dec, 0.4);
      break;
    case 'openhat':
      last = metal(0.36 * dec, 0.32);
      break;
    case 'clap':
      [0, 0.011, 0.023].forEach((o) => noise([['highpass', 600, 0.7], ['bandpass', 1150, 1.4]], 0.9, 0.012, t + o));
      last = noise([['highpass', 600, 0.7], ['bandpass', 1150, 1.1]], 0.75, 0.19 * dec, t + 0.034);
      break;
    case 'perc':
    default:
      last = tone('sine', 340, 215, 0.12, 0.85, 0.2 * dec);
      noise([['bandpass', 2500, 2.5]], 0.35, 0.012);
      break;
  }
  last.onended = () => { out.disconnect(); rowOut.disconnect(); rowPan.disconnect(); };
  return {
    stopNow() {
      for (const source of sources) {
        try { source.stop(); } catch { /* already stopped */ }
      }
      out.disconnect();
      rowOut.disconnect();
      rowPan.disconnect();
    },
  };
}

/** Metronome tick. Accented on the first beat of the bar. */
export function click(ctx, dest, when, accent) {
  const t = Math.max(when, ctx.currentTime);
  const o = ctx.createOscillator();
  o.type = 'square';
  o.frequency.value = accent ? 1760 : 1180;
  const g = ctx.createGain();
  g.gain.setValueAtTime(accent ? 0.35 : 0.22, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.05);
  o.onended = () => g.disconnect();
  return {
    stopNow() {
      try { o.stop(); } catch { /* already stopped */ }
      g.disconnect();
    },
  };
}
