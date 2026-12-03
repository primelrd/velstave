// Note Sculpt on a known melody: three sung notes (A3 with vibrato, C4, E4)
// are found, then one is moved up a whole tone, one loses its vibrato and one
// is moved later in time. Pitch, vibrato, timing and the untouched parts are measured.
//   node scripts/test-note-sculpt.mjs
import assert from 'node:assert/strict';
import { pitchFrames, findNotes, renderSculpt, splitNote, mergeWithNext } from '../src/audio/noteSculpt.js';
import { analysePitch, hzToMidi } from '../src/audio/pitchCore.js';

const SR = 44100;
const melody = [
  { midi: 57, t0: 0.2, t1: 0.8, vib: 40 },
  { midi: 60, t0: 0.9, t1: 1.4, vib: 0 },
  { midi: 64, t0: 1.6, t1: 2.1, vib: 0 },
];
function sing() {
  const n = Math.round(2.4 * SR), src = new Float32Array(n), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const note = melody.find((m) => t >= m.t0 && t < m.t1);
    if (!note) { ph = 0; continue; }
    const f = 440 * 2 ** ((note.midi - 69 + (note.vib / 100) * Math.sin(2 * Math.PI * 5.5 * t)) / 12);
    ph += f / SR;
    if (ph >= 1) { ph -= 1; src[i] = 1; }
  }
  for (const [fc, bw, g] of [[700, 110, 1], [1220, 120, 0.5], [2600, 160, 0.25]]) {
    const r = Math.exp(-Math.PI * bw / SR), a1 = -2 * r * Math.cos(2 * Math.PI * fc / SR), a2 = r * r;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = (1 - r) * src[i] * g - a1 * y1 - a2 * y2; out[i] += y; y2 = y1; y1 = y; }
  }
  const pk = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return out.map((v) => (v / pk) * 0.4);
}
const voice = sing();
const frames = pitchFrames([voice], SR);
const notes = findNotes(frames);
assert.equal(notes.length, 3, `three notes found: ${JSON.stringify(notes.map((n) => [n.t0.toFixed(2), n.t1.toFixed(2), n.midi.toFixed(2)]))}`);
melody.forEach((m, i) => {
  assert.ok(Math.abs(notes[i].midi - m.midi) < 0.1, `note ${i + 1} is ${notes[i].midi}`);
  assert.ok(Math.abs(notes[i].t0 - m.t0) < 0.05 && Math.abs(notes[i].t1 - m.t1) < 0.06, `note ${i + 1} spans ${notes[i].t0}-${notes[i].t1}`);
});
const result = { notes: notes.map((n) => ({ midi: +n.midi.toFixed(2), from: +n.t0.toFixed(3), to: +n.t1.toFixed(3) })) };

const pitchIn = (x, a, b) => analysePitch([x], SR).filter((f) => f.hz > 0 && f.t > a && f.t < b).map((f) => hzToMidi(f.hz));
const med = (xs) => [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)];
const onset = (x, from) => { for (let i = Math.round(from * SR); i < x.length; i++) if (Math.abs(x[i]) > 0.05) return i / SR; return Infinity; };

const edited = notes.map((n, i) => ({ ...n, ...(i === 0 ? { vibrato: 0 } : i === 1 ? { shift: 2 } : { timeShift: 0.1 }) }));
const t0 = performance.now();
const [out] = renderSculpt([voice], SR, frames, edited);
result.renderRealtime = +((voice.length / SR) / ((performance.now() - t0) / 1000)).toFixed(1);
assert.equal(out.length, voice.length);
assert.ok(out.every(Number.isFinite));
// note 2 now D4
const n2 = med(pitchIn(out, 1.0, 1.3));
assert.ok(Math.abs(n2 - 62) < 0.1, `C4 moved up to D4: ${n2}`);
// note 1 lost its vibrato, kept its pitch
const v0 = pitchIn(voice, 0.35, 0.7), v1 = pitchIn(out, 0.35, 0.7);
const range = (xs) => Math.max(...xs) - Math.min(...xs);
assert.ok(range(v1) < range(v0) * 0.35, `vibrato removed: ${range(v0).toFixed(2)} -> ${range(v1).toFixed(2)} semitones`);
assert.ok(Math.abs(med(v1) - 57) < 0.1, `A3 stayed A3: ${med(v1)}`);
// note 3 starts 0.1 s later and keeps its pitch
const late = onset(out, 1.5) - onset(voice, 1.5);
assert.ok(Math.abs(late - 0.1) < 0.012, `E4 moved later by ${late.toFixed(3)} s`);
assert.ok(Math.abs(med(pitchIn(out, 1.8, 2.15)) - 64) < 0.1, 'E4 kept its pitch');
// with no edits the take comes back unchanged
const [same] = renderSculpt([voice], SR, frames, notes);
let err = 0, ref = 0;
for (let i = 0; i < voice.length; i++) { err += (same[i] - voice[i]) ** 2; ref += voice[i] ** 2; }
result.unchangedSnrDb = +(10 * Math.log10(ref / err)).toFixed(1);
assert.ok(result.unchangedSnrDb > 25, `no edits = the original (${result.unchangedSnrDb} dB)`);
Object.assign(result, { movedNoteMidi: +n2.toFixed(2), vibratoRange: [+range(v0).toFixed(2), +range(v1).toFixed(2)], timingMoveSeconds: +late.toFixed(3) });
// split: the first note (A3) cut at 0.5 s; only the second half goes up a whole tone
const split = splitNote(notes, notes[0].id, 0.5, frames);
assert.equal(split.length, 4, 'split makes two notes');
const [h1, h2] = split.filter((n) => n.t0 < 0.85);
assert.ok(Math.abs(h1.t1 - 0.5) < 1e-9 && Math.abs(h2.t0 - 0.5) < 1e-9 && Math.abs(h1.midi - 57) < 0.2 && Math.abs(h2.midi - 57) < 0.2, 'halves meet at the cut and keep A3');
assert.equal(splitNote(notes, notes[0].id, notes[0].t0 + 0.01, frames), null, 'too close to an end');
const [splitOut] = renderSculpt([voice], SR, frames, split.map((n) => (n.id === h2.id ? { ...n, shift: 2 } : n)));
const before = med(pitchIn(splitOut, 0.25, 0.45));
const after = med(pitchIn(splitOut, 0.58, 0.76));
assert.ok(Math.abs(before - 57) < 0.25 && Math.abs(after - 59) < 0.25, `only the second half moved (${before.toFixed(2)} -> ${after.toFixed(2)})`);
// merge: C4 and E4 become one note spanning both; splitting it again gives them back
const merged = mergeWithNext(notes, notes[1].id, frames);
assert.equal(merged.length, 2, 'merge makes one note');
const m = merged.find((n) => n.id === notes[1].id);
assert.ok(Math.abs(m.t0 - notes[1].t0) < 1e-9 && Math.abs(m.t1 - notes[2].t1) < 1e-9, 'merged note spans both');
assert.equal(mergeWithNext(notes, notes[2].id, frames), null, 'the last note has nothing after it');
const again = splitNote(merged, m.id, 1.5, frames).filter((n) => n.t0 > 0.85);
assert.ok(Math.abs(again[0].midi - 60) < 0.2 && Math.abs(again[1].midi - 64) < 0.2, `split back: ${again.map((n) => n.midi.toFixed(2))}`);
result.splitMerge = { splitHalves: [+before.toFixed(2), +after.toFixed(2)], mergedSpan: [+m.t0.toFixed(2), +m.t1.toFixed(2)] };
console.log('Note Sculpt checks passed:', JSON.stringify(result));
