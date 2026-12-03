// What is being recorded, drawn behind the playhead while it happens: the
// incoming audio's peaks (from the engine's peak tap) or the MIDI notes played
// so far, with held notes growing until they are released. It is replaced by
// the real clip when recording stops.
import { useEffect, useRef } from 'react';
import { engine } from '../audio/AudioEngine.js';

const MAX_CANVAS = 16000; // CSS px; long takes are drawn at a coarser scale

export default function LiveTake({ track, project, laneHeight }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const label = useRef(null);
  useEffect(() => {
    let raf;
    let drawn = 0;
    let lastZoom = null;
    let lastTake = null;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const take = engine.liveTake;
      const el = box.current;
      const cv = canvas.current;
      if (!el || !cv) return;
      if (!take || take.trackId !== track.id) { el.style.display = 'none'; return; }
      const zoom = project.zoom;
      const spb = 60 / project.bpm;
      const now = engine.recording ? engine.getBeat() : take.endBeat ?? take.startBeat;
      const lengthBeats = Math.max(0, now - take.startBeat);
      el.style.display = lengthBeats > 0 ? 'block' : 'none';
      el.style.left = `${take.startBeat * zoom}px`;
      el.style.width = `${lengthBeats * zoom}px`;
      if (label.current) label.current.textContent = engine.recording ? 'Recording…' : 'Saving take…';
      const g = cv.getContext('2d');
      const h = cv.height;
      // The canvas covers the take plus room ahead, and grows (by half again) before the take
      // reaches its end. Until 1.3.5 it was sized once at the start, 64 beats wide, and only
      // resized when it passed MAX_CANVAS, so the waveform stopped after 64 beats (16 s at
      // 240 BPM, 32 s at 120) while recording carried on. Growing redraws from the kept peaks.
      let scale = Number(cv.dataset.scale || 1); // canvas px per css px
      const needCss = (lengthBeats + 16) * zoom;
      if (take !== lastTake || zoom !== lastZoom || needCss * scale > cv.width) {
        const css = Math.max(64 * zoom, (lengthBeats * 1.5 + 64) * zoom);
        scale = Math.min(1, MAX_CANVAS / Math.max(1, css));
        cv.width = Math.max(1, Math.min(MAX_CANVAS, Math.ceil(css * scale)));
        cv.style.width = `${cv.width / scale}px`;
        cv.dataset.scale = String(scale);
        g.clearRect(0, 0, cv.width, h);
        drawn = 0;
        lastZoom = zoom;
        lastTake = take;
      }
      g.fillStyle = track.color || '#2dd4bf';
      g.strokeStyle = track.color || '#2dd4bf';
      if (take.kind === 'audio') {
        const p = take.peaks;
        if (p.startFrame == null) return;
        const mid = h / 2;
        // only the buckets that arrived since the last frame; one past the canvas waits for it to grow
        let k = drawn;
        for (; k < p.min.length; k++) {
          const t = (p.startFrame + k * p.bucket) / p.rate;
          const x = ((t - take.startAt) / spb) * zoom * scale;
          if (x < 0) continue; // count-in pre-roll
          if (x > cv.width) break;
          const top = mid - Math.min(1, p.max[k]) * (mid - 3);
          const bottom = mid - Math.max(-1, p.min[k]) * (mid - 3);
          g.fillRect(Math.floor(x), top, Math.max(1, zoom * scale * (p.bucket / p.rate) / spb), Math.max(1, bottom - top));
        }
        drawn = k;
        cv.dataset.bars = String(drawn);
      } else {
        // MIDI: redraw finished notes plus the held ones
        const notes = take.notes.map((n) => ({ pitch: n.pitch, start: n.start, end: n.start + n.length }));
        for (const [key, held] of engine.held) {
          if (!key.startsWith(`${track.id}:`) || held.beat == null) continue;
          notes.push({ pitch: Number(key.split(':')[1]), start: Math.max(0, held.beat - take.startBeat), end: lengthBeats, held: true });
        }
        g.clearRect(0, 0, cv.width, h);
        if (!notes.length) { cv.dataset.notes = '0'; return; }
        const lo = Math.min(...notes.map((n) => n.pitch)) - 2;
        const hi = Math.max(...notes.map((n) => n.pitch)) + 2;
        const row = (h - 18) / Math.max(1, hi - lo);
        for (const n of notes) {
          const x = n.start * zoom * scale;
          const w = Math.max(2, (n.end - n.start) * zoom * scale);
          const y = 16 + (hi - n.pitch) * row - row / 2;
          g.globalAlpha = n.held ? 1 : 0.85;
          g.fillRect(x, y, w, Math.max(3, row - 1));
        }
        g.globalAlpha = 1;
        cv.dataset.notes = String(notes.length);
        cv.dataset.held = String(notes.filter((n) => n.held).length);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [track.id, track.color, project.zoom, project.bpm]);
  return (
    <div ref={box} data-live-take={track.id} className="pointer-events-none absolute top-1 z-10 overflow-hidden rounded-md border border-rec/80 bg-rec/10" style={{ height: laneHeight - 8, display: 'none' }}>
      <span ref={label} className="absolute left-1.5 top-0.5 z-10 text-[10px] font-semibold text-rec">Recording…</span>
      <canvas ref={canvas} data-live-canvas="" height={laneHeight - 8} className="absolute left-0 top-0" style={{ height: laneHeight - 8 }} />
    </div>
  );
}
