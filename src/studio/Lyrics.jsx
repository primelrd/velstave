// Lyrics on vocal clips: small message-style bubbles riding on the clip at the
// moment each line is sung, coloured by who sings it (speakers are named by the
// song-maker; nothing is guessed from the voice). Drag a bubble to retime it,
// double-click to edit it; the Lyrics tab of the clip editor lists every line.
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { clipPlaybackRate } from './audioClipEditing.js';
import { startDrag } from './drag.js';
import { uid } from './model.js';
import GenerateLyrics from './GenerateLyrics.jsx';
import { sanitizeLyricStyle, lyricsOf } from './lyricsDoc.js';
import { bubbleToLine } from './lyricsTiming.js';
import { LYRICS_FONTS } from './lyricsDoc.js';
import { lyricsHeaderOf, borderCss } from './LyricsHeader.jsx';
import { useMeterLoop } from './meterLoop.js';

const KEY = 'slatewave:lyrics';
const listeners = new Set();
export function getLyricPrefs() {
  const d = { show: true, size: 10, bold: false, textColor: '#ffffff', opacity: 0.95, border: 'none' };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return d; }
}
export function setLyricPrefs(patch) {
  const next = { ...getLyricPrefs(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((fn) => fn(next));
}
export function useLyricPrefs() {
  const [p, setP] = useState(getLyricPrefs);
  useEffect(() => { listeners.add(setP); return () => listeners.delete(setP); }, []);
  return p;
}

const songStyle = (prefs, project) => ({ ...prefs, ...(sanitizeLyricStyle(project.lyricStyle) || {}) });
/** The bubble style for this song, and the height of the lyric band above a clip's waveform (0 when none). */
export function useLyricBand(region, project, track = null) {
  const prefs = songStyle(useLyricPrefs(), project);
  // a track's Lyrics header sets that track's bubble look (and can hide them)
  const index = track ? project.tracks.findIndex((t) => t.id === track.id) : -1;
  const head = track?.lyricsHeader ? lyricsHeaderOf(track, index) : null;
  const size = head ? head.size : prefs.size;
  const show = prefs.show && (!head || head.bubbles);
  const band = show && region.lyrics?.length ? Math.round(size * 1.5 + 8) : 0;
  return { prefs, band, head, show, size };
}

export const speakerNames = (project) => project.speakers?.length ? project.speakers : ['Voice 1', 'Voice 2'];
const speakerColor = (i) => `var(--color-lyric-${(i % 2) + 1})`;

function editRegion(update, regionId, fn, opts) {
  update((p) => {
    for (const t of p.tracks) {
      const r = t.regions.find((x) => x.id === regionId);
      if (r) return fn(r, p);
    }
  }, opts);
}

/** Change one bubble; a bubble that belongs to a Writer line (generated or placed) carries the change to it. */
function editBubble(update, regionId, bubbleId, fn, opts) {
  editRegion(update, regionId, (r, p) => {
    const q = r.lyrics?.find((y) => y.id === bubbleId);
    if (!q) return;
    fn(q);
    if (/^[gw]-/.test(String(q.id))) { p.lyrics = lyricsOf(p); bubbleToLine(p, p.lyrics, regionId, q); }
  }, opts);
}

/** Bubbles drawn inside an audio clip on the timeline. */
export function LyricBubbles({ region, project, update, snapshot, track = null }) {
  const { prefs, band, head, show, size } = useLyricBand(region, project, track);
  const [editing, setEditing] = useState(null);
  const spb = 60 / project.bpm;
  const rate = clipPlaybackRate(region);
  // the bubble being sung now (the heard clock, in the recording's time), for the header's highlight style
  const [singing, setSinging] = useState(null);
  const sorted = [...(region.lyrics || [])].sort((a, b) => a.t - b.t);
  useMeterLoop(() => {
    if (!head || head.highlight === 'none' || !engine.playing) { if (singing) setSinging(null); return; }
    const src = (region.offset || 0) + (engine.heardBeat() - region.start) * spb * rate;
    let id = null;
    for (let i = 0; i < sorted.length; i++) if (sorted[i].t <= src && src < Math.min(sorted[i + 1]?.t ?? Infinity, sorted[i].t + 8)) id = sorted[i].id;
    if (id !== singing) setSinging(id);
  }, [head?.highlight, region.lyrics, region.start, region.offset, spb, rate, singing]);
  if (!show || !region.lyrics?.length) return null;
  const lineWords = head?.words ? new Map((project.lyrics?.sections || []).flatMap((s) => s.lines).map((l) => [l.id, l.words || []])) : null;
  const xOf = (t) => ((t - (region.offset || 0)) / (spb * rate)) * project.zoom;
  const width = region.length * project.zoom;
  const names = speakerNames(project);
  return region.lyrics.map((l) => {
    const x = xOf(l.t);
    if (x < -4 || x > width - 8) return null;
    const onDown = (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const t0 = l.t;
      let snapped = false;
      startDrag(e, (dx) => {
        if (!snapped) { snapshot(); snapped = true; }
        const t = Math.max(0, t0 + (dx / project.zoom) * spb * rate);
        editBubble(update, region.id, l.id, (q) => { q.t = Math.round(t * 1000) / 1000; }, { record: false });
      });
    };
    return (
      <div
        key={l.id}
        data-lyric={l.id}
        data-singing={singing === l.id ? '1' : undefined}
        title={`${head?.speaker || names[l.speaker || 0] || 'Voice'} · ${l.t.toFixed(2)} s into the take (drag to move, double-click to edit)${lineWords?.get(String(l.id).replace(/^[gw]-/, ''))?.length ? `\n${lineWords.get(String(l.id).replace(/^[gw]-/, '')).map((w) => `${w.w} ${w.t != null ? w.t.toFixed(2) : '—'}`).join('  ')}` : ''}`}
        onPointerDown={onDown}
        onDoubleClick={(e) => { e.stopPropagation(); setEditing(l.id); }}
        className="absolute z-[5] max-w-[180px] cursor-ew-resize overflow-hidden rounded-full px-1.5 leading-tight text-white shadow-md"
        // its own band between the clip name and the waveform: never written over the wave
        style={head ? {
          left: Math.max(0, x), top: 17, height: band - 2, display: 'flex', alignItems: 'center', justifyContent: head.align === 'center' ? 'center' : head.align === 'right' ? 'flex-end' : 'flex-start',
          background: head.bubble, color: head.bubbleText, opacity: head.opacity, fontSize: size, fontFamily: LYRICS_FONTS[head.font], border: borderCss(head.border, head.bubbleText),
          fontWeight: singing === l.id && head.highlight === 'bold' ? 700 : 400, textDecoration: singing === l.id && head.highlight === 'underline' ? 'underline' : 'none', boxShadow: singing === l.id && head.highlight === 'glow' ? `0 0 10px ${head.bubble}` : undefined,
        } : { left: Math.max(0, x), top: 17, height: band - 2, display: 'flex', alignItems: 'center', background: speakerColor(l.speaker || 0), color: prefs.textColor, opacity: prefs.opacity, fontSize: prefs.size, fontWeight: prefs.bold ? 600 : 400, border: prefs.border === 'thin' ? '1px solid rgba(255,255,255,0.45)' : prefs.border === 'outline' ? `1.5px solid ${prefs.textColor}` : 'none' }}
      >
        {editing === l.id ? (
          <input
            autoFocus
            aria-label="Lyric text"
            defaultValue={l.text}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
            onBlur={(e) => { const v = e.target.value; setEditing(null); editBubble(update, region.id, l.id, (q) => { q.text = v; }, { record: true }); }}
            className="w-28 bg-transparent text-white outline-none"
            style={{ fontSize: prefs.size }}
          />
        ) : <span className="truncate">{l.text || '…'}</span>}
      </div>
    );
  });
}

/** The Lyrics tab of an audio clip: every line with its time, words and singer. */
export function LyricsPanel({ region, project, update, snapshot, notify }) {
  const prefs = songStyle(useLyricPrefs(), project);
  // a change is the song's style (saved with it) and becomes the usual style for new songs
  const setStyle = (patch) => { setLyricPrefs(patch); update((p) => { p.lyricStyle = { ...(p.lyricStyle || {}), ...patch }; }, { record: false }); };
  const [gen, setGen] = useState(false);
  const lines = [...(region.lyrics || [])].sort((a, b) => a.t - b.t);
  const names = speakerNames(project);
  const spb = 60 / project.bpm;
  const rate = clipPlaybackRate(region);
  const add = () => {
    // at the playhead if it is over the clip, else just after the last line
    const beat = engine.getBeat?.() ?? region.start;
    const inClip = beat >= region.start && beat < region.start + region.length;
    const t = inClip ? (region.offset || 0) + (beat - region.start) * spb * rate : (lines.at(-1)?.t ?? region.offset ?? 0) + 1;
    editRegion(update, region.id, (r) => { r.lyrics = [...(r.lyrics || []), { id: uid('lyr'), t: Math.round(t * 1000) / 1000, text: '', speaker: lines.at(-1)?.speaker || 0 }]; }, { record: true });
  };
  const set = (id, patch, opts = { record: false }) => editBubble(update, region.id, id, (q) => { Object.assign(q, patch); }, opts);
  return (
    <div className="studio-scroll h-full overflow-auto bg-deck p-4 text-xs text-mute" data-lyrics-panel="">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-text"><input type="checkbox" className="accent-teal" checked={prefs.show} onChange={(e) => setStyle({ show: e.target.checked })} /> Show lyric bubbles on the timeline</label>
        <label className="flex items-center gap-1">Size
          <select aria-label="Lyric size" value={prefs.size} onChange={(e) => setStyle({ size: Number(e.target.value) })} className="rounded border border-line bg-ink px-1 py-0.5 text-text">{[9, 10, 11, 12].map((s) => <option key={s} value={s}>{s}px</option>)}</select>
        </label>
        <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-teal" checked={prefs.bold} onChange={(e) => setStyle({ bold: e.target.checked })} /> Bold</label>
        <label className="flex items-center gap-1">Text <input type="color" aria-label="Bubble text colour" value={prefs.textColor} onChange={(e) => setStyle({ textColor: e.target.value })} className="h-5 w-7 rounded border border-line bg-ink" /></label>
        <label className="flex items-center gap-1">Opacity <input type="range" aria-label="Bubble opacity" min={0.3} max={1} step={0.05} value={prefs.opacity} onChange={(e) => setStyle({ opacity: Number(e.target.value) })} className="fader w-16" /></label>
        <label className="flex items-center gap-1">Border
          <select aria-label="Bubble border" value={prefs.border} onChange={(e) => setStyle({ border: e.target.value })} className="rounded border border-line bg-ink px-1 py-0.5 text-text"><option value="none">None</option><option value="thin">Thin</option><option value="outline">Outline</option></select>
        </label>
        <span className="text-dim">Bubble colours: Settings → Your colours.</span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span>Singers</span>
        {names.slice(0, 2).map((n, i) => (
          <input key={i} aria-label={`Singer ${i + 1} name`} value={n} onPointerDown={snapshot} onChange={(e) => update((p) => { const s = [...speakerNames(p)]; s[i] = e.target.value; p.speakers = s; }, { record: false })}
            className="w-28 rounded border border-line bg-ink px-1.5 py-0.5 text-white" style={{ background: speakerColor(i) }} />
        ))}
      </div>
      {gen ? <GenerateLyrics project={project} region={region} update={update} notify={notify} onClose={() => setGen(false)} /> : (
        <button type="button" onClick={() => setGen(true)} className="mb-2 rounded-md border border-line px-2 py-1 text-text hover:border-teal">Generate lyrics from this clip…</button>
      )}
      <ol className="space-y-1" aria-label="Lyric lines">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2">
            <input type="number" aria-label="Lyric time" step={0.05} min={0} value={l.t} onFocus={snapshot} onChange={(e) => set(l.id, { t: Math.max(0, Number(e.target.value) || 0) })} className="w-20 rounded border border-line bg-ink px-1.5 py-0.5 font-mono text-text" />
            <span className="text-dim">s</span>
            <input aria-label="Lyric line" value={l.text} placeholder="Words…" onFocus={snapshot} onChange={(e) => set(l.id, { text: e.target.value })} className="min-w-0 flex-1 rounded border border-line bg-ink px-1.5 py-0.5 text-text" />
            <select aria-label="Singer" value={l.speaker || 0} onChange={(e) => set(l.id, { speaker: Number(e.target.value) }, { record: true })} className="rounded border border-line px-1 py-0.5 text-white" style={{ background: speakerColor(l.speaker || 0) }}>
              {names.slice(0, 2).map((n, i) => <option key={i} value={i}>{n}</option>)}
            </select>
            <button type="button" aria-label="Delete line" onClick={() => editRegion(update, region.id, (r) => { r.lyrics = r.lyrics.filter((y) => y.id !== l.id); }, { record: true })} className="rounded p-1 text-dim hover:text-rec"><Trash2 size={13} /></button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={add} className="mt-2 inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-text hover:border-teal"><Plus size={12} /> Add a line at the playhead</button>
      <p className="mt-2 text-dim">Times are seconds into the recording, so bubbles stay with the words when the clip is moved or trimmed. On the timeline, drag a bubble to retime it and double-click it to edit.</p>
    </div>
  );
}
