// Every plugin's own preset bar and customise panel: presets (built-in and
// yours: save, rename, duplicate, delete, export, import), A/B comparison,
// reset, remember / restore, and the plugin's name, colour and icon.
import { useRef, useState } from 'react';
import { Save, RotateCcw, Settings2, Copy, Download, Upload, Trash2, Pencil, ImagePlus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { downloadBlob } from '../audio/wav.js';
import { presetKind, paramsOf, builtinPresets, presetNote, userPresets, savePreset, renamePreset, duplicatePreset, deletePreset, presetFile, parsePresetFile } from './pluginPresets.js';

export const PLUGIN_ICONS = ['🎤', '🎛️', '🎚️', '✨', '🔥', '🌊', '🌙', '💎', '🎧', '⚡', '🫧', '🌹', '🎸', '🥁', '🎹', '🪐'];

const btn = 'inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[11px] text-mute hover:border-teal hover:text-text disabled:opacity-40';

/** Shrink a picture to a small square icon (data URL), so songs stay small. */
function iconFromFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 48;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 48, 48);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be read.')); };
    img.src = url;
  });
}

export function PluginIcon({ inst, Fallback, size = 13 }) {
  if (inst.iconImage) return <img src={inst.iconImage} alt="" className="shrink-0 rounded-sm" style={{ width: size + 3, height: size + 3 }} data-plugin-icon="image" />;
  if (inst.icon) return <span className="shrink-0 leading-none" style={{ fontSize: size }} data-plugin-icon={inst.icon}>{inst.icon}</span>;
  return <Fallback size={size} className="shrink-0" style={{ color: inst.color || 'var(--color-sky-400)' }} />;
}

export function PresetBar({ inst, set, status, notify }) {
  const kind = presetKind(inst);
  const list = paramsOf(inst, status);
  const defaults = Object.fromEntries(list.map((p) => [p.id, p.default]));
  const current = { ...defaults, ...(inst.params || {}) };
  const builtins = builtinPresets(inst);
  const [mine, setMine] = useState(() => userPresets(kind));
  const [naming, setNaming] = useState(null); // { mode: 'save' | 'rename', from, value }
  const [open, setOpen] = useState(false);
  const fileRef = useRef(null);
  const pictureRef = useRef(null);
  if (!list.length && inst.kind !== 'native') return null;
  const apply = (params, name) => set((q) => { q.params = { ...defaults, ...params }; q.preset = name || null; }, { record: true });
  const ab = inst.ab || { active: 'A' };
  const switchAB = (to) => {
    if (to === ab.active) return;
    set((q) => {
      const slots = { ...(q.ab || { active: 'A' }) };
      slots[slots.active || 'A'] = { ...current };
      const next = slots[to] || { ...current };
      q.ab = { ...slots, active: to };
      q.params = { ...defaults, ...next };
    }, { record: true });
  };
  const choose = (value) => {
    if (!value) return;
    const [src, name] = [value.slice(0, 2), value.slice(2)];
    const params = src === 'b:' ? builtins[name] : mine.find((p) => p.name === name)?.params;
    if (params) apply(params, name);
  };
  const confirmName = () => {
    const v = naming.value.trim();
    if (!v) return setNaming(null);
    if (naming.mode === 'save') {
      setMine(savePreset(kind, v, current));
      set((q) => { q.preset = v; }, { record: true });
      notify?.(`Saved preset “${v}”.`);
    } else setMine(renamePreset(kind, naming.from, v));
    setNaming(null);
  };
  const importFile = async (file) => {
    try {
      const { name, params } = parsePresetFile(await file.text(), kind, list);
      setMine(savePreset(kind, name, { ...defaults, ...params }));
      apply(params, name);
      notify?.(`Imported preset “${name}”.`);
    } catch (e) {
      notify?.(e.message, 'error');
    }
  };
  const selected = inst.preset && (builtins[inst.preset] ? `b:${inst.preset}` : mine.some((p) => p.name === inst.preset) ? `u:${inst.preset}` : '');
  // previous / next walk through the built-in presets, then yours
  const order = [...Object.keys(builtins).map((n) => `b:${n}`), ...mine.map((p) => `u:${p.name}`)];
  const step = (d) => { if (!order.length) return; const i = order.indexOf(selected); choose(order[(i + d + order.length) % order.length] || order[0]); };
  const note = inst.preset && builtins[inst.preset] ? presetNote(inst, inst.preset) : '';
  return (
    <div className="space-y-1.5" data-preset-bar="">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" aria-label="Previous preset" title="Previous preset" disabled={!order.length} onClick={() => step(-1)} className={btn}><ChevronLeft size={12} /></button>
        <select aria-label="Preset" value={selected || ''} onChange={(e) => choose(e.target.value)} className="max-w-[150px] rounded border border-line bg-ink px-1.5 py-0.5 text-[11px] text-text">
          <option value="">{inst.preset ? `${inst.preset} (edited)` : 'Preset…'}</option>
          {Object.keys(builtins).length > 0 && <optgroup label="Velstave">{Object.keys(builtins).map((n) => <option key={n} value={`b:${n}`}>{n}</option>)}</optgroup>}
          {mine.length > 0 && <optgroup label="Yours">{mine.map((p) => <option key={p.name} value={`u:${p.name}`}>{p.name}</option>)}</optgroup>}
        </select>
        <button type="button" aria-label="Next preset" title="Next preset" disabled={!order.length} onClick={() => step(1)} className={btn}><ChevronRight size={12} /></button>
        <button type="button" className={btn} title="Save these settings as a preset" onClick={() => setNaming({ mode: 'save', value: inst.preset && !builtins[inst.preset] ? inst.preset : '' })}><Save size={11} /> Save</button>
        <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Compare settings A and B">
          {['A', 'B'].map((s) => (
            <button key={s} type="button" aria-pressed={(ab.active || 'A') === s} onClick={() => switchAB(s)} className={`px-1.5 py-0.5 text-[11px] font-semibold ${(ab.active || 'A') === s ? 'bg-teal/20 text-teal' : 'text-mute hover:text-text'}`}>{s}</button>
          ))}
        </div>
        <button type="button" className={btn} title={`Copy the settings you hear into ${(ab.active || 'A') === 'A' ? 'B' : 'A'}`} onClick={() => set((q) => { const other = (q.ab?.active || 'A') === 'A' ? 'B' : 'A'; q.ab = { active: 'A', ...(q.ab || {}), [other]: { ...current } }; }, { record: true })}><Copy size={11} /> {(ab.active || 'A') === 'A' ? 'A→B' : 'B→A'}</button>
        <button type="button" className={btn} title="Back to the plugin's default settings" onClick={() => apply(defaults, null)}><RotateCcw size={11} /> Reset</button>
        <button type="button" className={btn} aria-expanded={open} title="Name, colour, icon, presets" onClick={() => setOpen((v) => !v)}><Settings2 size={11} /> Customise</button>
      </div>
      {note && <p className="text-xs text-mute" data-preset-note="">{note}</p>}
      {naming && (
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); confirmName(); }}>
          <input autoFocus aria-label={naming.mode === 'save' ? 'New preset name' : 'Preset name'} value={naming.value} onChange={(e) => setNaming({ ...naming, value: e.target.value })} placeholder="Preset name" className="w-40 rounded border border-line bg-ink px-1.5 py-0.5 text-[11px] text-text" />
          <button type="submit" className={btn}>{naming.mode === 'save' ? 'Save preset' : 'Rename'}</button>
          <button type="button" className={btn} onClick={() => setNaming(null)}>Cancel</button>
        </form>
      )}
      {open && (
        <div className="space-y-2 rounded-md border border-line bg-ink/60 p-2 text-[11px] text-mute" data-customise-panel="">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">Name
              <input aria-label="Plugin name" value={inst.label ?? ''} placeholder={inst.name} onChange={(e) => set((q) => { q.label = e.target.value || undefined; })} className="w-40 rounded border border-line bg-ink px-1.5 py-0.5 text-text" />
            </label>
            <label className="flex items-center gap-1">Colour
              <input type="color" aria-label="Plugin colour" value={inst.color || '#38bdf8'} onChange={(e) => set((q) => { q.color = e.target.value; })} className="h-6 w-8 rounded border border-line bg-ink" />
            </label>
            {(inst.label || inst.color || inst.icon || inst.iconImage) && <button type="button" className={btn} onClick={() => set((q) => { delete q.label; delete q.color; delete q.icon; delete q.iconImage; }, { record: true })}>Use the original look</button>}
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Plugin icon">
            {PLUGIN_ICONS.map((ic) => (
              <button key={ic} type="button" aria-label={`Icon ${ic}`} aria-pressed={inst.icon === ic && !inst.iconImage} onClick={() => set((q) => { q.icon = ic; delete q.iconImage; }, { record: true })} className={`grid h-6 w-6 place-items-center rounded ${inst.icon === ic && !inst.iconImage ? 'bg-teal/25 ring-1 ring-teal' : 'hover:bg-raised'}`}>{ic}</button>
            ))}
            <button type="button" className={btn} onClick={() => pictureRef.current?.click()}><ImagePlus size={11} /> Picture…</button>
            {(inst.icon || inst.iconImage) && <button type="button" aria-label="Remove icon" className={btn} onClick={() => set((q) => { delete q.icon; delete q.iconImage; }, { record: true })}><X size={11} /></button>}
            <input ref={pictureRef} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const url = await iconFromFile(f); set((q) => { q.iconImage = url; }, { record: true }); } catch (err) { notify?.(err.message, 'error'); } }} />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={btn} title="Keep these settings with this plugin, to come back to later" onClick={() => { set((q) => { q.stored = { ...current }; }, { record: true }); notify?.('Settings remembered.'); }}>Remember these settings</button>
            <button type="button" className={btn} disabled={!inst.stored} onClick={() => apply(inst.stored, inst.preset)}>Restore remembered</button>
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload size={11} /> Import preset…</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importFile(f); }} />
            <button type="button" className={btn} onClick={() => downloadBlob(new Blob([presetFile(kind, inst.preset || inst.label || inst.name, current)], { type: 'application/json' }), `${(inst.preset || inst.label || inst.name).replace(/[^\w-]+/g, '_')}.velstave-preset.json`)}><Download size={11} /> Export these settings</button>
          </div>
          {mine.length > 0 && (
            <ul className="space-y-0.5" aria-label="Your presets">
              {mine.map((p) => (
                <li key={p.name} className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-text">{p.name}</span>
                  <button type="button" aria-label={`Rename ${p.name}`} className={btn} onClick={() => setNaming({ mode: 'rename', from: p.name, value: p.name })}><Pencil size={10} /></button>
                  <button type="button" aria-label={`Duplicate ${p.name}`} className={btn} onClick={() => setMine(duplicatePreset(kind, p.name))}><Copy size={10} /></button>
                  <button type="button" aria-label={`Export ${p.name}`} className={btn} onClick={() => downloadBlob(new Blob([presetFile(kind, p.name, p.params)], { type: 'application/json' }), `${p.name.replace(/[^\w-]+/g, '_')}.velstave-preset.json`)}><Download size={10} /></button>
                  <button type="button" aria-label={`Delete ${p.name}`} className={btn} onClick={() => setMine(deletePreset(kind, p.name))}><Trash2 size={10} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
