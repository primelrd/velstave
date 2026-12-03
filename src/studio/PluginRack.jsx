// Cards for a track's plugins: power, mix, order, remove, parameter knobs,
// the bridge's device pickers, and a WAM's own control panel.
import { useEffect, useRef, useState } from 'react';
import { Power, Trash2, ChevronLeft, ChevronRight, Loader2, AlertTriangle, Code2, Globe, Cable, PanelTop, X, Circle, RefreshCw, Download, Sparkle } from 'lucide-react';
import NativeEditor from './NativeEditors.jsx';
import { PresetBar, PluginIcon } from './PluginPersonalize.jsx';
import { TemplateVisual } from './TemplateVisuals.jsx';
import { engine } from '../audio/AudioEngine.js';
import { Knob } from './controls.jsx';
import { exportPluginFile } from './PluginManager.jsx';
import { NATIVE_EFFECTS } from '../audio/nativeEffects.js';

const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

function WamPanel({ inst, onClose }) {
  const host = useRef(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let gui;
    const wam = engine.pluginRuntime(inst.id)?.wam;
    if (!wam?.createGui) {
      setError('This plugin has no panel of its own.');
      return undefined;
    }
    wam
      .createGui()
      .then((el) => {
        gui = el;
        host.current?.appendChild(el);
      })
      .catch((e) => setError(e.message));
    return () => {
      if (gui) {
        wam.destroyGui?.(gui);
        gui.remove();
      }
    };
  }, [inst.id]);
  return (
    <div className="fixed inset-0 z-[85] grid place-items-center bg-black/50 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={`${inst.name} panel`} className="max-h-[90vh] max-w-[95vw] overflow-auto rounded-xl border border-line bg-panel p-3 shadow-2xl">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-text">
          {inst.name}
          <button type="button" aria-label="Close" onClick={onClose} className="ml-auto rounded p-1 text-mute hover:text-text"><X size={16} /></button>
        </div>
        {error ? <p className="text-xs text-mute">{error}</p> : <div ref={host} className="bg-white" />}
      </div>
    </div>
  );
}

function BridgeControls({ inst, set, onRecordReturn, notify }) {
  const [devices, setDevices] = useState({ inputs: [], outputs: [] });
  const [midiOuts, setMidiOuts] = useState(() => (engine.midiAccess ? [...engine.midiAccess.outputs.values()] : []));
  const b = inst.bridge || {};

  const scan = async (ask = false) => {
    try {
      if (ask) (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        inputs: all.filter((d) => d.kind === 'audioinput'),
        outputs: all.filter((d) => d.kind === 'audiooutput'),
      });
    } catch (e) {
      notify(`Audio devices unavailable: ${e.message}`, 'error');
    }
  };
  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) scan(false);
  }, []);

  const connectMidi = async () => {
    try {
      const access = await engine.ensureMidiAccess();
      const list = () => setMidiOuts([...access.outputs.values()]);
      list();
      access.addEventListener?.('statechange', list);
      if (!access.outputs.size) notify('No MIDI outputs found. Install a loopback MIDI port (or plug in a device) and refresh.');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const sel = 'w-full rounded-md border border-line bg-ink px-2 py-1 text-[11px] text-text outline-none focus:border-teal';
  const labelless = devices.inputs.concat(devices.outputs).some((d) => !d.label);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
      <div className="grid min-w-0 gap-2 text-[11px] text-mute sm:grid-cols-2">
        <label className="min-w-0">
          Send to output
          <select className={sel} value={b.outputDeviceId || ''} onChange={(e) => set((p) => (p.bridge.outputDeviceId = e.target.value), { record: true })}>
            <option value="">Off</option>
            {devices.outputs.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Output ${i + 1}`}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Return from input
          <select className={sel} value={b.inputDeviceId || ''} onChange={(e) => set((p) => (p.bridge.inputDeviceId = e.target.value), { record: true })}>
            <option value="">Off</option>
            {devices.inputs.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Input ${i + 1}`}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          MIDI out
          <select className={sel} value={b.midiOutputId || ''} onChange={(e) => set((p) => (p.bridge.midiOutputId = e.target.value), { record: true })}>
            <option value="">Off</option>
            {b.midiOutputId && !midiOuts.some((o) => o.id === b.midiOutputId) && <option value={b.midiOutputId}>Saved output (not connected)</option>}
            {midiOuts.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1">
            Channel
            <select className={sel} value={b.midiChannel || 1} onChange={(e) => set((p) => (p.bridge.midiChannel = Number(e.target.value)), { record: true })}>
              {Array.from({ length: 16 }, (_, i) => (
                <option key={i} value={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 pb-1 text-text" title="Send MIDI clock and start/stop so the other app follows the tempo">
            <input type="checkbox" className="accent-teal" checked={!!b.clock} onChange={(e) => set((p) => (p.bridge.clock = e.target.checked), { record: true })} /> Clock
          </label>
        </div>
        {b.midiOutputId && !engine.midiAccess && (
          <p className="rounded bg-amber/10 px-2 py-1 text-[11px] text-amber sm:col-span-2">MIDI not connected: click Connect MIDI to send notes to the saved output again.</p>
        )}
        <div className="flex flex-wrap gap-1.5 sm:col-span-2">
          <button type="button" onClick={() => scan(true)} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-text hover:border-teal">
            <RefreshCw size={11} /> {labelless ? 'Show device names' : 'Refresh devices'}
          </button>
          <button type="button" onClick={connectMidi} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-text hover:border-teal">
            <RefreshCw size={11} /> {engine.midiAccess ? 'Refresh MIDI' : 'Connect MIDI'}
          </button>
          <button
            type="button"
            onClick={() => onRecordReturn(inst)}
            disabled={!b.inputDeviceId}
            title={b.inputDeviceId ? 'Play the song and record the return input onto a new track' : 'Choose a return input first'}
            className="inline-flex items-center gap-1 rounded-md border border-rec/50 px-2 py-1 text-[11px] text-rec hover:bg-rec/10 disabled:opacity-40"
          >
            <Circle size={10} fill="currentColor" /> Record return to new track
          </button>
        </div>
      </div>
      <div className="flex gap-3">
        {[
          ['dry', 'Dry'],
          ['send', 'Send'],
          ['ret', 'Return'],
        ].map(([k, l]) => (
          <Knob key={k} label={l} value={inst.params?.[k] ?? 1} min={0} max={1.5} step={0.01} defaultValue={1} onChange={(v) => set((p) => (p.params[k] = v))} format={(v) => `${Math.round(v * 100)}%`} />
        ))}
      </div>
    </div>
  );
}

export function PluginCard({ inst, slot, index, count, update, snapshot, trackId, onRecordReturn, notify }) {
  const status = engine.pluginStatus.get(inst.id);
  const [showPanel, setShowPanel] = useState(false);
  const set = (fn, opts = { record: false }) =>
    update((p) => {
      const t = p.tracks.find((x) => x.id === trackId);
      const target = slot === 'instrument' ? t.instrument : t.plugins.find((x) => x.id === inst.id);
      if (target) fn(target);
    }, opts);
  const remove = () =>
    update((p) => {
      const t = p.tracks.find((x) => x.id === trackId);
      if (slot === 'instrument') t.instrument = null;
      else t.plugins = t.plugins.filter((x) => x.id !== inst.id);
    });
  const move = (dir) =>
    update((p) => {
      const t = p.tracks.find((x) => x.id === trackId);
      const i = t.plugins.findIndex((x) => x.id === inst.id);
      const j = i + dir;
      if (j < 0 || j >= t.plugins.length) return;
      [t.plugins[i], t.plugins[j]] = [t.plugins[j], t.plugins[i]];
    });

  const params = inst.kind === 'custom' ? inst.def.params : inst.kind === 'external' ? status?.info || inst.info || [] : [];
  const Icon = inst.kind === 'native' ? Sparkle : inst.kind === 'custom' ? Code2 : inst.kind === 'external' ? Globe : Cable;
  const on = inst.enabled !== false;
  const kindLabel = inst.kind === 'native' ? 'slatewave' : inst.kind === 'custom' ? 'custom' : inst.kind === 'bridge' ? 'bridge' : inst.format === 'wam' ? 'WAM' : inst.format === 'wasm' ? 'wasm' : 'web plugin';

  return (
    <section
      data-plugin-card={inst.nativeType || inst.kind}
      /* the card is as wide as its controls need, at most 920 px (it used to stretch across a
         wide window, with screen-wide sliders) */
      className={`w-fit min-w-[260px] max-w-[min(100%,920px)] rounded-lg border p-3 transition-colors ${on ? 'border-sky-400/50 bg-panel' : 'border-line bg-panel/60'}`}
      style={inst.color && on ? { borderColor: `${inst.color}aa`, boxShadow: `inset 3px 0 0 ${inst.color}` } : undefined}
    >
      {/* the name and every action (presets, save, A/B, reset, bypass, remove) sit together and
          stay in view when the editor scrolls */}
      <div className="sticky top-0 z-10 -mx-3 -mt-3 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-t-lg border-b border-line/60 bg-panel px-3 pb-1.5 pt-3" data-plugin-actions="">
        <PluginIcon inst={inst} Fallback={Icon} />
        <h3 className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-sky-300" style={inst.color ? { color: inst.color } : undefined} title={inst.label ? `${inst.label} (${inst.name})` : inst.name} data-plugin-title="">{inst.label || inst.name}</h3>
        <span className="rounded bg-sky-400/15 px-1 text-[10px] uppercase text-sky-300">{kindLabel}</span>
        {status?.state === 'loading' && <Loader2 size={12} className="animate-spin text-mute" aria-label="Loading" />}
        <div className="ml-auto flex items-center gap-0.5">
          {slot === 'effect' && (
            <>
              <button type="button" aria-label="Move earlier" disabled={index === 0} onClick={() => move(-1)} className="rounded p-0.5 text-dim hover:text-text disabled:opacity-30"><ChevronLeft size={14} /></button>
              <button type="button" aria-label="Move later" disabled={index === count - 1} onClick={() => move(1)} className="rounded p-0.5 text-dim hover:text-text disabled:opacity-30"><ChevronRight size={14} /></button>
            </>
          )}
          {inst.kind === 'custom' && (
            <button type="button" aria-label="Export plugin .json" title="Export .json to share" onClick={() => exportPluginFile(inst.def)} className="rounded p-0.5 text-dim hover:text-text"><Download size={13} /></button>
          )}
          {inst.format === 'wam' && (
            <button type="button" aria-label="Open the plugin's own panel" title="Open the plugin's own panel" onClick={() => setShowPanel(true)} className="rounded p-0.5 text-dim hover:text-text"><PanelTop size={13} /></button>
          )}
          <button
            type="button"
            aria-pressed={on}
            aria-label={`${on ? 'Turn off' : 'Turn on'} ${inst.name}`}
            onClick={() => set((p) => (p.enabled = !on), { record: true })}
            className={`ml-1 grid h-6 w-6 place-items-center rounded-full border ${on ? 'border-sky-400 bg-sky-400 text-ink' : 'border-line text-dim hover:text-text'}`}
          >
            <Power size={12} />
          </button>
          <button type="button" aria-label={`Remove ${inst.name}`} onClick={remove} className="rounded p-1 text-dim hover:bg-rec/15 hover:text-rec"><Trash2 size={13} /></button>
        </div>
        {inst.kind !== 'bridge' && <div className="basis-full"><PresetBar inst={inst} set={set} status={status} notify={notify} /></div>}
      </div>
      {status?.state === 'error' && (
        <p className="mb-2 flex gap-1 rounded bg-rec/10 px-2 py-1 text-[11px] text-rec"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {status.message}</p>
      )}
      {inst.kind === 'native' ? (
        <div className={on ? '' : 'opacity-60'}>
          <NativeEditor inst={inst} set={set} snapshot={snapshot} />
          {/* the card's own Mix only when the effect has none (two "Mix" controls confused people);
              still shown if it was moved, so it can be brought back */}
          {(!NATIVE_EFFECTS[inst.nativeType]?.params?.some((p) => p.id === 'mix') || (inst.mix ?? 1) !== 1) && <div className="mt-2"><Knob label="Mix" value={inst.mix ?? 1} min={0} max={1} step={0.01} defaultValue={1} onStart={snapshot} onChange={(v) => set((q) => (q.mix = v))} format={(v) => `${Math.round(v * 100)}%`} color="var(--color-sky-400)" /></div>}
        </div>
      ) : inst.kind === 'bridge' ? (
        <BridgeControls inst={inst} set={set} onRecordReturn={onRecordReturn} notify={notify} />
      ) : (
        <>
        <TemplateVisual inst={inst} set={set} snapshot={snapshot} />
        <div className={`flex flex-wrap gap-3 ${on ? '' : 'opacity-60'}`}>
          {params.map((p) => (
            <Knob
              key={p.id}
              label={p.name || p.id}
              value={Math.min(p.max, Math.max(p.min, inst.params?.[p.id] ?? p.default))}
              min={p.min}
              max={p.max}
              step={p.step || 0.01}
              defaultValue={p.default}
              onStart={snapshot}
              onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [p.id]: v }))}
              format={fmt}
            />
          ))}
          {slot === 'effect' && !params.some((p) => p.id === 'mix') && (
            <Knob label="Mix" value={inst.mix ?? 1} min={0} max={1} step={0.01} defaultValue={1} onStart={snapshot} onChange={(v) => set((q) => (q.mix = v))} format={(v) => `${Math.round(v * 100)}%`} color="var(--color-sky-400)" />
          )}
          {params.length === 0 && slot !== 'effect' && <p className="text-[11px] text-dim">No controls.</p>}
        </div>
        </>
      )}
      {showPanel && <WamPanel inst={inst} onClose={() => setShowPanel(false)} />}
    </section>
  );
}
