// MIDI monitor decoding with simulated messages (no hardware involved).
import assert from 'node:assert/strict';
import { parseMidi, describeMidi, noteName } from '../src/studio/midiMessages.js';

assert.equal(noteName(60), 'C4');
assert.equal(noteName(69), 'A4');
assert.equal(noteName(21), 'A0');
assert.deepEqual(parseMidi([0x90, 60, 100]), { type: 'note-on', channel: 1, note: 60, velocity: 100, name: 'C4', bytes: [0x90, 60, 100] });
assert.equal(parseMidi([0x9f, 64, 1]).channel, 16, 'channel 16');
assert.equal(parseMidi([0x93, 64, 0]).type, 'note-off', 'note-on velocity 0 is a note-off');
assert.equal(parseMidi([0x83, 64, 40]).type, 'note-off');
assert.deepEqual(parseMidi([0xb0, 64, 127]).down, true, 'sustain down');
assert.deepEqual(parseMidi([0xb0, 64, 63]).down, false, 'sustain up below 64');
assert.equal(parseMidi([0xb2, 7, 90]).type, 'control');
assert.equal(parseMidi([0xe0, 0, 64]).value, 0, 'pitch bend centre');
assert.equal(parseMidi([0xe0, 127, 127]).value, 8191, 'pitch bend max');
assert.equal(parseMidi([0xf8]).type, 'clock');
assert.equal(parseMidi([0x40]).type, 'unknown', 'data byte without status');
assert.equal(parseMidi(new Uint8Array([0x90, 61, 5])).name, 'C#4', 'Uint8Array input');
assert.match(describeMidi(parseMidi([0x91, 60, 99])), /Note on\s+C4 \(60\)\s+velocity 99\s+ch 2/);
assert.match(describeMidi(parseMidi([0xb0, 64, 127])), /Sustain pedal down/);
console.log('MIDI monitor decoding checks passed (notes, velocity, channels 1-16, running note-off, sustain, bend, clock).');
