// Lyrics stay with the voice. Measures, in seconds, where each lyric is shown
// against where the same words are heard, after the edits that broke 1.3.2:
// lyrics were stored as fixed song seconds, so moving or trimming the vocal clip
// or changing the tempo shifted every line (constant offset) and re-pitching it
// (pitch changes its speed) made the error grow through the song (drift: +4.5 s
// after 80 s for one semitone). Also: lines go dark in pauses, words light up on
// time, tapping/shifting/splitting/merging keep times, bubbles and lines agree,
// and the recogniser's late word times are corrected from the audio.
//   node scripts/test-lyrics-sync.mjs
import assert from 'node:assert/strict';
import { applyTranscription, applyAlignment, importText, placeOnClips, splitLineWords, mergeLineWords, newLine, exportLrc, lyricsOf } from '../src/studio/lyricsDoc.js';
import { alignLyrics } from '../src/studio/lyricsAlign.js';
import { resolveLine, resolvedLines, activeLine, wordsReached, setLineTime, shiftLines, syncBubbles, bubbleToLine, refinePhraseTimes, sourceToSong, HOLD, TYPICAL_RECOGNISER_LAG } from '../src/studio/lyricsTiming.js';

let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (off by ${(a - b).toFixed(4)} s)`);

// a vocal clip at beat 8 (5 s at 96 BPM) holding an 82 s recording; 41 words, one every 2 s of the recording
const base = () => ({ bpm: 96, tracks: [{ id: 'vox', type: 'audio', regions: [{ id: 'r1', bufferId: 'b1', start: 8, length: 160, offset: 0, pitch: 0, lyrics: [] }] }] });
const phrases = Array.from({ length: 41 }, (_, i) => ({ time: i * 2, end: i * 2 + 1.2, text: `word${i}`, words: [{ w: `word${i}`, t: i * 2, e: i * 2 + 1.2 }] }));
// where the recording's `src` seconds are heard in the song, from the scheduler's own rules
const heard = (p, src) => { const r = p.tracks[0].regions[0]; return r.start * (60 / p.bpm) + (src - (r.offset || 0)) / 2 ** ((r.pitch || 0) / 12); };
const transcribed = () => { const p = base(); applyTranscription(p, phrases, { region: p.tracks[0].regions[0], title: 'T' }); return p; };
const errors = (p) => { const ls = resolvedLines(p, lyricsOf(p)); return ls.map((l, i) => l.at.start - heard(p, phrases[i].time)); };

for (const [name, change] of [
  ['no edit', () => {}],
  ['clip moved 4 beats later', (p) => { p.tracks[0].regions[0].start = 12; }],
  ['clip start trimmed by 1.5 s', (p) => { p.tracks[0].regions[0].offset = 1.5; }],
  ['tempo 96 -> 120 with the clip at beat 8', (p) => { p.bpm = 120; }],
  ['clip pitch +1 semitone (plays faster)', (p) => { p.tracks[0].regions[0].pitch = 1; }],
  ['clip pitch -2 semitones (plays slower)', (p) => { p.tracks[0].regions[0].pitch = -2; }],
  ['moved, trimmed, re-pitched and re-tempoed', (p) => { const r = p.tracks[0].regions[0]; r.start = 3; r.offset = 0.75; r.pitch = 3; p.bpm = 72; }],
]) {
  check(`lines follow the voice after: ${name} (start, middle and end within 1 ms)`, () => {
    const p = transcribed(); change(p);
    const e = errors(p);
    for (const i of [0, 20, 40]) near(e[i], 0, 0.001, `line ${i}`);
  });
}

check('word times and line ends follow the clip too', () => {
  const p = transcribed(); p.tracks[0].regions[0].pitch = 2;
  const l = resolvedLines(p, lyricsOf(p))[30];
  near(l.at.words[0].t, heard(p, 60), 0.001, 'word start');
  near(l.at.end, heard(p, 61.2), 0.001, 'line end');
});

check('a clip deleted later: lines fall back to their last song times', () => {
  const p = transcribed();
  p.tracks[0].regions[0].start = 12;
  syncBubbles(p, lyricsOf(p)); // keeps the plain times current
  const before = resolvedLines(p, lyricsOf(p)).map((l) => l.at.start);
  p.tracks[0].regions = [];
  const after = resolvedLines(p, lyricsOf(p)).map((l) => l.at.start);
  for (const i of [0, 20, 40]) near(after[i], before[i], 0.001, `line ${i}`);
});

check('reversed and looping clips are never anchored (no one place in the recording)', () => {
  for (const flag of ['reverse', 'loop']) {
    const p = base(); p.tracks[0].regions[0][flag] = true;
    applyTranscription(p, phrases, { region: p.tracks[0].regions[0], title: 'T' });
    assert.ok(lyricsOf(p).sections[0].lines.every((l) => !l.anchor), `${flag}: no anchors`);
  }
});

check('older songs (plain song times, no end) play as before', () => {
  const p = base();
  p.lyrics = { sections: [{ id: 's', kind: 'Verse', name: '', lines: [{ id: 'a', text: 'one', time: 10 }, { id: 'b', text: 'two', time: 20 }] }], display: 'phrase', follow: true };
  const ls = resolvedLines(p, lyricsOf(p));
  assert.equal(activeLine(ls, 9.9), null);
  assert.equal(activeLine(ls, 10)?.id, 'a');
  assert.equal(activeLine(ls, 19.9)?.id, 'a', 'no end: lasts until the next line');
  assert.equal(activeLine(ls, 25)?.id, 'b');
});

check('a line with an end goes dark in the pause after it, and through an instrumental break', () => {
  const p = transcribed();
  const ls = resolvedLines(p, lyricsOf(p));
  const l = ls[10]; // heard 5 + 20 .. 5 + 21.2
  assert.equal(activeLine(ls, l.at.start + 0.5)?.id, l.id, 'lit while sung');
  assert.equal(activeLine(ls, l.at.end + HOLD / 2)?.id, l.id, 'held briefly over a breath');
  assert.equal(activeLine(ls, l.at.end + HOLD + 0.05), null, 'dark in the pause');
  assert.equal(activeLine(ls, ls[40].at.end + 30), null, 'dark after the last line');
});

check('words light up only once they are sung', () => {
  const p = base();
  applyTranscription(p, [{ time: 1, end: 3, text: 'a b c', words: [{ w: 'a', t: 1, e: 1.5 }, { w: 'b', t: 1.6, e: 2.2 }, { w: 'c', t: 2.3, e: 3 }] }], { region: p.tracks[0].regions[0], title: 'T' });
  const [l] = resolvedLines(p, lyricsOf(p));
  const s = 5; // clip start in song seconds
  assert.deepEqual([0.99, 1.0, 1.59, 1.6, 2.3].map((t) => wordsReached(l.at, s + t)), [0, 1, 1, 2, 3]);
});

check('tapping a time over the vocal clip anchors the line, so it follows the clip later', () => {
  const p = base();
  const l = newLine('tapped');
  setLineTime(p, l, 'start', 15.25, { trackId: 'vox' });
  setLineTime(p, l, 'end', 17, { trackId: 'vox' });
  assert.equal(l.anchor?.region, 'r1');
  p.tracks[0].regions[0].start = 16; // moved 8 beats (5 s) later
  const at = resolveLine(p, l);
  near(at.start, 20.25, 0.001, 'start'); near(at.end, 22, 0.001, 'end');
});

check('a time set where no clip plays stays in song seconds', () => {
  const p = base(); const l = newLine('x');
  setLineTime(p, l, 'start', 2, { trackId: 'vox' }); // the clip starts at 5 s
  assert.equal(l.anchor, undefined); assert.equal(resolveLine(p, l).start, 2);
});

check('shifting all lines moves anchored and plain lines (and their words) by the same amount', () => {
  const p = transcribed();
  p.lyrics.sections[0].lines.push(newLine('plain', { time: 100 }));
  const before = resolvedLines(p, lyricsOf(p)).map((l) => [l.at.start, l.at.end, l.at.words[0]?.t ?? null]);
  shiftLines(p, lyricsOf(p), -0.25);
  const after = resolvedLines(p, lyricsOf(p)).map((l) => [l.at.start, l.at.end, l.at.words[0]?.t ?? null]);
  before.forEach((b, i) => b.forEach((v, k) => v != null && near(after[i][k], v - 0.25, 0.001, `line ${i} field ${k}`)));
});

check('splitting a line keeps each word with its time; merging puts them back', () => {
  const p = base();
  applyTranscription(p, [{ time: 1, end: 4, text: 'hold the line now', words: [{ w: 'hold', t: 1, e: 1.4 }, { w: 'the', t: 1.5, e: 1.7 }, { w: 'line', t: 2.5, e: 3 }, { w: 'now', t: 3.2, e: 4 }] }], { region: p.tracks[0].regions[0], title: 'T' });
  const line = lyricsOf(p).sections[0].lines[0];
  const [a, b] = splitLineWords(line, 'hold the', newLine('line now'));
  const A = resolveLine(p, a), B = resolveLine(p, b);
  assert.deepEqual(A.words.map((w) => w.w), ['hold', 'the']);
  assert.deepEqual(B.words.map((w) => w.w), ['line', 'now']);
  near(B.start, 5 + 2.5, 0.001, 'second half starts at its first word'); near(B.end, 5 + 4, 0.001, 'and ends where the line ended');
  near(A.end, 5 + 2.5, 0.001, 'first half ends where the second starts');
  const m = resolveLine(p, mergeLineWords(a, b, 'hold the line now'));
  assert.deepEqual(m.words.map((w) => w.w), ['hold', 'the', 'line', 'now']);
  near(m.start, 6, 0.001, 'merged start'); near(m.end, 9, 0.001, 'merged end');
});

check('bubbles and lines agree: dragging a bubble moves its line, editing a line moves its bubble', () => {
  const p = transcribed();
  const doc = lyricsOf(p);
  const r = p.tracks[0].regions[0];
  const bubble = r.lyrics.find((b) => b.id === `g-${doc.sections[0].lines[5].id}`);
  bubble.t += 0.4; bubble.text = 'changed';
  bubbleToLine(p, doc, 'r1', bubble);
  const l = resolvedLines(p, doc)[5];
  near(l.at.start, heard(p, 10.4), 0.001, 'line followed the bubble'); assert.equal(l.text, 'changed');
  setLineTime(p, doc.sections[0].lines[6], 'start', heard(p, 12.3));
  syncBubbles(p, doc);
  near(r.lyrics.find((b) => b.id === `g-${doc.sections[0].lines[6].id}`).t, 12.3, 0.001, 'bubble followed the line');
  doc.sections[0].lines.splice(7, 1);
  syncBubbles(p, doc);
  assert.equal(r.lyrics.length, 40, 'a deleted line takes its bubble with it');
});

check('Place on clips anchors typed lines to the recording they fall on', () => {
  const p = base();
  p.lyrics = { sections: [{ id: 's', kind: 'Verse', name: '', lines: [newLine('on the clip', { time: 6, end: 7 }), newLine('before it', { time: 1 })] }], display: 'phrase', follow: true };
  assert.equal(placeOnClips(p, 'vox', p.lyrics), 1);
  const [on, off] = p.lyrics.sections[0].lines;
  assert.equal(on.anchor.region, 'r1'); assert.equal(off.anchor, undefined);
  p.bpm = 120; // the clip now starts at 4 s, the words with it
  near(resolveLine(p, on).start, 5, 0.001, 'start'); near(resolveLine(p, on).end, 6, 0.001, 'end');
});

check('.lrc export writes where lines are heard now', () => {
  const p = transcribed(); p.tracks[0].regions[0].start = 16;
  const first = exportLrc(lyricsOf(p), '', p).split('\n')[0];
  assert.equal(first, '[00:10.00]word0');
});

check('recogniser lag is corrected from clear voice onsets; full-mix phrases use the recording median', () => {
  // 30 ms frames: silence, then voice from each true onset for 1.2 s
  const truth = [1.0, 4.0, 7.5, 11.0];
  const frames = Array.from({ length: Math.round(14 / 0.03) }, (_, i) => { const t = i * 0.03; return { t, rms: truth.some((o) => t >= o && t < o + 1.2) ? 0.2 : 0.001 }; });
  const late = truth.map((o) => ({ time: o + 0.37, end: o + 1.2 + 0.6, text: 'x', words: [{ w: 'x', t: o + 0.37, e: o + 1.7 }] }));
  const { phrases: out, lag, snapped } = refinePhraseTimes(late, frames, 0.004);
  assert.equal(snapped, 4);
  near(lag, -0.37, 0.031, 'lag');
  out.forEach((p, i) => { near(p.time, truth[i], 0.031, `phrase ${i} start`); near(p.end, truth[i] + 1.2, 0.031, `phrase ${i} end`); });
  // no silence anywhere (a full mix): nothing to measure, so the recogniser's measured typical
  // lag is taken off and every line is marked as an estimate
  const loudFrames = frames.map((f) => ({ ...f, rms: 0.2 }));
  const r2 = refinePhraseTimes(late, loudFrames, 0.004);
  assert.equal(r2.lag, null); assert.ok(r2.phrases.every((p) => p.uncertain), 'marked uncertain');
  near(r2.phrases[0].time, late[0].time + TYPICAL_RECOGNISER_LAG, 1e-9, 'typical lag taken off');
});

check('anchored times survive saving (plain JSON)', () => {
  const p = clone(transcribed()); p.tracks[0].regions[0].pitch = 1;
  near(resolvedLines(p, lyricsOf(p))[40].at.start, heard(p, 80), 0.001, 'after a JSON round trip');
});

check('song time <-> recording time is the scheduler mapping', () => {
  const p = base(); const r = p.tracks[0].regions[0]; r.offset = 2; r.pitch = 5;
  near(sourceToSong(p, r, 2), 5, 1e-9, 'trim point at clip start');
});

check('lyrics written one per line with blank lines and bare labels import as sung lines in sections', () => {
  const d = importText('Walking slow\n\nUnder the light\n\nPre-Chorus\n\nHold on\n\nChorus\n\nSing it\n\nSing it again\n\nVerse 2\n\nBack home\n');
  assert.deepEqual(d.sections.map((s) => [s.kind, s.lines.map((l) => l.text)]), [['Verse', ['Walking slow', 'Under the light']], ['Pre-chorus', ['Hold on']], ['Chorus', ['Sing it', 'Sing it again']], ['Verse', ['Back home']]]);
  assert.equal(d.sections[3].name, 'Verse 2');
  const b = importText('[Intro]\nMm\n\n[Post-Chorus]\nOne more\nOne more\n');
  assert.deepEqual(b.sections.map((s) => s.kind), ['Intro', 'Post-chorus']);
});

check('aligning written lyrics keeps the words, takes times from what was heard, and reports differences', () => {
  const lines = [{ id: 'a', text: "I'm walking out to where we sat" }, { id: 'b', text: 'ring the bell' }, { id: 'c', text: 'ring the bell' }, { id: 'd', text: 'never sung here' }];
  // the recogniser: "walkin" for walking, misses "to", hears an extra "yeah", both repeats in order
  const heard = [['im', 10.0, 10.2], ['walkin', 10.25, 10.7], ['out', 10.75, 11.0], ['where', 11.3, 11.5], ['we', 11.55, 11.7], ['sat', 11.75, 12.4], ['yeah', 13, 13.3], ['ring', 20, 20.3], ['the', 20.35, 20.6], ['bell', 20.65, 21.2], ['ring', 24, 24.3], ['the', 24.35, 24.6], ['bell', 24.65, 25.4]].map(([w, t, e]) => ({ w, t, e }));
  const r = alignLyrics(lines, heard);
  const [a, b, c, d] = r.lines;
  assert.equal(a.start, 10.0); assert.equal(a.end, 12.4);
  assert.deepEqual(a.words.map((w) => w.w), ["I'm", 'walking', 'out', 'to', 'where', 'we', 'sat'], 'written words kept');
  assert.equal(a.words[1].how, 'heard', 'walking = walkin');
  assert.equal(a.words[3].how, 'spread'); assert.ok(a.words[3].t >= 11.0 && a.words[3].e <= 11.3, 'missing word placed in its gap');
  assert.equal(b.start, 20); assert.equal(c.start, 24, 'repeats stay in order');
  assert.equal(d.start, null); assert.ok(d.uncertain, 'a line not heard stays untimed');
  assert.ok(r.differences.some((x) => x.lineId === 'a' && x.notHeard.includes('to')));
  assert.deepEqual(r.extraHeard.map((x) => x.w), ['yeah'], 'extra sung word reported');
  // into the song, anchored to the clip, text untouched
  const p = { bpm: 120, tracks: [{ id: 'v', type: 'audio', regions: [{ id: 'r', start: 4, length: 64, offset: 1, lyrics: [] }] }], lyrics: { sections: [{ id: 's', kind: 'Verse', name: '', lines: lines.map((l) => ({ ...l, time: null, speaker: 0 })) }], display: 'phrase', follow: true } };
  assert.equal(applyAlignment(p, 'r', r, 1), 3);
  const L = resolvedLines(p, lyricsOf(p));
  assert.equal(L[0].text, "I'm walking out to where we sat");
  near(L[0].at.start, 2 + 10, 0.001, 'clip at 2 s, recording time 11 s = 10 s after the trim point');
  p.tracks[0].regions[0].start = 8;
  near(resolveLine(p, lyricsOf(p).sections[0].lines[1]).start, 4 + 20, 0.001, 'follows the clip');
});

check('alignment: a held last word cannot swallow a break; lost lines stay untimed; clear vocal onsets fill them', () => {
  const lines = [{ id: 'a', text: 'ring the bell' }, { id: 'x', text: 'hush' }, { id: 'y', text: 'hush' }, { id: 'b', text: 'just ring the bell' }];
  // "bell" runs on 19 s into an instrumental; the two "hush" lines are not recognised at all
  const heard = [['ring', 10, 10.3], ['the', 10.35, 10.6], ['bell', 10.65, 29.5], ['just', 40, 40.3], ['ring', 40.35, 40.6], ['the', 40.65, 40.9], ['bell', 40.95, 41.8]].map(([w, t, e]) => ({ w, t, e }));
  const plain = alignLyrics(lines, heard);
  assert.ok(plain.lines[0].end <= 10.65 + 3, `end capped: ${plain.lines[0].end}`);
  assert.equal(plain.lines[1].start, null); assert.equal(plain.lines[2].start, null);
  const withOnsets = alignLyrics(lines, heard, { onsets: [10, 20.5, 31.2, 40], offsets: [12, 21.4, 32.1, 42] });
  assert.equal(withOnsets.lines[1].start, 20.5); assert.equal(withOnsets.lines[2].start, 31.2);
  assert.ok(withOnsets.lines[1].uncertain && withOnsets.lines[1].end === 21.4);
  // onsets that don't match the number of lost lines: nothing guessed
  const wrong = alignLyrics(lines, heard, { onsets: [20.5, 25, 31.2], offsets: [] });
  assert.equal(wrong.lines[1].start, null);
  // a line whose only evidence is wrong words piled at one instant stays untimed
  const piled = alignLyrics([{ id: 'p', text: 'paper lanterns over quiet water' }], [['xx', 5, 5], ['yy', 5, 5], ['zz', 5, 5]].map(([w, t, e]) => ({ w, t, e })));
  assert.equal(piled.lines[0].start, null);
});

if (failed) { console.log(`${failed} lyric sync check(s) failed`); process.exit(1); }
console.log('Lyric sync checks passed.');
