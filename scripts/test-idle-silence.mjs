// Phantom-sound regression: no built-in effect may make sound from silence.
// Every effect template runs the way the AudioWorklet runner calls it, with
//  1. 20 s of pure digital silence in: the output must be exactly silent;
//  2. a 0.5 s tone, then 12 s of silence: the last 2 s must have died away;
// both with default settings and with every parameter at its maximum.
// This caught Vinyl / Lo-Fi Cassette (random crackle while stopped) and
// Party Bathroom (its "party next door" played forever; removed in 1.3.6).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMPLATES } from '../src/audio/pluginTemplates.js';
import { upgradeBuiltinPlugins, codeFingerprint } from '../src/audio/builtinUpgrades.js';

const ARGS = ['input', 'output', 'params', 'state', 'sampleRate', 'raw', 'INPUT', 'OUTPUT', 'PARAMS', 'STATE', 'SAMPLERATE', 'RAW'];
const SR = 44100;
const BLOCK = 128;

function run(tpl, params, seconds, source) {
  const fn = new Function(...ARGS, tpl.code);
  const raw = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, new Float32Array([v])]));
  const total = Math.ceil((SR * seconds) / BLOCK) * BLOCK;
  const out = new Float32Array(total);
  const state = {};
  for (let b = 0; b < total; b += BLOCK) {
    const block = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) block[i] = source(b + i);
    const inp = [block, block];
    const output = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    fn(inp, output, params, state, SR, raw, inp, output, params, state, SR, raw);
    for (let i = 0; i < BLOCK; i++) {
      out[b + i] = Math.max(Math.abs(output[0][i]), Math.abs(output[1][i]));
      if (!Number.isFinite(output[0][i]) || !Number.isFinite(output[1][i])) throw new Error(`${tpl.name}: non-finite sample at ${b + i}`);
    }
  }
  return out;
}
const peakOf = (a, from = 0) => { let p = 0; for (let i = from; i < a.length; i++) p = Math.max(p, a[i]); return p; };
const tone = (n) => (n < SR * 0.5 ? 0.3 * Math.sin((2 * Math.PI * 330 * n) / SR) : 0);

const results = [];
for (const tpl of TEMPLATES.filter((t) => t.type !== 'instrument')) {
  for (const [label, params] of [
    ['defaults', Object.fromEntries(tpl.params.map((p) => [p.id, p.default]))],
    ['maximum', Object.fromEntries(tpl.params.map((p) => [p.id, p.id === 'mix' ? 1 : p.max]))],
  ]) {
    const idle = run(tpl, { ...params }, 20, () => 0);
    const idlePeak = peakOf(idle);
    assert.ok(idlePeak < 1e-6, `${tpl.name} (${label}) makes sound from silence: peak ${idlePeak}`);
    const after = run(tpl, { ...params }, 12.5, tone);
    const tail = peakOf(after, after.length - SR * 2);
    const earlier = peakOf(after.subarray(SR * 2, SR * 4));
    if (label === 'defaults') assert.ok(tail < 1e-3, `${tpl.name} (${label}) is still sounding 10 s after the input stopped: peak ${tail}`);
    // at maximum, a huge reverb may still ring, but it must keep dying away
    else assert.ok(tail < 1e-3 || tail < earlier * 0.25, `${tpl.name} (${label}) is not dying away: ${earlier} -> ${tail}`);
    results.push(`${tpl.name} ${label}: idle ${idlePeak.toExponential(1)}, tail ${tail.toExponential(1)}`);
  }
}

// Projects carry their own copy of effect code: unmodified old copies of the
// two fixed effects are upgraded when a project opens; edited copies are kept.
const vinyl = TEMPLATES.find((t) => t.name === 'Vinyl / Lo-Fi Cassette');
const project = { tracks: [{ plugins: [
  { kind: 'custom', name: 'Vinyl / Lo-Fi Cassette', params: { crackle: 0.12 }, def: { name: 'Vinyl / Lo-Fi Cassette', type: 'effect', params: vinyl.params, code: 'OLD' } },
  { kind: 'custom', name: 'My crackle', params: {}, def: { name: 'Vinyl / Lo-Fi Cassette', type: 'effect', params: vinyl.params, code: '/* edited by me */' } },
] }] };
// pretend 'OLD' is the shipped version by fingerprint
const upgraded = upgradeBuiltinPlugins(project, { extraKnown: { 'Vinyl / Lo-Fi Cassette': [codeFingerprint('OLD')] } });
assert.equal(upgraded, 1, 'one plugin upgraded');
assert.equal(project.tracks[0].plugins[0].def.code, vinyl.code, 'shipped copy now has the fixed code');
assert.equal(project.tracks[0].plugins[0].params.crackle, 0.12, 'the musician\'s settings are kept');
assert.equal(project.tracks[0].plugins[1].def.code, '/* edited by me */', 'an edited copy is never replaced');
assert.equal(upgradeBuiltinPlugins(project), 0, 'running again changes nothing');

// Party Bathroom 1.3.6: no generated party bed or crowd. A song saved with the 1.3.5 copy is
// upgraded, keeps its settings (the old "bed" value is kept but unused), and the effect
// processes the real audio: tone in, a muffled tone out at the same pitch region; silence in,
// silence out.
const party = TEMPLATES.find((t) => t.name === 'Party Bathroom');
assert.deepEqual(party.params.map((p) => p.id), ['muffle', 'thump', 'tile', 'mix'], 'Party Bathroom has Wall Muffle, Bass Thump, Tile Echo and Mix only');
assert.ok(!/bed|kick|party clock|crowd/i.test(party.code.replace(/no generated/i, '')), 'no generated party in the code');
const old = JSON.parse(readFileSync(new URL('./fixtures/party-bathroom-1.3.5.json', import.meta.url), 'utf8')).def;
const song = { tracks: [{ plugins: [{ kind: 'custom', name: 'Party Bathroom', params: { muffle: 0.85, thump: 0.7, tile: 0.2, bed: 0.4, mix: 1 }, def: old }] }] };
assert.equal(upgradeBuiltinPlugins(song), 1, 'the 1.3.5 Party Bathroom is upgraded');
const up = song.tracks[0].plugins[0];
assert.equal(up.def.code, party.code, 'the upgraded copy has the new code');
assert.deepEqual(up.def.params.map((p) => p.id), ['muffle', 'thump', 'tile', 'mix'], 'and the new controls');
assert.equal(up.params.muffle, 0.85, 'settings are kept');
const settings = { muffle: 0.85, thump: 0.7, tile: 0.2, bed: 0.4, mix: 1 };
const steady = (n) => 0.3 * Math.sin((2 * Math.PI * 110 * n) / SR);
const through = run(party, { ...settings }, 2, steady);
assert.ok(peakOf(through, SR) > 0.02, `the real audio comes through: ${peakOf(through, SR)}`);
const oldOut = run({ name: 'old', code: old.code }, { ...settings }, 2, (n) => (n < SR * 0.05 ? steady(n) : 0));
const newOut = run(party, { ...settings }, 2, (n) => (n < SR * 0.05 ? steady(n) : 0));
// the old one kept a party going for 1.5 s after the music; the new one only rings briefly
assert.ok(peakOf(oldOut, SR * 0.5) > 0.01, `(the 1.3.5 copy generated sound after the input: ${peakOf(oldOut, SR * 0.5)})`);
assert.ok(peakOf(newOut, SR * 0.5) < 1e-3, `the 1.3.6 copy makes no sound of its own: ${peakOf(newOut, SR * 0.5)}`);

console.log(`Idle-silence checks passed for ${results.length / 2} effects (silence in -> silence out; tails die away); built-in effect upgrade keeps settings and edited code.`);
