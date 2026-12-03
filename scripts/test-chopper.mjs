// Sample chopper: hits are found where they are, slices map to keys from the
// root upward, and the library manifest documents every sound it ships.
//   node scripts/test-chopper.mjs
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { detectOnsets } from '../src/audio/onsets.js';
import { samplerNote } from '../src/audio/instruments.js';

const SR = 44100;
const times = [0.1, 0.42, 0.61, 1.05];
const x = new Float32Array(Math.round(1.5 * SR));
for (const [k, t0] of times.entries()) for (let i = 0; i < 6000; i++) x[Math.round(t0 * SR) + i] += (k % 2 ? 0.3 : 0.6) * Math.sin(2 * Math.PI * (k % 2 ? 900 : 120) * i / SR) * Math.exp(-i / 1500);
for (let i = 0; i < x.length; i++) x[i] += (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.002; // a little noise floor
const found = detectOnsets([x], SR);
assert.equal(found.length, times.length, `found ${found.map((t) => t.toFixed(3))}`);
found.forEach((t, i) => assert.ok(Math.abs(t - times[i]) < 0.012, `hit ${i + 1} at ${t.toFixed(3)} (want ${times[i]})`));

const s = { root: 60, start: 0, end: 1, slices: found.slice(1).map((t) => t / 1.5), chop: true, pitch: 0 };
const first = samplerNote(s, 60), third = samplerNote(s, 62);
assert.ok(first.settings.start === 0 && Math.abs(first.settings.end - found[1] / 1.5) < 1e-9 && first.rate === 1, 'the root key plays slice 1');
assert.ok(Math.abs(third.settings.start - found[2] / 1.5) < 1e-9 && Math.abs(third.settings.end - found[3] / 1.5) < 1e-9, 'root + 2 plays slice 3');
assert.equal(samplerNote(s, 59), null, 'below the root: nothing');
assert.equal(samplerNote(s, 64), null, 'past the last slice: nothing');
assert.ok(Math.abs(samplerNote({ ...s, chop: false }, 72).rate - 2) < 1e-9, 'without chop the sample is transposed as before');

// the library: every file listed exists, matches its checksum and says where it came from
const lib = JSON.parse(readFileSync(new URL('../public/library/library.json', import.meta.url)));
for (const snd of lib.sounds) {
  const f = new URL(`../public/library/${snd.file}`, import.meta.url);
  assert.ok(existsSync(f), `${snd.file} exists`);
  assert.equal(createHash('sha256').update(readFileSync(f)).digest('hex'), snd.sha256, `${snd.file} checksum`);
  for (const k of ['source', 'creator', 'licence', 'provenance', 'redistribution', 'attribution', 'format']) assert.ok(snd[k], `${snd.file} has ${k}`);
}
console.log(`Chopper and library checks passed: hits ${found.map((t) => t.toFixed(3)).join(', ')}; ${lib.sounds.length} library sounds verified.`);
