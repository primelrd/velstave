// One timing model for lyrics. Every place that shows, follows, seeks, exports or
// sets a lyric time goes through here, so the player, the Writer, the clip
// bubbles and .lrc export can't disagree.
//
// A line timed from a recording (transcribed, placed on a clip, or tapped while
// a vocal clip plays) is anchored to that clip: it keeps its time in the
// recording ("source seconds"), and its time in the song is worked out from
// where the clip is now: its start, trim, tempo and speed. Moving, trimming or
// re-pitching the clip, or changing the tempo, carries the words with the
// voice. Lines with no clip (typed times, imported .txt/.lrc) keep plain song
// seconds. `time` (and `end`) are still written as song seconds too, so an
// older Velstave, or a line whose clip was deleted, still has sensible times.
//
// Reversed and looping clips have no one-to-one recording-to-song mapping, so
// lines are never anchored to them.

import { clipPlaybackRate } from './audioClipEditing.js';

/** The clip's playback speed: its pitch shift changes speed too (varispeed), as the scheduler plays it. */
export const clipRate = (r) => clipPlaybackRate(r || {});

export function findRegion(project, id) {
  for (const t of project.tracks || []) for (const r of t.regions || []) if (r.id === id) return { track: t, region: r };
  return null;
}

/** Can lyrics follow this clip's recording? (an audio clip, played forwards, once) */
export const anchorable = (r) => !!r && !r.reverse && !r.loop;

/** Song seconds where the recording's `src` seconds are heard (null when they aren't in the clip). */
export function sourceToSong(project, r, src) {
  const spb = 60 / project.bpm;
  const rate = clipRate(r);
  const rel = (src - (r.offset || 0)) / rate; // seconds after the clip starts
  return r.start * spb + rel;
}
export function songToSource(project, r, t) {
  const spb = 60 / project.bpm;
  return (r.offset || 0) + (t - r.start * spb) * clipRate(r);
}
/** Is song time `t` inside the clip? */
export function clipCovers(project, r, t) {
  const spb = 60 / project.bpm;
  return t >= r.start * spb - 1e-6 && t < (r.start + r.length) * spb;
}

/**
 * A line's times in the song now: { start, end, words: [{ w, t, e }], anchored, uncertain }.
 * `end` is null when only a start is known.
 */
export function resolveLine(project, line) {
  const a = line.anchor;
  const hit = a ? findRegion(project, a.region) : null;
  if (hit && anchorable(hit.region)) {
    const r = hit.region;
    const at = (s) => (s == null ? null : sourceToSong(project, r, s));
    return {
      start: at(a.src),
      end: at(a.srcEnd),
      words: (a.words || []).map((w, i) => ({ w: line.words?.[i]?.w ?? w.w, t: at(w.t), e: at(w.e) })),
      anchored: true,
      uncertain: !!line.uncertain,
    };
  }
  return {
    start: line.time ?? null,
    end: line.end ?? null,
    words: (line.words || []).map((w) => ({ w: w.w, t: w.t, e: w.e ?? null })),
    anchored: false,
    uncertain: !!line.uncertain,
  };
}

/** Every line in document order with its section and resolved times. */
export function resolvedLines(project, doc) {
  return doc.sections.flatMap((s) => s.lines.map((l) => ({ ...l, section: s.id, at: resolveLine(project, l) })));
}

/** Gaps shorter than this between words of a line don't switch the line off (no flicker). */
export const HOLD = 0.35;

/**
 * The line being sung at song time `t`: it has started and not yet ended. A line
 * with an end goes dark after it (silence, instrumental breaks); a line with
 * only a start lasts until the next timed line starts (how older songs worked).
 */
export function activeLine(lines, t) {
  const timed = lines.filter((l) => l.at.start != null).sort((a, b) => a.at.start - b.at.start);
  let best = null;
  for (let i = 0; i < timed.length; i++) {
    const l = timed[i];
    if (l.at.start > t + 0.005) break;
    const next = timed[i + 1]?.at.start ?? Infinity;
    const until = l.at.end != null ? Math.min(l.at.end + HOLD, Math.max(next, l.at.end)) : next;
    if (t < until) best = l;
  }
  return best;
}

/** How many words of a resolved line have been reached at `t` (words light up as they start). */
export const wordsReached = (at, t) => at.words.filter((w) => w.t != null && w.t <= t + 0.005).length;

/**
 * Write a song time onto a line. If a recording is heard there on `trackId` (or, without
 * a track, the line's current clip), the line is anchored to it; otherwise it keeps song seconds.
 * `which` is 'start' or 'end'. Words move with the start.
 */
export function setLineTime(project, line, which, t, { trackId = null } = {}) {
  const round = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
  if (t == null) {
    if (which === 'start') { line.time = null; delete line.anchor; } else { line.end = null; if (line.anchor) delete line.anchor.srcEnd; }
    return line;
  }
  const cur = resolveLine(project, line);
  let r = null;
  if (line.anchor) { const hit = findRegion(project, line.anchor.region); if (hit && anchorable(hit.region) && clipCovers(project, hit.region, t)) r = hit.region; }
  if (!r && trackId) r = (project.tracks.find((x) => x.id === trackId)?.regions || []).find((x) => anchorable(x) && clipCovers(project, x, t)) || null;
  if (which === 'start') {
    const shift = cur.start != null ? t - cur.start : 0;
    const words = cur.words.map((w) => ({ w: w.w, t: w.t == null ? null : w.t + shift, e: w.e == null ? null : w.e + shift }));
    line.time = round(t);
    if (line.words) line.words = words.map((w) => ({ w: w.w, t: round(w.t), ...(w.e != null ? { e: round(w.e) } : {}) }));
    if (r) {
      const prevEnd = cur.end;
      line.anchor = { region: r.id, src: round(songToSource(project, r, t)), ...(prevEnd != null && prevEnd > t ? { srcEnd: round(songToSource(project, r, prevEnd)) } : {}), words: words.map((w) => ({ t: w.t == null ? null : round(songToSource(project, r, w.t)), e: w.e == null ? null : round(songToSource(project, r, w.e)) })) };
    } else delete line.anchor;
  } else {
    line.end = round(t);
    if (line.anchor && r && r.id === line.anchor.region) line.anchor.srcEnd = round(songToSource(project, r, t));
  }
  return line;
}

/** Move lines (all, or those whose ids are given) by `dt` seconds, anchored or not. */
export function shiftLines(project, doc, dt, ids = null) {
  for (const s of doc.sections) for (const l of s.lines) {
    if (ids && !ids.includes(l.id)) continue;
    const at = resolveLine(project, l);
    if (at.start == null) continue;
    const end = at.end;
    setLineTime(project, l, 'start', at.start + dt);
    if (end != null) setLineTime(project, l, 'end', end + dt);
  }
}

/**
 * Keep the clip bubbles of anchored lines in step with the lines (same text, same
 * recording time). Bubbles made by "Generate" (g-) and "Place on clips" (w-) belong
 * to a line; hand-made bubbles are left alone.
 */
export function syncBubbles(project, doc) {
  const byId = new Map(doc.sections.flatMap((s) => s.lines).map((l) => [l.id, l]));
  // keep the plain song times of anchored lines current too (what an older Velstave, or a
  // line whose clip is deleted later, falls back to)
  for (const l of byId.values()) {
    if (!l.anchor) continue;
    const at = resolveLine(project, l);
    if (!at.anchored) continue;
    const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
    l.time = r3(at.start);
    if (at.end != null) l.end = r3(at.end);
    if (l.words?.length === at.words.length) l.words = l.words.map((w, i) => ({ ...w, t: r3(at.words[i].t), ...(at.words[i].e != null ? { e: r3(at.words[i].e) } : {}) }));
  }
  for (const t of project.tracks || []) for (const r of t.regions || []) {
    if (!r.lyrics?.length) continue;
    r.lyrics = r.lyrics.filter((b) => {
      const m = String(b.id).match(/^[gw]-(.+)$/);
      if (!m) return true;
      const l = byId.get(m[1]);
      if (!l) return false; // its line was deleted
      if (l.anchor?.region === r.id && l.anchor.src != null) { b.t = l.anchor.src; b.text = l.text; }
      return true;
    });
  }
}

/** A bubble was moved or edited on the timeline: carry that to its line. */
export function bubbleToLine(project, doc, regionId, bubble) {
  const m = String(bubble.id).match(/^[gw]-(.+)$/);
  if (!m) return;
  for (const s of doc.sections) for (const l of s.lines) {
    if (l.id !== m[1]) continue;
    l.text = bubble.text;
    const hit = findRegion(project, regionId);
    if (!hit || !anchorable(hit.region)) return;
    if (l.anchor?.region !== regionId) { setLineTime(project, l, 'start', sourceToSong(project, hit.region, bubble.t)); return; }
    const dt = bubble.t - l.anchor.src;
    l.anchor = { ...l.anchor, src: bubble.t, ...(l.anchor.srcEnd != null ? { srcEnd: l.anchor.srcEnd + dt } : {}), words: (l.anchor.words || []).map((w) => ({ t: w.t == null ? null : w.t + dt, e: w.e == null ? null : w.e + dt })) };
    const at = resolveLine(project, l);
    l.time = at.start; if (at.end != null) l.end = at.end;
  }
}

/**
 * How late the recogniser's word times run when a recording gives nothing clear to
 * measure against (a full mix has no silences): measured on Velstave's references,
 * two voices at two speeds, clean and over a music bed: 0.35 to 0.38 s.
 */
export const TYPICAL_RECOGNISER_LAG = -0.36;

/**
 * Correct the speech recogniser's word times from the recording itself. Its times run
 * late (measured: about 0.35 s on clear speech) and the last word of a phrase spills into
 * the pause after it. Where a phrase starts right after a clear silence, its start is
 * moved to where the voice actually begins; phrases without a clear start (a full mix)
 * get this recording's own median correction, or none, marked uncertain, if no phrase had
 * a clear start. If none had one, the typical lag is used, and every line is marked as an
 * estimate. Ends move the same way and then to where the voice stops, when that's clear.
 * `frames` are 30 ms frames ({ t, rms }) of the same audio, `floor` its silence level.
 */
export function refinePhraseTimes(phrases, frames, floor) {
  if (!phrases.length || !frames.length) return { phrases, lag: null, snapped: 0, onsets: [], offsets: [] };
  const hop = frames.length > 1 ? frames[1].t - frames[0].t : 0.03;
  const loud = (f) => f.rms > floor;
  const quietRun = Math.max(1, Math.round(0.15 / hop)); // at least 150 ms of silence before an onset
  // clear onsets: silence for 150 ms, then sound
  const onsets = [];
  for (let i = quietRun; i < frames.length; i++) {
    if (!loud(frames[i])) continue;
    let ok = true;
    for (let k = 1; k <= quietRun; k++) if (loud(frames[i - k])) { ok = false; break; }
    if (ok) onsets.push(frames[i].t);
  }
  const offsets = [];
  for (let i = 1; i < frames.length; i++) if (loud(frames[i - 1]) && !loud(frames[i])) {
    let ok = true;
    for (let k = 0; k < quietRun && i + k < frames.length; k++) if (loud(frames[i + k])) { ok = false; break; }
    if (ok) offsets.push(frames[i].t);
  }
  const deltas = phrases.map((p) => {
    // the latest clear onset in the second before the recognised start (or just after it)
    let best = null;
    for (const o of onsets) if (o >= p.time - 1.0 && o <= p.time + 0.15) best = o;
    return best == null ? null : best - p.time;
  });
  const found = deltas.filter((d) => d != null).sort((a, b) => a - b);
  const lag = found.length ? found[found.length >> 1] : null;
  const out = phrases.map((p, i) => {
    const d = deltas[i] ?? lag ?? TYPICAL_RECOGNISER_LAG;
    const uncertain = deltas[i] == null && lag == null;
    let end = p.end != null ? p.end + d : null;
    if (end != null) {
      // the voice's clear stop nearest the corrected end (the last word often spills into the pause)
      let near = null;
      for (const o of offsets) if (o > p.time + d && o >= end - 0.6 && o <= end + 0.3 && (near == null || Math.abs(o - end) < Math.abs(near - end))) near = o;
      if (near != null) end = near;
    }
    const words = p.words.map((w, k) => {
      const t = w.t + d;
      const nextT = p.words[k + 1] ? p.words[k + 1].t + d : end;
      const e = w.e != null ? Math.min(w.e + d, nextT ?? Infinity, end ?? Infinity) : nextT;
      return { ...w, t: Math.max(p.time + d, t), e: e == null ? null : Math.max(t, e) };
    });
    return { ...p, time: p.time + d, end, words, uncertain };
  });
  return { phrases: out, lag, snapped: found.length, onsets, offsets };
}
