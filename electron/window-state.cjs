// Where the studio window opens. A new user gets it maximised (not fullscreen);
// after that it opens as it was closed: maximised, or the size and place the
// person chose. A saved place that is no longer on any screen (a monitor was
// unplugged, the resolution changed) is replaced by a centred window on the
// main screen, keeping the maximised choice.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT = { width: 1440, height: 900 };
const MIN = { width: 960, height: 600 };

function read(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ok = (v) => Number.isFinite(v);
    if (!s || !ok(s.width) || !ok(s.height)) return null;
    return { x: ok(s.x) ? Math.round(s.x) : undefined, y: ok(s.y) ? Math.round(s.y) : undefined, width: Math.max(MIN.width, Math.round(s.width)), height: Math.max(MIN.height, Math.round(s.height)), maximized: !!s.maximized };
  } catch { return null; }
}

/** At least this much of the window's title bar area must be on a screen to count as visible. */
function visibleOn(displays, b) {
  if (b.x == null || b.y == null) return false;
  return displays.some(({ workArea: a }) => {
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    const top = b.y >= a.y - 8 && b.y <= a.y + a.height - 40; // the title bar can be grabbed
    return w >= 160 && top;
  });
}

/**
 * The options and the first state for a new window. `screen` is Electron's screen module.
 * Returns { bounds, maximize, isNew }.
 */
function initialWindowState(file, screen) {
  const saved = read(file);
  const primary = screen.getPrimaryDisplay().workArea;
  const centred = (w, h) => ({ width: Math.min(w, primary.width), height: Math.min(h, primary.height), x: Math.round(primary.x + (primary.width - Math.min(w, primary.width)) / 2), y: Math.round(primary.y + (primary.height - Math.min(h, primary.height)) / 2) });
  if (!saved) return { bounds: centred(DEFAULT.width, DEFAULT.height), maximize: true, isNew: true };
  const b = { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
  if (!visibleOn(screen.getAllDisplays(), b)) return { bounds: centred(saved.width, saved.height), maximize: saved.maximized, isNew: false, moved: true };
  return { bounds: b, maximize: saved.maximized, isNew: false };
}

/** Keep the window's state up to date on disk (debounced, and once more on close). */
function trackWindowState(win, file) {
  let timer = null;
  const save = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const max = win.isMaximized() || win.isFullScreen();
    // the normal (restored) bounds, so un-maximising later returns to the chosen size
    const b = win.getNormalBounds();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...b, maximized: max }));
    } catch { /* not fatal: the next launch opens maximised */ }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 400); };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'restore']) win.on(ev, later);
  win.on('close', () => { clearTimeout(timer); save(); });
  return save;
}

module.exports = { initialWindowState, trackWindowState, DEFAULT, MIN };
