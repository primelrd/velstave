// One clip on the timeline: drag the body to move it (also onto another track
// of the same kind), drag its edges to trim or extend (MIDI and drum clips
// repeat their content; audio repeats when Loop is on), and drag the small
// top handles of an audio clip to set fade-in and fade-out.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Repeat } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { drawWaveform } from '../audio/peaks.js';
import { DRUM_ROWS, reversedBuffer } from '../audio/instruments.js';
import { STEP_BEATS, fadeShape } from '../audio/schedule.js';
import { snapBeat, snapValue } from './model.js';
import { startDrag } from './drag.js';
import { audioClipSourceWindow, clipPlaybackRate, trimAudioClip } from './audioClipEditing.js';
import { getEditPrefs, erasesClips } from './editPrefs.js';
import { LyricBubbles, useLyricBand } from './Lyrics.jsx';

function Waveform({ region, buffer, width, height, spb, color, top = 16 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !buffer) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.min(16000, Math.floor(width)));
    c.width = w * dpr;
    c.height = height * dpr;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, height);
    const source = audioClipSourceWindow(region, buffer.duration, spb);
    drawWaveform(g, region.reverse ? reversedBuffer(buffer) : buffer, { startSec: source.start, durSec: source.duration, width: w, height, color, loop: region.loop });
  }, [buffer, width, height, region.offset, region.length, region.loop, region.reverse, region.pitch, spb, color]);
  return <canvas ref={ref} className="pointer-events-none absolute left-0" style={{ top, width: Math.min(16000, width), height }} />;
}

function MidiPreview({ region, zoom, height, color }) {
  const notes = region.notes || [];
  if (!notes.length) return null;
  const lo = Math.min(...notes.map((n) => n.pitch)) - 1;
  const hi = Math.max(...notes.map((n) => n.pitch)) + 1;
  const range = Math.max(6, hi - lo);
  const rowH = height / range;
  const content = Math.max(STEP_BEATS, region.contentLen);
  const bars = [];
  const reps = Math.ceil((region.length + region.offset) / content) + 1;
  for (let k = 0; k < reps; k++) {
    for (const n of notes) {
      const rel = n.start - region.offset + k * content;
      if (rel < 0 || rel >= region.length) continue;
      const w = Math.min(n.length, region.length - rel);
      bars.push(
        <rect key={`${k}-${n.id}`} x={rel * zoom} y={(hi - n.pitch - 1) * rowH} width={Math.max(1.5, w * zoom - 1)} height={Math.max(1.5, rowH - 0.5)} rx="1" fill={color} />,
      );
    }
  }
  return (
    <svg className="pointer-events-none absolute left-0 top-4" width={region.length * zoom} height={height}>
      {bars}
    </svg>
  );
}

function DrumPreview({ region, zoom, height, color }) {
  const { steps, rows } = region.pattern;
  const rowH = height / DRUM_ROWS.length;
  const content = steps * STEP_BEATS;
  const marks = [];
  const reps = Math.ceil((region.length + region.offset) / content) + 1;
  DRUM_ROWS.forEach((row, ri) => {
    const cells = rows[row.id] || [];
    for (let k = 0; k < reps; k++) {
      for (let i = 0; i < steps; i++) {
        if (!cells[i]) continue;
        const rel = i * STEP_BEATS - region.offset + k * content;
        if (rel < 0 || rel >= region.length) continue;
        marks.push(<rect key={`${ri}-${k}-${i}`} x={rel * zoom + 0.5} y={ri * rowH + 1} width={Math.max(2, STEP_BEATS * zoom - 2)} height={Math.max(2, rowH - 2)} rx="1" fill={color} opacity={cells[i] === 2 ? 1 : 0.6} />);
      }
    }
  });
  return (
    <svg className="pointer-events-none absolute left-0 top-4" width={region.length * zoom} height={height}>
      {marks}
    </svg>
  );
}

export default function Region({ region, track, project, update, snapshot, selected, onSelect, onOpen, laneHeight, bufferVersion, groupIds, onToggleSelect }) {
  const clipRef = useRef(null);
  const menuRef = useRef(null);
  const [menu, setMenu] = useState(null);
  const closeMenu = () => { setMenu(null); clipRef.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector('button')?.focus();
    const outside = (event) => { if (!menuRef.current?.contains(event.target)) setMenu(null); };
    const escape = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(); }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu]);
  const openMenu = (x, y) => {
    onSelect();
    setMenu({ x: Math.max(8, Math.min(x, window.innerWidth - 248)), y: Math.max(8, Math.min(y, window.innerHeight - 260)) });
  };
  const zoom = project.zoom;
  const spb = 60 / project.bpm;
  const width = Math.max(4, region.length * zoom);
  const buffer = track.type === 'audio' ? engine.buffers.get(region.bufferId) : null;
  const innerH = laneHeight - 22;
  const { band: lyricBand } = useLyricBand(region, project, track);
  const minLen = snapValue(project);
  void bufferVersion;

  const mutate = (fn) =>
    update(
      (p) => {
        for (const t of p.tracks) {
          const r = t.regions.find((x) => x.id === region.id);
          if (r) return fn(r, t, p);
        }
      },
      { record: false },
    );
  const menuEdit = (changes) => {
    snapshot();
    mutate((r) => Object.assign(r, changes));
  };

  const onBodyDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // Ctrl/Shift/Cmd-click adds or removes this clip from the selection
    if (e.ctrlKey || e.shiftKey || e.metaKey) {
      onToggleSelect?.();
      return;
    }
    // a clip that is part of a multi-selection drags the whole group
    const group = groupIds && groupIds.length > 1 && groupIds.includes(region.id) ? groupIds : null;
    if (!group) onSelect();
    const orig = { start: region.start };
    const groupStarts = new Map();
    if (group) for (const t of project.tracks) for (const r of t.regions) if (group.includes(r.id)) groupStarts.set(r.id, r.start);
    const groupMin = group ? Math.min(...groupStarts.values()) : 0;
    let snapped = false;
    startDrag(
      e,
      (dx, dy, ev) => {
        if (!snapped) {
          snapshot();
          snapped = true;
        }
        if (group) {
          const delta = Math.max(-groupMin, snapBeat(project, orig.start + dx / zoom) - orig.start);
          update((p) => { for (const t of p.tracks) for (const r of t.regions) if (groupStarts.has(r.id)) r.start = groupStarts.get(r.id) + delta; }, { record: false });
          return;
        }
        const start = Math.max(0, snapBeat(project, orig.start + dx / zoom));
        const lane = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el.dataset?.laneTrack);
        const destination = lane && project.tracks.find((t) => t.id === lane.dataset.laneTrack && t.type === track.type);
        if (destination) onSelect(destination.id);
        update(
          (p) => {
            let from;
            let r;
            for (const t of p.tracks) {
              const i = t.regions.findIndex((x) => x.id === region.id);
              if (i >= 0) {
                from = t;
                r = t.regions[i];
              }
            }
            if (!r) return;
            r.start = start;
            const target = lane && p.tracks.find((t) => t.id === lane.dataset.laneTrack);
            if (target && target !== from && target.type === from.type) {
              from.regions = from.regions.filter((x) => x.id !== r.id);
              target.regions.push(r);
            }
          },
          { record: false },
        );
      },
      (moved) => {
        if (!moved) onSelect();
      },
    );
  };

  const onEdgeDown = (side) => (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect();
    snapshot();
    const orig = { ...region };
    startDrag(e, (dx) => {
      const d = dx / zoom;
      mutate((r) => {
        if (side === 'right') {
          let end = snapBeat(project, orig.start + orig.length + d);
          let len = Math.max(minLen, end - orig.start);
          if (track.type === 'audio' && buffer) Object.assign(r, trimAudioClip(orig, 'right', len - orig.length, { secondsPerBeat: spb, bufferDuration: buffer.duration, minLength: minLen }));
          else r.length = len;
        } else {
          let start = snapBeat(project, orig.start + d);
          start = Math.min(start, orig.start + orig.length - minLen);
          start = Math.max(0, start);
          let delta = start - orig.start;
          if (track.type === 'audio' && buffer) {
            Object.assign(r, trimAudioClip(orig, 'left', delta, { secondsPerBeat: spb, bufferDuration: buffer.duration, minLength: minLen }));
            return;
          } else {
            if ((orig.offset || 0) + delta < 0) delta = -(orig.offset || 0);
            r.offset = (orig.offset || 0) + delta;
          }
          r.start = orig.start + delta;
          r.length = orig.length - delta;
        }
      });
    });
  };

  const onFadeDown = (side) => (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect();
    snapshot();
    const orig = side === 'in' ? region.fadeIn || 0 : region.fadeOut || 0;
    startDrag(e, (dx) => {
      const v = Math.max(0, Math.min(region.length / 2, orig + (side === 'in' ? dx : -dx) / zoom));
      mutate((r) => {
        if (side === 'in') r.fadeIn = v;
        else r.fadeOut = v;
      });
    });
  };

  const color = region.color || track.color; // a clip may have its own colour
  const fi = (region.fadeIn || 0) * zoom;
  const fo = (region.fadeOut || 0) * zoom;
  const contentLen = track.type === 'midi' ? region.contentLen : track.type === 'drums' ? region.pattern.steps * STEP_BEATS : null;
  const loopMarks = [];
  if (contentLen) {
    for (let b = contentLen - (region.offset || 0); b < region.length - 1e-6; b += contentLen) {
      if (b > 0) loopMarks.push(b);
    }
  } else if (buffer && region.loop) {
    const factor = spb * clipPlaybackRate(region);
    const len = buffer.duration / factor;
    const offset = audioClipSourceWindow(region, buffer.duration, spb).start;
    for (let b = len - (offset % buffer.duration) / factor; b < region.length - 1e-6; b += len) if (b > 0) loopMarks.push(b);
  }

  return (
    <>
    <div
      ref={clipRef}
      role="button"
      tabIndex={0}
      aria-label={`${region.name || 'Clip'} on ${track.name}`}
      aria-pressed={selected}
      onPointerDown={onBodyDown}
      onContextMenu={(e) => {
        if (erasesClips(getEditPrefs())) {
          // right-click erase (Settings, Editing): the clip, or the whole selection it belongs to
          e.preventDefault(); e.stopPropagation();
          const ids = new Set(groupIds && groupIds.includes(region.id) ? groupIds : [region.id]);
          update((p) => { for (const t of p.tracks) t.regions = t.regions.filter((r) => !ids.has(r.id)); });
          return;
        }
        if (track.type !== 'audio') return;
        e.preventDefault(); e.stopPropagation();
        openMenu(e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (track.type === 'audio' && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
          e.preventDefault(); e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          openMenu(rect.left + 12, rect.top + 12);
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onSelect();
          if (e.key === 'Enter') onOpen();
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className={`absolute top-[3px] overflow-hidden rounded-md border no-select ${selected ? 'z-10 border-white/90' : 'border-black/30'}`}
      style={{
        left: region.start * zoom,
        width,
        height: laneHeight - 6,
        background: `linear-gradient(to bottom, ${color}55, ${color}26)`,
        cursor: 'grab',
        touchAction: 'none',
      }}
    >
      <div className="pointer-events-none flex h-4 items-center gap-1 truncate px-1.5 text-[10px] font-semibold text-white" style={{ background: `${color}cc` }}>
        {(region.loop || contentLen) && loopMarks.length > 0 && <Repeat size={9} />}
        <span className="truncate text-ink">{region.name || 'Clip'}</span>
      </div>
      {track.type === 'audio' && buffer && <Waveform region={region} buffer={buffer} width={width} height={Math.max(12, innerH - lyricBand)} top={16 + lyricBand} spb={spb} color={project.uiColors?.waveform || color} />}
      {track.type === 'audio' && !buffer && <div className="pointer-events-none p-2 text-[10px] text-mute">Loading audio…</div>}
      {track.type === 'audio' && <LyricBubbles region={region} project={project} update={update} snapshot={snapshot} track={track} />}
      {track.type === 'midi' && <MidiPreview region={region} zoom={zoom} height={innerH} color={project.uiColors?.midi || color} />}
      {track.type === 'drums' && <DrumPreview region={region} zoom={zoom} height={innerH} color={color} />}

      {loopMarks.map((b) => (
        <div key={b} className="pointer-events-none absolute top-4 bottom-0 border-l border-dashed border-white/35" style={{ left: b * zoom }} />
      ))}

      {track.type === 'audio' && (fi > 0 || fo > 0) && (() => {
        // the drawn line is the gain curve the audio really follows
        const h = laneHeight - 6;
        const shape = fadeShape(region.fadeCurve);
        const pts = (len, out) => Array.from({ length: 25 }, (_, k) => { const x = (k / 24) * len; const g = shape(k / 24); return `${out ? width - x : x},${h - g * h}`; });
        return (
          <svg className="pointer-events-none absolute left-0 top-0" width={width} height={h} data-fade-curve={region.fadeCurve || 'linear'}>
            {fi > 0 && <polygon points={`0,0 ${pts(fi, false).join(' ')} ${fi},0`} style={{ fill: 'color-mix(in srgb, var(--color-ink) 55%, transparent)' }} />}
            {fo > 0 && <polygon points={`${width},0 ${pts(fo, true).join(' ')} ${width - fo},0`} style={{ fill: 'color-mix(in srgb, var(--color-ink) 55%, transparent)' }} />}
            {fi > 0 && <polyline points={pts(fi, false).join(' ')} fill="none" style={{ stroke: 'var(--color-text)' }} strokeWidth="1.25" />}
            {fo > 0 && <polyline points={pts(fo, true).join(' ')} fill="none" style={{ stroke: 'var(--color-text)' }} strokeWidth="1.25" />}
          </svg>
        );
      })()}
      {track.type === 'audio' && width >= 28 && (
        <>
          {/* corner handles on every audio clip; a bigger invisible area makes them easy to grab */}
          <div
            title="Fade in: drag right"
            aria-label="Fade in handle"
            onPointerDown={onFadeDown('in')}
            className={`group absolute top-0 z-20 grid h-5 w-5 -translate-x-1/2 cursor-ew-resize place-items-center ${selected ? '' : 'opacity-70 hover:opacity-100'}`}
            style={{ left: Math.max(7, fi) }}
          ><span className="h-3 w-3 rounded-full border-2 border-ink bg-white group-hover:scale-125" /></div>
          <div
            title="Fade out: drag left"
            aria-label="Fade out handle"
            onPointerDown={onFadeDown('out')}
            className={`group absolute top-0 z-20 grid h-5 w-5 translate-x-1/2 cursor-ew-resize place-items-center ${selected ? '' : 'opacity-70 hover:opacity-100'}`}
            style={{ right: Math.max(7, fo) }}
          ><span className="h-3 w-3 rounded-full border-2 border-ink bg-white group-hover:scale-125" /></div>
        </>
      )}
      <div title="Drag to trim the start" onPointerDown={onEdgeDown('left')} className="absolute left-0 top-0 bottom-0 z-10 w-1.5 cursor-col-resize hover:bg-white/40" />
      <div
        title={track.type === 'audio' && !region.loop ? 'Drag to trim the end (turn on Loop to extend past the file)' : 'Drag to trim or loop-extend'}
        onPointerDown={onEdgeDown('right')}
        className="absolute right-0 top-0 bottom-0 z-10 w-1.5 cursor-col-resize hover:bg-white/40"
      />
    </div>
    {menu && createPortal(
      <div
        ref={menuRef}
        role="dialog"
        aria-label="Audio clip menu"
        className="fixed z-[100] w-60 space-y-3 rounded-xl border border-line bg-panel p-3 text-sm text-text shadow-2xl"
        style={{ left: menu.x, top: menu.y }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
      >
        <div className="flex items-center justify-between gap-2">
          <strong className="truncate">{region.name || 'Audio clip'}</strong>
          <button type="button" aria-label="Close clip menu" className="rounded px-2 py-1 text-mute hover:bg-raised" onClick={closeMenu}>×</button>
        </div>
        <div className="flex gap-2">
          <button type="button" aria-label="Reverse clip" aria-pressed={!!region.reverse} onClick={() => menuEdit({ reverse: !region.reverse })} className={`flex-1 rounded border px-2 py-1.5 ${region.reverse ? 'border-teal text-teal' : 'border-line hover:bg-raised'}`}>Reverse</button>
          <button type="button" aria-label="Loop clip" aria-pressed={!!region.loop} onClick={() => menuEdit({ loop: !region.loop })} className={`flex-1 rounded border px-2 py-1.5 ${region.loop ? 'border-teal text-teal' : 'border-line hover:bg-raised'}`}>Loop</button>
        </div>
        <div className="flex items-center justify-between gap-3">Fade curve
          <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Fade curve">
            {[['linear', 'Linear'], ['equal', 'Equal power']].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={(region.fadeCurve || 'linear') === id} onClick={() => menuEdit({ fadeCurve: id })} className={`px-2 py-1 ${(region.fadeCurve || 'linear') === id ? 'bg-teal/15 text-teal' : 'hover:bg-raised'}`}>{label}</button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => { const id = region.id; closeMenu(); onOpen(); setTimeout(() => window.dispatchEvent(new CustomEvent('slatewave:open-sculpt', { detail: id })), 50); }} className="w-full rounded border border-line px-2 py-1.5 text-left hover:border-teal">Edit sung notes (Note Sculpt)…</button>
        <label className="flex items-center justify-between gap-3">Pitch shift
          <input aria-label="Clip pitch shift" type="number" min="-12" max="12" step="1" value={region.pitch || 0} onChange={(e) => menuEdit({ pitch: Math.max(-12, Math.min(12, Math.round(Number(e.target.value) || 0))) })} className="w-16 rounded border border-line bg-ink p-1.5 text-text" />
        </label>
        <p className="text-xs text-mute">Semitones · −12 to +12</p>
        <label className="flex items-center justify-between gap-3">Clip color
          <input aria-label="Clip color" type="color" value={color} onChange={(e) => menuEdit({ color: e.target.value })} className="h-8 w-12 cursor-pointer rounded border border-line bg-ink p-1" />
        </label>
      </div>,
      clipRef.current?.closest('[lang]') || document.body,
    )}
    </>
  );
}
