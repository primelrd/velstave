// Idea Space's model: ideas copy the arrangement, switching keeps both sides'
// edits, an idea can replace the main song (the old one is kept), tracks can be
// copied into the main song with fresh ids, discarding returns to the main song,
// the song file carries every idea's sounds, and damaged idea data is refused.
//   node scripts/test-ideas.mjs
import assert from 'node:assert/strict';
import { addIdea, switchTo, promoteIdea, copyTracksToMain, discardIdea, duplicateIdea, validateIdeas, ideasOf, allTrackLists } from '../src/studio/ideas.js';
import { audioIdsOf, validateProject } from '../src/studio/projectFile.js';

const song = () => ({
  id: 'p1', name: 'Song', bpm: 100, timeSig: [4, 4], loop: { enabled: false, start: 0, end: 8 },
  tracks: [
    { id: 't-drums', type: 'drums', name: 'Drums', regions: [{ id: 'r1', start: 0, length: 4 }] },
    { id: 't-vox', type: 'audio', name: 'Vocal', regions: [{ id: 'r2', start: 0, length: 4, bufferId: 'aud-vox' }] },
  ],
});
const names = (p) => p.tracks.map((t) => t.name);

const p = song();
const idea = addIdea(p, { name: 'Other chorus' });
switchTo(p, idea.id);
assert.equal(p.activeIdea, idea.id);
assert.deepEqual(p.mainArrangement.tracks.map((t) => t.name), ['Drums', 'Vocal'], 'main song stored while the idea is in the studio');
// change the idea: new drums take, faster
p.tracks[0].name = 'Breakbeat';
p.tracks.push({ id: 't-new', type: 'audio', name: 'New guitar', regions: [{ id: 'r3', start: 4, length: 4, bufferId: 'aud-gtr' }] });
p.bpm = 120;
switchTo(p, null);
assert.deepEqual([names(p), p.bpm, p.activeIdea, p.mainArrangement], [['Drums', 'Vocal'], 100, undefined, undefined], 'main song untouched');
assert.deepEqual(ideasOf(p)[0].arrangement.tracks.map((t) => t.name), ['Breakbeat', 'Vocal', 'New guitar'], 'idea kept its edits');
assert.equal(ideasOf(p)[0].arrangement.bpm, 120);

// the song file needs the idea's sound too
assert.deepEqual(audioIdsOf(p).sort(), ['aud-gtr', 'aud-vox'], 'idea-only sounds are packed and loaded');
assert.equal(allTrackLists(p).length, 2);

// copy one track into the main song, with fresh ids
switchTo(p, idea.id);
const n = copyTracksToMain(p, idea.id, ['t-new']);
assert.equal(n, 1);
assert.deepEqual(p.mainArrangement.tracks.map((t) => t.name), ['Drums', 'Vocal', 'New guitar']);
const copied = p.mainArrangement.tracks[2];
assert.ok(copied.id !== 't-new' && copied.regions[0].id !== 'r3' && copied.regions[0].bufferId === 'aud-gtr', 'fresh ids, same sound');

// duplicate, then make the idea the main song: the old main song becomes an idea
const dup = duplicateIdea(p, idea.id);
assert.equal(dup.arrangement.tracks.length, 3);
const kept = promoteIdea(p, idea.id, new Date('2026-11-25T12:00:00Z'));
assert.deepEqual([names(p), p.bpm, p.activeIdea], [['Breakbeat', 'Vocal', 'New guitar'], 120, undefined], 'the idea is the main song');
assert.ok(kept.name.startsWith('Main song before 2026-11-25'), kept.name);
assert.deepEqual(kept.arrangement.tracks.map((t) => t.name), ['Drums', 'Vocal', 'New guitar'], 'old main song kept, with the copied track');
assert.ok(!ideasOf(p).some((i) => i.id === idea.id), 'promoted idea is no longer listed');

// discard the idea that is in the studio: back to the main song
switchTo(p, dup.id);
discardIdea(p, dup.id);
assert.deepEqual([p.activeIdea, names(p)], [undefined, ['Breakbeat', 'Vocal', 'New guitar']]);

// file checks: damaged ideas are refused, a dangling active idea keeps both arrangements
const fail = (m) => { throw new Error(m); };
assert.throws(() => validateIdeas({ ...song(), ideas: [{ id: 'x', arrangement: { tracks: [{ id: 't', type: 'laser', regions: [] }] } }] }, fail), /damaged/);
assert.throws(() => validateIdeas({ ...song(), ideas: 'nope' }, fail), /ideas are damaged/);
const dangling = { ...song(), ideas: [], activeIdea: 'gone', mainArrangement: { tracks: [{ id: 'm', type: 'midi', regions: [] }] } };
validateIdeas(dangling, fail);
assert.deepEqual([dangling.activeIdea, dangling.ideas.length, dangling.ideas[0].name], [undefined, 1, 'Recovered main song'], 'nothing is dropped');
const opened = validateProject(JSON.parse(JSON.stringify(p)));
assert.equal(opened.ideas.length, ideasOf(p).length, 'ideas survive a save and reopen');
console.log('Idea Space checks passed.');
