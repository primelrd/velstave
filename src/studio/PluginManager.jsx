// Plugin Manager & Studio: build custom plugins from code, load external web
// plugins (Web Audio Modules, JavaScript modules, .wasm), or add the hardware /
// DAW bridge. Everything runs and is stored in this browser.
import { useEffect, useRef, useState } from 'react';
import {
  X, Code2, Globe, Cable, Plus, Trash2, Play, Square, Save, Download, Upload, FileCode2, Loader2, AlertTriangle, CheckCircle2, ChevronDown,
} from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { storage } from '../audio/storage.js';
import { createRuntime, validateDef, probeExternal, compileCustom, isBundledPluginUrl } from '../audio/pluginHost.js';
import { TEMPLATES, BLANK, CODE_HELP } from '../audio/pluginTemplates.js';
import { drumHit, synthVoice, DEFAULT_KIT, SYNTH_PRESETS } from '../audio/instruments.js';
import { downloadBlob } from '../audio/wav.js';
import { uid, clone, customInstance, externalInstance, bridgeInstance } from './model.js';
import { Knob } from './controls.jsx';

const FILE_VERSION = 1;

export function exportPluginFile(def) {
  const json = JSON.stringify({ format: 'slatewave-plugin', version: FILE_VERSION, plugin: { name: def.name, type: def.type, params: def.params, code: def.code } }, null, 2);
  downloadBlob(new Blob([json], { type: 'application/json' }), `${def.name.replace(/[^\w-]+/g, '_') || 'plugin'}.velstave-plugin.json`);
}

function parsePluginFile(text) {
  const data = JSON.parse(text);
  const p = data.plugin || data;
  if (!p || typeof p.code !== 'string' || !Array.isArray(p.params)) throw new Error('This file is not a Velstave plugin.');
  return { name: String(p.name || 'Imported plugin'), type: p.type === 'instrument' ? 'instrument' : 'effect', params: p.params.map((q) => ({ id: String(q.id), name: String(q.name ?? q.id), min: Number(q.min), max: Number(q.max), default: Number(q.default), step: Number(q.step) || 0.01 })), code: p.code };
}

// ---------- live preview ----------
function usePreview() {
  const ref = useRef(null);
  const [state, setState] = useState({ playing: false, error: null });
  const stop = () => {
    const p = ref.current;
    if (!p) return;
    clearInterval(p.timer);
    p.runtime.allOff?.();
    try {
      p.runtime.output.disconnect();
    } catch {
      /* gone */
    }
    setTimeout(() => p.runtime.dispose(), 400);
    ref.current = null;
    setState((s) => ({ ...s, playing: false }));
  };
  const start = async (inst, source) => {
    stop();
    const ctx = engine.ensure();
    setState({ playing: false, error: null, loading: true });
    try {
      const runtime = await createRuntime(ctx, inst, { getAsset: (id) => storage.getPlugin(id), onError: (m) => setState((s) => ({ ...s, error: m })) });
      runtime.setState(inst);
      runtime.output.connect(engine.master.input);
      const instrument = !!runtime.instrument;
      let next = ctx.currentTime + 0.1;
      const bar = 2; // seconds per test bar (120 BPM)
      const scheduleBar = (t) => {
        if (instrument) {
          [57, 60, 64, 67, 69, 67, 64, 60].forEach((n, i) => runtime.playNote(n, 0.8, t + i * 0.25, t + i * 0.25 + 0.22));
        } else if (source === 'drums') {
          [['kick', 0], ['hat', 0.25], ['snare', 0.5], ['hat', 0.75], ['kick', 1], ['kick', 1.25], ['hat', 1.25], ['snare', 1.5], ['openhat', 1.75]].forEach(([r, at]) =>
            drumHit(ctx, runtime.input, r, t + at, DEFAULT_KIT),
          );
        } else if (source === 'chords') {
          [[57, 60, 64], [53, 57, 60]].forEach((ch, i) => ch.forEach((n) => synthVoice(ctx, runtime.input, SYNTH_PRESETS['Lush Keys'], n, t + i, 0.6, 0.9)));
        } else {
          [45, 45, 48, 43].forEach((n, i) => synthVoice(ctx, runtime.input, SYNTH_PRESETS['Clean Pluck'], n + 12, t + i * 0.5, 0.9, 0.4));
        }
      };
      scheduleBar(next);
      next += bar;
      const timer = setInterval(() => {
        while (next < ctx.currentTime + 0.5) {
          scheduleBar(next);
          next += bar;
        }
      }, 200);
      ref.current = { runtime, timer };
      setState((s) => ({ ...s, playing: true, loading: false }));
    } catch (e) {
      setState({ playing: false, loading: false, error: e.message || String(e) });
    }
  };
  useEffect(() => stop, []);
  return {
    ...state,
    start,
    stop,
    update: (inst) => ref.current?.runtime.setState(inst),
    noteOn: (n) => ref.current?.runtime.noteOn?.(n, 0.85),
    noteOff: (n) => ref.current?.runtime.noteOff?.(n),
  };
}

// ---------- tab: create ----------
function ParamRow({ p, onChange, onRemove }) {
  const cell = 'min-w-0 rounded border border-line bg-ink px-1.5 py-1 font-mono text-[11px] text-text outline-none focus:border-teal';
  const num = (k) => (
    <input aria-label={`${p.name} ${k}`} className={`${cell} w-16`} inputMode="decimal" value={p[k]} onChange={(e) => onChange({ ...p, [k]: e.target.value })} />
  );
  return (
    <tr>
      <td className="py-0.5 pr-1"><input aria-label="Parameter id" className={`${cell} w-24`} value={p.id} onChange={(e) => onChange({ ...p, id: e.target.value.replace(/\s+/g, '_') })} /></td>
      <td className="py-0.5 pr-1"><input aria-label="Parameter name" className={`${cell} w-28 font-sans`} value={p.name} onChange={(e) => onChange({ ...p, name: e.target.value })} /></td>
      <td className="py-0.5 pr-1">{num('min')}</td>
      <td className="py-0.5 pr-1">{num('max')}</td>
      <td className="py-0.5 pr-1">{num('default')}</td>
      <td className="py-0.5 pr-1">{num('step')}</td>
      <td className="py-0.5">
        <button type="button" aria-label={`Remove ${p.name}`} onClick={onRemove} className="rounded p-1 text-dim hover:bg-rec/15 hover:text-rec"><Trash2 size={13} /></button>
      </td>
    </tr>
  );
}

const normalizeDef = (d) => ({
  ...d,
  params: d.params.map((p) => ({ ...p, min: Number(p.min), max: Number(p.max), default: Number(p.default), step: Number(p.step) || 0.01 })),
});

function CreateTab({ track, onInsert, notify }) {
  const [library, setLibrary] = useState([]);
  const [draft, setDraft] = useState(() => ({ ...clone(TEMPLATES[0]), libId: null }));
  const [values, setValues] = useState({});
  const [errors, setErrors] = useState([]);
  const [source, setSource] = useState('drums');
  const [showHelp, setShowHelp] = useState(false);
  const preview = usePreview();
  const importRef = useRef(null);

  const refresh = () => storage.listPlugins().then(setLibrary).catch(() => setLibrary([]));
  useEffect(() => {
    refresh();
  }, []);

  const def = normalizeDef(draft);
  const val = (p) => values[p.id] ?? p.default;
  const instFor = () => ({ ...customInstance(def), params: Object.fromEntries(def.params.map((p) => [p.id, val(p)])) });

  const load = (d, libId = null) => {
    preview.stop();
    setDraft({ ...clone(d), libId });
    setValues({});
    setErrors([]);
  };

  const check = async () => {
    const errs = validateDef(def);
    if (!errs.length) {
      try {
        await compileCustom(engine.ensure(), def);
      } catch (e) {
        errs.push(e.message);
      }
    }
    setErrors(errs);
    return errs.length === 0;
  };

  const test = async () => {
    if (preview.playing) return preview.stop();
    if (await check()) preview.start(instFor(), source);
  };

  const save = async () => {
    if (!(await check())) return null;
    const id = draft.libId || uid('lib');
    await storage.putPlugin({ id, kind: 'custom', name: def.name, def: { name: def.name, type: def.type, params: def.params, code: def.code } });
    setDraft((d) => ({ ...d, libId: id }));
    refresh();
    notify(`“${def.name}” saved to your plugins.`);
    return id;
  };

  const onKey = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: s, selectionEnd: en } = el;
      const code = draft.code.slice(0, s) + '  ' + draft.code.slice(en);
      setDraft((d) => ({ ...d, code }));
      requestAnimationFrame(() => (el.selectionStart = el.selectionEnd = s + 2));
    }
  };

  return (
    <div className="grid min-h-0 flex-1 gap-0 lg:grid-cols-[250px_1fr]">
      {/* library */}
      <aside className="studio-scroll min-h-0 overflow-auto border-b border-line p-3 lg:border-b-0 lg:border-r">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-dim">Start from</h3>
        <div className="mt-2 space-y-1">
          {TEMPLATES.map((t) => (
            <button type="button" key={t.name} onClick={() => load(t)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs text-text hover:bg-raised">
              {t.name} <span className="text-[10px] text-dim">{t.type}</span>
            </button>
          ))}
          <button type="button" onClick={() => load(BLANK)} className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-mute hover:bg-raised hover:text-text">
            <Plus size={12} /> Blank plugin
          </button>
        </div>
        <h3 className="mt-4 text-[10px] font-semibold uppercase tracking-wider text-dim">Your plugins</h3>
        <div className="mt-2 space-y-1">
          {library.filter((l) => l.kind === 'custom').length === 0 && <p className="px-2 text-[11px] text-dim">Saved plugins appear here.</p>}
          {library
            .filter((l) => l.kind === 'custom')
            .map((l) => (
              <div key={l.id} className={`group flex items-center gap-1 rounded-md px-2 py-1 ${draft.libId === l.id ? 'bg-raised' : 'hover:bg-panel-2'}`}>
                <button type="button" onClick={() => load(l.def, l.id)} className="min-w-0 flex-1 truncate text-left text-xs text-text" title="Edit">
                  {l.name} <span className="text-[10px] text-dim">{l.def.type}</span>
                </button>
                <button type="button" title="Add to this track" aria-label={`Add ${l.name} to the track`} onClick={() => onInsert(customInstance(l.def))} className="rounded p-1 text-teal hover:bg-teal/15"><Plus size={13} /></button>
                <button type="button" title="Export .json" aria-label={`Export ${l.name}`} onClick={() => exportPluginFile(l.def)} className="rounded p-1 text-mute hover:text-text"><Download size={13} /></button>
                <button
                  type="button"
                  title="Delete from library"
                  aria-label={`Delete ${l.name}`}
                  onClick={async () => {
                    if (!window.confirm(`Delete “${l.name}” from your plugins? Tracks already using it keep their copy.`)) return;
                    await storage.deletePlugin(l.id);
                    refresh();
                  }}
                  className="rounded p-1 text-mute hover:text-rec"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
        </div>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (!f) return;
            try {
              const d = parsePluginFile(await f.text());
              const errs = validateDef(d);
              if (errs.length) throw new Error(errs[0]);
              const id = uid('lib');
              await storage.putPlugin({ id, kind: 'custom', name: d.name, def: d });
              refresh();
              load(d, id);
              notify(`Imported “${d.name}”.`);
            } catch (err) {
              notify(`Import failed: ${err.message}`, 'error');
            }
          }}
        />
        <button type="button" onClick={() => importRef.current.click()} className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-line px-2 py-1.5 text-xs font-semibold text-text hover:border-teal">
          <Upload size={13} /> Import plugin .json
        </button>
      </aside>

      {/* editor */}
      <div className="studio-scroll min-h-0 overflow-auto p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] text-mute">
            Name
            <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className="w-52 rounded-md border border-line bg-ink px-2 py-1.5 text-sm text-text outline-none focus:border-teal" />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-mute">
            Type
            <select
              value={draft.type}
              onChange={(e) => (preview.stop(), setDraft((d) => ({ ...d, type: e.target.value })))}
              className="rounded-md border border-line bg-ink px-2 py-1.5 text-sm text-text outline-none focus:border-teal"
            >
              <option value="effect">Effect (processes the track)</option>
              <option value="instrument">Instrument (8-voice synth)</option>
            </select>
          </label>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-dim">Controls (each becomes a knob)</h3>
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, params: [...d.params, { id: `param${d.params.length + 1}`, name: `Param ${d.params.length + 1}`, min: 0, max: 1, default: 0.5, step: 0.01 }] }))}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-teal hover:bg-teal/10"
            >
              <Plus size={12} /> Add control
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="text-left text-[10px] text-dim">
              <thead>
                <tr><th className="pb-1 font-medium">id (in code)</th><th className="font-medium">Label</th><th className="font-medium">Min</th><th className="font-medium">Max</th><th className="font-medium">Default</th><th className="font-medium">Step</th><th /></tr>
              </thead>
              <tbody>
                {draft.params.map((p, i) => (
                  <ParamRow
                    key={i}
                    p={p}
                    onChange={(np) => setDraft((d) => ({ ...d, params: d.params.map((q, j) => (j === i ? np : q)) }))}
                    onRemove={() => setDraft((d) => ({ ...d, params: d.params.filter((_, j) => j !== i) }))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-dim">process(input, output, params, state, sampleRate, raw)</h3>
            <button type="button" onClick={() => setShowHelp(!showHelp)} className="inline-flex items-center gap-1 text-[11px] text-mute hover:text-text">
              How it works <ChevronDown size={12} className={showHelp ? 'rotate-180' : ''} />
            </button>
          </div>
          {showHelp && <pre className="mb-2 whitespace-pre-wrap rounded-md bg-ink p-3 font-mono text-[11px] leading-relaxed text-mute">{CODE_HELP}</pre>}
          <textarea
            aria-label="Plugin code"
            spellCheck={false}
            value={draft.code}
            onKeyDown={onKey}
            onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
            className="h-64 w-full resize-y rounded-md border border-line bg-ink p-3 font-mono text-[12px] leading-relaxed text-text outline-none focus:border-teal"
          />
        </div>

        {(errors.length > 0 || preview.error) && (
          <div className="mt-3 space-y-1 rounded-md border border-rec/40 bg-rec/10 p-3 text-xs text-rec">
            {[...errors, preview.error].filter(Boolean).map((e, i) => (
              <div key={i} className="flex gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {e}</div>
            ))}
          </div>
        )}

        <div className="mt-4 rounded-lg border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={test} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${preview.playing ? 'bg-amber text-ink' : 'bg-teal text-ink hover:bg-teal-strong'}`}>
              {preview.loading ? <Loader2 size={13} className="animate-spin" /> : preview.playing ? <Square size={12} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
              {preview.playing ? 'Stop test' : 'Test it'}
            </button>
            {def.type === 'effect' && (
              <select aria-label="Test sound" value={source} onChange={(e) => setSource(e.target.value)} className="rounded-md border border-line bg-ink px-2 py-1.5 text-xs text-text outline-none">
                <option value="drums">through a drum loop</option>
                <option value="chords">through chords</option>
                <option value="bass">through a bassline</option>
              </select>
            )}
            {def.type === 'instrument' && <span className="text-[11px] text-dim">plays an arpeggio; or use the keys below</span>}
            <span className="text-[11px] text-dim">Code changes take effect when you test again.</span>
          </div>
          {def.params.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-4">
              {def.params.map((p) => (
                <Knob
                  key={p.id}
                  label={p.name || p.id}
                  value={Math.min(p.max, Math.max(p.min, val(p)))}
                  min={p.min}
                  max={p.max}
                  step={p.step || 0.01}
                  defaultValue={p.default}
                  format={(v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2))}
                  onChange={(v) => {
                    const nv = { ...values, [p.id]: v };
                    setValues(nv);
                    preview.update({ enabled: true, mix: 1, params: Object.fromEntries(def.params.map((q) => [q.id, nv[q.id] ?? q.default])) });
                  }}
                />
              ))}
            </div>
          )}
          {def.type === 'instrument' && preview.playing && (
            <div className="mt-3 flex gap-1">
              {[60, 62, 64, 65, 67, 69, 71, 72].map((n) => (
                <button key={n} type="button" onPointerDown={() => preview.noteOn(n)} onPointerUp={() => preview.noteOff(n)} onPointerLeave={() => preview.noteOff(n)} className="h-10 w-8 rounded-b-md border border-line bg-[var(--color-key-white)] text-[9px] text-[var(--color-key-label)]">
                  {['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'][[60, 62, 64, 65, 67, 69, 71, 72].indexOf(n)]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 flex flex-wrap gap-2 border-t border-line bg-deck/95 px-4 py-3 backdrop-blur">
          <button type="button" onClick={save} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-2 text-xs font-semibold text-text hover:border-teal"><Save size={14} /> Save to my plugins</button>
          <button
            type="button"
            onClick={async () => {
              if (!(await check())) return;
              preview.stop();
              onInsert(instFor());
              save();
            }}
            data-testid="plugin-save-add"
            className="inline-flex items-center gap-1.5 rounded-md bg-teal px-3 py-2 text-xs font-semibold text-ink hover:bg-teal-strong"
          >
            <Plus size={14} /> Save & add to “{track.name}”
          </button>
          <button type="button" onClick={async () => (await check()) && exportPluginFile(def)} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-2 text-xs font-semibold text-text hover:border-teal"><Download size={14} /> Export .json</button>
        </div>
      </div>
    </div>
  );
}

// ---------- tab: load external ----------
function LoadTab({ track, onInsert, notify }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [library, setLibrary] = useState([]);
  const fileRef = useRef(null);
  const refresh = () => storage.listPlugins().then((l) => setLibrary(l.filter((x) => x.kind === 'external'))).catch(() => {});
  useEffect(() => {
    refresh();
  }, []);

  const probe = async (entry) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const info = await probeExternal(engine.ensure(), entry, { getAsset: (id) => storage.getPlugin(id) });
      const full = { ...entry, format: info.format, instrument: info.instrument, info: info.info, name: entry.name || info.name || 'Web plugin' };
      if (info.name && !entry.nameLocked) full.name = info.name;
      await storage.putPlugin({ id: entry.id, kind: 'external', ...full });
      setResult(full);
      refresh();
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  // the examples that ship with the app (read from the app itself, never from the internet)
  const loadExample = (file) => {
    const abs = new URL(`/plugins/${file}`, window.location.href).href;
    probe({ id: uid('lib'), source: 'url', url: abs, name: file.replace(/\.(m?js|wasm)$/i, ''), format: /\.wasm$/i.test(file) ? 'wasm' : 'js' });
  };

  const loadFile = async (f) => {
    const assetId = uid('asset');
    const isWasm = /\.wasm$/i.test(f.name);
    const blob = isWasm ? f : new Blob([await f.arrayBuffer()], { type: 'text/javascript' });
    await storage.putPlugin({ id: assetId, kind: 'asset', name: f.name, blob });
    probe({ id: uid('lib'), source: 'file', assetId, name: f.name.replace(/\.(m?js|wasm)$/i, ''), format: isWasm ? 'wasm' : 'js' });
  };

  const add = (entry) => {
    if (entry.instrument && track.type !== 'midi') return notify('That plugin is an instrument: add it on an instrument track.', 'error');
    onInsert(externalInstance(entry));
  };

  return (
    <div className="studio-scroll min-h-0 flex-1 overflow-auto p-4">
      <p className="max-w-2xl text-xs leading-relaxed text-mute">
        Load a plugin file (a Web Audio Module or plugin module as .js, or a .wasm file) from this computer and use it like any built-in
        effect or instrument. It runs inside the studio with full access to your songs, so only load files you trust. Plugins can&apos;t
        reach the internet: the app refuses every network request.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {busy && <Loader2 size={14} className="animate-spin text-mute" />}
        <input
          ref={fileRef}
          type="file"
          accept=".js,.mjs,.wasm,text/javascript,application/wasm"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) loadFile(f);
          }}
        />
        <button type="button" disabled={busy} onClick={() => fileRef.current.click()} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-2 text-xs font-semibold text-text hover:border-teal disabled:opacity-50">
          <Upload size={14} /> Load a .js or .wasm file
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-dim">
        Examples that come with Velstave:
        <button type="button" disabled={busy} className="text-teal hover:underline" onClick={() => loadExample('tremolo.js')}>Tremolo (JS module)</button>
        <button type="button" disabled={busy} className="text-teal hover:underline" onClick={() => loadExample('drive.wasm')}>Soft drive (.wasm)</button>
      </div>

      {error && <div className="mt-3 flex gap-1.5 rounded-md border border-rec/40 bg-rec/10 p-3 text-xs text-rec"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {error}</div>}
      {result && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-teal/40 bg-teal/10 p-3 text-xs text-text">
          <CheckCircle2 size={16} className="text-teal" />
          <span><b>{result.name}</b> loaded · {result.format === 'wam' ? 'Web Audio Module' : result.format === 'wasm' ? 'WebAssembly' : 'JavaScript module'} · {result.instrument ? 'instrument' : 'effect'} · {result.info.length} controls</span>
          <button type="button" onClick={() => add(result)} className="ml-auto inline-flex items-center gap-1 rounded-md bg-teal px-3 py-1.5 font-semibold text-ink"><Plus size={13} /> Add to “{track.name}”</button>
        </div>
      )}

      <h3 className="mt-6 text-[10px] font-semibold uppercase tracking-wider text-dim">Loaded before</h3>
      <div className="mt-2 space-y-1">
        {library.length === 0 && <p className="text-[11px] text-dim">Plugins you load are remembered here.</p>}
        {library.map((l) => (
          <div key={l.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-panel-2">
            <FileCode2 size={14} className="text-mute" />
            <span className="min-w-0 flex-1 truncate text-xs text-text">{l.name} <span className="text-[10px] text-dim">{l.format} · {l.instrument ? 'instrument' : 'effect'} · {l.source === 'url' ? (isBundledPluginUrl(l.url) ? 'example included with the app' : 'web address (no longer loads)') : 'file on this computer'}</span></span>
            <button type="button" onClick={() => add(l)} className="rounded p-1 text-teal hover:bg-teal/15" aria-label={`Add ${l.name}`} title="Add to this track"><Plus size={13} /></button>
            <button
              type="button"
              aria-label={`Forget ${l.name}`}
              title="Forget"
              onClick={async () => {
                await storage.deletePlugin(l.id);
                if (l.assetId) await storage.deletePlugin(l.assetId);
                refresh();
              }}
              className="rounded p-1 text-mute hover:text-rec"
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>

      <details className="mt-6 rounded-lg border border-line bg-panel p-3 text-xs text-mute">
        <summary className="cursor-pointer font-semibold text-text">Which files work?</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
          <li><b className="text-text">Web Audio Modules (WAM 2.0)</b>: the plugin's main .js file (its default export has <code>createInstance</code>). Its parameters appear as knobs, and its own panel opens from the plugin card. Loading from an address needs the site to allow it (CORS). Most WAMs load other files next to them, so load those from their address; uploading works for self-contained files.</li>
          <li><b className="text-text">JavaScript plugin modules</b>: a module whose default export is <code>(audioContext) =&gt; {'{'} input, output, params, setParam(id, value) {'}'}</code>, or returns one AudioNode. Instruments return <code>{'{'} output, noteOn(pitch, velocity, time), noteOff(pitch, time) {'}'}</code>.</li>
          <li><b className="text-text">WebAssembly (.wasm)</b>: exports <code>memory</code>, <code>in_ptr()</code>, <code>out_ptr()</code> (128 float samples each) and <code>process(frames)</code>; optionally <code>param_count()</code> and <code>set_param(index, value)</code> for 0–1 knobs. Each channel gets its own instance.</li>
        </ul>
      </details>
    </div>
  );
}

// ---------- tab: bridge ----------
function BridgeTab({ track, onInsert }) {
  const has = (track.plugins || []).some((p) => p.kind === 'bridge');
  return (
    <div className="studio-scroll min-h-0 flex-1 overflow-auto p-4 text-sm text-mute">
      <div className="max-w-2xl space-y-3 leading-relaxed">
        <p>
          The <b className="text-text">Send/Return & MIDI Bridge</b> connects this track to programs outside the browser, such as other desktop music apps (DAWs), and to hardware.
        </p>
        <ul className="list-disc space-y-2 pl-5 text-xs">
          <li><b className="text-text">Audio send</b>: plays the track's sound out of an audio output you choose, for example a virtual audio cable or a second sound card going into another program.</li>
          <li><b className="text-text">Audio return</b>: brings an audio input back into the track, for example the cable coming back from that program, mixed with the dry sound. Record it onto a new track with one click.</li>
          <li><b className="text-text">MIDI out</b>: sends this track's notes (instrument notes, or drums as General MIDI notes) and optionally MIDI clock to a MIDI output, such as a loopback MIDI port that another music app listens to, or a hardware synth.</li>
        </ul>
        <p className="text-xs">
          You need a virtual audio cable or loopback MIDI driver installed on your computer to reach desktop apps; Velstave only picks the devices the browser offers.
          The bridge works during live playback; when exporting a WAV, the track's dry sound is used.
        </p>
      </div>
      <button
        type="button"
        onClick={() => onInsert(bridgeInstance())}
        className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-teal px-4 py-2 text-xs font-semibold text-ink hover:bg-teal-strong"
      >
        <Cable size={14} /> {has ? 'Add another bridge' : 'Add the bridge'} to “{track.name}”
      </button>
    </div>
  );
}

export default function PluginManager({ track, initialTab = 'create', onClose, onInsert, notify }) {
  const [tab, setTab] = useState(initialTab);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const tabs = [
    ['create', 'Create custom plugin', Code2],
    ['load', 'Load plugin file', Globe],
    ['bridge', 'DAW & hardware bridge', Cable],
  ];
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-2 sm:p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Plugin manager" className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-deck shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line bg-panel px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-text">Plugins</h2>
            <p className="truncate text-[11px] text-mute">for the track “{track.name}”</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="ml-auto rounded-md p-1.5 text-mute hover:bg-raised hover:text-text"><X size={18} /></button>
        </div>
        <div className="flex gap-1 overflow-x-auto border-b border-line bg-panel px-3" role="tablist">
          {tabs.map(([id, label, Icon]) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab === id}
              key={id}
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold ${tab === id ? 'border-teal text-teal' : 'border-transparent text-mute hover:text-text'}`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        {tab === 'create' && <CreateTab track={track} onInsert={onInsert} notify={notify} />}
        {tab === 'load' && <LoadTab track={track} onInsert={onInsert} notify={notify} />}
        {tab === 'bridge' && <BridgeTab track={track} onInsert={onInsert} />}
      </div>
    </div>
  );
}
