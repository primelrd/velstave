// A vocal track's Lyrics header: a small bar above the track's own controls
// ("Lyrics 1 ···"), renamed and styled per track. Its settings (the ··· menu) set
// the header's look and how that track's lyric bubbles look on the timeline:
// any colour (colour picker or #hex), font, size, border, opacity, alignment,
// highlight, and whether bubbles and word times show. Saved with the song.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, X, RotateCcw } from 'lucide-react';
import { LYRICS_FONTS, LYRICS_BORDERS, LYRICS_HIGHLIGHTS, defaultLyricsHeader, sanitizeLyricsHeader } from './lyricsDoc.js';

export const lyricsHeaderOf = (track, index) => sanitizeLyricsHeader(track.lyricsHeader || defaultLyricsHeader(index), index);
/** Does this track get a Lyrics header? Vocal (audio) tracks with lyrics, or where one was added. */
export const hasLyricsHeader = (track) => track.type === 'audio' && (track.lyricsHeader != null || (track.regions || []).some((r) => r.lyrics?.length));

export const borderCss = (b, color) => (b === 'thin' ? `1px solid ${color}66` : b === 'outline' ? `1.5px solid ${color}` : b === 'dashed' ? `1px dashed ${color}` : 'none');

function Colour({ label, value, onChange }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <label className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        {/* the system colour picker (any colour), and the same colour as #hex */}
        <input type="color" aria-label={`${label} colour`} value={value} onChange={(e) => onChange(e.target.value)} className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent" />
        <input aria-label={`${label} hex`} value={text} maxLength={7} onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase()); }} className={`w-20 rounded border bg-ink px-1 py-0.5 font-mono text-[11px] text-text ${/^#[0-9a-f]{6}$/i.test(text) ? 'border-line' : 'border-rec'}`} />
      </span>
    </label>
  );
}

function Settings({ h, onChange, onReset, onClose, anchor }) {
  const box = useRef(null);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    const down = (e) => { if (box.current && !box.current.contains(e.target) && !anchor?.contains(e.target)) onClose(); };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', down, true);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', down, true); };
  }, [onClose, anchor]);
  const r = anchor?.getBoundingClientRect();
  const left = Math.max(8, Math.min((r?.left || 8), window.innerWidth - 300));
  const top = Math.max(8, Math.min((r?.bottom || 8) + 4, window.innerHeight - 470));
  const row = 'flex items-center justify-between gap-2';
  const sel = 'rounded border border-line bg-ink px-1 py-0.5 text-text';
  return createPortal(
    <div ref={box} role="dialog" aria-label="Lyrics header settings" data-lyrics-header-settings="" className="studio-scroll fixed z-[80] max-h-[460px] w-[288px] space-y-1.5 overflow-auto rounded-lg border border-line bg-panel p-3 text-[11px] text-mute shadow-2xl" style={{ left, top }}>
      <div className="flex items-center gap-1 text-xs font-semibold text-text">Lyrics header<button type="button" aria-label="Reset lyrics header" title="Back to the default look" onClick={onReset} className="ml-auto rounded p-1 hover:bg-raised"><RotateCcw size={12} /></button><button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 hover:bg-raised"><X size={13} /></button></div>
      <label className={row}>Name<input aria-label="Header name" value={h.name} maxLength={40} onChange={(e) => onChange({ name: e.target.value })} className={`${sel} w-40`} /></label>
      <label className={row}>Singer<input aria-label="Singer name" value={h.speaker} maxLength={40} placeholder="who sings this track" onChange={(e) => onChange({ speaker: e.target.value })} className={`${sel} w-40`} /></label>
      <Colour label="Header background" value={h.bg} onChange={(v) => onChange({ bg: v })} />
      <Colour label="Header text" value={h.text} onChange={(v) => onChange({ text: v })} />
      <Colour label="Bubble" value={h.bubble} onChange={(v) => onChange({ bubble: v })} />
      <Colour label="Bubble text" value={h.bubbleText} onChange={(v) => onChange({ bubbleText: v })} />
      <label className={row}>Font<select aria-label="Font" value={h.font} onChange={(e) => onChange({ font: e.target.value })} className={sel}>{Object.keys(LYRICS_FONTS).map((f) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}</select></label>
      <label className={row}>Size<input type="range" aria-label="Font size" min={8} max={20} value={h.size} onChange={(e) => onChange({ size: Number(e.target.value) })} className="fader w-28" /><span className="w-8 text-right text-text">{h.size}px</span></label>
      <label className={row}>Border<select aria-label="Border" value={h.border} onChange={(e) => onChange({ border: e.target.value })} className={sel}>{LYRICS_BORDERS.map((b) => <option key={b}>{b}</option>)}</select></label>
      <label className={row}>Opacity<input type="range" aria-label="Opacity" min={0.2} max={1} step={0.05} value={h.opacity} onChange={(e) => onChange({ opacity: Number(e.target.value) })} className="fader w-28" /><span className="w-8 text-right text-text">{Math.round(h.opacity * 100)}%</span></label>
      <label className={row}>Text alignment<select aria-label="Text alignment" value={h.align} onChange={(e) => onChange({ align: e.target.value })} className={sel}>{['left', 'center', 'right'].map((a) => <option key={a}>{a}</option>)}</select></label>
      <label className={row}>Highlight<select aria-label="Highlight style" value={h.highlight} onChange={(e) => onChange({ highlight: e.target.value })} className={sel}>{LYRICS_HIGHLIGHTS.map((a) => <option key={a}>{a}</option>)}</select></label>
      <label className="flex items-center gap-1.5"><input type="checkbox" aria-label="Show lyric bubbles" checked={h.bubbles} onChange={(e) => onChange({ bubbles: e.target.checked })} /> Show this track&apos;s lyric bubbles</label>
      <label className="flex items-center gap-1.5"><input type="checkbox" aria-label="Show word times" checked={h.words} onChange={(e) => onChange({ words: e.target.checked })} /> Show word times in bubble tooltips</label>
      <label className="flex items-center gap-1.5"><input type="checkbox" aria-label="Show header" checked={h.show} onChange={(e) => onChange({ show: e.target.checked })} /> Show this header</label>
      <p className="text-[10px] text-dim">Timing comes from the song (Lyrics Writer: Tap to sync, start/end times). These settings change only how this track&apos;s lyrics look.</p>
    </div>,
    document.body,
  );
}

/** The compact bar itself. */
export default function LyricsHeaderBar({ track, index, update, snapshot }) {
  const h = lyricsHeaderOf(track, index);
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const change = (patch) => { snapshot?.(); update((p) => { const t = p.tracks.find((x) => x.id === track.id); t.lyricsHeader = sanitizeLyricsHeader({ ...lyricsHeaderOf(t, index), ...patch }, index); }, { record: true }); };
  if (!h.show) return null;
  return (
    <div data-lyrics-header={track.id} className="flex h-[18px] shrink-0 items-center gap-1 overflow-hidden rounded px-1.5" style={{ background: h.bg, color: h.text, opacity: h.opacity, fontFamily: LYRICS_FONTS[h.font], fontSize: Math.min(h.size, 12), border: borderCss(h.border, h.text), justifyContent: h.align === 'center' ? 'center' : h.align === 'right' ? 'flex-end' : 'flex-start' }} onPointerDown={(e) => e.stopPropagation()}>
      <span className="truncate font-semibold" data-lyrics-header-name="">{h.name}</span>
      {h.speaker && <span className="truncate opacity-75">· {h.speaker}</span>}
      <button ref={btn} type="button" aria-label={`${h.name} settings`} aria-expanded={open} title="Lyrics header settings" onClick={() => setOpen((o) => !o)} className="ml-0.5 shrink-0 rounded px-0.5 hover:bg-white/15"><MoreHorizontal size={12} /></button>
      {open && <Settings h={h} onChange={change} onReset={() => change(defaultLyricsHeader(index))} onClose={() => setOpen(false)} anchor={btn.current} />}
    </div>
  );
}
