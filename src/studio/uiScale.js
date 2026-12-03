// The whole interface at a chosen size (Settings → Appearance). In the desktop
// app the page zoom changes, so text, buttons, plugin controls, menus and
// dialogs grow together and layouts reflow; every coordinate the studio uses
// is in CSS pixels, so the timeline, piano roll and drags stay exact. Windows
// display scaling (DPI) is applied by the browser on top of this. A plain
// browser gets the same through CSS zoom.
export const UI_SCALES = [1, 1.1, 1.25, 1.5, 1.75, 2];
const KEY = 'slatewave:ui-scale';

// the studio needs at least this much room (in CSS pixels) to keep every control reachable;
// a window with less (a small screen, or a large size) scrolls the studio instead
export const MIN_CSS = { width: 640, height: 480 };

/** The largest size at which the studio fits this window without scrolling. */
export function maxUiScale(current = currentScale()) {
  if (typeof window === 'undefined') return 2;
  const w = window.innerWidth * current, h = window.innerHeight * current; // the window in screen pixels
  return Math.max(1, Math.min(2, w / MIN_CSS.width, h / MIN_CSS.height));
}
function currentScale() {
  const d = typeof window !== 'undefined' ? window.slatewaveDesktop : null;
  if (d?.uiScale) return d.uiScale() || 1;
  return Number(typeof document !== 'undefined' && document.documentElement.style.zoom) || 1;
}

export function loadUiScale() {
  const v = Number(localStorage.getItem(KEY));
  return UI_SCALES.includes(v) ? v : 1;
}

export function applyUiScale(scale, { remember = true } = {}) {
  const s = UI_SCALES.includes(scale) ? scale : 1;
  if (remember) try { localStorage.setItem(KEY, String(s)); } catch { /* kept for this session */ }
  const desktop = typeof window !== 'undefined' ? window.slatewaveDesktop : null;
  if (desktop?.setUiScale) {
    desktop.setUiScale(s);
    document.documentElement.style.zoom = '';
  } else if (typeof document !== 'undefined') document.documentElement.style.zoom = s === 1 ? '' : String(s);
  if (typeof document !== 'undefined') document.documentElement.dataset.uiScale = String(s);
  return s;
}
