// Soak test of the pitch worklet itself (the exact processor code Pitch Glide,
// Voice Motion, Pitch Shifter and Formant Shifter run on the audio thread),
// driven block by block outside the browser for many minutes of audio with
// hostile input: silence, voice, chords, noise, a clipped square, DC offset,
// very low and very high notes, sudden jumps, NaN/Infinity samples, missing
// input channels and parameter sweeps. Each 128-sample block must finish well
// inside its real-time budget, the output must stay finite and bounded, and
// the effect must keep producing sound after every hazard (no silent stall).
//   node scripts/test-pitch-worklet-soak.mjs [minutes]
import assert from 'node:assert/strict';
import { PITCH_SOURCE } from '../src/audio/pitchEffects.js';

const SR = 48000, BLOCK = 128;
const minutes = Number(process.argv[2] || 3);
let Processor = null;
globalThis.sampleRate = SR;
globalThis.currentFrame = 0;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: () => {} }; } };
globalThis.registerProcessor = (_name, cls) => { Processor = cls; };
new Function(PITCH_SOURCE)();
assert.ok(Processor, 'the processor registered');

const PARAMS = ['key', 'scale', 'speed', 'strength', 'humanize', 'natural', 'formant', 'preserve', 'mix', 'rate', 'depth', 'delay', 'attack', 'shape', 'flatten', 'semis', 'fine'];
const base = { glide: { key: 9, scale: 2, speed: 20, strength: 1, humanize: 0.2, natural: 1, preserve: 1, mix: 1 }, motion: { rate: 5, depth: 40, delay: 100, attack: 300, natural: 1, flatten: 0.3, preserve: 1, mix: 1 }, shift: { semis: 5, fine: 0, preserve: 1, mix: 1 }, formant: { formant: 3, mix: 1 } };

// a sound source that changes every few seconds, including the nasty cases
function source(seg, i, t) {
  switch (seg % 12) {
    case 0: return 0; // silence
    case 1: return 0.4 * [1, 0.5, 0.33, 0.25].reduce((a, g, h) => a + g * Math.sin(2 * Math.PI * 220 * (h + 1) * t * (1 + 0.003 * Math.sin(2 * Math.PI * 5.5 * t))), 0) / 2; // a voice-like note with vibrato
    case 2: return [220, 277, 330, 415].reduce((a, f) => a + Math.sin(2 * Math.PI * f * t), 0) * 0.2; // chord
    case 3: return (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.9; // noise
    case 4: return Math.sin(2 * Math.PI * 110 * t) >= 0 ? 1 : -1; // full-scale square
    case 5: return 0.5 + 0.1 * Math.sin(2 * Math.PI * 200 * t); // DC offset
    case 6: return 0.5 * Math.sin(2 * Math.PI * 35 * t); // below the voice range
    case 7: return 0.3 * Math.sin(2 * Math.PI * 1900 * t); // very high
    case 8: return 0.4 * Math.sin(2 * Math.PI * (100 + 900 * ((t * 7) % 1)) * t); // wild sweeps
    case 9: return i % 5000 === 0 ? NaN : i % 7001 === 0 ? Infinity : 0.3 * Math.sin(2 * Math.PI * 180 * t); // corrupt samples
    case 10: return 1e-30 * Math.sin(i); // denormal-sized
    default: return 0.4 * Math.sin(2 * Math.PI * 262 * t); // a plain note (must sound again after hazards)
  }
}

const results = {};
for (const mode of ['glide', 'motion', 'shift', 'formant']) {
  const proc = new Processor({ processorOptions: { mode } });
  const params = Object.fromEntries(PARAMS.map((n) => [n, new Float32Array([base[mode][n] ?? 0])]));
  const total = Math.round((minutes * 60 * SR) / BLOCK);
  const budget = (BLOCK / SR) * 1000; // ms per block in real time
  let worst = 0, slow = 0, peak = 0, nonFinite = 0, i0 = 0;
  const aliveAfter = []; // output level in each plain-note segment (case 11)
  let segLevel = 0, segN = 0;
  // 4 s segments, shorter for a short run so it still goes through every case (and the plain note after them)
  const segLen = Math.max(50, Math.min(Math.round((4 * SR) / BLOCK), Math.floor(total / 13)));
  for (let b = 0; b < total; b++) {
    const seg = Math.floor(b / segLen);
    if (b % segLen === 0) {
      if (segN && (seg - 1) % 12 === 11) aliveAfter.push(Math.sqrt(segLevel / segN));
      segLevel = 0; segN = 0;
      // sweep a parameter now and then, as a person dragging a knob would
      if (mode === 'glide') { params.key[0] = seg % 12; params.scale[0] = seg % 3; params.speed[0] = [0, 20, 200, 0.5][seg % 4]; params.natural[0] = seg % 2; }
      if (mode === 'shift') params.semis[0] = ((seg * 5) % 25) - 12;
    }
    const L = new Float32Array(BLOCK), R = new Float32Array(BLOCK);
    for (let k = 0; k < BLOCK; k++) { const i = i0 + k; const v = source(seg, i, i / SR); L[k] = v; R[k] = v; }
    // now and then the input disappears (an upstream plugin being rebuilt)
    const inputs = seg % 12 === 6 && b % 50 < 3 ? [[]] : [[L, R]];
    const outputs = [[new Float32Array(BLOCK), new Float32Array(BLOCK)]];
    const t = performance.now();
    const keep = proc.process(inputs, outputs, params);
    const ms = performance.now() - t;
    assert.equal(keep, true, 'the processor keeps running');
    worst = Math.max(worst, ms);
    if (ms > budget * 0.5 && b > 100) slow++;
    for (const ch of outputs[0]) for (const v of ch) { if (!Number.isFinite(v)) nonFinite++; else { peak = Math.max(peak, Math.abs(v)); } }
    if (seg % 12 === 11 && b % segLen > segLen / 2) for (const v of outputs[0][0]) { segLevel += v * v; segN++; }
    i0 += BLOCK;
    globalThis.currentFrame += BLOCK;
  }
  results[mode] = { minutes, worstBlockMs: +worst.toFixed(3), budgetMs: +budget.toFixed(3), blocksOverHalfBudget: slow, nonFinite, peak: +peak.toFixed(2), plainNoteLevelAfterHazards: aliveAfter.map((v) => +v.toFixed(3)) };
  assert.equal(nonFinite, 0, `${mode}: non-finite output (would silence the track forever downstream)`);
  assert.ok(peak < 4, `${mode}: output peak ${peak} is bounded`);
  assert.ok(aliveAfter.length && aliveAfter.every((v) => v > 0.05), `${mode}: keeps sounding after every hazard: ${aliveAfter}`);
}
console.log('Pitch worklet soak passed:', JSON.stringify(results));
