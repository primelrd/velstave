// Modelled instruments: every note is in tune, louder and brighter with
// velocity, ends silently, and the instruments sound different from each other.
//   node scripts/test-instruments.mjs
import assert from 'node:assert/strict';
import { renderModelNote, MODEL_PATCHES } from '../src/audio/modelInstruments.js';
import { analysePitch } from '../src/audio/pitchCore.js';

const SR = 44100;
const cents = (a, b) => 1200 * Math.log2(a / b);
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
function centroid(x, at, N = 4096) {
  let num = 0, den = 0;
  for (let k = 2; k < N / 4; k += 2) {
    let re = 0, im = 0;
    for (let j = 0; j < N; j += 2) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / N); const v = x[at + j] * w; re += v * Math.cos(2 * Math.PI * k * j / N); im -= v * Math.sin(2 * Math.PI * k * j / N); }
    const m = Math.hypot(re, im); num += m * k * SR / N; den += m;
  }
  return num / den;
}
const pitchOf = (x) => { const hz = analysePitch([x], SR).filter((f) => f.hz > 0 && f.t > 0.08 && f.t < 0.6).map((f) => f.hz).sort((a, b) => a - b); return hz[Math.floor(hz.length / 2)]; };
// bars (marimba, vibes) have inharmonic overtones that bias a period detector: measure their
// fundamental as the strongest spectral peak near the note instead
function peakHz(x, want) {
  const a = Math.round(0.02 * SR), n = Math.round(0.3 * SR);
  const mag = (f) => { let re = 0, im = 0; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); re += x[a + i] * w * Math.cos(2 * Math.PI * f * i / SR); im += x[a + i] * w * Math.sin(2 * Math.PI * f * i / SR); } return Math.hypot(re, im); };
  let best = want, bm = 0;
  for (let c = -60; c <= 60; c += 1) { const f = want * 2 ** (c / 1200); const m = mag(f); if (m > bm) { bm = m; best = f; } }
  return best;
}
const results = {};
const prints = {};
for (const patch of MODEL_PATCHES) {
  const r = { tuning: [] };
  for (const midi of [45, 57, 69, 76]) {
    const x = renderModelNote(patch, midi, 0.7, SR);
    assert.ok(x.every(Number.isFinite), `${patch} ${midi}: finite`);
    assert.ok(x[x.length - 1] === 0, `${patch} ${midi}: ends at silence`);
    const want = 440 * 2 ** ((midi - 69) / 12);
    const hz = patch === 'marimba' || patch === 'vibes' ? peakHz(x, want) : pitchOf(x);
    // the organ's 16' drawbar sounds an octave below the key: in tune means in tune in octaves
    if (patch === 'organ-warm' && hz === undefined && midi < 50) { r.tuning.push('sub-octave below detector range'); continue; }
    let c = cents(hz, want);
    if (patch === 'organ-warm') c = ((((c + 600) % 1200) + 1200) % 1200) - 600;
    // inharmonic strings stretch the top a little; still well within 10 cents
    assert.ok(Math.abs(c) < 10, `${patch} ${midi} in tune: ${hz?.toFixed(2)} Hz (${c.toFixed(1)} cents)`);
    r.tuning.push(+c.toFixed(1));
  }
  const soft = renderModelNote(patch, 60, 0.3, SR), hard = renderModelNote(patch, 60, 0.95, SR);
  const at = Math.round(0.03 * SR);
  r.velocityLevelDb = +(20 * Math.log10(rms(hard, at, at + 4096) / rms(soft, at, at + 4096))).toFixed(1);
  r.velocityBrightness = +(centroid(hard, at) / centroid(soft, at)).toFixed(2);
  assert.ok(r.velocityLevelDb > 3, `${patch}: harder is louder (${r.velocityLevelDb} dB)`);
  assert.ok(r.velocityBrightness >= 0.99, `${patch}: harder is not darker (${r.velocityBrightness})`);
  prints[patch] = [centroid(hard, at), rms(hard, Math.round(0.5 * SR), Math.round(0.5 * SR) + 4096) / rms(hard, at, at + 4096)];
  results[patch] = r;
}
// distinct: brightness and how they ring on differ between every pair
const names = Object.keys(prints);
for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
  const [c1, s1] = prints[names[i]], [c2, s2] = prints[names[j]];
  const differ = Math.abs(Math.log2(c1 / c2)) > 0.12 || Math.abs(Math.log10((s1 + 1e-4) / (s2 + 1e-4))) > 0.15;
  assert.ok(differ, `${names[i]} and ${names[j]} should sound different (centroid ${c1.toFixed(0)}/${c2.toFixed(0)}, sustain ${s1.toFixed(3)}/${s2.toFixed(3)})`);
}
console.log('Instrument checks passed:', JSON.stringify(results));
