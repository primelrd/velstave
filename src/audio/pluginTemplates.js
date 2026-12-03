import { ADVANCED_TEMPLATES } from './advancedEffects.js';
import { installFactoryPresets } from './factoryPresets.js';
// Starter templates for the custom plugin builder. Each is a plain definition:
// a name, a type, parameters (id, name, min, max, default, step) and the body of
// process(input, output, params, state, sampleRate, raw), which runs inside an
// AudioWorklet for every block of 128 samples.

export const CODE_HELP = `// Runs for every block of 128 samples, on the audio thread.
//   input      array of channels (Float32Array); empty for instruments
//   output     array of channels to fill (always 2: left, right)
//   params     current value of each parameter, by id (e.g. params.bits)
//   state      an object kept between blocks: store filters, phases, buffers here
//   sampleRate samples per second
//   raw        per-sample parameter arrays, if you need sample accuracy
// Instruments also get params.freq (Hz), params.gate (1 while a key is held)
// and params.velocity (0–1); each voice runs its own copy of this code.
// Upper-case names work too: INPUT, OUTPUT, PARAMS, STATE, SAMPLERATE, RAW.
// input always has two channels (silence if nothing is playing into it).`;

// Shared helpers pasted into the templates that need them (each template stays
// self-contained so it can be exported, edited and shared on its own).
const BIQUAD = `// RBJ biquad: coefficients for a low-pass ('lp'), high-pass ('hp') or
// peaking ('pk', gain in dB) filter; run() is transposed direct form II.
function coeffs(type, f, q, db) {
  const w = (2 * Math.PI * Math.min(Math.max(f, 10), sampleRate * 0.45)) / sampleRate;
  const cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'pk') {
    const A = Math.pow(10, (db || 0) / 40);
    b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A;
  } else {
    a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; }
    else { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; }
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function run(c, z, x) {
  const y = c[0] * x + z[0];
  z[0] = c[1] * x - c[3] * y + z[1];
  z[1] = c[2] * x - c[4] * y;
  return y;
}
const filt = () => [[0, 0], [0, 0]]; // one filter memory per channel`;

const RANDOM = `// small repeatable random generator (no Math.random on the audio thread needed)
state.seed = state.seed || 22222;
function rnd() {
  state.seed = (state.seed * 16807) % 2147483647;
  return state.seed / 2147483647;
}`;

// Generated texture (crackle, hiss) must follow the music:
// it opens within ~10 ms of input above -66 dBFS, holds 1.5 s after the input
// stops, then fades out over ~0.4 s, so a stopped song is truly silent.
const FOLLOW = `function follow(level) {
  if (state.gHold === undefined) { state.gHold = 0; state.g = 0; }
  if (level > 0.0005) state.gHold = sampleRate * 1.5;
  else if (state.gHold > 0) state.gHold--;
  const target = state.gHold > 0 ? 1 : 0;
  state.g += (target - state.g) * (target > state.g ? 1 - Math.exp(-1 / (0.01 * sampleRate)) : 1 - Math.exp(-1 / (0.4 * sampleRate)));
  return state.g < 1e-5 ? 0 : state.g;
}`;

export const TEMPLATES = [
  ...ADVANCED_TEMPLATES,
  {
    name: 'Phone Voice',
    type: 'effect',
    params: [
      { id: 'lowcut', name: 'Low Cut Hz', min: 150, max: 900, default: 380, step: 1 },
      { id: 'highcut', name: 'High Cut Hz', min: 1800, max: 5000, default: 3100, step: 10 },
      { id: 'grit', name: 'Line Grit', min: 0, max: 1, default: 0.35, step: 0.01 },
      { id: 'crush', name: 'Line Crush', min: 0, max: 1, default: 0.25, step: 0.01 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1, step: 0.01 },
    ],
    code: `${BIQUAD}
// band-limit like a phone line: two high-passes and two low-passes (24 dB/oct)
if (!state.f) state.f = [filt(), filt(), filt(), filt()];
const hp = coeffs('hp', params.lowcut, 0.707);
const lp = coeffs('lp', params.highcut, 0.707);
const drive = 1 + params.grit * 9;
const norm = 1 / Math.tanh(drive);
// line crush: fewer bits and a lower sample rate, like a cheap codec
const levels = Math.pow(2, 16 - params.crush * 11);
const hold = 1 + Math.floor(params.crush * 5);
state.held = state.held || [0, 0];
state.count = state.count || [0, 0];
for (let ch = 0; ch < 2; ch++) {
  const inp = input[ch], out = output[ch];
  for (let i = 0; i < out.length; i++) {
    let y = run(hp, state.f[0][ch], inp[i]);
    y = run(hp, state.f[1][ch], y);
    y = Math.tanh(y * drive) * norm * (1 / (1 + params.grit));
    if (++state.count[ch] >= hold) {
      state.count[ch] = 0;
      state.held[ch] = Math.round(y * levels) / levels;
    }
    y = run(lp, state.f[2][ch], state.held[ch]);
    y = run(lp, state.f[3][ch], y) * 1.6;
    out[i] = inp[i] * (1 - params.mix) + y * params.mix;
  }
}`,
  },
  {
    name: 'Empty Big Room',
    type: 'effect',
    params: [
      { id: 'size', name: 'Room Size', min: 0, max: 1, default: 0.7, step: 0.01 },
      { id: 'decay', name: 'Decay', min: 0, max: 1, default: 0.75, step: 0.01 },
      { id: 'damping', name: 'Damping', min: 0, max: 1, default: 0.35, step: 0.01 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.4, step: 0.01 },
    ],
    code: `// early reflections off bare walls, then a long diffuse tail:
// 6 damped comb filters + 3 all-passes per side (Schroeder/Freeverb style)
const scale = sampleRate / 44100;
const stretch = 0.55 + params.size * 1.2; // room size scales every delay
if (!state.ready) {
  const max = Math.ceil(1800 * 1.8 * scale) + 64;
  state.ready = true;
  state.combLen = [1116, 1188, 1277, 1356, 1422, 1491];
  state.apLen = [556, 441, 341];
  state.comb = [0, 1].map(() => state.combLen.map(() => ({ buf: new Float32Array(max), w: 0, lp: 0 })));
  state.ap = [0, 1].map(() => state.apLen.map(() => ({ buf: new Float32Array(1200 * scale + 64 | 0), w: 0 })));
  state.er = new Float32Array(Math.ceil(sampleRate * 0.25)); // early-reflection line
  state.erW = 0;
}
const taps = [0.011, 0.019, 0.027, 0.036, 0.047, 0.059, 0.071, 0.086];
const fb = 0.72 + params.decay * 0.26;
const damp = 0.05 + params.damping * 0.6;
const L = output[0], R = output[1];
for (let i = 0; i < L.length; i++) {
  const x = (input[0][i] + input[1][i]) * 0.5;
  const er = state.er;
  er[state.erW] = x;
  let erL = 0, erR = 0;
  for (let t = 0; t < taps.length; t++) {
    let r = state.erW - Math.floor(taps[t] * stretch * sampleRate);
    if (r < 0) r += er.length;
    const g = 0.6 * Math.pow(0.82, t);
    if (t % 2) erR += er[r] * g; else erL += er[r] * g;
  }
  state.erW = (state.erW + 1) % er.length;
  const tail = [0, 0];
  for (let s = 0; s < 2; s++) {
    const spread = s * 23;
    let acc = 0;
    const feed = x * 0.02 + (s ? erR : erL) * 0.01;
    for (let k = 0; k < state.combLen.length; k++) {
      const c = state.comb[s][k];
      const len = Math.floor((state.combLen[k] + spread) * stretch * scale);
      let r = c.w - len;
      if (r < 0) r += c.buf.length;
      const y = c.buf[r];
      c.lp = y * (1 - damp) + c.lp * damp; // high frequencies die away first
      c.buf[c.w] = feed + c.lp * fb;
      c.w = (c.w + 1) % c.buf.length;
      acc += y;
    }
    for (let k = 0; k < state.apLen.length; k++) {
      const a = state.ap[s][k];
      const len = Math.floor((state.apLen[k] + spread) * scale);
      let r = a.w - len;
      if (r < 0) r += a.buf.length;
      const b = a.buf[r];
      a.buf[a.w] = acc + b * 0.5;
      a.w = (a.w + 1) % a.buf.length;
      acc = b - acc;
    }
    tail[s] = acc;
  }
  const wl = erL + tail[0] * 1.4, wr = erR + tail[1] * 1.4;
  L[i] = input[0][i] * (1 - params.mix * 0.5) + wl * params.mix;
  R[i] = input[1][i] * (1 - params.mix * 0.5) + wr * params.mix;
}`,
  },
  {
    name: 'Party Bathroom',
    type: 'effect',
    // 1.3.6: the generated party ("Party Bed", shown as Crowd Noise) is gone; the effect only
    // processes the audio that goes through it. Old songs keep working: their saved copy is
    // upgraded (builtinUpgrades.js) and a saved "bed" setting is simply ignored.
    params: [
      { id: 'muffle', name: 'Wall Muffle', min: 0, max: 1, default: 0.7, step: 0.01 },
      { id: 'thump', name: 'Bass Thump', min: 0, max: 1, default: 0.6, step: 0.01 },
      { id: 'tile', name: 'Tile Echo', min: 0, max: 1, default: 0.45, step: 0.01 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1, step: 0.01 },
    ],
    code: `${BIQUAD}
// the music is on the other side of the door: walls eat the highs, the bass
// still thumps through, and the small tiled room adds short bright echoes.
// Only the incoming audio is processed; silence in gives silence out.
if (!state.f) {
  state.f = [filt(), filt(), filt()];
  state.tile = [new Float32Array(4096), new Float32Array(4096)];
  state.tw = 0;
}
const cutoff = 150 + 3200 * Math.pow(1 - params.muffle, 2);
const lp = coeffs('lp', cutoff, 0.8);
const boost = coeffs('pk', 70, 0.9, params.thump * 14);
const L = output[0], R = output[1];
const tw = state.tile;
const taps = [0.0031, 0.0053, 0.0079, 0.0113, 0.0149];
for (let i = 0; i < L.length; i++) {
  for (let ch = 0; ch < 2; ch++) {
    let y = run(lp, state.f[0][ch], input[ch][i]);
    y = run(lp, state.f[1][ch], y);
    y = run(boost, state.f[2][ch], y);
    // tiled walls: a handful of very short, bright reflections
    const buf = tw[ch];
    buf[state.tw] = y;
    let refl = 0;
    for (let k = 0; k < taps.length; k++) {
      let r = state.tw - Math.floor(taps[k] * sampleRate * (1 + ch * 0.07));
      if (r < 0) r += buf.length;
      refl += buf[r] * Math.pow(0.7, k);
    }
    const wet = (y + refl * params.tile * 0.6) * 0.5;
    (ch ? R : L)[i] = input[ch][i] * (1 - params.mix) + wet * params.mix;
  }
  state.tw = (state.tw + 1) % 4096;
}`,
  },
  {
    name: 'Slowed + Reverb',
    type: 'effect',
    params: [
      { id: 'slow', name: 'Speed / Pitch', min: 0.65, max: 1.35, default: 0.82, step: 0.01 },
      { id: 'size', name: 'Reverb Size', min: 0, max: 1, default: 0.8, step: 0.01 },
      { id: 'highcut', name: 'High Cut Hz', min: 1500, max: 12000, default: 4500, step: 10 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5, step: 0.01 },
    ],
    code: `${BIQUAD}
// 1) drop the pitch like a slowed record: two crossfading read heads move
//    through a delay line slower than it is written (rate = Slow / Pitch)
// 2) soften the highs, 3) wash it in a big reverb. Mix = how much reverb.
const scale = sampleRate / 44100;
if (!state.ready) {
  state.ready = true;
  state.size = 1 << 15;
  state.line = [new Float32Array(state.size), new Float32Array(state.size)];
  state.w = 0;
  state.phase = 0;
  state.f = [filt(), filt()];
  state.combLen = [1309, 1422, 1557, 1617, 1733, 1811];
  state.comb = [0, 1].map(() => state.combLen.map(() => ({ buf: new Float32Array(Math.ceil(1811 * 2.2 * scale) + 64), w: 0, lp: 0 })));
  state.ap = [0, 1].map(() => [556, 441, 341].map((n) => ({ n, buf: new Float32Array(Math.ceil(n * scale) + 64), w: 0 })));
}
const win = Math.floor(0.09 * sampleRate); // grain length
const step = (1 - params.slow) / win;
const lp = coeffs('lp', params.highcut, 0.707);
const stretch = 0.8 + params.size * 1.3;
const fb = 0.8 + params.size * 0.17;
const L = output[0], R = output[1];
for (let i = 0; i < L.length; i++) {
  state.phase += step;
  // below 1 the heads fall behind (lower, like a slowed record); above 1 they catch up (higher, nightcore)
  if (state.phase >= 1) state.phase -= 1;
  if (state.phase < 0) state.phase += 1;
  const slowed = [0, 0];
  for (let ch = 0; ch < 2; ch++) {
    const line = state.line[ch];
    line[state.w] = input[ch][i];
    let y = 0;
    for (let h = 0; h < 2; h++) {
      const p = (state.phase + h * 0.5) % 1;
      const d = p * win + 2;
      let r = state.w - d;
      if (r < 0) r += state.size;
      const a = Math.floor(r), fr = r - a;
      const s = line[a % state.size] * (1 - fr) + line[(a + 1) % state.size] * fr;
      const g = Math.sin(Math.PI * p);
      y += s * g * g; // sin² windows of the two heads always add up to 1
    }
    y = run(lp, state.f[0][ch], y);
    slowed[ch] = run(lp, state.f[1][ch], y);
  }
  state.w = (state.w + 1) % state.size;
  for (let ch = 0; ch < 2; ch++) {
    const x = (slowed[0] + slowed[1]) * 0.015;
    let acc = 0;
    for (let k = 0; k < 6; k++) {
      const c = state.comb[ch][k];
      const len = Math.floor((state.combLen[k] + ch * 23) * stretch * scale);
      let r = c.w - len;
      if (r < 0) r += c.buf.length;
      const y = c.buf[r];
      c.lp = y * 0.6 + c.lp * 0.4;
      c.buf[c.w] = x + c.lp * fb;
      c.w = (c.w + 1) % c.buf.length;
      acc += y;
    }
    for (const a of state.ap[ch]) {
      const len = Math.floor((a.n + ch * 23) * scale);
      let r = a.w - len;
      if (r < 0) r += a.buf.length;
      const b = a.buf[r];
      a.buf[a.w] = acc + b * 0.5;
      a.w = (a.w + 1) % a.buf.length;
      acc = b - acc;
    }
    (ch ? R : L)[i] = slowed[ch] * (1 - params.mix * 0.4) + acc * params.mix * 1.6;
  }
}`,
  },
  {
    name: 'Vinyl / Lo-Fi Cassette',
    type: 'effect',
    params: [
      { id: 'warmth', name: 'Warmth', min: 0, max: 1, default: 0.6, step: 0.01 },
      { id: 'wow', name: 'Wow / Flutter', min: 0, max: 1, default: 0.35, step: 0.01 },
      { id: 'crackle', name: 'Crackle', min: 0, max: 1, default: 0.3, step: 0.01 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1, step: 0.01 },
    ],
    code: `${BIQUAD}
${RANDOM}
${FOLLOW}
// warm tape: duller top end + gentle saturation; wow (slow) and flutter (fast)
// wobble the playback speed through a short modulated delay; crackle and hiss
// are made from random numbers, no samples needed.
if (!state.ready) {
  state.ready = true;
  state.line = [new Float32Array(4096), new Float32Array(4096)];
  state.w = 0;
  state.wowP = 0;
  state.flutP = 0;
  state.drift = 0;
  state.f = [filt(), filt(), filt()];
  state.pop = 0;
  state.hiss = [0, 0];
}
const lp = coeffs('lp', 14000 - params.warmth * 10500, 0.6);
const body = coeffs('pk', 180, 0.7, params.warmth * 3);
const crackHp = coeffs('hp', 1200, 0.7);
const drive = 1 + params.warmth * 2.5;
const L = output[0], R = output[1];
for (let i = 0; i < L.length; i++) {
  state.wowP += (2 * Math.PI * 0.55) / sampleRate;
  state.flutP += (2 * Math.PI * 6.5) / sampleRate;
  state.drift += (rnd() - 0.5) * 0.002 - state.drift * 0.0005;
  // delay in samples: 6 ms centre, up to ±2.5 ms wow and ±0.4 ms flutter
  const mod = (Math.sin(state.wowP) * 2.5 + Math.sin(state.flutP) * 0.4 + state.drift * 40) * params.wow;
  const d = (0.006 + mod / 1000) * sampleRate;
  // crackle: random clicks of random size, plus a soft hiss, only while music plays
  const playing = follow(Math.max(Math.abs(input[0][i]), Math.abs(input[1][i])));
  if (playing && rnd() < params.crackle * params.crackle * 0.0008) state.pop = (rnd() * 2 - 1) * (0.2 + rnd() * 0.6);
  const click = state.pop * playing;
  state.pop *= 0.55;
  for (let ch = 0; ch < 2; ch++) {
    const line = state.line[ch];
    line[state.w] = input[ch][i];
    let r = state.w - Math.max(2, d);
    if (r < 0) r += 4096;
    const a = Math.floor(r), fr = r - a;
    let y = line[a % 4096] * (1 - fr) + line[(a + 1) % 4096] * fr;
    y = (Math.tanh(y * drive) / drive) * (1 + params.warmth * 0.3); // saturates peaks, keeps quiet parts level
    y = run(body, state.f[0][ch], y);
    y = run(lp, state.f[1][ch], y);
    state.hiss[ch] = state.hiss[ch] * 0.7 + (rnd() * 2 - 1) * 0.3;
    const noise = run(crackHp, state.f[2][ch], click * (ch ? 0.9 : 1) + state.hiss[ch] * params.crackle * 0.02 * playing);
    y += noise * params.crackle;
    (ch ? R : L)[i] = input[ch][i] * (1 - params.mix) + y * params.mix;
  }
  state.w = (state.w + 1) % 4096;
}`,
  },
];

export const BLANK = {
  name: 'My plugin',
  type: 'effect',
  params: [{ id: 'amount', name: 'Amount', min: 0, max: 1, default: 0.5, step: 0.01 }],
  code: `// pass the sound through, scaled by "amount"
for (let ch = 0; ch < output.length; ch++) {
  const inp = input[ch] || input[0];
  for (let i = 0; i < output[ch].length; i++) output[ch][i] = inp ? inp[i] * params.amount : 0;
}`,
};

installFactoryPresets(null, TEMPLATES);
