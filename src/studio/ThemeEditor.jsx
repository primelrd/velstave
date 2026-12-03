// The Theme editor (Settings): any colour for any part of the Studio, with a
// picker and a HEX field, a contrast warning for text, your own saved colour
// sets, and theme files to share (plain data, checked on import).
import { useRef, useState } from 'react';
import { Download, Upload, Trash2, AlertTriangle } from 'lucide-react';
import { downloadBlob } from '../audio/wav.js';
import { COLOR_SLOTS, themeById, themeTokens, LYRIC_COLORS, myThemes, saveMyThemes, themeFile, parseThemeFile, contrastRatio, sanitizeColors } from './themes.js';

const btn = 'inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal';

export default function ThemeEditor({ themeId, onTheme, customColors = {}, onCustomColors, notify }) {
  const [mine, setMine] = useState(myThemes);
  const [name, setName] = useState('');
  const fileRef = useRef(null);
  const theme = themeById(themeId);
  const tokens = themeTokens(theme, customColors);
  // what each slot shows when not set: the theme's own colour
  const shown = (k) => {
    if (customColors[k]) return customColors[k];
    const css = { background: theme.bg, panel: theme.surface, text: theme.text, accent: theme.accent, lyric1: LYRIC_COLORS[0], lyric2: LYRIC_COLORS[1] }[k];
    if (css) return css;
    const v = { sidebar: '--color-sidebar', timeline: '--color-timeline', trackHeaders: '--color-trackhead', mixer: '--color-mixer', buttons: '--color-panel-2', borders: '--color-line', scrollbars: '--color-scroll', meters: '--color-meter', plugins: '--color-sky-400', player: '--color-player' }[k];
    const t = v && tokens[v];
    return /^#[0-9a-f]{6}$/i.test(t || '') ? t : '#888888';
  };
  const set = (k, v) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) return;
    onCustomColors({ ...customColors, [k]: v.toLowerCase() });
  };
  const textContrast = contrastRatio(shown('text'), shown('background'));
  const panelContrast = contrastRatio(shown('text'), shown('panel'));
  const save = () => {
    const n = name.trim() || `My theme ${Object.keys(mine).length + 1}`;
    const all = { ...mine, [n]: { themeId, colors: sanitizeColors(customColors) } };
    saveMyThemes(all);
    setMine(all);
    setName('');
    notify?.(`Saved theme “${n}”.`);
  };
  const apply = (n) => { const t = mine[n]; if (!t) return; onTheme(t.themeId); onCustomColors(t.colors); };
  return (
    <div className="mt-3 rounded-lg border border-line p-3" data-theme-editor="">
      <div className="mb-2 flex items-center justify-between text-xs font-semibold text-text">
        Your colours
        <button type="button" onClick={() => onCustomColors({})} className="rounded border border-line px-2 py-0.5 font-normal text-mute hover:text-text">Use the theme&apos;s</button>
      </div>
      <div className="grid grid-cols-1 gap-1.5 text-xs text-mute sm:grid-cols-2">
        {COLOR_SLOTS.map(([k, label, hint]) => (
          <label key={k} className="flex items-center gap-2 rounded border border-line-soft px-2 py-1" title={hint}>
            <span className={`min-w-0 flex-1 truncate ${customColors[k] ? 'text-text' : ''}`}>{label}</span>
            <input type="color" aria-label={`${label} colour`} value={shown(k)} onChange={(e) => set(k, e.target.value)} className="h-6 w-8 cursor-pointer rounded border border-line bg-ink" />
            <input
              aria-label={`${label} HEX`}
              key={`${k}-${shown(k)}`}
              defaultValue={shown(k)}
              onChange={(e) => { const v = e.target.value.trim(); if (/^#[0-9a-fA-F]{6}$/.test(v)) set(k, v); }}
              onBlur={(e) => { const v = e.target.value.trim(); if (/^#?[0-9a-fA-F]{6}$/.test(v)) set(k, v.startsWith('#') ? v : `#${v}`); else e.target.value = shown(k); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              className="w-[70px] rounded border border-line bg-ink px-1 py-0.5 font-mono text-[11px] text-text"
            />
          </label>
        ))}
      </div>
      {(textContrast < 4.5 || panelContrast < 4.5) && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-[11px] text-amber" data-contrast-warning="">
          <AlertTriangle size={12} /> Text may be hard to read (contrast {Math.min(textContrast, panelContrast).toFixed(1)}:1; 4.5:1 or more is comfortable).
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
        <input aria-label="Theme name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name these colours" className="w-40 rounded border border-line bg-ink px-1.5 py-1 text-xs text-text" />
        <button type="button" className={btn} onClick={save}>Save theme</button>
        <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload size={11} /> Import</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const th = parseThemeFile(await f.text());
            const all = { ...mine, [th.name]: { themeId: th.themeId, colors: th.colors } };
            saveMyThemes(all);
            setMine(all);
            onTheme(th.themeId);
            onCustomColors(th.colors);
            notify?.(`Imported theme “${th.name}”.`);
          } catch (err) { notify?.(err.message, 'error'); }
        }} />
        <button type="button" className={btn} onClick={() => downloadBlob(new Blob([themeFile(name.trim() || theme.name, themeId, customColors)], { type: 'application/json' }), `${(name.trim() || theme.name).replace(/[^\w-]+/g, '_')}.velstave-theme.json`)}><Download size={11} /> Export</button>
      </div>
      {Object.keys(mine).length > 0 && (
        <ul className="mt-2 space-y-1" aria-label="Your themes">
          {Object.entries(mine).map(([n, t]) => (
            <li key={n} className="flex items-center gap-2 text-xs">
              <span className="flex overflow-hidden rounded-sm ring-1 ring-black/25">{['background', 'panel', 'accent', 'text'].map((k) => <span key={k} style={{ background: t.colors[k] || themeById(t.themeId)[{ background: 'bg', panel: 'surface', accent: 'accent', text: 'text' }[k]], width: 7, height: 14 }} />)}</span>
              <button type="button" onClick={() => apply(n)} className="min-w-0 flex-1 truncate text-left text-text hover:text-teal">{n}</button>
              <button type="button" aria-label={`Delete ${n}`} onClick={() => { const all = { ...mine }; delete all[n]; saveMyThemes(all); setMine(all); }} className="rounded p-0.5 text-dim hover:text-rec"><Trash2 size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-dim">Waveforms and MIDI notes follow each clip&apos;s colour until you pick one here. Track and clip colours are set on the track and in a clip&apos;s menu.</p>
    </div>
  );
}
