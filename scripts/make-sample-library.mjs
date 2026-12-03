// Velstave's own sample library, made from nothing but maths: every sound is
// synthesised here with a fixed seed, so it can be rebuilt bit-for-bit and its
// origin is known. No recordings, no third-party samples.
// Writes public/library/<category>/<name>.wav and public/library/library.json
// (name, category, source, creator, licence, provenance, redistribution,
// attribution, format, duration, SHA-256 for each file).
//   node scripts/make-sample-library.mjs
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'library');
const SR = 44100;
const TAU = 2 * Math.PI;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
}
const buf = (sec) => new Float32Array(Math.round(sec * SR));
const lowpass = (x, hz) => { const k = 1 - Math.exp((-TAU * hz) / SR); let y = 0; for (let i = 0; i < x.length; i++) { y += k * (x[i] - y); x[i] = y; } return x; };
const highpass = (x, hz) => { const k = Math.exp((-TAU * hz) / SR); let px = 0, py = 0; for (let i = 0; i < x.length; i++) { const y = k * (py + x[i] - px); px = x[i]; py = y; x[i] = y; } return x; };
function bandpass(x, hz, q) {
  const w = (TAU * hz) / SR, al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = al / a0, b2 = -al / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const y = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
const env = (i, a, d) => (i < a ? i / a : Math.exp(-(i - a) / d));
const sat = (x, k) => x.map((v) => Math.tanh(v * k) / Math.tanh(k));
function finish(x, peak = 0.89) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  const fade = Math.min(x.length, 220);
  for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= i / fade; // ends at silence
  return x;
}

// ---------- recipes ----------
function kick({ f0 = 52, f1 = 160, drop = 0.045, decay = 0.35, click = 0.4, drive = 1.5, seed = 1, len = 0.7 }) {
  const r = rng(seed), x = buf(len);
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR, f = f0 + (f1 - f0) * Math.exp(-t / drop);
    ph += (TAU * f) / SR;
    x[i] = Math.sin(ph) * Math.exp(-t / decay) + (i < 300 ? r() * click * (1 - i / 300) : 0);
  }
  return finish(sat(x, drive));
}
function snare({ tone = 190, noise = 0.8, decay = 0.16, bright = 6000, seed = 2, len = 0.45, dust = 0 }) {
  const r = rng(seed), body = buf(len), n = buf(len);
  for (let i = 0; i < body.length; i++) { const t = i / SR; body[i] = (Math.sin(TAU * tone * t) + 0.5 * Math.sin(TAU * tone * 1.6 * t)) * Math.exp(-t / 0.06); n[i] = r() * Math.exp(-t / decay); }
  lowpass(n, bright); highpass(n, 1200);
  const x = body.map((v, i) => v * 0.6 + n[i] * noise * 1.4);
  if (dust) for (let i = 0; i < x.length; i++) x[i] = Math.round(x[i] * 64) / 64; // a little bit-loss for a dusty one
  return finish(sat(x, 1.3));
}
function clap({ seed = 3, spread = 0.011, decay = 0.12, tone = 1600, len = 0.4 }) {
  const r = rng(seed), x = buf(len);
  for (const off of [0, spread, spread * 2.1, spread * 3.4]) {
    const s0 = Math.round(off * SR);
    for (let i = s0; i < x.length; i++) x[i] += r() * Math.exp(-(i - s0) / SR / (off === spread * 3.4 ? decay : 0.006));
  }
  return finish(bandpass(x, tone, 0.9));
}
function hat({ open = false, seed = 4, tone = 8000, decay = 0.045, len = 0.3 }) {
  const r = rng(seed), x = buf(open ? 0.8 : len);
  // metallic: noise plus six square partials at inharmonic ratios
  const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    let m = 0;
    for (const q of ratios) m += Math.sign(Math.sin(TAU * 40 * q * 7 * t));
    x[i] = (r() * 0.7 + m * 0.05) * Math.exp(-t / (open ? 0.28 : decay));
  }
  return finish(highpass(bandpass(x, tone, 0.7), 5000));
}
function shaker({ seed = 5, len = 0.25 }) {
  const r = rng(seed), x = buf(len);
  for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = r() * Math.sin(Math.PI * Math.min(1, t / len)) ** 2; }
  return finish(highpass(lowpass(x, 11000), 4000), 0.6);
}
function perc({ hz = 420, seed = 6, decay = 0.09, body = 'wood', len = 0.4 }) {
  const r = rng(seed), x = buf(len);
  const modes = body === 'wood' ? [[1, 1], [2.57, 0.4], [4.1, 0.2]] : body === 'bell' ? [[1, 1], [2.76, 0.5], [5.4, 0.3], [8.9, 0.2]] : [[1, 1], [1.5, 0.6]];
  for (let i = 0; i < x.length; i++) { const t = i / SR; let v = 0; for (const [q, g] of modes) v += g * Math.sin(TAU * hz * q * t) * Math.exp(-t / (decay / q ** 0.5)); x[i] = v + (i < 120 ? r() * 0.3 : 0); }
  return finish(x);
}
function bass808({ hz = 49, decay = 0.9, drive = 2, glide = 0, len = 1.6 }) {
  const x = buf(len);
  let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / SR, f = hz * (1 + 1.3 * Math.exp(-t / 0.03)) * (glide ? 2 ** (-glide * Math.min(1, t / 0.3) / 12) : 1); ph += (TAU * f) / SR; x[i] = Math.sin(ph) * env(i, 30, decay * SR); }
  return finish(sat(x, drive));
}
function bassPluck({ hz = 55, seed = 7, len = 0.9 }) {
  const x = buf(len);
  let ph = 0, lp = 0;
  for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (TAU * hz) / SR; const saw = ((ph / TAU) % 1) * 2 - 1; const k = 1 - Math.exp((-TAU * (200 + 2500 * Math.exp(-t / 0.08))) / SR); lp += k * (saw - lp); x[i] = lp * Math.exp(-t / 0.4); }
  return finish(x);
}
function texture({ kind = 'vinyl', seed = 8, len = 4 }) {
  const r = rng(seed), x = buf(len);
  if (kind === 'vinyl') { for (let i = 0; i < x.length; i++) x[i] = r() * 0.05 + (r() > 0.9993 ? r() * 0.9 : 0); lowpass(x, 7000); }
  else if (kind === 'tape-hiss') { for (let i = 0; i < x.length; i++) x[i] = r() * 0.3; highpass(lowpass(x, 9000), 1500); }
  else if (kind === 'rain') { for (let i = 0; i < x.length; i++) x[i] = r() * 0.25 * (1 + 0.3 * Math.sin(i / SR * 0.7)) + (r() > 0.998 ? r() * 0.5 : 0); lowpass(x, 5000); highpass(x, 400); }
  return finish(x, 0.5);
}
function atmosphere({ notes = [57, 60, 64], seed = 9, len = 6, vowel = null }) {
  const r = rng(seed), x = buf(len);
  for (const m of notes) for (const det of [-6, 0, 7]) {
    const f = 440 * 2 ** ((m - 69) / 12 + det / 1200);
    let ph = r() * TAU;
    for (let i = 0; i < x.length; i++) { ph += (TAU * f) / SR; const saw = ((ph / TAU) % 1) * 2 - 1; x[i] += saw * 0.1; }
  }
  if (vowel) {
    // an original synthetic "ooh / aah" choir: the chord through vowel formants
    const formants = vowel === 'ooh' ? [[300, 6], [870, 8], [2240, 10]] : [[730, 6], [1090, 8], [2440, 10]];
    const copy = x.slice();
    x.fill(0);
    for (const [hz, q] of formants) { const b = bandpass(copy.slice(), hz, q); for (let i = 0; i < x.length; i++) x[i] += b[i]; }
  } else lowpass(x, 1800);
  for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / 1.2) * Math.min(1, (len - t) / 1.5); }
  return finish(x, 0.6);
}
function riser({ seed = 10, len = 4, down = false }) {
  const r = rng(seed), x = buf(len);
  let lp = 0, ph = 0;
  for (let i = 0; i < x.length; i++) {
    const p = i / x.length, q = down ? 1 - p : p;
    const k = 1 - Math.exp((-TAU * (300 + 9000 * q * q)) / SR);
    lp += k * (r() - lp);
    ph += (TAU * (110 + 880 * q * q)) / SR;
    x[i] = (lp * 0.8 + Math.sin(ph) * 0.25) * (down ? (1 - p) ** 1.5 : q ** 1.5);
  }
  return finish(x, 0.7);
}
function impact({ seed = 11, len = 3 }) {
  const r = rng(seed), x = buf(len);
  let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / SR; ph += (TAU * (40 + 80 * Math.exp(-t / 0.08))) / SR; x[i] = Math.sin(ph) * Math.exp(-t / 0.9) + r() * Math.exp(-t / 0.25) * 0.6; }
  return finish(sat(lowpass(x, 4000), 1.8));
}

const LIBRARY = [
  ['kicks', 'Dusty Kick', kick, { f0: 50, f1: 140, decay: 0.3, click: 0.25, drive: 1.3, seed: 11 }],
  ['kicks', 'Boom Bap Kick', kick, { f0: 55, f1: 180, decay: 0.32, click: 0.5, drive: 2, seed: 12 }],
  ['kicks', 'Soft Lo-fi Kick', kick, { f0: 48, f1: 110, decay: 0.25, click: 0.1, drive: 1.1, seed: 13 }],
  ['kicks', 'Punch Kick', kick, { f0: 58, f1: 230, drop: 0.03, decay: 0.22, click: 0.7, drive: 2.5, seed: 14 }],
  ['snares', 'Dusty Snare', snare, { tone: 185, decay: 0.15, bright: 5000, seed: 21, dust: 1 }],
  ['snares', 'Crack Snare', snare, { tone: 210, decay: 0.12, bright: 9000, seed: 22 }],
  ['snares', 'Rim Snare', snare, { tone: 330, noise: 0.4, decay: 0.07, bright: 7000, seed: 23 }],
  ['claps', 'Room Clap', clap, { seed: 31, decay: 0.16 }],
  ['claps', 'Tight Clap', clap, { seed: 32, spread: 0.008, decay: 0.08, tone: 1900 }],
  ['hats', 'Closed Hat', hat, { seed: 41, decay: 0.035 }],
  ['hats', 'Soft Hat', hat, { seed: 42, decay: 0.06, tone: 6500 }],
  ['hats', 'Open Hat', hat, { seed: 43, open: true }],
  ['shakers', 'Shaker', shaker, { seed: 51 }],
  ['shakers', 'Long Shaker', shaker, { seed: 52, len: 0.45 }],
  ['percussion', 'Wood Block', perc, { hz: 820, seed: 61, decay: 0.05 }],
  ['percussion', 'Low Tom', perc, { hz: 110, seed: 62, decay: 0.25, body: 'drum' }],
  ['percussion', 'Cowbell', perc, { hz: 560, seed: 63, decay: 0.18, body: 'bell' }],
  ['percussion', 'Rim Click', perc, { hz: 1700, seed: 64, decay: 0.02 }],
  ['808s', '808 Long', bass808, { hz: 49, decay: 1.1, drive: 2 }],
  ['808s', '808 Short', bass808, { hz: 55, decay: 0.45, drive: 2.5, len: 0.9 }],
  ['808s', '808 Glide Down', bass808, { hz: 55, decay: 1, drive: 2, glide: 5 }],
  ['bass', 'Pluck Bass A', bassPluck, { hz: 55 }],
  ['bass', 'Pluck Bass E', bassPluck, { hz: 41.2, seed: 72 }],
  ['textures', 'Vinyl Crackle', texture, { kind: 'vinyl', seed: 81 }],
  ['textures', 'Tape Hiss', texture, { kind: 'tape-hiss', seed: 82 }],
  ['textures', 'Rain Window', texture, { kind: 'rain', seed: 83 }],
  ['atmospheres', 'Warm Pad A Minor', atmosphere, { notes: [57, 60, 64], seed: 91 }],
  ['atmospheres', 'Night Pad F Major 7', atmosphere, { notes: [53, 57, 60, 64], seed: 92 }],
  ['vocal textures', 'Synthetic Ooh Choir', atmosphere, { notes: [57, 64], seed: 93, vowel: 'ooh' }],
  ['vocal textures', 'Synthetic Aah Choir', atmosphere, { notes: [60, 67], seed: 94, vowel: 'aah' }],
  ['transitions', 'Noise Riser', riser, { seed: 101 }],
  ['transitions', 'Down Sweep', riser, { seed: 102, down: true, len: 2.5 }],
  ['impacts', 'Sub Impact', impact, { seed: 111 }],
];

function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}

rmSync(outDir, { recursive: true, force: true });
const manifest = {
  name: 'Velstave Sound Library',
  version: 1,
  generator: 'scripts/make-sample-library.mjs',
  licence: 'CC0-1.0 (Velstave original sounds; no rights reserved)',
  note: 'Every sound is synthesised by the script above from fixed seeds. No recordings or third-party samples are used.',
  sounds: [],
};
for (const [category, name, fn, params] of LIBRARY) {
  const x = fn(params);
  const file = `${category.replace(/\s+/g, '-')}/${name.replace(/[^\w]+/g, '-').toLowerCase()}.wav`;
  const bytes = wav(x);
  mkdirSync(path.join(outDir, path.dirname(file)), { recursive: true });
  writeFileSync(path.join(outDir, file), bytes);
  manifest.sounds.push({
    file, name, category,
    source: 'Velstave sound generator',
    creator: 'Velstave (synthesised)',
    licence: 'CC0-1.0',
    provenance: `${fn.name}(${JSON.stringify(params)}) in scripts/make-sample-library.mjs`,
    redistribution: 'yes',
    attribution: 'not required',
    format: 'WAV PCM 16-bit, 44.1 kHz, mono',
    durationSec: +(x.length / SR).toFixed(3),
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
}
writeFileSync(path.join(outDir, 'library.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${manifest.sounds.length} sounds (${(manifest.sounds.reduce((s, x) => s + x.bytes, 0) / 1e6).toFixed(1)} MB) to public/library`);
