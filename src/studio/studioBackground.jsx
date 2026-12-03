// The studio's own background picture (Settings → Appearance → Studio background),
// separate from any song's artwork. Any JPG, PNG, WebP or GIF the person has the
// right to use; shown fitted or filling the window, with the part to keep in view
// (crop), blur, brightness, dimming and opacity. It sits behind everything: while
// it is on, the studio's panels let a little of it through (Panel opacity), and
// the dimming keeps text readable. A GIF stops moving while the window is hidden
// and can be held still, so it never competes with audio for the CPU.
import { useEffect, useRef, useState } from 'react';
import { storage } from '../audio/storage.js';
import { onWindowHiddenChange, windowHidden } from '../audio/AudioEngine.js';

const KEY = 'slatewave:studio-background';
const ASSET = 'ui-studio-background'; // the picture's bytes, in the audio store (IndexedDB) under its own id
export const BG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const BG_MAX_BYTES = 25 * 1024 * 1024;
export const DEFAULT_BG = { on: false, name: '', fit: 'fill', focusX: 50, focusY: 50, blur: 0, brightness: 1, dim: 0.45, opacity: 1, panels: 0.82, motion: 'play' };

const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
export function sanitizeBackground(s) {
  const b = s && typeof s === 'object' ? s : {};
  return {
    on: !!b.on,
    name: typeof b.name === 'string' ? b.name.slice(0, 120) : '',
    fit: b.fit === 'fit' ? 'fit' : 'fill',
    focusX: num(b.focusX, 0, 100, 50),
    focusY: num(b.focusY, 0, 100, 50),
    blur: num(b.blur, 0, 40, 0),
    brightness: num(b.brightness, 0.3, 1.5, 1),
    dim: num(b.dim, 0, 0.9, 0.45),
    opacity: num(b.opacity, 0.1, 1, 1),
    panels: num(b.panels, 0.55, 1, 0.82),
    motion: b.motion === 'still' ? 'still' : 'play',
  };
}

const listeners = new Set();
export function loadBackground() { try { return sanitizeBackground(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return sanitizeBackground({}); } }
// localStorage reaches the disk lazily (a crash or a forced quit loses the last seconds), so
// the settings are also kept in IndexedDB, which commits each change, and read back at start
const SETTINGS_ASSET = 'ui-studio-background-settings';
let durable = null;
function keepDurably(next) {
  clearTimeout(durable);
  durable = setTimeout(() => { storage.putAudio(SETTINGS_ASSET, new Blob([JSON.stringify(next)], { type: 'application/json' }), 'studio background settings').catch(() => {}); }, 150);
}
export function saveBackground(patch) {
  const next = sanitizeBackground({ ...loadBackground(), ...patch });
  localStorage.setItem(KEY, JSON.stringify(next));
  keepDurably(next);
  listeners.forEach((fn) => fn(next));
  return next;
}
if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  storage.getAudio(SETTINGS_ASSET).then(async (rec) => {
    if (!rec?.blob) return;
    const saved = sanitizeBackground(JSON.parse(await rec.blob.text()));
    if (JSON.stringify(saved) === JSON.stringify(loadBackground())) return;
    localStorage.setItem(KEY, JSON.stringify(saved));
    listeners.forEach((fn) => fn(saved));
  }).catch(() => {});
}
export function useBackground() {
  const [b, setB] = useState(loadBackground);
  useEffect(() => { listeners.add(setB); return () => listeners.delete(setB); }, []);
  return b;
}

/** Check and store a chosen picture; returns the settings or throws a plain-language error. */
export async function setBackgroundFile(file) {
  if (!file) throw new Error('No picture was chosen.');
  if (!BG_TYPES.includes(file.type)) throw new Error('Choose a JPG, PNG, WebP or GIF picture.');
  if (file.size > BG_MAX_BYTES) throw new Error('That picture is larger than 25 MB.');
  // it must really be a picture the browser can show
  const url = URL.createObjectURL(file);
  try {
    await new Promise((res, rej) => { const i = new Image(); i.onload = res; i.onerror = () => rej(new Error('That file could not be read as a picture.')); i.src = url; });
  } finally { URL.revokeObjectURL(url); }
  await storage.putAudio(ASSET, file, file.name);
  notifyAsset();
  return saveBackground({ on: true, name: file.name });
}
export async function removeBackground() {
  await storage.deleteAudio(ASSET).catch(() => {});
  notifyAsset();
  return saveBackground({ on: false, name: '' });
}
export const resetBackgroundLook = () => saveBackground({ fit: DEFAULT_BG.fit, focusX: 50, focusY: 50, blur: 0, brightness: 1, dim: DEFAULT_BG.dim, opacity: 1, panels: DEFAULT_BG.panels, motion: 'play' });

const assetListeners = new Set();
const notifyAsset = () => assetListeners.forEach((fn) => fn());
function useBackgroundUrl(on) {
  const [url, setUrl] = useState(null);
  const [rev, setRev] = useState(0);
  useEffect(() => { const f = () => setRev((n) => n + 1); assetListeners.add(f); return () => assetListeners.delete(f); }, []);
  useEffect(() => {
    let alive = true, made = null;
    if (!on) { setUrl(null); return undefined; }
    storage.getAudio(ASSET).then((rec) => { if (!alive || !rec?.blob) return; made = URL.createObjectURL(rec.blob); setUrl({ src: made, gif: rec.blob.type === 'image/gif' }); }).catch(() => {});
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [on, rev]);
  return url;
}

/** Surfaces that let the background through while it is on (the theme's own colours, partly transparent). */
const SURFACES = ['--color-ink', '--color-deck', '--color-panel', '--color-panel-2', '--color-raised', '--color-sidebar', '--color-timeline', '--color-mixer', '--color-trackhead', '--color-player'];
const rgbOf = (h) => (/^#[0-9a-f]{6}$/i.test(h || '') ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) : null);
const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/**
 * The panel opacity actually used: the chosen one, raised until the theme's text still has
 * 4.5:1 contrast over the panels even where the picture is pure white or pure black.
 */
export function readablePanels(themeStyle, bg) {
  const text = rgbOf(themeStyle['--color-text']);
  const panel = rgbOf(themeStyle['--color-panel']) || rgbOf(themeStyle['--color-deck']);
  if (!text || !panel) return Math.max(bg.panels, 0.9);
  const shown = bg.opacity * (1 - bg.dim); // how much of the picture survives the dimming
  for (let a = bg.panels; a <= 1.0001; a += 0.01) {
    const ok = [[1, 1, 1], [0, 0, 0]].every((pic) => contrast(text, panel.map((c, i) => c * a + (pic[i] * shown) * (1 - a))) >= 4.5);
    if (ok) return Math.min(1, a);
  }
  return 1;
}
export function withBackground(themeStyle, bg, active) {
  if (!active) return themeStyle;
  const out = { ...themeStyle };
  const pct = Math.round(readablePanels(themeStyle, bg) * 100);
  for (const k of SURFACES) if (out[k]) out[k] = `color-mix(in srgb, ${out[k]} ${pct}%, transparent)`;
  return out;
}

/** The picture layer, behind everything in the studio. */
export function StudioBackgroundLayer({ bg }) {
  const url = useBackgroundUrl(bg.on);
  const [hidden, setHidden] = useState(windowHidden);
  useEffect(() => onWindowHiddenChange(() => setHidden(windowHidden())), []);
  const img = useRef(null);
  const canvas = useRef(null);
  // a GIF held still (or the window hidden): show one frame on a canvas, so it stops decoding
  const still = !!url?.gif && (bg.motion === 'still' || hidden);
  useEffect(() => {
    if (!still || !img.current || !canvas.current) return;
    const draw = () => { const c = canvas.current; const i = img.current; if (!c || !i?.naturalWidth) return; c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); };
    if (img.current.complete) draw(); else img.current.addEventListener('load', draw, { once: true });
  }, [still, url?.src]);
  if (!bg.on || !url) return null;
  const style = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: bg.fit === 'fit' ? 'contain' : 'cover', objectPosition: `${bg.focusX}% ${bg.focusY}%`, filter: `blur(${bg.blur}px) brightness(${bg.brightness})`, opacity: bg.opacity, transform: bg.blur ? 'scale(1.04)' : undefined };
  return (
    <div aria-hidden="true" data-studio-background={url.gif ? (still ? 'gif-still' : 'gif') : 'image'} className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <img ref={img} src={url.src} alt="" draggable={false} style={{ ...style, visibility: still ? 'hidden' : 'visible' }} />
      {still && <canvas ref={canvas} style={style} />}
      <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${bg.dim})` }} />
    </div>
  );
}
