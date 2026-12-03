// The maths behind the Tuner, Stereo Analyzer and Dynamic EQ, checked on
// known signals: a tuner reading of 440 / 446 / 82.4 Hz (with harmonics),
// stereo statistics of mono, one-sided, wide and out-of-phase signals, and the
// dynamic band's gain law and drawn curve.
//   node scripts/test-pro-tools.mjs
import assert from 'node:assert/strict';
import { detectPitch, noteOf, stereoStats, dynamicGain, peakingResponse } from '../src/audio/proEffects.js';

const SR = 48000;
const tone = (hz, n = 4096, harmonics = [1]) => Float32Array.from({ length: n }, (_, i) => harmonics.reduce((s, a, k) => s + a * Math.sin((2 * Math.PI * hz * (k + 1) * i) / SR), 0) * 0.3);
const r = {};
for (const [hz, note, cents] of [[440, 'A4', 0], [446, 'A4', 23.4], [261.63, 'C4', 0], [82.41, 'E2', 0]]) {
  const p = detectPitch(tone(hz, 4096, [1, 0.6, 0.4, 0.3]), SR);
  const n = noteOf(p.hz);
  assert.equal(`${n.name}${n.octave}`, note, `${hz} Hz read as ${n.name}${n.octave}`);
  assert.ok(Math.abs(n.cents - cents) < 1.5, `${hz} Hz is ${n.cents} cents (want ${cents})`);
  r[hz] = `${n.name}${n.octave} ${n.cents >= 0 ? '+' : ''}${n.cents}¢`;
}
assert.equal(noteOf(432, 432).cents, 0, 'reference pitch is honoured');
assert.equal(detectPitch(new Float32Array(4096), SR), null, 'silence has no pitch');
assert.equal(detectPitch(Float32Array.from({ length: 4096 }, () => Math.random() - 0.5), SR), null, 'noise has no pitch');

const L = tone(300), R = tone(300);
assert.ok(Math.abs(stereoStats(L, R).correlation - 1) < 1e-6 && stereoStats(L, R).width < 1e-6, 'mono');
assert.ok(stereoStats(L, R.map((v) => -v)).correlation < -0.999, 'out of phase');
assert.ok(stereoStats(new Float32Array(4096), R).balanceDb > 60, 'right only');
const wide = stereoStats(tone(300), tone(457));
assert.ok(Math.abs(wide.correlation) < 0.1 && wide.width > 0.6, `unrelated channels are wide: ${JSON.stringify(wide)}`);

assert.equal(dynamicGain(-40, -30, 4, 6), -0, 'below threshold: no cut');
assert.equal(dynamicGain(-22, -30, 4, 12), -6, '8 dB over at 4:1 cuts 6 dB');
assert.equal(dynamicGain(0, -30, 4, 6), -6, 'never past max cut');
assert.ok(Math.abs(peakingResponse(1000, 1000, 1, -6) + 6) < 0.01 && Math.abs(peakingResponse(50, 1000, 1, -6)) < 0.1, 'drawn curve');
console.log('Pro tools checks passed:', JSON.stringify(r));
