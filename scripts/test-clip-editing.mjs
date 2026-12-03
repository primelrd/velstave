import assert from 'node:assert/strict';
import { audioClipSourceWindow, splitAudioClip, trimAudioClip } from '../src/studio/audioClipEditing.js';
const options = { secondsPerBeat: 0.5, bufferDuration: 10, minLength: 0.25 };
const region = { start: 4, length: 4, offset: 2, pitch: 12, reverse: false };
assert.deepEqual(audioClipSourceWindow(region, 10, .5), { start: 2, duration: 4 });
assert.deepEqual(trimAudioClip(region, 'left', 1, options), { start: 5, length: 3, offset: 3 });
assert.deepEqual(trimAudioClip(region, 'right', 20, options), { length: 8, offset: 2 });
assert.deepEqual(trimAudioClip(region, 'left', -20, options), { start: 2, length: 6, offset: 0 });
const reversed = { ...region, reverse: true };
assert.deepEqual(audioClipSourceWindow(reversed, 10, .5), { start: 4, duration: 4 });
assert.deepEqual(trimAudioClip(reversed, 'left', 1, options), { start: 5, length: 3, offset: 2 }, 'Reverse left trim removes the original high endpoint');
assert.deepEqual(trimAudioClip(reversed, 'right', -1, options), { length: 3, offset: 3 }, 'Reverse right trim preserves the original high endpoint');
assert.deepEqual(trimAudioClip(reversed, 'right', 20, options), { length: 6, offset: 0 }, 'Reverse extension cannot reveal before the source');
assert.deepEqual(trimAudioClip({ ...reversed, start: 8 }, 'left', -20, options), { start: 4, length: 8, offset: 2 }, 'Reverse left extension cannot reveal beyond the file end');
assert.equal(trimAudioClip(region, 'right', -20, options).length, .25, 'Trim retains a usable minimum clip length');
assert.deepEqual(trimAudioClip({ ...region, loop: true }, 'left', -4, options), { start: 0, length: 8, offset: 8 }, 'Loop trim wraps source offset safely');
for (const reverse of [false, true]) for (const loop of [false, true]) for (const pitch of [-12, 0, 12]) {
  const original = { start: 4, length: loop ? 24 : 4, offset: 2, pitch, reverse, loop, fadeIn: 0.5, fadeOut: 0.75 };
  const before = audioClipSourceWindow(original, 10, 0.5);
  const { left, right } = splitAudioClip(original, 1.5, 0.5, 10);
  const sourceLeft = audioClipSourceWindow({ ...original, ...left }, 10, 0.5);
  const sourceRight = audioClipSourceWindow({ ...original, ...right }, 10, 0.5);
  const wrap = (v) => loop ? ((v % 10) + 10) % 10 : v;
  assert.ok(Math.abs(sourceLeft.start - before.start) < 1e-9, `Split keeps original attack (reverse=${reverse}, loop=${loop}, pitch=${pitch})`);
  assert.ok(Math.abs(sourceRight.start - wrap(before.start + sourceLeft.duration)) < 1e-9, 'Split continues at the exact source position');
  assert.equal(left.fadeOut, 0);
  assert.equal(right.fadeIn, 0);
}
console.log('Pitch-aware and reverse-aware clip source/trim checks passed.');
