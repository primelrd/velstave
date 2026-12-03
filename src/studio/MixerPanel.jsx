// Channel strips: fader, pan, mute/solo, live meter, effects shortcut; plus master.
import { SlidersHorizontal } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { Knob, Meter, Toggle, gainToDb } from './controls.jsx';
import MasterVisualizer from './MasterVisualizer.jsx';

function VerticalFader({ value, max = 1.25, onChange, onStart, label }) {
  return (
    <div className="relative flex h-36 w-8 items-center justify-center">
      <input
        type="range"
        aria-label={label}
        className="fader absolute w-36 -rotate-90"
        min={0}
        max={max}
        step={0.005}
        value={value}
        onPointerDown={onStart}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => (onStart?.(), onChange(0.8))}
      />
    </div>
  );
}

export default function MixerPanel({ project, update, snapshot, selection, setSelection, onShowFx, masterVolume, setMasterVolume }) {
  const set = (id, fn) => update((p) => fn(p.tracks.find((t) => t.id === id)), { record: false });
  const panLabel = (v) => (Math.abs(v) < 0.02 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`);
  return (
    <div className="studio-scroll flex h-full gap-2 overflow-auto bg-deck p-3" style={{ background: 'var(--color-mixer)' }}>
      {project.tracks.map((t) => {
        const panAuto = t.automation?.pan?.length > 0;
        return (
          <div
            key={t.id}
            onPointerDown={() => selection.trackId !== t.id && setSelection({ trackId: t.id, regionId: null })}
            className={`flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-lg border px-2 py-2 ${selection.trackId === t.id ? 'border-teal/60 bg-raised' : 'border-line bg-panel'}`}
          >
            <div className="h-1 w-full rounded-full" style={{ background: t.color }} />
            <div className="w-full truncate text-center text-[11px] font-semibold text-text" title={t.name}>{t.name}</div>
            <div title={panAuto ? 'Pan follows its automation lane' : undefined} className={panAuto ? 'opacity-50' : ''}>
              <Knob label="Pan" value={t.pan} min={-1} max={1} step={0.01} defaultValue={0} size={34} onStart={snapshot} onChange={(v) => set(t.id, (x) => (x.pan = v))} format={panLabel} />
            </div>
            <div className="flex items-end gap-1">
              <VerticalFader label={`${t.name} volume`} value={t.volume} onStart={snapshot} onChange={(v) => set(t.id, (x) => (x.volume = v))} />
              <Meter trackId={t.id} className="h-36 w-2" />
            </div>
            <div className="font-mono text-[10px] text-mute">{gainToDb(t.volume)} dB</div>
            <div className="flex gap-1">
              <Toggle on={t.mute} tone="amber" title="Mute" className="h-6 w-6" onClick={() => update((p) => (p.tracks.find((x) => x.id === t.id).mute = !t.mute))}>M</Toggle>
              <Toggle on={t.solo} tone="sky" title="Solo" className="h-6 w-6" onClick={() => update((p) => (p.tracks.find((x) => x.id === t.id).solo = !t.solo))}>S</Toggle>
              <button type="button" title="Effects" aria-label="Effects" onClick={() => onShowFx(t.id)} className="grid h-6 w-6 place-items-center rounded-md border border-line text-mute hover:text-text">
                <SlidersHorizontal size={12} />
              </button>
            </div>
            <div className="flex flex-wrap justify-center gap-0.5">
              {Object.entries(t.fx || {})
                .filter(([, v]) => v.on)
                .map(([k]) => (
                  <span key={k} className="rounded bg-teal/15 px-1 text-[9px] uppercase text-teal">{k}</span>
                ))}
            </div>
          </div>
        );
      })}
      <div className="ml-auto flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-lg border border-teal/40 bg-panel px-2 py-2">
        <div className="h-1 w-full rounded-full bg-teal" />
        <div className="text-center text-[11px] font-semibold text-teal">Master</div>
        <div className="h-[58px] text-center text-[9px] leading-tight text-dim">Peak limiter keeps the mix from clipping</div>
        <div className="flex items-end gap-1">
          <VerticalFader label="Master volume" value={masterVolume} max={1.25} onChange={setMasterVolume} />
          <Meter master className="h-36 w-2" />
        </div>
        <div className="font-mono text-[10px] text-mute">{gainToDb(masterVolume)} dB</div>
        <div className="font-mono text-[10px] text-dim">{engine.ctx ? `${engine.ctx.sampleRate / 1000} kHz` : 'idle'}</div>
      </div>
      <MasterVisualizer />
    </div>
  );
}
