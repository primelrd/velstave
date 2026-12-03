// Pitch engine checks with known signals: a 220 Hz glottal-pulse "vowel"
// (pulse train through three formant resonators) is detected, shifted by
// whole semitones and formant-shifted; pitch, timing, formants, level,
// silence and speed are measured.
//   node scripts/test-pitch.mjs
import assert from 'node:assert/strict';
import { analysePitch, renderPsola, hzToMidi, nearestScaleNote, Psola, primeLatency } from '../src/audio/pitchCore.js';

const SR = 48000;
const cents = (a, b) => 1200 * Math.log2(a / b);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** A sung "ah": pulses at f0 through resonators at 700, 1220 and 2600 Hz. */
function vowel(f0, seconds, { start = 0.2, amp = 0.4, vibrato = 0 } = {}) {
  const n = Math.round(seconds * SR);
  const src = new Float32Array(n);
  let phase = 0;
  for (let i = Math.round(start * SR); i < n; i++) {
    const t = i / SR;
    const f = f0 * 2 ** ((vibrato * Math.sin(2 * Math.PI * 5.5 * t)) / 1200);
    phase += f / SR;
    if (phase >= 1) { phase -= 1; src[i] = 1; }
  }
  const out = new Float32Array(n);
  for (const [fc, bw, g] of [[700, 110, 1], [1220, 120, 0.5], [2600, 160, 0.25]]) {
    const r = Math.exp((-Math.PI * bw) / SR);
    const a1 = -2 * r * Math.cos((2 * Math.PI * fc) / SR);
    const a2 = r * r;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const y = (1 - r) * src[i] * g - a1 * y1 - a2 * y2;
      out[i] += y; y2 = y1; y1 = y;
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= amp / peak;
  return out;
}

const voicedHz = (sig, from = 0.35, to = Infinity) => median(analysePitch([sig], SR).filter((f) => f.hz > 0 && f.t > from && f.t < to).map((f) => f.hz));

/** Magnitude-weighted mean frequency (100 Hz - 5 kHz) of a 4096-sample stretch: where the formants sit. */
function centroid(sig, at = 0.6) {
  const N = 4096, s0 = Math.round(at * SR);
  let num = 0, den = 0;
  for (let k = Math.round((100 * N) / SR); k < Math.round((5000 * N) / SR); k++) {
    let re = 0, im = 0;
    for (let j = 0; j < N; j++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / N);
      const v = sig[s0 + j] * w, a = (2 * Math.PI * k * j) / N;
      re += v * Math.cos(a); im -= v * Math.sin(a);
    }
    const m = Math.hypot(re, im);
    num += m * ((k * SR) / N); den += m;
  }
  return num / den;
}
const rms = (x, a, b) => { let s = 0; for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) s += x[i] * x[i]; return Math.sqrt(s / (Math.round(b * SR) - Math.round(a * SR))); };
const onset = (x) => { for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 0.02) return i / SR; return Infinity; };

const results = {};
const input = vowel(220, 1.4);

// 1. detection
const detected = voicedHz(input);
assert.ok(Math.abs(cents(detected, 220)) < 3, `220 Hz detected as ${detected}`);
results.detectedHz = +detected.toFixed(2);
for (const f of [90, 440, 800]) {
  const hz = voicedHz(vowel(f, 1));
  assert.ok(Math.abs(cents(hz, f)) < 5, `${f} Hz detected as ${hz}`);
}

// 2. shifting: pitch moves, timing / level / formants stay
const t0 = performance.now();
for (const semis of [3, 7, -3, -7]) {
  const ratio = 2 ** (semis / 12);
  const out = renderPsola([input], SR, { control: () => ({ ratio, formant: 1 }) })[0];
  assert.equal(out.length, input.length, 'length unchanged');
  assert.ok(out.every(Number.isFinite), 'no non-finite samples');
  const hz = voicedHz(out);
  assert.ok(Math.abs(cents(hz, 220 * ratio)) < 6, `${semis} semitones gave ${hz} Hz (want ${(220 * ratio).toFixed(1)})`);
  assert.ok(Math.abs(onset(out) - onset(input)) < 0.006, `onset moved from ${onset(input)} to ${onset(out)}`);
  const level = 20 * Math.log10(rms(out, 0.4, 1.2) / rms(input, 0.4, 1.2));
  assert.ok(Math.abs(level) < 3, `${semis} semitones changed level by ${level} dB`);
  const c0 = centroid(input), c1 = centroid(out);
  // resampling would move the centroid by the whole pitch ratio; PSOLA keeps it near
  // (some movement is unavoidable: the new harmonics sample the same envelope elsewhere)
  assert.ok(Math.abs(Math.log2(c1 / c0)) < Math.abs(Math.log2(ratio)) * 0.55, `${semis} st: formant centroid ${c0.toFixed(0)} -> ${c1.toFixed(0)} Hz`);
  results[`shift${semis > 0 ? '+' : ''}${semis}`] = { hz: +hz.toFixed(2), errorCents: +cents(hz, 220 * ratio).toFixed(2), levelDb: +level.toFixed(2), centroid: [Math.round(c0), Math.round(c1)] };
}
const seconds = (performance.now() - t0) / 1000;
results.realtimeFactor = +((4 * input.length) / SR / seconds).toFixed(1);
assert.ok(results.realtimeFactor > 5, `pitch shifting runs ${results.realtimeFactor}x realtime`);

// 3. formant shift alone: pitch stays, formants move up
const fs = renderPsola([input], SR, { control: () => ({ ratio: 1, formant: 1.26 }) })[0];
const fsHz = voicedHz(fs);
assert.ok(Math.abs(cents(fsHz, 220)) < 6, `formant shift kept pitch: ${fsHz}`);
const lift = centroid(fs) / centroid(input);
assert.ok(lift > 1.1, `formant shift +4 st moved the centroid by x${lift.toFixed(3)}`);
results.formantShift = { hz: +fsHz.toFixed(2), centroidRatio: +lift.toFixed(3) };

// 4. ratio 1 is (nearly) transparent, silence stays exactly silent, no clicks
const same = renderPsola([input], SR, { control: () => ({ ratio: 1, formant: 1 }) })[0];
let err = 0;
for (let i = Math.round(0.3 * SR); i < Math.round(1.3 * SR); i++) err += (same[i] - input[i]) ** 2;
const snr = 10 * Math.log10(rms(input, 0.3, 1.3) ** 2 * SR / err);
assert.ok(snr > 20, `ratio 1 reproduces the input (SNR ${snr.toFixed(1)} dB)`);
results.unityShiftSnrDb = +snr.toFixed(1);
const silent = renderPsola([new Float32Array(SR)], SR, { control: () => ({ ratio: 1.5, formant: 1.2 }) })[0];
assert.ok(silent.every((v) => v === 0), 'silence in, silence out');
const shifted = renderPsola([input], SR, { control: () => ({ ratio: 2 ** (5 / 12), formant: 1 }) })[0];
let jump = 0;
for (let i = Math.round(0.3 * SR); i < Math.round(1.3 * SR); i++) jump = Math.max(jump, Math.abs(shifted[i] - shifted[i - 1]));
let inJump = 0;
for (let i = Math.round(0.3 * SR); i < Math.round(1.3 * SR); i++) inJump = Math.max(inJump, Math.abs(input[i] - input[i - 1]));
assert.ok(jump < inJump * 2.5, `largest step ${jump.toFixed(3)} vs input ${inJump.toFixed(3)} (clicks?)`);
results.maxStep = [+inJump.toFixed(3), +jump.toFixed(3)];

// 5. pitch-correction behaviour: a flat note (25 cents low) lands on the scale note; vibrato is followed
const flat = vowel(220 * 2 ** (-25 / 1200), 1.4);
const tuned = renderPsola([flat], SR, { control: (t, f0) => { const m = hzToMidi(f0); return { ratio: 2 ** ((nearestScaleNote(m, 9, 2) - m) / 12), formant: 1 }; } })[0];
const tunedHz = voicedHz(tuned);
assert.ok(Math.abs(cents(tunedHz, 220)) < 6, `flat A3 corrected to ${tunedHz}`);
results.autotuneFlat25c = +tunedHz.toFixed(2);

// 6. the streaming engine (as in the worklet) gives the same pitch with 128-sample blocks
const p = new Psola(SR, 2);
primeLatency(p);
p.control = () => ({ ratio: 2 ** (2 / 12), formant: 1 });
const live = new Float32Array(input.length);
const L = [new Float32Array(128), new Float32Array(128)];
for (let i = 0; i + 128 <= input.length; i += 128) {
  const blk = input.subarray(i, i + 128);
  p.write([blk, blk], 128);
  p.read(L, 128);
  live.set(L[0], i);
}
const liveHz = voicedHz(live.subarray(p.D), 0.35, 1.1);
assert.ok(Math.abs(cents(liveHz, 220 * 2 ** (2 / 12))) < 6, `streaming +2 st gave ${liveHz}`);
results.latencyMs = +((p.D / SR) * 1000).toFixed(1);

console.log('Pitch engine checks passed:', JSON.stringify(results));

// 7. the worklet source on its own (as the audio thread sees it) builds and shifts pitch
const { PITCH_SOURCE } = await import('../src/audio/pitchEffects.js');
const vm = await import('node:vm');
const registered = {};
const sandbox = { sampleRate: SR, currentFrame: 0, registerProcessor: (name, cls) => (registered[name] = cls) };
sandbox.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => (sandbox.lastMessage = m) }; } };
vm.runInNewContext(PITCH_SOURCE, sandbox);
const Proc = registered['slatewave-pitch'];
assert.ok(Proc, 'worklet registers slatewave-pitch');
const proc = new Proc({ processorOptions: { mode: 'shift' } });
const prm = Object.fromEntries(Proc.parameterDescriptors.map((d) => [d.name, new Float32Array([0])]));
prm.semis[0] = 3; prm.mix[0] = 1; prm.preserve[0] = 1;
const wl = new Float32Array(input.length);
for (let i = 0; i + 128 <= input.length; i += 128) {
  const o = [new Float32Array(128), new Float32Array(128)];
  proc.process([[input.subarray(i, i + 128), input.subarray(i, i + 128)]], [o], prm);
  sandbox.currentFrame += 128;
  wl.set(o[0], i);
}
const wlHz = voicedHz(wl.subarray(proc.p.D), 0.35, 1.1);
assert.ok(Math.abs(cents(wlHz, 220 * 2 ** (3 / 12))) < 6, `worklet +3 st gave ${wlHz}`);
assert.ok(sandbox.lastMessage && 'voiced' in sandbox.lastMessage, 'worklet reports what it hears');
console.log('Worklet source checks passed:', JSON.stringify({ workletHz: +wlHz.toFixed(2), report: sandbox.lastMessage }));
