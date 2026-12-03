// Note Sculpt: the notes of a sung (single-voice) audio clip as blocks on a
// pitch/time grid. Drag a block up or down to change its pitch, sideways to
// move it in time; shape its drift, vibrato and the glide into it; correct
// everything to a scale. Edits live in the song (undo works); "Apply" renders
// a new take with Velstave's pitch engine, and Before / After switches between
// it and the untouched original.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Wand2, Play, RotateCcw, Sparkles, Scissors, Combine } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { storage } from '../audio/storage.js';
import { encodeWav } from '../audio/wav.js';
import { pitchFrames, findNotes, renderSculpt, splitNote, mergeWithNext } from '../audio/noteSculpt.js';
import { nearestScaleNote, SCALE_NAMES, SCALES, NOTE_NAMES } from '../audio/pitchCore.js';
import { uid } from './model.js';
import { startDrag } from './drag.js';

const analyses = new Map(); // sourceId -> frames (pitch tracks are deterministic, so cached per take)
const noteName = (m) => `${NOTE_NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
const cents = (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}¢`;
const editKey = (s) => JSON.stringify([s.notes.map((n) => [n.shift || 0, n.drift ?? 1, n.vibrato ?? 1, n.timeShift || 0]), s.transition]);

const channelsOf = (buffer) => Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));

export default function NoteSculpt({ track, region, update, snapshot, notify, onBuffers }) {
  const sculpt = region.sculpt || null;
  const sourceId = sculpt?.sourceId || region.bufferId;
  const source = engine.buffers.get(sourceId);
  const [frames, setFrames] = useState(() => analyses.get(sourceId) || null);
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState(null);
  const [key, setKey] = useState(sculpt?.key ?? 9);
  const [scale, setScale] = useState(sculpt?.scale ?? 2);
  const svg = useRef(null);
  const wrap = useRef(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWidth(Math.max(400, el.clientWidth - 2)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setFrames(analyses.get(sourceId) || null); setSelected(null); }, [sourceId]);

  const setSculpt = (fn, opts) => update((p) => {
    for (const t of p.tracks) {
      const r = t.regions.find((x) => x.id === region.id);
      if (r) return fn(r);
    }
  }, opts);

  const analyse = async () => {
    if (!source) return;
    setBusy('Listening to the take…');
    await new Promise((r) => setTimeout(r, 30));
    const fr = pitchFrames(channelsOf(source), source.sampleRate);
    analyses.set(sourceId, fr);
    setFrames(fr);
    if (!sculpt) {
      const notes = findNotes(fr).map((n) => ({ ...n, shift: 0, drift: 1, vibrato: 1, timeShift: 0 }));
      setSculpt((r) => { r.sculpt = { sourceId: r.bufferId, notes, transition: 0.06, key, scale }; }, { record: true });
      notify?.(notes.length ? `Found ${notes.length} notes.` : 'No sung notes found: Note Sculpt needs a single voice or instrument.', notes.length ? undefined : 'error');
    }
    setBusy('');
  };
  useEffect(() => { if (sculpt && !frames && source) analyse(); }, [sourceId, !!source]); // eslint-disable-line react-hooks/exhaustive-deps

  const notes = sculpt?.notes || [];
  const sel = notes.find((n) => n.id === selected);
  const duration = source ? source.duration : 1;
  const [lo, hi] = useMemo(() => {
    if (!notes.length) return [48, 72];
    const ms = notes.map((n) => n.midi + (n.shift || 0));
    return [Math.floor(Math.min(...ms)) - 3, Math.ceil(Math.max(...ms)) + 3];
  }, [notes]);
  const H = Math.max(180, Math.min(320, (hi - lo) * 14));
  const x = (t) => (t / duration) * width;
  const y = (m) => H - ((m - lo) / (hi - lo)) * H;
  const steps = SCALES[SCALE_NAMES[scale]] || SCALES.chromatic;
  const stale = sculpt && sculpt.renderedFor !== editKey(sculpt);
  const showingAfter = sculpt && region.bufferId === sculpt.renderedId;

  const edit = (id, patch, opts) => setSculpt((r) => { const n = r.sculpt.notes.find((q) => q.id === id); if (n) Object.assign(n, patch); }, opts);

  const onNoteDown = (n) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    setSelected(n.id);
    const sorted = [...notes].sort((a, b) => a.t0 - b.t0);
    const i = sorted.findIndex((q) => q.id === n.id);
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const minD = Math.max(-0.5, prev ? prev.t1 + (prev.timeShift || 0) + 0.01 - n.t0 : -n.t0);
    const maxD = Math.min(0.5, next ? next.t0 + (next.timeShift || 0) - 0.01 - n.t1 : duration - n.t1);
    const box = svg.current.getBoundingClientRect();
    const sx = width / box.width;
    const sy = H / box.height;
    const s0 = n.shift || 0;
    const d0 = n.timeShift || 0;
    let snapped = false;
    startDrag(e, (dx, dy, ev) => {
      if (!snapped) { snapshot(); snapped = true; }
      const semis = -(dy * sy) / (H / (hi - lo));
      // whole semitones (to the nearest note), or fine cents with Alt
      const shift = ev.altKey ? Math.round((s0 + semis) * 100) / 100 : Math.round(n.midi + s0 + semis) - n.midi;
      const time = Math.max(minD, Math.min(maxD, d0 + ((dx * sx) / width) * duration));
      edit(n.id, { shift: Math.round(shift * 1000) / 1000, timeShift: Math.round(time * 1000) / 1000 }, { record: false });
    });
  };

  // cut a note in two (at a time in the take, or in the middle), or join it with the next one
  const split = (n, at = (n.t0 + n.t1) / 2) => {
    const next = splitNote(notes, n.id, at, frames, () => uid('sn'));
    if (!next) { notify?.('That is too close to the end of the note to cut it.', 'error'); return; }
    setSculpt((r) => { r.sculpt.notes = next; }, { record: true });
    setSelected(next.find((q) => q.t0 === n.t0)?.id || null);
  };
  const join = (n) => {
    const next = mergeWithNext(notes, n.id, frames);
    if (!next) { notify?.('There is no note after this one to join.', 'error'); return; }
    setSculpt((r) => { r.sculpt.notes = next; }, { record: true });
  };

  const apply = async () => {
    if (!source || !sculpt) return;
    setBusy('Rendering the new take…');
    await new Promise((r) => setTimeout(r, 30));
    try {
      const fr = frames || pitchFrames(channelsOf(source), source.sampleRate);
      const out = renderSculpt(channelsOf(source), source.sampleRate, fr, sculpt.notes, { transition: sculpt.transition ?? 0.06 });
      const buf = new AudioBuffer({ length: out[0].length, numberOfChannels: out.length, sampleRate: source.sampleRate });
      out.forEach((ch, c) => buf.copyToChannel(ch, c));
      const id = uid('aud');
      await storage.putAudio(id, encodeWav(buf), `${region.name || track.name} (sculpted)`);
      engine.addBuffer(id, buf);
      onBuffers?.();
      const forKey = editKey(sculpt);
      setSculpt((r) => { r.sculpt.renderedId = id; r.sculpt.renderedFor = forKey; r.bufferId = id; }, { record: true });
      notify?.('Note Sculpt applied: the clip now plays the edited take.');
    } catch (err) {
      notify?.(`Note Sculpt could not render: ${err.message}`, 'error');
    } finally {
      setBusy('');
    }
  };

  const correctAll = () => {
    snapshot();
    setSculpt((r) => {
      r.sculpt.key = key;
      r.sculpt.scale = scale;
      for (const n of r.sculpt.notes) n.shift = Math.round((nearestScaleNote(n.midi, key, scale) - n.midi) * 1000) / 1000;
    }, { record: false });
  };

  if (!source) return <p className="p-4 text-xs text-mute">Loading the audio…</p>;
  if (!sculpt) {
    return (
      <div className="flex h-full flex-col items-start gap-3 p-4 text-sm text-mute">
        <p className="max-w-lg">Note Sculpt finds the notes in a single sung voice (or one instrument playing one note at a time) and lets you move, retune and reshape each one. The original take is kept: you can switch back at any time.</p>
        <button type="button" disabled={!!busy} onClick={analyse} className="inline-flex items-center gap-2 rounded-md bg-teal px-3 py-2 text-xs font-semibold text-ink disabled:opacity-50"><Sparkles size={14} /> {busy || 'Find the notes'}</button>
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col" data-note-sculpt="">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5 text-xs text-mute">
        <span className="font-semibold text-text">Note Sculpt</span>
        <span data-note-count={notes.length}>{notes.length} notes</span>
        <span className="mx-1 h-4 w-px bg-line" />
        <label className="flex items-center gap-1">Key
          <select aria-label="Sculpt key" value={key} onChange={(e) => setKey(Number(e.target.value))} className="rounded border border-line bg-ink px-1 py-0.5 text-text">{NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
        </label>
        <select aria-label="Sculpt scale" value={scale} onChange={(e) => setScale(Number(e.target.value))} className="rounded border border-line bg-ink px-1 py-0.5 text-text">{SCALE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
        <button type="button" onClick={correctAll} className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-text hover:border-teal"><Wand2 size={12} /> Correct all to scale</button>
        <label className="flex items-center gap-1">Glide
          <input type="range" aria-label="Note transition" min={0} max={0.3} step={0.005} value={sculpt.transition ?? 0.06} onPointerDown={snapshot} onChange={(e) => setSculpt((r) => { r.sculpt.transition = Number(e.target.value); }, { record: false })} className="fader w-20" />
          <span className="w-10 font-mono text-text">{Math.round((sculpt.transition ?? 0.06) * 1000)}ms</span>
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          {sculpt.renderedId && (
            <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Before or after">
              <button type="button" aria-pressed={!showingAfter} onClick={() => setSculpt((r) => { r.bufferId = r.sculpt.sourceId; }, { record: true })} className={`px-2 py-0.5 ${!showingAfter ? 'bg-teal/20 text-teal' : 'hover:text-text'}`}>Before</button>
              <button type="button" aria-pressed={showingAfter} onClick={() => setSculpt((r) => { r.bufferId = r.sculpt.renderedId; }, { record: true })} className={`px-2 py-0.5 ${showingAfter ? 'bg-teal/20 text-teal' : 'hover:text-text'}`}>After</button>
            </div>
          )}
          <button type="button" disabled={!!busy} onClick={apply} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${stale ? 'bg-teal text-ink' : 'border border-line text-text'} disabled:opacity-50`}><Play size={12} /> {busy || (stale ? 'Apply edits' : 'Applied')}</button>
        </div>
      </div>
      <div ref={wrap} className="studio-scroll min-h-0 flex-1 overflow-auto bg-deck p-2">
        <svg ref={svg} viewBox={`0 0 ${width} ${H}`} width={width} height={H} className="rounded border border-line bg-ink" style={{ touchAction: 'none' }} aria-label="Notes of the take" onPointerDown={() => setSelected(null)}>
          {Array.from({ length: hi - lo + 1 }, (_, k) => {
            const m = lo + k;
            const inScale = steps.includes((((m - key) % 12) + 12) % 12);
            return (
              <g key={m}>
                <rect x={0} y={y(m + 0.5)} width={width} height={H / (hi - lo)} fill={inScale ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.2)'} />
                {inScale && <text x={3} y={y(m) + 3} fontSize="9" fill="rgba(255,255,255,0.45)">{noteName(m)}</text>}
              </g>
            );
          })}
          {frames && (
            <path d={frames.reduce((d, f, i) => (f.midi == null ? d : `${d}${frames[i - 1]?.midi == null ? 'M' : 'L'}${x(f.t).toFixed(1)},${y(f.midi).toFixed(1)}`), '')} fill="none" stroke="rgba(170,170,180,0.55)" strokeWidth="1" />
          )}
          {notes.map((n) => {
            const m = n.midi + (n.shift || 0);
            const x0 = x(n.t0 + (n.timeShift || 0));
            const w = Math.max(4, x(n.t1) - x(n.t0));
            const on = n.id === selected;
            const moved = Math.abs(n.shift || 0) > 0.005 || n.timeShift;
            return (
              <g key={n.id}>
                {frames && moved && (
                  <path d={frames.filter((f) => f.t >= n.t0 && f.t <= n.t1 && f.midi != null).map((f, i) => `${i ? 'L' : 'M'}${x(f.t + (n.timeShift || 0)).toFixed(1)},${y(f.midi + (n.shift || 0)).toFixed(1)}`).join('')} fill="none" stroke="var(--color-teal)" strokeWidth="1" opacity="0.8" />
                )}
                <rect
                  role="button"
                  tabIndex={0}
                  aria-label={`Note ${noteName(m)} at ${(n.t0 + (n.timeShift || 0)).toFixed(2)} s`}
                  aria-pressed={on}
                  data-sculpt-note={n.id}
                  x={x0}
                  y={y(m) - 6}
                  width={w}
                  height={12}
                  rx={5}
                  fill={moved ? 'var(--color-teal)' : 'rgba(220,220,230,0.75)'}
                  stroke={on ? 'var(--color-text)' : 'transparent'}
                  strokeWidth={2}
                  style={{ cursor: 'grab' }}
                  onPointerDown={onNoteDown(n)}
                  onDoubleClick={(e) => {
                    // double-click: cut the note where it was clicked
                    e.stopPropagation();
                    const box = svg.current.getBoundingClientRect();
                    split(n, ((e.clientX - box.left) * (width / box.width) / width) * duration - (n.timeShift || 0));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 's' || e.key === 'S') { e.preventDefault(); split(n); return; }
                    if (e.key === 'j' || e.key === 'J') { e.preventDefault(); join(n); return; }
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      edit(n.id, { shift: (n.shift || 0) + (e.key === 'ArrowUp' ? 1 : -1) }, { record: true });
                    }
                  }}
                >
                  <title>{`${noteName(n.midi)} ${cents(n.midi - Math.round(n.midi))}${moved ? ` → ${noteName(m)} ${cents(m - Math.round(m))}` : ''} (drag up/down for pitch, sideways for timing; Alt for fine; double-click to cut)`}</title>
                </rect>
              </g>
            );
          })}
        </svg>
        <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-mute">
          {sel ? (
            <>
              <span className="font-semibold text-text" data-selected-note={sel.id}>{noteName(sel.midi)} {cents(sel.midi - Math.round(sel.midi))} → {noteName(sel.midi + (sel.shift || 0))} {cents(sel.midi + (sel.shift || 0) - Math.round(sel.midi + (sel.shift || 0)))}</span>
              {[
                ['drift', 'Pitch drift', 0, 1, 1, (v) => `${Math.round(v * 100)}% kept`],
                ['vibrato', 'Vibrato', 0, 2, 1, (v) => `${Math.round(v * 100)}%`],
                ['timeShift', 'Timing', -0.5, 0.5, 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 1000)}ms`],
              ].map(([k, label, min, max, def, fmt]) => (
                <label key={k} className="flex items-center gap-1.5">{label}
                  <input type="range" aria-label={`Note ${label.toLowerCase()}`} min={min} max={max} step={0.01} value={sel[k] ?? def} onPointerDown={snapshot} onChange={(e) => edit(sel.id, { [k]: Number(e.target.value) }, { record: false })} className="fader w-24" />
                  <span className="w-16 font-mono text-text">{fmt(sel[k] ?? def)}</span>
                </label>
              ))}
              <button type="button" onClick={() => edit(sel.id, { shift: 0, drift: 1, vibrato: 1, timeShift: 0 }, { record: true })} className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-text hover:border-teal"><RotateCcw size={11} /> Reset note</button>
              <button type="button" onClick={() => split(sel)} title="Cut this note in two (or double-click it where you want the cut; S)" className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-text hover:border-teal"><Scissors size={11} /> Split</button>
              <button type="button" onClick={() => join(sel)} title="Join with the next note (J)" className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-text hover:border-teal"><Combine size={11} /> Join with next</button>
            </>
          ) : (
            <span>Click a note to shape its drift, vibrato and timing. Drag notes to move them; double-click a note to cut it in two; Ctrl+Z undoes. Apply makes the new take; Before / After compares.</span>
          )}
        </div>
      </div>
    </div>
  );
}
