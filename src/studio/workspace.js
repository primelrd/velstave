// Workspace layouts: where each Studio panel lives. The timeline always stays
// in the middle (it cannot be hidden, so nothing important is ever lost).
// Panels: the Editor (piano roll / drums / clip tools), Mixer, Effects rack
// and Keys. Each sits in the bottom dock, the side dock (beside the timeline),
// a floating window over the Studio, or is hidden. The sidebar (Discover ...
// Analyze) sits right, left or hidden. Layouts are plain data: safe to import.
import { useEffect, useState } from 'react';

export const PANELS = ['editor', 'mixer', 'fx', 'keys', 'lyrics', 'ideas'];
export const PANEL_NAMES = { editor: 'Editor', mixer: 'Mixer', fx: 'Effects', keys: 'Keys', lyrics: 'Lyrics', ideas: 'Idea Space' };
const DOCKS = ['bottom', 'side', 'float', 'hidden'];
const KEY = 'slatewave:workspace';
const SAVED_KEY = 'slatewave:workspaces';

const base = (patch = {}) => ({
  version: 1,
  sidebar: 'right',
  sideDock: { side: 'right', width: 460 },
  bottom: { height: 300, open: true },
  panels: { editor: { dock: 'bottom' }, mixer: { dock: 'bottom' }, fx: { dock: 'bottom' }, keys: { dock: 'bottom' }, lyrics: { dock: 'hidden' }, ideas: { dock: 'hidden' } },
  floats: {},
  ...patch,
  // the Lyrics Writer and Idea Space open from their buttons; presets that don't mention them keep them tucked away
  ...(patch.panels ? { panels: { lyrics: { dock: 'hidden' }, ideas: { dock: 'hidden' }, ...patch.panels } } : {}),
});

export const PRESETS = {
  'Standard': base(),
  'Beginner Studio': base({ panels: { editor: { dock: 'bottom' }, mixer: { dock: 'hidden' }, fx: { dock: 'bottom' }, keys: { dock: 'bottom' } }, bottom: { height: 280, open: true } }),
  'Beat Production': base({ sidebar: 'hidden', sideDock: { side: 'right', width: 560 }, panels: { editor: { dock: 'side' }, mixer: { dock: 'bottom' }, fx: { dock: 'bottom' }, keys: { dock: 'bottom' } }, bottom: { height: 240, open: true } }),
  'Recording & Vocals': base({ panels: { editor: { dock: 'bottom' }, mixer: { dock: 'side' }, fx: { dock: 'bottom' }, keys: { dock: 'hidden' } }, sideDock: { side: 'left', width: 380 }, bottom: { height: 320, open: true } }),
  'Mixing & Mastering': base({ panels: { editor: { dock: 'side' }, mixer: { dock: 'bottom' }, fx: { dock: 'bottom' }, keys: { dock: 'hidden' } }, sideDock: { side: 'left', width: 420 }, bottom: { height: 380, open: true } }),
  'Compact Laptop': base({ sidebar: 'hidden', bottom: { height: 220, open: true } }),
  'Advanced Production': base({ panels: { editor: { dock: 'bottom' }, mixer: { dock: 'side' }, fx: { dock: 'bottom' }, keys: { dock: 'float' } }, sideDock: { side: 'left', width: 420 }, floats: { keys: { x: 120, y: 120, w: 720, h: 260 } } }),
};
export const DEFAULT_LAYOUT_NAME = 'Standard';

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);

/** Keep only known fields with sane values: imported files are data, never code. */
export function sanitizeLayout(raw) {
  const d = base();
  if (!raw || typeof raw !== 'object') return d;
  const out = base();
  out.sidebar = ['right', 'left', 'hidden'].includes(raw.sidebar) ? raw.sidebar : d.sidebar;
  out.sideDock = { side: raw.sideDock?.side === 'left' ? 'left' : 'right', width: clamp(raw.sideDock?.width, 240, 1400, d.sideDock.width) };
  out.bottom = { height: clamp(raw.bottom?.height, 140, 1200, d.bottom.height), open: raw.bottom?.open !== false };
  for (const id of PANELS) {
    out.panels[id] = { dock: DOCKS.includes(raw.panels?.[id]?.dock) ? raw.panels[id].dock : d.panels[id].dock };
    // where a closed panel comes back to
    const last = raw.panels?.[id]?.last;
    if (['bottom', 'side', 'float'].includes(last)) out.panels[id].last = last;
  }
  for (const id of PANELS) {
    const f = raw.floats?.[id];
    if (f) out.floats[id] = { x: clamp(f.x, 0, 4000, 80), y: clamp(f.y, 0, 3000, 80), w: clamp(f.w, 260, 3000, 640), h: clamp(f.h, 160, 2000, 300) };
  }
  return out;
}

export function loadLayout() {
  try { return sanitizeLayout(JSON.parse(localStorage.getItem(KEY) || 'null') || PRESETS[DEFAULT_LAYOUT_NAME]); } catch { return base(); }
}
export function saveLayout(layout) {
  try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* not remembered */ }
}

/** Your own named layouts. */
export function savedLayouts() {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '{}') || {}; } catch { return {}; }
}
export function writeSavedLayouts(all) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(all));
}

/** A workspace file: the layout and, optionally, the colours (never anything executable). */
export function workspaceFile(name, layout, theme) {
  return JSON.stringify({ format: 'slatewave-workspace', version: 1, name, layout, theme }, null, 2);
}
export function parseWorkspaceFile(text) {
  const data = JSON.parse(text);
  if (data?.format !== 'slatewave-workspace') throw new Error('This file is not a Velstave workspace.');
  const theme = data.theme && typeof data.theme === 'object' ? {
    themeId: typeof data.theme.themeId === 'string' ? data.theme.themeId.slice(0, 60) : null,
    colors: Object.fromEntries(Object.entries(data.theme.colors || {}).filter(([k, v]) => /^[a-zA-Z0-9]{1,30}$/.test(k) && /^#[0-9a-fA-F]{6}$/.test(String(v)))),
  } : null;
  return { name: String(data.name || 'Imported workspace').slice(0, 60), layout: sanitizeLayout(data.layout), theme };
}

const listeners = new Set();
let current = null;
/** The live layout, shared by the Studio and the Workspace menu. */
export function useWorkspace() {
  const [layout, setLayout] = useState(() => (current ||= loadLayout()));
  useEffect(() => { listeners.add(setLayout); return () => listeners.delete(setLayout); }, []);
  const set = (next) => {
    current = sanitizeLayout(typeof next === 'function' ? next(current || loadLayout()) : next);
    saveLayout(current);
    listeners.forEach((fn) => fn(current));
  };
  return [layout, set];
}
