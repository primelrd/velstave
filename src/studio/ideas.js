// Idea Space: alternative arrangements of a song kept inside the song file.
// An idea holds its own tracks, clips, effects, tempo, metre and loop; the
// sounds themselves are shared, so ideas cost little. One arrangement is in the
// studio at a time: the main song, or an idea. Switching stores what is in the
// studio and brings the other in. Nothing is lost: an idea that replaces the
// main song leaves the old main song behind as an idea.
import { uid } from './model.js';

export const ARRANGEMENT_KEYS = ['tracks', 'bpm', 'timeSig', 'loop', 'markers'];
const clone = (o) => structuredClone(o);

/** What the studio is showing now, as a stand-alone copy. */
export function arrangementOf(p) {
  const a = {};
  for (const k of ARRANGEMENT_KEYS) if (p[k] !== undefined) a[k] = clone(p[k]);
  return a;
}
function load(p, a) {
  for (const k of ARRANGEMENT_KEYS) {
    if (a[k] !== undefined) p[k] = clone(a[k]);
    else if (k === 'markers') delete p.markers;
  }
}
export const ideasOf = (p) => (Array.isArray(p.ideas) ? p.ideas : []);
export const activeIdea = (p) => ideasOf(p).find((i) => i.id === p.activeIdea) || null;

/** Every track list in the song: the studio's, the stored main song's and each idea's. */
export function allTrackLists(p) {
  const lists = [p.tracks || []];
  if (p.mainArrangement?.tracks) lists.push(p.mainArrangement.tracks);
  for (const i of ideasOf(p)) if (i.arrangement?.tracks) lists.push(i.arrangement.tracks);
  return lists;
}

/** A new idea: a copy of what is in the studio now, or an empty arrangement at the same tempo. */
export function addIdea(p, { name, empty = false } = {}) {
  const base = arrangementOf(p);
  if (empty) base.tracks = [];
  const n = ideasOf(p).length + 1;
  const idea = { id: uid('idea'), name: (name || `Idea ${n}`).slice(0, 80), note: '', createdAt: Date.now(), updatedAt: Date.now(), arrangement: base };
  p.ideas = [...ideasOf(p), idea];
  return idea;
}

/** Bring an idea (or the main song, with null) into the studio, keeping what was there. */
export function switchTo(p, ideaId) {
  const from = p.activeIdea || null;
  if (from === (ideaId || null)) return;
  if (ideaId && !ideasOf(p).some((i) => i.id === ideaId)) throw new Error('That idea no longer exists.');
  const now = arrangementOf(p);
  if (from) {
    const i = ideasOf(p).find((x) => x.id === from);
    if (i) { i.arrangement = now; i.updatedAt = Date.now(); }
  } else p.mainArrangement = now;
  if (ideaId) {
    load(p, ideasOf(p).find((x) => x.id === ideaId).arrangement);
    p.activeIdea = ideaId;
  } else {
    load(p, p.mainArrangement);
    delete p.mainArrangement;
    delete p.activeIdea;
  }
}

/**
 * Make an idea the main song. The main song as it was becomes an idea named
 * "Main song before …", so it can be brought back. The studio shows the new main song.
 */
export function promoteIdea(p, ideaId, when = new Date()) {
  const idea = ideasOf(p).find((i) => i.id === ideaId);
  if (!idea) throw new Error('That idea no longer exists.');
  switchTo(p, ideaId); // the studio now holds the idea; p.mainArrangement holds the old main song
  const oldMain = p.mainArrangement;
  const stamp = when.toISOString().slice(0, 16).replace('T', ' ');
  const kept = { id: uid('idea'), name: `Main song before ${stamp}`, note: `Replaced by “${idea.name}”.`, createdAt: Date.now(), updatedAt: Date.now(), arrangement: oldMain };
  p.ideas = [...ideasOf(p).filter((i) => i.id !== ideaId), kept];
  delete p.mainArrangement;
  delete p.activeIdea;
  return kept;
}

/** Fresh ids for a copied track (and its clips and effects), so nothing clashes in the song. */
function freshTrack(t) {
  const c = clone(t);
  c.id = uid('trk');
  for (const r of c.regions || []) r.id = uid('rgn');
  for (const pl of c.plugins || []) pl.id = uid('plg');
  return c;
}

/** Copy tracks from an idea into the main song (wherever the main song is right now). */
export function copyTracksToMain(p, ideaId, trackIds) {
  const idea = ideasOf(p).find((i) => i.id === ideaId);
  if (!idea) throw new Error('That idea no longer exists.');
  const source = p.activeIdea === ideaId ? p.tracks : idea.arrangement.tracks;
  const picked = source.filter((t) => trackIds.includes(t.id)).map(freshTrack);
  const target = p.activeIdea ? p.mainArrangement.tracks : p.tracks;
  target.push(...picked);
  return picked.length;
}

export function duplicateIdea(p, ideaId) {
  const idea = ideasOf(p).find((i) => i.id === ideaId);
  if (!idea) throw new Error('That idea no longer exists.');
  const arrangement = p.activeIdea === ideaId ? arrangementOf(p) : clone(idea.arrangement);
  const copy = { ...clone(idea), id: uid('idea'), name: `${idea.name} copy`.slice(0, 80), createdAt: Date.now(), updatedAt: Date.now(), arrangement };
  p.ideas = [...ideasOf(p), copy];
  return copy;
}

/** Throw an idea away (the studio goes back to the main song if it was showing it). */
export function discardIdea(p, ideaId) {
  if (p.activeIdea === ideaId) switchTo(p, null);
  p.ideas = ideasOf(p).filter((i) => i.id !== ideaId);
  if (!p.ideas.length) delete p.ideas;
}

export function renameIdea(p, ideaId, name) {
  const idea = ideasOf(p).find((i) => i.id === ideaId);
  if (idea) { idea.name = String(name).slice(0, 80) || idea.name; idea.updatedAt = Date.now(); }
}

/**
 * Check ideas read from a song file. A damaged idea is an error (like a damaged
 * track), never silently dropped; a dangling active idea goes back to the main song.
 */
export function validateIdeas(p, fail) {
  if (p.ideas === undefined) { delete p.activeIdea; delete p.mainArrangement; return p; }
  if (!Array.isArray(p.ideas)) fail('its ideas are damaged.');
  const checkTracks = (tracks, where) => {
    if (!Array.isArray(tracks)) fail(`${where} has no track list.`);
    for (const t of tracks) {
      if (!t || typeof t.id !== 'string' || !['audio', 'midi', 'drums'].includes(t.type) || !Array.isArray(t.regions)) fail(`a track in ${where} is damaged.`);
      for (const r of t.regions) if (!r || !Number.isFinite(r.start) || !Number.isFinite(r.length)) fail(`a clip in ${where} is damaged.`);
    }
  };
  for (const i of p.ideas) {
    if (!i || typeof i.id !== 'string' || !i.arrangement || typeof i.arrangement !== 'object') fail('an idea is damaged.');
    checkTracks(i.arrangement.tracks, `idea “${i.name || i.id}”`);
    i.name = typeof i.name === 'string' ? i.name.slice(0, 80) : 'Idea';
  }
  if (p.activeIdea) {
    if (p.mainArrangement) checkTracks(p.mainArrangement.tracks, 'the main song');
    if (!p.ideas.some((i) => i.id === p.activeIdea)) {
      // the idea being shown is missing: what the studio holds becomes the main song,
      // and the stored main song is kept as an idea rather than dropped
      if (p.mainArrangement) p.ideas.push({ id: uid('idea'), name: 'Recovered main song', note: '', createdAt: Date.now(), updatedAt: Date.now(), arrangement: p.mainArrangement });
      delete p.activeIdea; delete p.mainArrangement;
    } else if (!p.mainArrangement) delete p.activeIdea; // nothing to go back to: the studio's arrangement is the main song
  } else if (p.mainArrangement) {
    p.ideas.push({ id: uid('idea'), name: 'Recovered main song', note: '', createdAt: Date.now(), updatedAt: Date.now(), arrangement: p.mainArrangement });
    delete p.mainArrangement;
  }
  return p;
}
