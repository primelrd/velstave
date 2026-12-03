// The song's lyrics as one document: sections (verse, chorus...) of lines,
// each line with an optional start and end in the song (seconds), a singer,
// optional word times (from transcription), and, when timed from a recording,
// an anchor to that clip (see lyricsTiming.js, which every time read goes
// through). Plain text and LRC go in and out.
import { uid } from './model.js';
import { resolvedLines, resolveLine, setLineTime, anchorable, clipCovers, sourceToSong } from './lyricsTiming.js';

export const SECTION_KINDS = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Post-chorus', 'Bridge', 'Outro', 'Other'];

export function emptyLyrics() {
  return { sections: [], display: 'phrase', follow: true };
}
export const lyricsOf = (project) => ({ ...emptyLyrics(), ...(project.lyrics || {}) });
export const newLine = (text = '', patch = {}) => ({ id: uid('ln'), text, time: null, speaker: 0, ...patch });
export const newSection = (kind = 'Verse', lines = [newLine()]) => ({ id: uid('sec'), kind, name: '', lines });

/** Every line in order, with its section. */
export function allLines(doc) {
  return doc.sections.flatMap((s) => s.lines.map((l) => ({ ...l, section: s.id })));
}

/** The line being sung at `t` seconds: the last timed line that has started. */
export function currentLineId(doc, t) {
  let best = null;
  for (const l of allLines(doc)) if (l.time != null && l.time <= t + 0.02 && (!best || l.time >= best.time)) best = l;
  return best?.id || null;
}

export const fmtTime = (s) => (s == null ? '' : `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`);
export function parseTime(text) {
  const m = String(text).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] || 0) * 60 + Number(m[2]) : null;
}

// a section label on its own line, with or without brackets or a colon ("Chorus", "Verse 2", "[Pre-Chorus]")
const BARE_HEADER = /^(intro|verse|pre-?chorus|chorus|post-?chorus|hook|refrain|bridge|interlude|breakdown|outro)(\s*\d+)?$/i;
const kindOf = (label) => {
  const l = label.toLowerCase().replace(/\s*\d+$/, '').replace('prechorus', 'pre-chorus').replace('postchorus', 'post-chorus');
  return SECTION_KINDS.find((k) => l === k.toLowerCase()) || SECTION_KINDS.find((k) => k !== 'Chorus' && l.startsWith(k.toLowerCase())) || (l.startsWith('chorus') ? 'Chorus' : 'Other');
};

/**
 * Text in: blank lines separate sections; a line like "[Chorus]", "Chorus:" or a bare
 * section name ("Pre-Chorus", "Verse 2") names the next section and is never a sung
 * line; "[01:12.40] words" (LRC) sets a line's time. A text with a blank line after
 * (nearly) every line is read as one lyric per line, with sections only at the labels.
 */
export function importText(text) {
  const sections = [];
  let cur = null;
  const start = (kind, name = '') => { cur = { id: uid('sec'), kind, name, lines: [] }; sections.push(cur); };
  const rows = String(text).replace(/\r/g, '').split('\n');
  const content = rows.filter((r) => r.trim()).length;
  const blanks = rows.filter((r, i) => !r.trim() && i > 0 && rows[i - 1].trim()).length;
  const spaced = content >= 4 && blanks >= content * 0.6;
  for (const raw of rows) {
    const line = raw.trim();
    if (!line) { if (!spaced) cur = null; continue; }
    const header = line.match(/^\[([A-Za-z][\w -]*)\]$/) || line.match(/^([A-Za-z][\w -]{0,20}):$/) || (BARE_HEADER.test(line) ? [line, line] : null);
    if (header && !/^\d/.test(header[1])) {
      const kind = kindOf(header[1]);
      start(kind, kind === 'Other' || /\d/.test(header[1]) ? header[1] : '');
      continue;
    }
    if (/^\[(ar|ti|al|by|offset|length|re|ve):/i.test(line)) continue; // LRC tags
    const lrc = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (!cur) start(sections.length ? 'Verse' : 'Verse');
    cur.lines.push(newLine(lrc ? lrc[3] : line, lrc ? { time: Number(lrc[1]) * 60 + Number(lrc[2]) } : {}));
  }
  return { ...emptyLyrics(), sections };
}

export function exportText(doc) {
  return doc.sections.map((s) => [`[${s.name || s.kind}]`, ...s.lines.map((l) => l.text)].join('\n')).join('\n\n') + '\n';
}
export function exportLrc(doc, title = '', project = null) {
  const t = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
  // where each line is heard in the song now (anchored lines follow their clip)
  const timed = project ? resolvedLines(project, doc).map((l) => ({ ...l, time: l.at.start })) : allLines(doc);
  const lines = timed.filter((l) => l.time != null).sort((a, b) => a.time - b.time).map((l) => `[${t(l.time)}]${l.text}`);
  return `${title ? `[ti:${title}]\n` : ''}${lines.join('\n')}\n`;
}

/**
 * Put timed lines on the audio clips of a track as bubbles (replacing bubbles
 * that came from the Writer before; hand-made bubbles stay), and tie each line
 * to the recording it falls on, so it stays with the voice from now on.
 * Reversed and looping clips get no bubbles (their recording time isn't one place).
 */
export function placeOnClips(project, trackId, doc) {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) return 0;
  let placed = 0;
  for (const r of track.regions) r.lyrics = (r.lyrics || []).filter((l) => !String(l.id).startsWith('w-'));
  for (const s of doc.sections) for (const l of s.lines) {
    const at = resolveLine(project, l);
    if (at.start == null || !l.text.trim()) continue;
    const r = track.regions.find((x) => anchorable(x) && clipCovers(project, x, at.start));
    if (!r) continue;
    if (l.anchor?.region !== r.id) {
      const end = at.end;
      setLineTime(project, l, 'start', at.start, { trackId });
      if (end != null) setLineTime(project, l, 'end', end, { trackId });
    }
    if (l.anchor?.region !== r.id) continue;
    // a line already carried by a generated (g-) bubble keeps that one
    if (!r.lyrics.some((b) => b.id === `g-${l.id}`)) r.lyrics.push({ id: `w-${l.id}`, t: l.anchor.src, text: l.text, speaker: l.speaker || 0 });
    placed++;
  }
  return placed;
}

const countWords = (text) => String(text).split(/\s+/).filter(Boolean).length;

/**
 * Split a line into two at a word boundary: `firstText` stays, `second` (a new line with
 * the rest of the text) takes the words after it, with their times, and starts at the
 * first of them. Without word times the second line is left untimed.
 */
export function splitLineWords(line, firstText, second) {
  const k = countWords(firstText);
  const a = { ...line, text: firstText };
  const b = { ...second };
  const words = line.words || [];
  if (words.length > k && k > 0) {
    a.words = words.slice(0, k);
    b.words = words.slice(k);
    b.time = b.words[0].t ?? null;
    b.end = line.end ?? null;
    a.end = b.words[0].t ?? a.end ?? null;
    if (line.anchor?.words?.length === words.length) {
      const aw = line.anchor.words;
      a.anchor = { ...line.anchor, words: aw.slice(0, k), srcEnd: aw[k].t ?? line.anchor.srcEnd };
      b.anchor = { region: line.anchor.region, src: aw[k].t, ...(line.anchor.srcEnd != null ? { srcEnd: line.anchor.srcEnd } : {}), words: aw.slice(k) };
      if (b.anchor.src == null) delete b.anchor;
    }
    if (line.uncertain) b.uncertain = true;
  } else if (words.length) {
    // the split isn't between known words: the times no longer match the text
    delete a.words;
    if (a.anchor) a.anchor = { ...a.anchor, words: [] };
  }
  return [a, b];
}

/** Join line `b` onto line `a`: the text given, `a`'s start, `b`'s end, both lines' word times when they line up. */
export function mergeLineWords(a, b, text) {
  const m = { ...a, text };
  if (b.end != null || a.end != null) m.end = b.end ?? a.end;
  const sameClip = a.anchor && b.anchor && a.anchor.region === b.anchor.region;
  if (a.words?.length && b.words?.length && (!a.anchor || sameClip)) {
    m.words = [...a.words, ...b.words];
    if (sameClip) m.anchor = { ...a.anchor, words: [...(a.anchor.words || []), ...(b.anchor.words || [])], ...(b.anchor.srcEnd != null ? { srcEnd: b.anchor.srcEnd } : {}) };
  } else {
    delete m.words;
    if (m.anchor) m.anchor = { ...m.anchor, words: [] };
  }
  if (a.uncertain || b.uncertain) m.uncertain = true;
  return m;
}

/** A song's own lyric-bubble style, as saved in the song: known keys, checked values. */
export const LYRIC_STYLE_KEYS = ['show', 'size', 'bold', 'textColor', 'opacity', 'border'];
export function sanitizeLyricStyle(s) {
  if (!s || typeof s !== 'object') return undefined;
  const o = {};
  if (typeof s.show === 'boolean') o.show = s.show;
  if ([9, 10, 11, 12].includes(s.size)) o.size = s.size;
  if (typeof s.bold === 'boolean') o.bold = s.bold;
  if (typeof s.textColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.textColor)) o.textColor = s.textColor;
  if (Number.isFinite(s.opacity)) o.opacity = Math.min(1, Math.max(0.3, s.opacity));
  if (['none', 'thin', 'outline'].includes(s.border)) o.border = s.border;
  return o;
}

const ms = (x) => (x == null ? null : Math.round(x * 1000) / 1000);

/**
 * Write a transcription into the song: Writer lines and, for a clip, its bubbles.
 * Phrase times are seconds from the start of what was transcribed. Lines from a clip
 * are anchored to it (they stay with the voice when the clip is moved, trimmed,
 * re-pitched or the tempo changes); each has an end, so nothing lights up in the pauses.
 */
export function applyTranscription(p, phrases, { region = null, title = 'Transcribed' } = {}) {
  const lines = [];
  if (region) {
    const r = p.tracks.flatMap((t) => t.regions).find((x) => x.id === region.id);
    const from = r.offset || 0; // the transcription started at the clip's trim point
    const song = (rel) => (rel == null ? null : ms(sourceToSong(p, r, from + rel)));
    const canAnchor = anchorable(r);
    r.lyrics = (r.lyrics || []).filter((l) => !String(l.id).startsWith('g-'));
    for (const ph of phrases) {
      const line = newLine(ph.text, {
        time: song(ph.time),
        end: song(ph.end),
        words: ph.words.map((w) => ({ w: w.w, t: song(w.t), ...(w.e != null ? { e: song(w.e) } : {}) })),
        ...(ph.uncertain ? { uncertain: true } : {}),
        ...(canAnchor ? { anchor: { region: r.id, src: ms(from + ph.time), ...(ph.end != null ? { srcEnd: ms(from + ph.end) } : {}), words: ph.words.map((w) => ({ t: ms(from + w.t), e: w.e == null ? null : ms(from + w.e) })) } } : {}),
      });
      lines.push(line);
      r.lyrics.push({ id: `g-${line.id}`, t: ms(from + ph.time), text: ph.text, speaker: 0 });
    }
  } else {
    for (const ph of phrases) lines.push(newLine(ph.text, { time: ms(ph.time), end: ms(ph.end), words: ph.words.map((w) => ({ w: w.w, t: ms(w.t), ...(w.e != null ? { e: ms(w.e) } : {}) })), ...(ph.uncertain ? { uncertain: true } : {}) }));
  }
  p.lyrics = lyricsOf(p);
  // running it again replaces that source's earlier transcription
  p.lyrics.sections = [...p.lyrics.sections.filter((s) => s.name !== title), { ...newSection('Other', lines), id: uid('sec'), name: title }];
  return lines.length;
}

/**
 * Write an alignment (lyricsAlign.alignLyrics) into the song's own lines: their text is
 * kept; their start, end and word times come from the recording, anchored to the clip.
 * Times in `aligned` are seconds from `from` in the recording. Lines with no time found
 * keep what they had, marked uncertain. Returns how many lines were timed.
 */
export function applyAlignment(p, regionId, aligned, from = 0) {
  const r = p.tracks.flatMap((t) => t.regions).find((x) => x.id === regionId);
  if (!r) return 0;
  const canAnchor = anchorable(r);
  const song = (rel) => (rel == null ? null : ms(sourceToSong(p, r, from + rel)));
  const byId = new Map(aligned.lines.map((l) => [l.id, l]));
  p.lyrics = lyricsOf(p);
  r.lyrics = (r.lyrics || []).filter((b) => !String(b.id).startsWith('g-'));
  let n = 0;
  p.lyrics.sections = p.lyrics.sections.map((s) => ({ ...s, lines: s.lines.map((l0) => {
    const a = byId.get(l0.id);
    if (!a) return l0;
    const l = { ...l0 };
    if (a.start == null) { l.uncertain = true; return l; }
    l.time = song(a.start);
    l.end = song(a.end);
    l.words = a.words.map((w) => ({ w: w.w, t: song(w.t), ...(w.e != null ? { e: song(w.e) } : {}) }));
    if (a.uncertain) l.uncertain = true; else delete l.uncertain;
    if (canAnchor) {
      l.anchor = { region: r.id, src: ms(from + a.start), srcEnd: ms(from + a.end), words: a.words.map((w) => ({ t: w.t == null ? null : ms(from + w.t), e: w.e == null ? null : ms(from + w.e) })) };
      r.lyrics.push({ id: `g-${l.id}`, t: l.anchor.src, text: l.text, speaker: l.speaker || 0 });
    } else delete l.anchor;
    n++;
    return l;
  }) }));
  return n;
}

/**
 * A vocal track's Lyrics header: the small bar above its controls, and how that
 * track's lyric bubbles look. Saved on the track; only known keys and valid values
 * are kept (colours are any #rrggbb).
 */
export const LYRICS_FONTS = { system: 'system-ui, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'ui-monospace, Consolas, monospace', rounded: '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif', condensed: '"Arial Narrow", "Segoe UI", sans-serif' };
export const LYRICS_BORDERS = ['none', 'thin', 'outline', 'dashed'];
export const LYRICS_HIGHLIGHTS = ['bold', 'underline', 'glow', 'none'];
export const defaultLyricsHeader = (index = 0) => ({ show: true, name: `Lyrics ${index + 1}`, speaker: '', bg: '#20242c', text: '#ffffff', bubble: '#3b6fd8', bubbleText: '#ffffff', font: 'system', size: 11, border: 'none', opacity: 0.95, align: 'left', highlight: 'bold', bubbles: true, words: false });
const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export function sanitizeLyricsHeader(h, index = 0) {
  if (!h || typeof h !== 'object') return undefined;
  const d = defaultLyricsHeader(index);
  const o = {};
  o.show = typeof h.show === 'boolean' ? h.show : d.show;
  o.name = typeof h.name === 'string' ? h.name.slice(0, 40) : d.name;
  o.speaker = typeof h.speaker === 'string' ? h.speaker.slice(0, 40) : '';
  for (const k of ['bg', 'text', 'bubble', 'bubbleText']) o[k] = hex(h[k]) ? h[k].toLowerCase() : d[k];
  o.font = h.font in LYRICS_FONTS ? h.font : d.font;
  o.size = Number.isFinite(h.size) ? Math.min(20, Math.max(8, Math.round(h.size))) : d.size;
  o.border = LYRICS_BORDERS.includes(h.border) ? h.border : d.border;
  o.opacity = Number.isFinite(h.opacity) ? Math.min(1, Math.max(0.2, h.opacity)) : d.opacity;
  o.align = ['left', 'center', 'right'].includes(h.align) ? h.align : d.align;
  o.highlight = LYRICS_HIGHLIGHTS.includes(h.highlight) ? h.highlight : d.highlight;
  o.bubbles = typeof h.bubbles === 'boolean' ? h.bubbles : d.bubbles;
  o.words = typeof h.words === 'boolean' ? h.words : d.words;
  return o;
}
