// Shared editor for a user sample: load a file, see its waveform, drag the
// start/end handles to trim, and set pitch, reverse, loop, gain and (for the
// melodic sampler) the root key and ADSR envelope.
import { useEffect, useRef } from 'react';
import { Upload, FlipHorizontal2, Repeat, X } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { drawWaveform } from '../audio/peaks.js';
import { DEFAULT_SAMPLE } from '../audio/instruments.js';
import { Knob, Toggle } from './controls.jsx';
import { noteName } from './model.js';
import { useT } from './i18n.jsx';
import { startDrag } from './drag.js';
import SoundLibrary from './SoundLibrary.jsx';
import { detectOnsets } from '../audio/onsets.js';

const pct = (v) => `${Math.round(v * 100)}%`;
const sec = (v) => (v < 1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`);

function TrimWave({ buffer, s, onTrim, onStart, color, onSlices }) {
  const canvas = useRef(null);
  const box = useRef(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !buffer) return;
    const draw = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      c.width = w * dpr;
      c.height = h * dpr;
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      drawWaveform(g, buffer, { startSec: 0, durSec: buffer.duration, width: w, height: h, color });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(c);
    return () => observer.disconnect();
  }, [buffer, color]);

  const drag = (which) => (e) => {
    e.preventDefault();
    onStart?.();
    const rect = box.current.getBoundingClientRect();
    const at = (x) => Math.max(0, Math.min(1, (x - rect.left) / rect.width));
    startDrag(e, (dx, dy, ev) => {
      const v = at(ev.clientX);
      if (which === 'start') onTrim({ start: Math.min(v, s.end - 0.01) });
      else onTrim({ end: Math.max(v, s.start + 0.01) });
    });
  };
  return (
    <div ref={box} className="relative h-24 w-full overflow-hidden rounded-md bg-ink no-select">
      {/* handles always mark the original file, so the picture is never flipped */}
      <canvas
        ref={canvas}
        className="h-full w-full"
        onDoubleClick={onSlices ? (e) => {
          // double-click the waveform to add a slice point there
          const rect = box.current.getBoundingClientRect();
          const v = (e.clientX - rect.left) / rect.width;
          if (v <= s.start || v >= s.end) return;
          onStart?.();
          onSlices([...(s.slices || []), v].sort((a, b) => a - b));
        } : undefined}
      />
      <div className="pointer-events-none absolute inset-y-0 left-0 bg-ink/70" style={{ width: `${s.start * 100}%` }} />
      <div className="pointer-events-none absolute inset-y-0 right-0 bg-ink/70" style={{ width: `${(1 - s.end) * 100}%` }} />
      {onSlices && (s.slices || []).map((x, i) => (
        <div
          key={`${i}-${x}`}
          role="slider"
          aria-label={`Slice ${i + 2} start`}
          aria-valuenow={Math.round(x * 1000) / 10}
          tabIndex={0}
          data-slice={i}
          title="Drag to move this slice point, Alt-click to remove it"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.altKey) { onStart?.(); onSlices((s.slices || []).filter((_, k) => k !== i)); return; }
            onStart?.();
            const rect = box.current.getBoundingClientRect();
            startDrag(e, (dx, dy, ev) => {
              const v = Math.max(s.start + 0.002, Math.min(s.end - 0.002, (ev.clientX - rect.left) / rect.width));
              onSlices((s.slices || []).map((y, k) => (k === i ? v : y)).sort((a, b) => a - b));
            });
          }}
          className="absolute inset-y-0 w-2 -translate-x-1/2 cursor-ew-resize"
          style={{ left: `${x * 100}%`, touchAction: 'none' }}
        >
          <div className="mx-auto h-full w-px bg-teal" />
          <span className="absolute left-1 top-0 rounded bg-teal px-0.5 text-[8px] font-bold text-ink">{i + 2}</span>
        </div>
      ))}
      {['start', 'end'].map((which) => (
        <div
          key={which}
          role="slider"
          aria-label={which === 'start' ? 'Trim start' : 'Trim end'}
          aria-valuenow={Math.round(s[which] * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          tabIndex={0}
          onPointerDown={drag(which)}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault(); e.stopPropagation(); onStart?.();
            const step = e.shiftKey ? 0.001 : 0.01;
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : s[which] + (e.key === 'ArrowRight' ? step : -step);
            onTrim({ [which]: which === 'start' ? Math.max(0, Math.min(next, s.end - 0.01)) : Math.min(1, Math.max(next, s.start + 0.01)) });
          }}
          className="absolute inset-y-0 w-2 -translate-x-1/2 cursor-ew-resize"
          style={{ left: `${s[which] * 100}%`, touchAction: 'none' }}
        >
          <div className="mx-auto h-full w-0.5 bg-amber" />
          <div className="absolute left-1/2 top-0 h-2.5 w-2.5 -translate-x-1/2 rounded-sm bg-amber" />
        </div>
      ))}
    </div>
  );
}

/**
 * `s` is the sample settings object, `onChange(patch, opts)` merges a patch,
 * `onLoad(file)` imports a new file, `melodic` adds root key, loop and ADSR.
 */
export default function SampleEditor({ s, onChange, onLoad, onClear, snapshot, melodic = false, color = 'var(--color-teal)', notify, onSlicesToPads }) {
  const t = useT();
  const fileRef = useRef(null);
  const v = { ...DEFAULT_SAMPLE, ...s };
  const buffer = v.bufferId ? engine.buffers.get(v.bufferId) : null;
  const set = (patch) => {
    if ('start' in patch) patch.start = Math.max(0, Math.min(patch.start, v.end - 0.01));
    if ('end' in patch) patch.end = Math.min(1, Math.max(patch.end, v.start + 0.01));
    onChange(patch, { record: false });
  };
  const knob = (k, label, min, max, step, fmt) => (
    <Knob label={label} value={v[k]} min={min} max={max} step={step} defaultValue={DEFAULT_SAMPLE[k]} onStart={snapshot} onChange={(x) => set({ [k]: x })} format={fmt} size={38} />
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) onLoad(f);
          }}
        />
        <button type="button" onClick={() => fileRef.current.click()} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-xs font-semibold text-text hover:border-teal">
          <Upload size={13} /> {v.bufferId ? t('sample.replace') : t('sample.load')}
        </button>
        <span className="min-w-0 flex-1 truncate text-xs text-mute">{v.name || t('sample.none')}</span>
        <SoundLibrary onPick={onLoad} notify={notify} />
        {v.bufferId && onClear && (
          <button type="button" onClick={onClear} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-mute hover:bg-rec/15 hover:text-rec">
            <X size={12} /> {t('sample.remove')}
          </button>
        )}
      </div>
      {v.bufferId && !buffer && <p className="text-xs text-dim">{t('common.loading')}</p>}
      {buffer && (
        <>
          <TrimWave buffer={buffer} s={v} color={v.color || color} onStart={snapshot} onTrim={set} onSlices={melodic ? (slices) => onChange({ slices }, { record: false }) : undefined} />
          {melodic && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-line px-2 py-1.5 text-xs text-mute" data-chopper="">
              <Toggle on={!!v.chop} title="Play one slice per key, from the root key upward" onClick={() => onChange({ chop: !v.chop })} className="h-7 px-2">Chop</Toggle>
              <button type="button" onClick={() => {
                snapshot?.();
                const hits = detectOnsets(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), buffer.sampleRate);
                const points = hits.map((t) => t / buffer.duration).filter((x) => x >= v.start && x < v.end - 0.005);
                // each slice starts on a hit: the silence before the first one is trimmed off
                const start = points.length ? Math.max(v.start, points[0] - 0.002) : v.start;
                const slices = points.slice(1).filter((x) => x > start + 0.005);
                onChange({ start, slices, chop: true }, { record: false });
                notify?.(points.length > 1 ? `Found ${slices.length + 1} slices.` : 'No clear hits found: double-click the waveform to add slice points.');
              }} className="rounded border border-line px-2 py-1 text-text hover:border-teal">Find hits</button>
              <span data-slice-count={(v.slices?.length || 0) + 1}>{(v.slices?.length || 0) + 1} slice{v.slices?.length ? 's' : ''}{v.chop ? ` on keys ${noteName(v.root)}–${noteName(v.root + (v.slices?.length || 0))}` : ''}</span>
              {v.slices?.length > 0 && <button type="button" onClick={() => onChange({ slices: [], chop: false })} className="rounded px-1.5 py-1 hover:text-rec">Clear</button>}
              {onSlicesToPads && v.slices?.length > 0 && <button type="button" onClick={onSlicesToPads} className="rounded border border-line px-2 py-1 text-text hover:border-teal">Slices to drum pads</button>}
              <span className="w-full text-[10px] text-dim">Double-click the waveform to add a slice point; drag one to move it; Alt-click it to remove it.</span>
            </div>
          )}
          <div className="flex flex-wrap items-start gap-3">
            {knob('pitch', t('sample.pitch'), -24, 24, 1, (x) => `${x > 0 ? '+' : ''}${x} st`)}
            {knob('start', t('sample.start'), 0, 0.99, 0.001, (x) => sec(x * buffer.duration))}
            {knob('end', t('sample.end'), 0.01, 1, 0.001, (x) => sec(x * buffer.duration))}
            {knob('gain', t('sample.level'), 0, 2, 0.01, pct)}
            {melodic && (
              <Knob label={t('sample.root')} value={v.root} min={24} max={96} step={1} defaultValue={60} onStart={snapshot} onChange={(x) => set({ root: x })} format={(x) => noteName(x)} size={38} />
            )}
            <div className="flex flex-col gap-1.5 pt-1">
              <Toggle on={v.reverse} title={t('sample.reverse')} onClick={() => onChange({ reverse: !v.reverse })} className="h-7 gap-1 px-2">
                <FlipHorizontal2 size={13} /> {t('sample.reverse')}
              </Toggle>
                <Toggle on={v.loop} tone="amber" title={t('sample.loop')} onClick={() => onChange({ loop: !v.loop })} className="h-7 gap-1 px-2">
                  <Repeat size={13} /> {t('sample.loop')}
                </Toggle>
            </div>
          </div>
            <div className="flex flex-wrap gap-3 border-t border-line pt-3">
              {knob('attack', t('synth.attack'), 0.002, 2, 0.001, sec)}
              {knob('decay', t('synth.decay'), 0.01, 2, 0.01, sec)}
              {knob('sustain', t('synth.sustain'), 0, 1, 0.01, pct)}
              {knob('release', t('synth.release'), 0.01, 3, 0.01, sec)}
              {!melodic && <Knob label="Gate" value={v.gate ?? 0.25} min={0.03} max={4} step={0.01} defaultValue={0.25} onStart={snapshot} onChange={(x) => set({ gate: x })} format={sec} size={38} />}
              {melodic && <label className="flex items-center gap-2 self-center text-xs text-mute">Color
                <input aria-label="Sampler color" type="color" value={v.color || '#57c4ad'} onChange={(e) => onChange({ color: e.target.value })} className="h-7 w-9 rounded border border-line bg-ink" />
              </label>}
            </div>
        </>
      )}
    </div>
  );
}
