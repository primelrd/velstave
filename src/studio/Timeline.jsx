// The arrangement: a ruler with the loop strip, one lane per track with its
// header pinned on the left, optional automation lanes, and the playhead.
import { useEffect, useRef, useState } from 'react';
import { FileAudio, LocateFixed } from 'lucide-react';
import { engine, barLength } from '../audio/AudioEngine.js';
import { projectEndBeat } from '../audio/schedule.js';
import { snapBeat, midiRegion, drumRegion } from './model.js';
import { startDrag } from './drag.js';
import TrackHeader from './TrackHeader.jsx';
import HScrollbar from './HScrollbar.jsx';
import { followEnabled, followPaused, pauseFollow, holdFollow, resumeFollow, onFollowChange, followTarget } from './followPlayhead.js';
import LiveTake from './LiveTake.jsx';
import Region from './Region.jsx';
import AutomationLane, { AUTO_H } from './AutomationLane.jsx';
import { useT } from './i18n.jsx';

export const TRACK_H = 92;
const RULER_H = 38;

// The ruler and the lanes are clipped at the left edge of the view, so nothing in them (clips,
// waveforms, lyric bubbles, the playhead, the marquee) is ever drawn under the pinned track
// headers. Headers are see-through while a studio background is on, so covering alone wasn't
// enough. The clip also makes each its own stacking layer, below the headers. The lanes are
// also clipped under the pinned ruler when the tracks are scrolled down. The clip is set on the
// two elements directly by the timeline's scroll handler (a custom property on the scroller
// restyled the whole timeline on every frame of following).
const laneClip = (left, top = null) => `inset(${top == null ? -64 : top}px -64px -64px ${left}px)`;

function Ruler({ project, update, snapshot, totalBeats, onSeek }) {
  const zoom = project.zoom;
  const bar = barLength(project);
  const unit = 4 / project.timeSig[1];
  const bars = Math.ceil(totalBeats / bar);
  const labelEvery = zoom * bar < 36 ? 4 : zoom * bar < 70 ? 2 : 1;
  const ticks = [];
  for (let i = 0; i < bars; i++) {
    const x = i * bar * zoom;
    ticks.push(
      <div key={i} className="absolute bottom-0 border-l border-dim/70" style={{ left: x, height: 14 }}>
        {i % labelEvery === 0 && <span className="absolute -top-[2px] left-1 font-mono text-[10px] text-mute">{i + 1}</span>}
      </div>,
    );
    if (zoom * unit >= 10) {
      for (let b = unit; b < bar - 1e-6; b += unit) {
        ticks.push(<div key={`${i}-${b}`} className="absolute bottom-0 h-1.5 border-l border-line" style={{ left: x + b * zoom }} />);
      }
    }
  }
  const loop = project.loop;

  const onLoopDown = (e) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const at = Math.max(0, snapBeat(project, (e.clientX - rect.left) / zoom, true));
    const inside = at >= loop.start && at <= loop.end && loop.end > loop.start;
    const orig = { ...loop };
    snapshot();
    startDrag(
      e,
      (dx) => {
        const d = dx / zoom;
        update(
          (p) => {
            if (inside && !e.shiftKey) {
              const len = orig.end - orig.start;
              const s = Math.max(0, snapBeat(p, orig.start + d, true));
              p.loop.start = s;
              p.loop.end = s + len;
            } else {
              const b = Math.max(0, snapBeat(p, at + d, true));
              p.loop.start = Math.min(at, b);
              p.loop.end = Math.max(at, b);
            }
            p.loop.enabled = p.loop.end > p.loop.start;
          },
          { record: false },
        );
      },
      (moved) => {
        if (!moved) update((p) => (p.loop.enabled = !p.loop.enabled), { record: false });
      },
    );
  };

  const onScrubDown = (e) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const seek = (clientX) => onSeek(Math.max(0, snapBeat(project, (clientX - rect.left) / zoom)));
    seek(e.clientX);
    startDrag(e, (dx, dy, ev) => seek(ev.clientX));
  };

  return (
    <div className="relative" data-ruler-lane="" style={{ height: RULER_H, width: totalBeats * zoom, clipPath: laneClip(0) }}>
      <div
        className="absolute left-0 right-0 top-0 h-3.5 cursor-pointer bg-ink/60"
        title="Drag to set the cycle range, drag inside it to move it, click to switch cycling on or off"
        onPointerDown={onLoopDown}
        style={{ touchAction: 'none' }}
      >
        {loop.end > loop.start && (
          <div
            className={`absolute top-0.5 bottom-0.5 rounded-sm ${loop.enabled ? 'bg-amber/80' : 'bg-dim/50'}`}
            style={{ left: loop.start * zoom, width: (loop.end - loop.start) * zoom }}
          />
        )}
      </div>
      <div className="absolute left-0 right-0 bottom-0 top-3.5 cursor-text" style={{ touchAction: 'none' }} title="Click or drag to move the playhead" onPointerDown={onScrubDown}>
        {ticks}
      </div>
    </div>
  );
}

function Playhead({ project, height, scroller, headerW }) {
  const ref = useRef(null);
  const follow = followEnabled(project);
  useEffect(() => {
    let raf;
    let seen = { seeks: engine.seekCount || 0, playing: engine.playing };
    const tick = () => {
      const b = engine.getBeat();
      const x = Math.max(0, b) * project.zoom;
      if (ref.current) ref.current.style.transform = `translateX(${x}px)`;
      // a seek or pressing Play asks to see the playhead again (a loop wrap doesn't)
      const seeks = engine.seekCount || 0;
      if (seeks !== seen.seeks || (engine.playing && !seen.playing)) resumeFollow();
      seen = { seeks, playing: engine.playing };
      const sc = scroller.current;
      // Move with the playhead only while following. Until 1.3.4 this ran whatever the
      // person did, so every manual scroll was undone on the next frame. followPaused()
      // runs every frame because it is also where following comes back after inactivity.
      const paused = followPaused();
      if (sc && engine.playing && follow && !paused) {
        const to = followTarget(x, sc.scrollLeft, sc.clientWidth - headerW);
        if (to != null && Math.abs(to - sc.scrollLeft) >= 0.5) sc.scrollLeft = to;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [project.zoom, scroller, headerW, follow]);
  return (
    <div ref={ref} className="pointer-events-none absolute left-0 top-0 z-30 w-0" style={{ height }}>
      <div className="absolute -left-[5px] top-0 h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-teal" />
      <div className="absolute left-0 top-0 h-full w-px bg-teal shadow-[0_0_6px_var(--color-teal)]" />
    </div>
  );
}

/** While following is paused by the person's own scrolling: one click back to the playhead. */
function BackToPlayhead({ project, scroller, headerW }) {
  const [paused, setPaused] = useState(followPaused);
  useEffect(() => onFollowChange(setPaused), []);
  if (!paused || !followEnabled(project)) return null;
  const back = () => {
    resumeFollow();
    const sc = scroller.current;
    if (sc) sc.scrollLeft = Math.max(0, Math.max(0, engine.getBeat()) * project.zoom - 60);
  };
  return (
    <div className="pointer-events-none relative h-0">
      <button type="button" data-back-to-playhead="" onClick={back} title="Show the playhead again and follow it" className="pointer-events-auto absolute bottom-2 right-4 z-40 inline-flex items-center gap-1.5 rounded-full border border-teal bg-panel px-3 py-1 text-xs font-semibold text-teal shadow-lg hover:bg-teal hover:text-ink" style={{ marginLeft: headerW }}>
        <LocateFixed size={13} /> Back to playhead
      </button>
    </div>
  );
}

function GridLines({ project, totalBeats, height }) {
  const zoom = project.zoom;
  const bar = barLength(project);
  const unit = 4 / project.timeSig[1];
  const snap = 4 / project.grid;
  const showSnap = zoom * snap >= 9;
  const showBeat = zoom * unit >= 8;
  const step = showSnap ? snap : showBeat ? unit : bar;
  const lines = [];
  for (let b = 0; b < totalBeats; b += step) {
    const isBar = Math.abs(b / bar - Math.round(b / bar)) < 1e-6;
    const isBeat = Math.abs(b / unit - Math.round(b / unit)) < 1e-6;
    lines.push(
      <div
        key={b}
        className={`absolute top-0 border-l ${isBar ? 'border-line' : isBeat ? 'border-line-soft' : 'border-line-soft/50'}`}
        style={{ left: b * zoom, height }}
      />,
    );
  }
  return <div className="pointer-events-none absolute left-0 top-0">{lines}</div>;
}

export default function Timeline({
  project, update, snapshot, selection, setSelection, onOpenEditor, onImportFiles, onSeek,
  bufferVersion, onDeleteTrack, onToggleMonitor, onShowFx, compact,
}) {
  const tt = useT();
  const scroller = useRef(null);

  // keep the lanes' clip at the left edge of the view (see laneClip); also after every render,
  // since React writes the style back
  const applyClip = () => {
    const sc = scroller.current;
    if (!sc) return;
    const ruler = sc.querySelector('[data-ruler-lane]');
    const lanes = sc.querySelector('[data-lanes]');
    if (ruler) ruler.style.clipPath = laneClip(sc.scrollLeft);
    if (lanes) lanes.style.clipPath = laneClip(sc.scrollLeft, sc.scrollTop);
  };
  useEffect(applyClip);
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return undefined;
    sc.addEventListener('scroll', applyClip, { passive: true });
    return () => sc.removeEventListener('scroll', applyClip);
  }, []);

  // Editing in the lanes holds the view until the button is released, so it never scrolls out from
  // under a clip being moved or trimmed, or a marquee: at once if following is already paused, or
  // as soon as a press turns into a drag (more than 4 px) while following. A plain click doesn't.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return undefined;
    let press = null;
    let holding = false;
    const hold = () => { if (!holding) { holding = true; holdFollow(true); } };
    const down = (e) => {
      if (!e.target.closest?.('[data-lanes]')) return;
      press = { x: e.clientX, y: e.clientY };
      if (followPaused()) hold();
    };
    const move = (e) => { if (press && !holding && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) hold(); };
    const up = () => { press = null; if (holding) { holding = false; holdFollow(false); } };
    sc.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => { sc.removeEventListener('pointerdown', down, true); window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); };
  }, []);

  // "Go to start" brings the view back to bar 1 as well as the playhead
  useEffect(() => {
    const toStart = () => {
      resumeFollow();
      if (scroller.current) scroller.current.scrollLeft = 0;
    };
    window.addEventListener('slatewave:rewind', toStart);
    return () => window.removeEventListener('slatewave:rewind', toStart);
  }, []);

  // Shift + mouse wheel sideways scrolling lives in the HScrollbar below.
  const [dragOver, setDragOver] = useState(false);
  const lanesRef = useRef(null);
  const [marquee, setMarquee] = useState(null);
  const selectedIds = selection.regionIds?.length ? selection.regionIds : selection.regionId ? [selection.regionId] : [];
  const toggleSelect = (trackId, regionId) => {
    const next = selectedIds.includes(regionId) ? selectedIds.filter((id) => id !== regionId) : [...selectedIds, regionId];
    setSelection({ trackId, regionId: next[next.length - 1] ?? null, regionIds: next });
  };
  // Drag in an empty part of the arrangement: rectangle selection of clips
  // (Shift/Ctrl adds to the selection). A click without dragging selects the track.
  const onLaneDown = (track) => (e) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const box = lanesRef.current.getBoundingClientRect();
    const x0 = e.clientX - box.left;
    const y0 = e.clientY - box.top;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const base = additive ? selectedIds : [];
    // pressing selects the track right away; dragging turns it into a rectangle selection
    if (!additive) setSelection({ trackId: track.id, regionId: null });
    startDrag(
      e,
      (dx, dy) => setMarquee({ x0, y0, x1: x0 + dx, y1: y0 + dy }),
      (moved, ev) => {
        if (!moved) {
          setMarquee(null);
          return;
        }
        const b = lanesRef.current.getBoundingClientRect();
        const x1 = ev.clientX - b.left;
        const y1 = ev.clientY - b.top;
        const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
        const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
        const hits = [];
        for (const lane of lanesRef.current.querySelectorAll('[data-lane-track]')) {
          const r = lane.getBoundingClientRect();
          const laneTop = r.top - b.top;
          if (laneTop + r.height < top || laneTop > bottom) continue;
          const t = project.tracks.find((x) => x.id === lane.dataset.laneTrack);
          for (const reg of t?.regions || []) {
            if (reg.start * project.zoom < right && (reg.start + reg.length) * project.zoom > left) hits.push({ trackId: t.id, id: reg.id });
          }
        }
        setMarquee(null);
        const ids = [...new Set([...base, ...hits.map((h) => h.id)])];
        const last = hits[hits.length - 1];
        setSelection({ trackId: last?.trackId ?? track.id, regionId: ids[ids.length - 1] ?? null, regionIds: ids });
      },
    );
  };
  const headerW = compact ? 168 : 236;
  const bar = barLength(project);
  const totalBeats = Math.max(projectEndBeat(project) + bar * 8, bar * 48, project.loop.end + bar * 4);
  const contentW = totalBeats * project.zoom;
  const rowsH = project.tracks.reduce((h, t) => h + TRACK_H + (t.autoLane ? AUTO_H : 0), 0);

  const laneDouble = (track) => (e) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const beat = Math.max(0, Math.floor((e.clientX - rect.left) / project.zoom / bar) * bar);
    if (track.type === 'audio') return;
    const r = track.type === 'midi' ? midiRegion(beat, 1, bar) : drumRegion(beat, bar);
    update((p) => p.tracks.find((t) => t.id === track.id).regions.push(r));
    setSelection({ trackId: track.id, regionId: r.id });
    onOpenEditor(r.id);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|ogg|flac|m4a|aif+)$/i.test(f.name));
    if (!files.length) return;
    const lane = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.dataset?.laneTrack);
    let beat = engine.position;
    if (lane) {
      const rect = lane.getBoundingClientRect();
      beat = Math.max(0, snapBeat(project, (e.clientX - rect.left) / project.zoom));
    }
    const target = lane && project.tracks.find((t) => t.id === lane.dataset.laneTrack && t.type === 'audio');
    onImportFiles(files, target?.id ?? null, beat);
  };

  const moveTrack = (index, dir) =>
    update((p) => {
      const j = index + dir;
      if (j < 0 || j >= p.tracks.length) return;
      const [t] = p.tracks.splice(index, 1);
      p.tracks.splice(j, 0, t);
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div
      ref={scroller}
      data-timeline-scroller=""
      data-zoom={project.zoom}
      className="studio-scroll no-hbar relative min-h-0 flex-1 overflow-auto bg-deck"
      style={{ background: 'var(--color-timeline)' }}
      onDragOver={(e) => {
        if ([...(e.dataTransfer?.types || [])].includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      <div className="relative" style={{ width: headerW + contentW, minHeight: '100%' }}>
        {/* ruler row */}
        <div className="sticky top-0 z-40 flex border-b border-line bg-panel">
          <div className="sticky left-0 z-50 flex shrink-0 items-end border-r border-line bg-panel px-3 pb-1.5 text-[10px] uppercase tracking-wider text-dim" style={{ width: headerW, height: RULER_H }}>
            {tt('timeline.tracks', { n: project.tracks.length })}
          </div>
          <Ruler project={project} update={update} snapshot={snapshot} totalBeats={totalBeats} onSeek={onSeek} />
        </div>

        <div className="relative flex">
          <div className="sticky left-0 z-20 shrink-0" style={{ width: headerW }}>
            {project.tracks.map((t, i) => (
              <div key={t.id}>
                <div style={{ height: TRACK_H }}>
                  <TrackHeader
                    track={t}
                    index={i}
                    count={project.tracks.length}
                    selected={selection.trackId === t.id}
                    onSelect={() => selection.trackId !== t.id && setSelection({ trackId: t.id, regionId: null })}
                    update={update}
                    snapshot={snapshot}
                    onDelete={() => onDeleteTrack(t.id)}
                    onToggleMonitor={() => onToggleMonitor(t.id)}
                    onShowFx={() => onShowFx(t.id)}
                    onMove={(d) => moveTrack(i, d)}
                  />
                </div>
                {t.autoLane && (
                  <div className="flex items-center border-b border-r border-line-soft bg-panel/70 px-3 text-[11px] text-mute" style={{ height: AUTO_H }}>
                    {t.autoLane === 'volume' ? 'Volume automation' : 'Pan automation'}
                    {t.automation?.[t.autoLane]?.length > 0 && (
                      <button
                        type="button"
                        className="ml-auto rounded px-1.5 py-0.5 text-[10px] text-dim hover:bg-raised hover:text-text"
                        onClick={() => update((p) => (p.tracks.find((x) => x.id === t.id).automation[t.autoLane] = []))}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div ref={lanesRef} className="relative" data-lanes="" style={{ width: contentW, clipPath: laneClip(0, 0) }}>
            {marquee && (
              <div
                data-marquee=""
                className="pointer-events-none absolute z-40 rounded-sm border border-teal bg-teal/10"
                style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }}
              />
            )}
            {rowsH > 0 && <GridLines project={project} totalBeats={totalBeats} height={rowsH} />}
            {rowsH > 0 && project.loop.enabled && project.loop.end > project.loop.start && (
              <div
                className="pointer-events-none absolute top-0 bg-amber/[0.05] border-x border-amber/30"
                style={{ left: project.loop.start * project.zoom, width: (project.loop.end - project.loop.start) * project.zoom, height: rowsH }}
              />
            )}
            {project.tracks.map((t) => (
              <div key={t.id}>
                <div
                  data-lane-track={t.id}
                  className={`relative border-b border-line-soft ${selection.trackId === t.id ? 'bg-white/[0.025]' : ''}`}
                  style={{ height: TRACK_H }}
                  onPointerDown={onLaneDown(t)}
                  onDoubleClick={laneDouble(t)}
                  title={t.type === 'audio' ? tt('timeline.dropAudio') : tt('timeline.dblClick')}
                >
                  {t.regions.map((r) => (
                    <Region
                      key={r.id}
                      region={r}
                      track={t}
                      project={project}
                      update={update}
                      snapshot={snapshot}
                      selected={selectedIds.includes(r.id)}
                      groupIds={selectedIds}
                      onToggleSelect={() => toggleSelect(t.id, r.id)}
                      onSelect={(trackId = t.id) => setSelection({ trackId, regionId: r.id })}
                      onOpen={() => onOpenEditor(r.id)}
                      laneHeight={TRACK_H}
                      bufferVersion={bufferVersion}
                    />
                  ))}
                  <LiveTake track={t} project={project} laneHeight={TRACK_H} />
                  {t.regions.length === 0 && (
                    <div className="pointer-events-none sticky left-3 top-0 inline-flex h-full items-center gap-2 pl-3 text-[11px] text-dim">
                      {t.type === 'audio' ? (
                        <>
                          <FileAudio size={14} /> {tt('timeline.dropAudio')}
                        </>
                      ) : (
                        tt('timeline.dblClick')
                      )}
                    </div>
                  )}
                </div>
                {t.autoLane && <AutomationLane track={t} project={project} update={update} snapshot={snapshot} width={contentW} />}
              </div>
            ))}
            {rowsH > 0 && <Playhead project={project} height={rowsH} scroller={scroller} headerW={headerW} />}
          </div>
        </div>

        {project.tracks.length === 0 && (
          <div className="pointer-events-none sticky left-0 flex flex-col items-center gap-2 px-6 pt-20 text-center" style={{ width: scroller.current?.clientWidth || '100%' }}>
            <div className="text-sm font-semibold text-text">{tt('timeline.emptyTitle')}</div>
            <div className="text-xs text-mute">{tt('timeline.emptyHint')}</div>
          </div>
        )}
      </div>
      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-teal/10 ring-4 ring-inset ring-teal">
          <div className="rounded-xl bg-panel px-5 py-3 text-sm font-semibold text-teal shadow-xl">{tt('timeline.dropNow')}</div>
        </div>
      )}
    </div>
    <BackToPlayhead project={project} scroller={scroller} headerW={headerW} />
    <HScrollbar target={scroller} offset={headerW} label="Timeline horizontal scroll" onUserScroll={pauseFollow} onHold={holdFollow} />
    </div>
  );
}
