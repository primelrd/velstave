import assert from 'node:assert/strict';
import { PerformanceNotes, performancePitches } from '../src/studio/performanceNotes.js';
import { GENRE_PATTERNS, genrePattern } from '../src/studio/drumPatterns.js';

assert.deepEqual(performancePitches(61, { scale: 'major', root: 0 }), [62]);
assert.deepEqual(performancePitches(61, { scale: 'minor', root: 2 }), [62]);
assert.deepEqual(performancePitches(60, { chord: 'major' }), [60, 64, 67]);
assert.deepEqual(performancePitches(60, { chord: 'minor' }), [60, 63, 67]);
assert.deepEqual(performancePitches(127, { chord: 'major' }), [127]);
for (let root = 0; root < 12; root++) for (let pitch = 0; pitch < 128; pitch++) {
  for (const n of performancePitches(pitch, { root, scale: 'major', chord: 'major' })) {
    assert.ok(n >= 0 && n <= 127);
    assert.ok([0, 2, 4, 5, 7, 9, 11].includes(((n - root) % 12 + 12) % 12));
  }
}

const events = [];
const engine = { noteOn: (track, pitch, velocity) => events.push(['on', track.id, pitch, velocity]), noteOff: (track, pitch) => events.push(['off', track.id, pitch]) };
let settings = { chord: 'major', velocity: 0.4 };
const player = new PerformanceNotes(engine, () => settings);
const track = { id: 'keys' };
player.press('a', track, 60);
assert.deepEqual(events, [['on', 'keys', 60, 0.4], ['on', 'keys', 64, 0.4], ['on', 'keys', 67, 0.4]]);
player.press('a', track, 72);
assert.equal(events.length, 3, 'Key repeats do not create voices');
settings = { chord: 'minor', velocity: 1 };
player.setSustain(true, 'switch');
player.setSustain(true, 'midi-port-1');
player.release('a');
assert.equal(events.length, 3, 'Pedal holds the original major chord');
player.setSustain(false, 'switch');
assert.equal(events.length, 3, 'Independent MIDI pedal still holds notes');
player.setSustain(false, 'midi-port-1');
assert.deepEqual(events.slice(-3), [['off', 'keys', 60], ['off', 'keys', 64], ['off', 'keys', 67]], 'Release retains original chord after settings change');

settings = { chord: 'fifth' };
player.press('one', track, 60, 0.2);
player.press('two', track, 67, 0.9);
const before = events.length;
player.release('one');
assert.deepEqual(events.slice(before), [['off', 'keys', 60]], 'Shared chord tones stay held by the second key');
player.releaseAll();
assert.deepEqual(events.slice(-2), [['off', 'keys', 67], ['off', 'keys', 74]]);
assert.equal(player.counts.size, 0);
assert.equal(player.notes.size, 0);
assert.equal(player.deferred.size, 0);

// Different input surfaces share engine voices, even while one holds a pedal.
settings = { chord: 'off' };
const midi = new PerformanceNotes(engine, () => settings);
const visual = new PerformanceNotes(engine, () => settings);
const beforeInputs = events.length;
player.press('typing:a', track, 60);
midi.press('port:60', track, 60, 0.5);
visual.press('pointer:1', track, 60);
assert.equal(events.length, beforeInputs + 1, 'Overlapping input surfaces share one engine voice');
player.release('typing:a');
assert.equal(events.length, beforeInputs + 1, 'Typing release cannot stop a MIDI or visual note');
midi.setSustain(true, 'pedal');
midi.release('port:60');
visual.releaseAll();
assert.equal(events.length, beforeInputs + 1, 'MIDI sustain survives visual keyboard cleanup');
midi.setSustain(false, 'pedal');
assert.deepEqual(events.at(-1), ['off', 'keys', 60]);
assert.equal(events.length, beforeInputs + 2, 'The final input release stops the engine voice exactly once');
player.releaseAll(); midi.releaseAll(); visual.releaseAll();
assert.equal(player.owners.size, 0, 'Shared note ownership is fully cleared');

for (const name of Object.keys(GENRE_PATTERNS)) for (const [steps, barSteps] of [[16, 16], [32, 16], [12, 12], [24, 12]]) {
  const pattern = genrePattern(name, steps, barSteps);
  for (const row of Object.keys(pattern.rows)) {
    assert.equal(pattern.rows[row].length, steps);
    assert.equal(pattern.rolls[row].length, steps);
    assert.ok(pattern.rows[row].every((v) => [0, 1, 2].includes(v)));
    assert.ok(pattern.rolls[row].every((v) => [1, 2, 3, 4].includes(v)));
  }
  if (name === 'Empty') assert.ok(Object.values(pattern.rows).every((r) => r.every((v) => v === 0)), 'Empty clears every row');
  else assert.ok(pattern.rows.kick.some(Boolean), `${name} has a kick pattern`);
  assert.ok(pattern.swing >= 0 && pattern.swing <= 0.75);
}
for (const required of ['Empty', 'Trap', 'Boom Bap', 'House', 'Lo-Fi', 'Afrobeats']) assert.ok(GENRE_PATTERNS[required], `${required} starter pattern exists`);
assert.notDeepEqual(genrePattern('Afrobeats', 16).rows, genrePattern('Boom Bap', 16).rows, 'starter patterns differ');
assert.deepEqual(genrePattern('House', 32).rows.kick.slice(0, 16), genrePattern('House', 32).rows.kick.slice(16), 'Genre patterns repeat across bars');
assert.equal(genrePattern('Trap', 16).rolls.hat[15], 4);
console.log('Performance input, sustain, scale/chord and genre-pattern regression checks passed.');
