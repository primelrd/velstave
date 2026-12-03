// Lyrics document: text and LRC import/export, the line being sung at a time,
// and placing timed lines on a vocal track's clips (in the clip's own time).
//   node scripts/test-lyrics-doc.mjs
import assert from 'node:assert/strict';
import { importText, exportText, exportLrc, currentLineId, placeOnClips, allLines, parseTime, fmtTime } from '../src/studio/lyricsDoc.js';
import { sanitizeLyricStyle } from '../src/studio/lyricsDoc.js';
import { voiceActivity, wordsToPhrases, isNoiseTag } from '../src/audio/transcribe.js';

const doc = importText('[Verse]\nfirst line\nsecond line\n\nChorus:\n[00:05.50] hook line\n');
assert.deepEqual(doc.sections.map((s) => [s.kind, s.lines.length]), [['Verse', 2], ['Chorus', 1]]);
assert.equal(doc.sections[1].lines[0].time, 5.5, 'LRC time read');
doc.sections[0].lines[0].time = 1;
doc.sections[0].lines[1].time = 3;
assert.equal(currentLineId(doc, 0.5), null);
assert.equal(currentLineId(doc, 3.2), doc.sections[0].lines[1].id);
assert.equal(currentLineId(doc, 9), doc.sections[1].lines[0].id);
assert.match(exportText(doc), /\[Verse\]\nfirst line\nsecond line\n\n\[Chorus\]\nhook line/);
assert.equal(exportLrc(doc).trim().split('\n').length, 3);
assert.ok(exportLrc(doc).includes('[00:05.50]hook line'));
const back = importText(exportLrc(doc));
assert.deepEqual(allLines(back).map((l) => [l.text, l.time]), [['first line', 1], ['second line', 3], ['hook line', 5.5]], 'LRC round trip');
assert.equal(parseTime('1:02.5'), 62.5);
assert.equal(fmtTime(62.5), '1:02.50');
// a clip starting at beat 2 (1 s at 120 BPM), trimmed 0.5 s into its recording
const project = { bpm: 120, tracks: [{ id: 'v', type: 'audio', regions: [{ id: 'r', start: 2, length: 16, offset: 0.5, lyrics: [{ id: 'mine', t: 0.1, text: 'kept' }] }] }] };
assert.equal(placeOnClips(project, 'v', doc), 3);
const bubbles = project.tracks[0].regions[0].lyrics;
assert.deepEqual(bubbles.map((b) => [b.text, b.t]), [['kept', 0.1], ['first line', 0.5], ['second line', 2.5], ['hook line', 5]], 'song time -> the clip’s own time');
placeOnClips(project, 'v', doc);
assert.equal(project.tracks[0].regions[0].lyrics.length, 4, 'placing again replaces, never duplicates');
// voice detection: a steady chord is not a voice; syllable-like bursts are; labels are dropped
{
  const sr = 16000, n = sr * 3;
  const chord = new Float32Array(n).map((_, i) => Math.sin(i * 2 * Math.PI * 220 / sr) * 0.3 + Math.sin(i * 2 * Math.PI * 330 / sr) * 0.2);
  assert.ok(voiceActivity(chord, sr).share < 0.05, 'steady chord has no voice');
  // a low 100 Hz voice-like buzz, syllables 5 times a second
  const voice = new Float32Array(n).map((_, i) => Math.sin(i * 2 * Math.PI * 100 / sr) * 0.3 * Math.max(0, Math.sin(i * 2 * Math.PI * 2.5 / sr)));
  assert.ok(voiceActivity(voice, sr).share > 0.4, 'low syllables count as voice');
  const words = [{ text: ' Hold', start: 0.2, end: 0.4 }, { text: ' night.', start: 1.0, end: 1.4 }, { text: ' Sing', start: 1.6, end: 1.8 }];
  assert.deepEqual(wordsToPhrases(words).map((p) => p.text), ['Hold night.', 'Sing']);
  assert.ok(isNoiseTag(' [Music]') && isNoiseTag(' ♪') && isNoiseTag(' (applause)') && !isNoiseTag(' time.'));
}
// a song's bubble style: known keys and sane values only
assert.deepEqual(sanitizeLyricStyle({ size: 11, bold: true, textColor: '#FFAA00', opacity: 5, border: 'thin', show: false, onclick: 'x()' }), { show: false, size: 11, bold: true, textColor: '#FFAA00', opacity: 1, border: 'thin' });
assert.deepEqual(sanitizeLyricStyle({ textColor: 'red; background:url(x)', size: 99, border: 'fat' }), {});
assert.equal(sanitizeLyricStyle('nope'), undefined);
console.log('Lyrics document checks passed.');
