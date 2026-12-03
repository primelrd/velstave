// Drum pattern for one clip. Click a step to switch it on, click again for an
// accent, once more to clear it. Row names play the sound. Each row (pad) can
// use its own audio file instead of the built-in drum: a custom kick, snare,
// tick or a whole beat loop, with pitch, trim and reverse.
import { useEffect, useRef, useState } from 'react';
import { Trash2, Shuffle as Rotate, AudioLines } from 'lucide-react';
import { engine, barLength } from '../audio/AudioEngine.js';
import { DRUM_ROWS, DEFAULT_KIT, KIT_PRESETS, DEFAULT_SAMPLE } from '../audio/instruments.js';
import { STEP_BEATS } from '../audio/schedule.js';
import { Knob } from './controls.jsx';
import SampleEditor from './SampleEditor.jsx';
import SavedSounds from './SavedSounds.jsx';
import { useT } from './i18n.jsx';
import { GENRE_PATTERNS, genrePattern } from './drumPatterns.js';
import HScrollbar from './HScrollbar.jsx';

export default function DrumSequencer({ project, track, region, update, snapshot, importSample, notify }) {
  const t = useT();
  const gridScroller = useRef(null);
  const { steps, rows } = region.pattern;
  const barSteps = Math.max(1, Math.round(barLength(project) / STEP_BEATS));
  const stepRefs = useRef([]);
  const kit = { ...DEFAULT_KIT, ...(track.kit || {}) };
  const samples = kit.samples || {};
  const paint = useRef(null);
  const [pad, setPad] = useState(null); // row whose sample is being edited
  const [roll, setRoll] = useState(1);

  const setRegion = (fn, opts) =>
    update((p) => {
      for (const tr of p.tracks) {
        const r = tr.regions.find((x) => x.id === region.id);
        if (r) return fn(r);
      }
    }, opts);
  const setKit = (patch, opts = { record: false }) =>
    update((p) => {
      const tr = p.tracks.find((x) => x.id === track.id);
      tr.kit = { ...DEFAULT_KIT, ...(tr.kit || {}), ...patch };
    }, opts);
  const setPadSample = (row, patch, opts) =>
    update((p) => {
      const tr = p.tracks.find((x) => x.id === track.id);
      const k = { ...DEFAULT_KIT, ...(tr.kit || {}) };
      const cur = k.samples?.[row];
      k.samples = { ...(k.samples || {}), [row]: patch === null ? undefined : { ...DEFAULT_SAMPLE, ...(cur || {}), ...patch } };
      if (patch === null) delete k.samples[row];
      tr.kit = k;
    }, opts);
  const setRow = (row, patch) => setKit({ rows: { ...(kit.rows || {}), [row]: { ...(kit.rows?.[row] || {}), ...patch } } }, { record: true });

  useEffect(() => {
    let raf;
    let lastStep = -1;
    const tick = () => {
      const b = engine.getBeat();
      const rel = b - region.start;
      const content = steps * STEP_BEATS;
      let step = -1;
      if (engine.playing && rel >= 0 && rel < region.length) step = Math.floor(((((rel + region.offset) % content) + content) % content) / STEP_BEATS);
      if (step !== lastStep) {
        stepRefs.current.forEach((el, i) => el && (el.style.opacity = i === step ? '1' : '0'));
        lastStep = step;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [region.start, region.length, region.offset, steps]);

  useEffect(() => {
    const up = () => (paint.current = null);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', up);
    };
  }, []);

  const setCell = (rowId, i, value) =>
    setRegion((r) => {
      r.pattern.rows[rowId][i] = value;
      r.pattern.rolls ||= {};
      r.pattern.rolls[rowId] ||= Array(r.pattern.steps).fill(1);
      r.pattern.rolls[rowId][i] = value ? roll : 1;
    }, { record: false });

  const onCellDown = (rowId, i) => (e) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    snapshot();
    const cur = rows[rowId][i] || 0;
    const next = e.shiftKey ? (cur === 2 ? 0 : 2) : (cur + 1) % 3;
    paint.current = next;
    setCell(rowId, i, next);
    if (next) engine.previewDrum(track, rowId);
  };
  const onCellEnter = (rowId, i) => () => {
    if (paint.current == null) return;
    if ((rows[rowId][i] || 0) !== paint.current || (region.pattern.rolls?.[rowId]?.[i] || 1) !== roll) setCell(rowId, i, paint.current);
  };

  const setSteps = (n) =>
    setRegion((r) => {
      for (const id of Object.keys(r.pattern.rows)) {
        const cells = r.pattern.rows[id];
        r.pattern.rows[id] = Array.from({ length: n }, (_, i) => cells.length ? (cells[i % cells.length] || 0) : 0);
        if (r.pattern.rolls?.[id]) {
          const rolls = r.pattern.rolls[id];
          r.pattern.rolls[id] = Array.from({ length: n }, (_, i) => rolls[i % rolls.length] || 1);
        }
      }
      if (Math.abs(r.length - r.pattern.steps * STEP_BEATS) < 1e-6) r.length = n * STEP_BEATS;
      r.pattern.steps = n;
    });

  const loadPad = async (row, file) => {
    try {
      const { bufferId, name } = await importSample(file);
      setPadSample(row, { bufferId, name, start: 0, end: 1, pitch: 0, reverse: false });
      engine.previewDrum({ ...track, kit: { ...kit, samples: { ...samples, [row]: { ...DEFAULT_SAMPLE, bufferId, name } } } }, row);
    } catch {
      notify(t('toast.readFail', { name: file.name }), 'error');
    }
  };

  const rowLabel = (row) => t(`drums.${row.id}`);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-3 py-1.5 text-xs text-mute">
        <span className="font-semibold text-text">{region.name || t('drums.beat')}</span>
        <span className="text-dim">{t('editor.onTrack', { name: track.name })}</span>
        <div className="flex overflow-hidden rounded-md border border-line">
          {[barSteps, barSteps * 2].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setSteps(n)}
              className={`px-2 py-1 font-mono ${steps === n ? 'bg-teal text-ink' : 'hover:bg-raised hover:text-text'}`}
            >
              {n === barSteps ? t('drums.oneBar') : t('drums.twoBars')} · {t('drums.steps', { n })}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1">Swing
          <input aria-label="Drum swing" className="fader w-20" type="range" min="0" max="0.75" step="0.01" value={region.pattern.swing || 0} onPointerDown={snapshot} onChange={(e) => setRegion((r) => (r.pattern.swing = Number(e.target.value)), { record: false })} />
          <span className="w-7 font-mono">{Math.round((region.pattern.swing || 0) * 100)}%</span>
        </label>
        <label className="flex items-center gap-1">Roll
          <select aria-label="Step roll repeats" value={roll} onChange={(e) => setRoll(Number(e.target.value))} className="rounded border border-line bg-ink p-1 text-text">
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n === 1 ? 'Single' : `${n} hits`}</option>)}
          </select>
        </label>
        <select aria-label="Genre drum pattern" value="" onChange={(e) => e.target.value && setRegion((r) => (r.pattern = genrePattern(e.target.value, steps, barSteps)))} className="rounded border border-line bg-ink p-1 text-text">
          <option value="">Load genre pattern…</option>
          {Object.keys(GENRE_PATTERNS).map((name) => <option key={name}>{name}</option>)}
        </select>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-raised hover:text-text"
          title={t('drums.shiftHint')}
          onClick={() => setRegion((r) => Object.keys(r.pattern.rows).forEach((id) => {
            r.pattern.rows[id].unshift(r.pattern.rows[id].pop());
            if (r.pattern.rolls?.[id]) r.pattern.rolls[id].unshift(r.pattern.rolls[id].pop());
          }))}
        >
          <Rotate size={13} /> {t('drums.shift')}
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-raised hover:text-text"
          onClick={() => setRegion((r) => Object.keys(r.pattern.rows).forEach((id) => { r.pattern.rows[id].fill(0); r.pattern.rolls?.[id]?.fill(1); }))}
        >
          <Trash2 size={13} /> {t('common.clear')}
        </button>
        <span className="text-dim">{t('drums.help')}</span>
      </div>
      <div ref={gridScroller} className="studio-scroll no-hbar flex min-h-0 flex-1 flex-wrap gap-4 overflow-auto bg-deck p-3">
        <div className="min-w-max">
          {DRUM_ROWS.map((row) => {
            const smp = samples[row.id];
            const settings = kit.rows?.[row.id] || {};
            const rowColor = settings.color || track.color;
            return (
              <div key={row.id} className="mb-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => engine.previewDrum(track, row.id)}
                  title={smp?.name || rowLabel(row)}
                  className="w-20 shrink-0 truncate rounded-md border border-line bg-panel-2 px-2 py-1.5 text-left text-xs font-semibold text-text hover:border-teal"
                >
                  {rowLabel(row)}
                </button>
                <button type="button" aria-label={`Mute ${rowLabel(row)}`} aria-pressed={!!settings.mute} onClick={() => setRow(row.id, { mute: !settings.mute })} className={`h-7 w-6 rounded border text-[10px] ${settings.mute ? 'border-amber text-amber' : 'border-line text-dim'}`}>M</button>
                <button type="button" aria-label={`Solo ${rowLabel(row)}`} aria-pressed={!!settings.solo} onClick={() => setRow(row.id, { solo: !settings.solo })} className={`h-7 w-6 rounded border text-[10px] ${settings.solo ? 'border-teal text-teal' : 'border-line text-dim'}`}>S</button>
                <button
                  type="button"
                  aria-label={t('drums.padSample', { name: rowLabel(row) })}
                  title={smp ? smp.name : t('drums.useSample')}
                  aria-pressed={pad === row.id}
                  onClick={() => setPad(pad === row.id ? null : row.id)}
                  className={`grid h-8 w-7 shrink-0 place-items-center rounded-md border ${
                    pad === row.id ? 'border-teal bg-teal/15 text-teal' : smp ? 'border-amber/60 text-amber' : 'border-line text-dim hover:text-text'
                  }`}
                >
                  <AudioLines size={13} />
                </button>
                <div className="flex gap-1">
                  {Array.from({ length: steps }, (_, i) => {
                    const v = rows[row.id]?.[i] || 0;
                    const hits = region.pattern.rolls?.[row.id]?.[i] || 1;
                    const beatStart = i % 4 === 0;
                    return (
                      <button
                        type="button"
                        key={i}
                        aria-label={`${rowLabel(row)} ${t('drums.step')} ${i + 1}${v ? (v === 2 ? ' accent' : ' on') : ''}${v && hits > 1 ? `, ${hits} hit roll` : ''}`}
                        aria-pressed={v > 0}
                        onPointerDown={onCellDown(row.id, i)}
                        onPointerEnter={onCellEnter(row.id, i)}
                        onClick={(e) => {
                          // Pointer presses are handled above so they can paint a row;
                          // native keyboard activation has no pointerdown event.
                          if (e.detail === 0) {
                            onCellDown(row.id, i)(e);
                            paint.current = null;
                          }
                        }}
                        className={`relative h-8 w-7 rounded-md border transition-colors sm:w-8 ${i % barSteps === 0 && i ? 'ml-2' : ''} ${
                          v === 2 ? 'border-text/80' : v ? 'border-transparent' : beatStart ? 'border-line bg-raised' : 'border-line-soft bg-panel-2'
                        }`}
                        style={{ touchAction: 'none', ...(v ? { background: rowColor, opacity: v === 2 ? 1 : 0.7 } : {}) }}
                      >{v > 0 && hits > 1 && <span className="text-[10px] font-bold text-ink">{hits}</span>}</button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="ml-[188px] flex gap-1">
            {Array.from({ length: steps }, (_, i) => (
              <div key={i} className={`relative h-1.5 w-7 sm:w-8 ${i % barSteps === 0 && i ? 'ml-2' : ''}`}>
                <div ref={(el) => (stepRefs.current[i] = el)} className="absolute inset-0 rounded-full bg-teal" style={{ opacity: 0 }} />
                {i % 4 === 0 && <span className="absolute -bottom-4 left-0 font-mono text-[9px] text-dim">{i / 4 + 1}</span>}
              </div>
            ))}
          </div>
        </div>
        <div className="ml-auto flex min-w-[280px] shrink-0 flex-col gap-3">
          <div className="rounded-lg border border-line bg-panel p-3">
            <div className="mb-2"><SavedSounds kind="kit" label="Kit" value={kit} onLoad={(v) => setKit(v, { record: true })} notify={notify} /></div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-mute">{t('drums.kit')}</span>
              {Object.entries(KIT_PRESETS).map(([name, preset]) => (
                <button
                  type="button"
                  key={name}
                  onClick={() => setKit(preset, { record: true })}
                  className={`rounded-md border px-2 py-0.5 text-[11px] ${
                    kit.tune === preset.tune && kit.decay === preset.decay ? 'border-teal text-teal' : 'border-line text-mute hover:text-text'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="flex gap-3">
              <Knob label={t('drums.tune')} value={kit.tune} min={-12} max={12} step={0.5} defaultValue={0} onStart={snapshot} onChange={(v) => setKit({ tune: v })} format={(v) => `${v > 0 ? '+' : ''}${v} st`} />
              <Knob label={t('synth.decay')} value={kit.decay} min={0.3} max={2} step={0.05} defaultValue={1} onStart={snapshot} onChange={(v) => setKit({ decay: v })} format={(v) => `${v.toFixed(2)}×`} />
              <Knob label={t('sample.level')} value={kit.volume} min={0} max={1.2} step={0.01} defaultValue={0.9} onStart={snapshot} onChange={(v) => setKit({ volume: v })} format={(v) => `${Math.round(v * 100)}%`} />
            </div>
          </div>
          {pad && (
            <div className="max-w-md rounded-lg border border-teal/50 bg-panel p-3">
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-teal">
                {t('drums.padTitle', { name: t(`drums.${pad}`) })}
              </h3>
              <div className="mb-3 flex flex-wrap items-center gap-3 border-b border-line pb-3 text-xs text-mute">
                <label className="flex items-center gap-1">Level <input aria-label="Drum row level" type="range" className="fader w-20" min="0" max="1.5" step="0.01" value={kit.rows?.[pad]?.volume ?? 1} onChange={(e) => setRow(pad, { volume: Number(e.target.value) })} /></label>
                <label className="flex items-center gap-1">Pan <input aria-label="Drum row pan" type="range" className="fader w-20" min="-1" max="1" step="0.01" value={kit.rows?.[pad]?.pan ?? 0} onChange={(e) => setRow(pad, { pan: Number(e.target.value) })} /></label>
                <label className="flex items-center gap-1">Tune <input aria-label="Drum row tuning" type="number" className="w-14 rounded border border-line bg-ink p-1 text-text" min="-24" max="24" step="1" value={kit.rows?.[pad]?.tune ?? 0} onChange={(e) => setRow(pad, { tune: Number(e.target.value) })} /></label>
                <label className="flex items-center gap-1">Color <input aria-label="Drum pad color" type="color" value={kit.rows?.[pad]?.color || track.color} onChange={(e) => setRow(pad, { color: e.target.value })} className="h-7 w-8 rounded border border-line bg-ink" /></label>
              </div>
              <SampleEditor
                notify={notify}
                s={samples[pad] || {}}
                snapshot={snapshot}
                color={kit.rows?.[pad]?.color || track.color}
                onChange={(patch, opts) => setPadSample(pad, patch, opts)}
                onLoad={(f) => loadPad(pad, f)}
                onClear={() => setPadSample(pad, null)}
              />
              {!samples[pad] && <p className="mt-2 text-[11px] text-dim">{t('drums.padHint')}</p>}
            </div>
          )}
        </div>
      </div>
      <HScrollbar target={gridScroller} label="Drum sequencer horizontal scroll" />
    </div>
  );
}
