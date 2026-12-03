import assert from 'node:assert/strict';
import { HeldNotes } from '../src/studio/heldNotes.js';

const events = [];
const engine = {
  noteOn: (track, pitch, velocity) => events.push(['on', track.id, pitch, velocity]),
  noteOff: (track, pitch) => events.push(['off', track.id, pitch]),
};
const held = new HeldNotes(engine);
const originalTrack = { id: 'keys' };
held.press('a', originalTrack, 60);
held.press('a', { id: 'new-selection' }, 72);
assert.equal(events.length, 1, 'A repeated key must not retrigger after a render');
held.release('a');
assert.deepEqual(events.at(-1), ['off', 'keys', 60], 'Note off must use the original track and octave');
held.release('a');
assert.equal(events.length, 2, 'Repeated key-up must be harmless');
held.press('input:0:60', originalTrack, 60, 0.5);
held.press('input:1:64', originalTrack, 64, 1);
held.releaseAll();
assert.equal(held.notes.size, 0);
assert.deepEqual(events.slice(-2), [['off', 'keys', 60], ['off', 'keys', 64]], 'Blur/disconnect must release every key');
console.log('Held-note regression checks passed.');
