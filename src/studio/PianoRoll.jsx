// MIDI note editor for one clip: click empty space to draw a note (drag to set
// its length), drag a note to move it, drag its right edge to resize it,
// right-click or double-click to delete it. Keys on the left play the sound.
// Select tool (or Shift/Ctrl-drag in Draw): drag a box to select several notes;
// they move, transpose, copy, paste, duplicate and delete together.
import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Trash2, AlignStartVertical, ZoomIn, ZoomOut, Pencil, BoxSelect, Ghost } from 'lucide-react';
import { useEditPrefs, erasesNotes } from './editPrefs.js';
import { engine, barLength } from '../audio/AudioEngine.js';
import { snapBeat, snapValue, uid, noteName } from './model.js';
import { startDrag } from './drag.js';
import { IconButton } from './controls.jsx';
import { PerformanceNotes } from './performanceNotes.js';
import HScrollbar from './HScrollbar.jsx';

const LOW = 24;
const HIGH = 96;
const ROW = 14;
const KEYS_W = 58;
const isBlack = (m) => [1, 3, 6, 8, 10].includes(m % 12);
// notes copied with Ctrl+C, shared between clips so they paste into another pattern
let noteClipboard = null;

export default function PianoRoll({ project, track, region, update, snapshot }) {
  const [pxPerBeat, setPx] = useState(72);
  const [selected, setSelected] = useState(() => new Set());
  const [marquee, setMarquee] = useState(null);
  const [noteMenu, setNoteMenu] = useState(null);
  const [prefs, setPrefs] = useEditPrefs();
  const tool = prefs.pianoTool === 'select' ? 'select' : 'draw';
  const grid = useRef(null);
  const selectOnly = (id) => setSelected(new Set(id ? [id] : []));
  const selectedNote = selected.size === 1 ? [...selected][0] : null;
  const lastLen = useRef(snapValue(project) * 2);
  const editor = useRef(null);
  const scroller = useRef(null);
  const playRef = useRef(null);
  const previewNotes = useRef(new PerformanceNotes(engine));
  const previewTimers = useRef(new Set());
  const bar = barLength(project);
  const content = region.contentLen;
  const width = content * pxPerBeat;
  const rows = HIGH - LOW + 1;
  const minNote = project.snap ? snapValue(project) : snapValue(project) / 4;
  const showGhosts = prefs.ghostNotes !== false;
  // ghost notes: what the other instrument tracks play under this clip, faint and
  // untouchable, so a bass line can be written against the chords
  const ghosts = [];
  if (showGhosts) {
    for (const t of project.tracks) {
      if (t.id === track.id || t.type !== 'midi' || t.muted) continue;
      for (const r of t.regions) {
        if (!r.notes?.length || r.start >= region.start + region.length || r.start + r.length <= region.start) continue;
        const len = r.contentLen || r.length;
        for (const n of r.notes) {
          for (let k = 0; k * len < r.length + len; k++) {
            const songBeat = r.start + n.start - (r.offset || 0) + k * len;
            if (songBeat < r.start || songBeat >= r.start + r.length) continue;
            const pos = songBeat - region.start + (region.offset || 0);
            if (pos < (region.offset || 0) || pos >= content || songBeat >= region.start + region.length) continue;
            ghosts.push({ key: `${r.id}:${n.id}:${k}`, pitch: n.pitch, start: pos, length: n.length, color: t.color, from: t.name });
          }
        }
      }
    }
  }

  useEffect(() => setSelected(new Set()), [region.id]);
  useEffect(() => () => {
    for (const timer of previewTimers.current) clearTimeout(timer);
    previewTimers.current.clear();
    previewNotes.current.releaseAll();
  }, [track.id]);

  const setRegion = (fn, opts) =>
    update((p) => {
      for (const t of p.tracks) {
        const r = t.regions.find((x) => x.id === region.id);
        if (r) return fn(r);
      }
    }, opts);

  // scroll to the notes (or middle C) when a clip opens
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const notes = region.notes;
    const center = notes.length ? notes.reduce((s, n) => s + n.pitch, 0) / notes.length : 60;
    sc.scrollTop = Math.max(0, (HIGH - center) * ROW - sc.clientHeight / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region.id]);

  // moving playhead inside the clip
  useEffect(() => {
    let raf;
    const tick = () => {
      const el = playRef.current;
      if (el) {
        const b = engine.getBeat();
        const rel = b - region.start;
        if (engine.playing && rel >= 0 && rel < region.length) {
          const inContent = (((rel + region.offset) % content) + content) % content;
          el.style.display = 'block';
          el.style.transform = `translateX(${inContent * pxPerBeat}px)`;
        } else el.style.display = 'none';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [region.start, region.length, region.offset, content, pxPerBeat]);

  const preview = (pitch) => {
    const key = Symbol('piano-roll-preview');
    previewNotes.current.press(key, track, pitch, 0.7);
    const timer = setTimeout(() => {
      previewNotes.current.release(key);
      previewTimers.current.delete(timer);
    }, 220);
    previewTimers.current.add(timer);
  };

  const pitchAt = (y) => HIGH - Math.floor(y / ROW);

  // right-button drag across notes erases them (when right-click erases)
  const startErase = (e) => {
    if (!erasesNotes(prefs)) return;
    e.preventDefault();
    let snapped = false;
    const eraseAt = (ev) => {
      const ids = new Set();
      for (const el of document.elementsFromPoint(ev.clientX, ev.clientY)) {
        const id = el.closest?.('[data-note-id]')?.dataset.noteId;
        if (id && grid.current?.contains(el)) ids.add(id);
      }
      if (!ids.size) return;
      if (!snapped) { snapshot(); snapped = true; }
      setRegion((r) => (r.notes = r.notes.filter((n) => !ids.has(n.id))), { record: false });
      setSelected((s) => new Set([...s].filter((id) => !ids.has(id))));
    };
    eraseAt(e);
    startDrag(e, (dx, dy, ev) => eraseAt(ev));
  };

  const startMarquee = (e, additive) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x0 = e.clientX - rect.left;
    const y0 = e.clientY - rect.top;
    const before = additive ? new Set(selected) : new Set();
    if (!additive) setSelected(new Set());
    startDrag(
      e,
      (dx, dy) => setMarquee({ x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy) }),
      (moved, ev) => {
        setMarquee(null);
        if (!moved) return;
        const x1 = ev.clientX - rect.left;
        const y1 = ev.clientY - rect.top;
        const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)];
        const [t, b] = [Math.min(y0, y1), Math.max(y0, y1)];
        const hits = region.notes.filter((n) => {
          const nl = n.start * pxPerBeat;
          const nr = nl + Math.max(4, n.length * pxPerBeat);
          const nt = (HIGH - n.pitch) * ROW;
          return nr >= l && nl <= r && nt + ROW >= t && nt <= b;
        });
        setSelected(new Set([...before, ...hits.map((n) => n.id)]));
      },
    );
  };

  const onGridDown = (e) => {
    if (e.button === 2) return startErase(e);
    if (e.button !== 0 || e.target.closest('[data-note-id]')) return;
    e.currentTarget.focus({ preventScroll: true });
    setNoteMenu(null);
    if (tool === 'select' || e.shiftKey || e.ctrlKey || e.metaKey) return startMarquee(e, e.shiftKey || e.ctrlKey || e.metaKey);
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const start = Math.max(0, Math.min(content - snapValue(project), snapBeat(project, x / pxPerBeat - (project.snap ? snapValue(project) / 2 : 0))));
    const pitch = Math.max(LOW, Math.min(HIGH, pitchAt(y)));
    const id = uid('n');
    const note = { id, pitch, start, length: Math.min(lastLen.current, content - start), velocity: 0.8 };
    setRegion((r) => r.notes.push(note));
    selectOnly(id);
    preview(pitch);
    startDrag(e, (dx) => {
      const len = Math.min(content - start, Math.max(minNote, snapBeat(project, x / pxPerBeat + dx / pxPerBeat) - start));
      lastLen.current = len;
      setRegion((r) => {
        const n = r.notes.find((q) => q.id === id);
        if (n) n.length = Math.min(len, content - n.start);
      }, { record: false });
    });
  };

  const onNoteDown = (note) => (e) => {
    e.stopPropagation();
    if (e.button === 2) return startErase(e);
    if (e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    setNoteMenu(null);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      setSelected((s) => {
        const next = new Set(s);
        if (next.has(note.id)) next.delete(note.id);
        else next.add(note.id);
        return next;
      });
      return;
    }
    // pressing a note in the selection drags the whole selection
    const group = selected.has(note.id) ? [...selected] : [note.id];
    if (!selected.has(note.id)) selectOnly(note.id);
    const rect = e.currentTarget.getBoundingClientRect();
    const resize = e.clientX > rect.right - 7;
    const orig = { ...note };
    const origins = new Map(region.notes.filter((n) => group.includes(n.id)).map((n) => [n.id, { ...n }]));
    const all = [...origins.values()];
    const minStart = Math.min(...all.map((n) => n.start));
    const maxEnd = Math.max(...all.map((n) => n.start + Math.min(n.length, content)));
    const minPitch = Math.min(...all.map((n) => n.pitch));
    const maxPitch = Math.max(...all.map((n) => n.pitch));
    let snapped = false;
    let lastPitch = note.pitch;
    startDrag(
      e,
      (dx, dy) => {
        if (!snapped) {
          snapshot();
          snapped = true;
        }
        setRegion((r) => {
          if (resize) {
            const n = r.notes.find((q) => q.id === note.id);
            if (!n) return;
            n.length = Math.min(content - orig.start, Math.max(minNote, snapBeat(project, orig.start + orig.length + dx / pxPerBeat) - orig.start));
            lastLen.current = n.length;
            return;
          }
          // one shift for the whole group, kept inside the pattern and the keyboard
          const shift = Math.max(-minStart, Math.min(content - maxEnd, snapBeat(project, orig.start + dx / pxPerBeat) - orig.start));
          const semis = Math.max(LOW - minPitch, Math.min(HIGH - maxPitch, -Math.round(dy / ROW)));
          for (const n of r.notes) {
            const o = origins.get(n.id);
            if (!o) continue;
            n.length = Math.min(o.length, content);
            n.start = o.start + shift;
            n.pitch = o.pitch + semis;
          }
          if (orig.pitch + semis !== lastPitch) {
            lastPitch = orig.pitch + semis;
            preview(lastPitch);
          }
        }, { record: false });
      },
      (moved) => {
        if (!moved) preview(note.pitch);
      },
    );
  };

  const deleteNote = (id) => setRegion((r) => (r.notes = r.notes.filter((n) => n.id !== id)));

  const deleteNotes = (ids) => {
    const set = new Set(ids);
    setRegion((r) => (r.notes = r.notes.filter((n) => !set.has(n.id))));
    setSelected(new Set());
  };
  // copies of notes placed `shift` beats later; the pattern grows by whole bars to hold them
  const placeCopies = (notes, shift) => {
    const copies = notes.map((n) => ({ ...n, id: uid('n'), start: n.start + shift })).filter((n) => n.start >= 0);
    if (!copies.length) return;
    const end = Math.max(...copies.map((n) => n.start + n.length));
    setRegion((r) => {
      if (end > r.contentLen + 1e-9) {
        const grown = Math.min(64 * bar, Math.ceil(end / bar - 1e-9) * bar);
        if (Math.abs(r.length - r.contentLen) < 1e-9) r.length = grown;
        r.contentLen = grown;
      }
      r.notes.push(...copies.filter((n) => n.start < r.contentLen).map((n) => ({ ...n, length: Math.min(n.length, r.contentLen - n.start) })));
    });
    setSelected(new Set(copies.map((n) => n.id)));
  };
  // a group's start and its length rounded up to the grid (so copies land on the beat)
  const span = (notes) => {
    const start = Math.min(...notes.map((n) => n.start));
    const end = Math.max(...notes.map((n) => n.start + n.length));
    const step = snapValue(project);
    return { start, len: Math.max(step, Math.ceil((end - start) / step - 1e-6) * step) };
  };
  const duplicateSelection = () => {
    const notes = region.notes.filter((n) => selected.has(n.id));
    if (notes.length) placeCopies(notes, span(notes).len);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!editor.current?.contains(document.activeElement) || /input|select|textarea/i.test(document.activeElement?.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const chosen = region.notes.filter((n) => selected.has(n.id));
      const handled = () => { e.preventDefault(); e.stopPropagation(); };
      if (mod && k === 'a') {
        handled();
        setSelected(new Set(region.notes.map((n) => n.id)));
      } else if (mod && k === 'c' && chosen.length) {
        handled();
        noteClipboard = { notes: chosen.map((n) => ({ ...n })), ...span(chosen) };
      } else if (mod && k === 'v' && noteClipboard) {
        handled();
        // paste after the selection (pasting again continues the run), else after what was copied
        const from = chosen.length ? span(chosen) : noteClipboard;
        placeCopies(noteClipboard.notes, from.start + from.len - noteClipboard.start);
      } else if (mod && k === 'd' && chosen.length) {
        handled();
        duplicateSelection();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && chosen.length) {
        handled();
        deleteNotes(chosen.map((n) => n.id));
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && chosen.length && !mod) {
        handled();
        const step = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
        if (chosen.every((n) => n.pitch + step >= LOW && n.pitch + step <= HIGH)) setRegion((r) => r.notes.forEach((n) => selected.has(n.id) && (n.pitch += step)));
      } else if (e.key === 'Escape' && (selected.size || noteMenu)) {
        handled();
        setSelected(new Set());
        setNoteMenu(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const sel = region.notes.find((n) => n.id === selectedNote);
  const chosen = region.notes.filter((n) => selected.has(n.id));
  const chosenVelocity = chosen.length ? chosen.reduce((s, n) => s + (n.velocity ?? 0.8), 0) / chosen.length : 0.8;
  const setContentBars = (bars) =>
    setRegion((r) => {
      const newLen = Math.max(1, bars) * bar;
      if (r.length === r.contentLen) r.length = newLen;
      r.contentLen = newLen;
      // Content outside a shortened pattern must not fire in later repetitions.
      r.notes = r.notes.filter((n) => n.start < newLen).map((n) => ({ ...n, length: Math.min(n.length, newLen - n.start) }));
    });

  return (
    <div ref={editor} className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5 text-xs text-mute">
        <span className="font-semibold text-text">{region.name || 'Pattern'}</span>
        <span className="text-dim">on {track.name}</span>
        <span className="mx-1 h-4 w-px bg-line" />
        <span>Pattern length</span>
        <IconButton title="Shorter" className="h-6 w-6" onClick={() => setContentBars(Math.round(content / bar) - 1)}><Minus size={13} /></IconButton>
        <span className="font-mono text-text">{(content / bar).toFixed(content % bar ? 1 : 0)} bar{content === bar ? '' : 's'}</span>
        <IconButton title="Longer" className="h-6 w-6" onClick={() => setContentBars(Math.round(content / bar) + 1)}><Plus size={13} /></IconButton>
        <span className="mx-1 h-4 w-px bg-line" />
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-raised hover:text-text"
          title="Move every note start onto the grid"
          onClick={() => setRegion((r) => r.notes.forEach((n) => {
            n.length = Math.min(n.length, r.contentLen);
            n.start = Math.max(0, Math.min(r.contentLen - n.length, snapBeat(project, n.start, true)));
          }))}
        >
          <AlignStartVertical size={13} /> Quantize
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-raised hover:text-text disabled:opacity-40"
          disabled={!region.notes.length}
          onClick={() => setRegion((r) => (r.notes = []))}
        >
          <Trash2 size={13} /> Clear
        </button>
        <button type="button" aria-pressed={showGhosts} title="Ghost notes: show what the other instrument tracks play here (faint, not editable)" onClick={() => setPrefs({ ghostNotes: !showGhosts })} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${showGhosts ? 'text-teal' : 'hover:bg-raised hover:text-text'}`}><Ghost size={13} /> Ghosts</button>
        <span className="mx-1 h-4 w-px bg-line" />
        <div className="flex overflow-hidden rounded-md border border-line" role="group" aria-label="Piano roll tool">
          {[['draw', 'Draw', Pencil, 'Click to draw notes (Shift-drag still selects)'], ['select', 'Select', BoxSelect, 'Drag a box to select notes']].map(([id, label, Icon, hint]) => (
            <button key={id} type="button" title={hint} aria-pressed={tool === id} onClick={() => setPrefs({ pianoTool: id })} className={`inline-flex items-center gap-1 px-2 py-1 ${tool === id ? 'bg-teal/15 text-teal' : 'hover:bg-raised hover:text-text'}`}>
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>
        {selected.size > 1 && <span data-selected-notes={selected.size} className="text-text">{selected.size} notes selected</span>}
        {chosen.length > 0 && (
          <label className="flex items-center gap-2">
            <span>{sel ? noteName(sel.pitch) : 'Selection'} velocity</span>
            <input
              type="range"
              aria-label="Velocity"
              className="fader w-24"
              min={0.05}
              max={1}
              step={0.01}
              value={chosenVelocity}
              onPointerDown={snapshot}
              onChange={(e) => setRegion((r) => r.notes.forEach((n) => selected.has(n.id) && (n.velocity = Number(e.target.value))), { record: false })}
            />
            <span className="w-8 font-mono text-text">{Math.round(chosenVelocity * 127)}</span>
          </label>
        )}
        <div className="ml-auto flex items-center gap-1">
          <IconButton title="Zoom out" className="h-6 w-6" onClick={() => setPx((v) => Math.max(20, v / 1.25))}><ZoomOut size={14} /></IconButton>
          <IconButton title="Zoom in" className="h-6 w-6" onClick={() => setPx((v) => Math.min(320, v * 1.25))}><ZoomIn size={14} /></IconButton>
        </div>
      </div>

      <div ref={scroller} className="studio-scroll no-hbar relative min-h-0 flex-1 overflow-auto bg-deck no-select">
        <div className="relative flex" style={{ width: KEYS_W + width, height: rows * ROW + 20 }}>
          <div className="sticky left-0 z-20 shrink-0 border-r border-line bg-panel" style={{ width: KEYS_W }}>
            <div className="sticky top-0 z-30 h-5 border-b border-line bg-panel" />
            {Array.from({ length: rows }, (_, i) => {
              const m = HIGH - i;
              const black = isBlack(m);
              return (
                <button
                  type="button"
                  key={m}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    engine.noteOn(track, m, 0.8);
                  }}
                  onPointerUp={() => engine.noteOff(track, m)}
                  onPointerCancel={() => engine.noteOff(track, m)}
                  onPointerLeave={() => engine.noteOff(track, m)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                      e.preventDefault();
                      e.stopPropagation();
                      engine.noteOn(track, m, 0.8);
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      engine.noteOff(track, m);
                    }
                  }}
                  onBlur={() => engine.noteOff(track, m)}
                  className={`flex w-full items-center justify-end border-b pr-1 text-[9px] ${
                    black ? 'border-ink bg-[var(--color-key-black)] text-dim hover:bg-raised' : 'border-line-soft bg-[var(--color-key-white)] text-[var(--color-key-label)] hover:brightness-110'
                  }`}
                  style={{ height: ROW, touchAction: 'none' }}
                  aria-label={noteName(m)}
                >
                  {m % 12 === 0 ? noteName(m) : ''}
                </button>
              );
            })}
          </div>
          <div className="relative" style={{ width }}>
            <div className="sticky top-0 z-10 h-5 border-b border-line bg-panel">
              {Array.from({ length: Math.ceil(content / bar) }, (_, i) => (
                <span key={i} className="absolute top-0.5 font-mono text-[10px] text-mute" style={{ left: i * bar * pxPerBeat + 4 }}>
                  {i + 1}
                </span>
              ))}
            </div>
            <div ref={grid} className={`relative ${tool === 'select' ? 'cursor-crosshair' : ''}`} tabIndex={0} aria-label="MIDI note grid" style={{ height: rows * ROW, touchAction: 'none' }} onPointerDown={onGridDown} onContextMenu={(e) => e.preventDefault()}>
              {Array.from({ length: rows }, (_, i) => (
                <div
                  key={i}
                  className={`pointer-events-none absolute left-0 right-0 border-b ${isBlack(HIGH - i) ? 'bg-black/25 border-line-soft/40' : 'border-line-soft/60'} ${(HIGH - i) % 12 === 0 ? 'border-b-line' : ''}`}
                  style={{ top: i * ROW, height: ROW }}
                />
              ))}
              {Array.from({ length: Math.ceil(content / snapValue(project)) }, (_, i) => {
                const b = i * snapValue(project);
                const isBar = Math.abs(b % bar) < 1e-6;
                const isBeat = Math.abs(b % 1) < 1e-6;
                return (
                  <div
                    key={i}
                    className={`pointer-events-none absolute top-0 bottom-0 border-l ${isBar ? 'border-dim/70' : isBeat ? 'border-line' : 'border-line-soft/50'}`}
                    style={{ left: b * pxPerBeat }}
                  />
                );
              })}
              {ghosts.map((g) => g.pitch >= LOW && g.pitch <= HIGH && (
                <div key={g.key} data-ghost-note={g.from} title={`${noteName(g.pitch)} on ${g.from}`} className="pointer-events-none absolute rounded-[3px] border border-dashed" style={{ left: g.start * pxPerBeat, top: (HIGH - g.pitch) * ROW + 3, width: Math.max(3, g.length * pxPerBeat - 1), height: ROW - 6, borderColor: g.color, opacity: 0.45 }} />
              ))}
              {region.notes.map((n) => (
                <div
                  key={n.id}
                  data-note="1"
                  data-note-id={n.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${noteName(n.pitch)}, beat ${(n.start + 1).toFixed(2)}, length ${n.length.toFixed(2)} beats`}
                  aria-pressed={selected.has(n.id)}
                  onFocus={() => !selected.has(n.id) && selectOnly(n.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      preview(n.pitch);
                    }
                  }}
                  title={`${noteName(n.pitch)} — drag to move, drag the right edge to resize, ${erasesNotes(prefs) ? 'right-click to delete' : 'right-click for options'}`}
                  onPointerDown={onNoteDown(n)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    deleteNote(n.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (erasesNotes(prefs)) return; // already erased when the button went down
                    if (!selected.has(n.id)) selectOnly(n.id);
                    const box = grid.current.getBoundingClientRect();
                    setNoteMenu({ x: e.clientX - box.left, y: e.clientY - box.top, id: n.id });
                  }}
                  className={`absolute cursor-move rounded-[3px] border ${selected.has(n.id) ? 'border-white ring-1 ring-white/60' : 'border-black/40'}`}
                  style={{
                    left: n.start * pxPerBeat,
                    top: (HIGH - n.pitch) * ROW + 1,
                    width: Math.max(4, n.length * pxPerBeat - 1),
                    height: ROW - 2,
                    background: track.color,
                    opacity: 0.45 + (n.velocity ?? 0.8) * 0.55,
                  }}
                >
                  <div data-note="1" className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-black/25" />
                </div>
              ))}
              {marquee && <div data-note-marquee className="pointer-events-none absolute z-20 border border-teal bg-teal/15" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
              {noteMenu && (
                <div role="menu" aria-label="Note menu" className="absolute z-30 w-40 rounded-lg border border-line bg-panel p-1 text-xs text-text shadow-2xl" style={{ left: noteMenu.x, top: noteMenu.y }} onPointerDown={(e) => e.stopPropagation()}>
                  {[
                    ['Delete', () => deleteNotes(selected.size ? [...selected] : [noteMenu.id])],
                    ['Duplicate', duplicateSelection],
                    ['Select all', () => setSelected(new Set(region.notes.map((x) => x.id)))],
                  ].map(([label, fn]) => (
                    <button key={label} type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-raised" onClick={() => { fn(); setNoteMenu(null); }}>{label}</button>
                  ))}
                </div>
              )}
              <div ref={playRef} className="pointer-events-none absolute left-0 top-0 bottom-0 z-10 w-px bg-teal" style={{ display: 'none' }} />
            </div>
          </div>
        </div>
      </div>
      <HScrollbar target={scroller} offset={KEYS_W} label="Piano roll horizontal scroll" />
    </div>
  );
}
