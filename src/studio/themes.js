// Studio colour themes. Each theme is five base colours; every other token
// the studio uses (panels, lines, muted text, keys, meters) is mixed from
// them, so one switch repaints the transport, tracks, mixer, effects rack,
// piano roll and plugin window together. The choice is kept in localStorage.

export const THEMES = [
  // the default: black, charcoal and white
  { id: 'dark-monochrome', name: 'Monochrome', dark: true, curated: true, bg: '#0B0B0C', surface: '#17171A', accent: '#EDEDED', highlight: '#9C9CA3', text: '#F5F5F5' },
  { id: 'deep-ocean', name: 'Deep Ocean', dark: true, curated: true, bg: '#06121D', surface: '#0D2131', accent: '#3FA9CC', highlight: '#9AD7EA', text: '#E6F1F7' },
  { id: 'dusky-rose', name: 'Dusky Rose', dark: true, curated: true, bg: '#191114', surface: '#291C21', accent: '#C9849A', highlight: '#E9BCC8', text: '#F7ECEF' },
  { id: 'dark-purple', name: 'Midnight Purple', dark: true, curated: true, bg: '#110D1B', surface: '#1D162E', accent: '#9C7DE2', highlight: '#CDB9FF', text: '#F2EEFB' },
  { id: 'deep-forest', name: 'Dark Forest', dark: true, curated: true, bg: '#0E1712', surface: '#18261E', accent: '#38B764', highlight: '#E9C46A', text: '#EFF7F2' },
  { id: 'noir-red', name: 'Noir Red', dark: true, curated: true, bg: '#0D0909', surface: '#1A1212', accent: '#CC3540', highlight: '#E9878D', text: '#F5EDED' },
  // the original orange look, now an option rather than the default
  { id: 'warm-studio', name: 'Warm Amber', curated: true, bg: '#2A1A0E', surface: '#3D2616', accent: '#D4621A', highlight: '#F4AE52', text: '#FEF3E2' },
  { id: 'obsidian-ember', name: 'Obsidian Ember', dark: true, bg: '#120E0C', surface: '#1F1814', accent: '#E05A2B', highlight: '#F5B041', text: '#FBF4EC' },
  { id: 'midnight-plum', name: 'Midnight Plum', dark: true, bg: '#130F1D', surface: '#201A30', accent: '#E85D75', highlight: '#F4A261', text: '#F6F2FF' },
  { id: 'retro-coral', name: 'Retro Coral', bg: '#2B2A4C', surface: '#3A3863', accent: '#EA906C', highlight: '#F3CD97', text: '#EEE2DE' },
  { id: 'citrus-olive', name: 'Citrus & Olive', bg: '#28301C', surface: '#323D25', accent: '#EE6200', highlight: '#EDDA5E', text: '#F7D794' },
  { id: 'daylight-crema', name: 'Daylight', light: true, bg: '#FCF0DA', surface: '#F8EADC', accent: '#EC5B38', highlight: '#B8892D', text: '#2A1A0E' },
  // the original slate-and-teal look, kept for anyone who liked it
  { id: 'slatewave-classic', name: 'Velstave Classic', bg: '#0C1424', surface: '#111B2E', accent: '#2DD4BF', highlight: '#F5B544', text: '#E7EEF8' },
];

export const DEFAULT_THEME = 'dark-monochrome';
// the lyric bubbles' default speaker colours: dark ocean navy and muted deep rose
export const LYRIC_COLORS = ['#1F3A5C', '#7E4257'];
const KEY = 'slatewave:theme';

const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luminance = (h) => {
  const [r, g, b] = hex(h);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
/** Mix colour a toward colour b by t (0 = a, 1 = b). */
export const mix = (a, b, t) => {
  const A = hex(a);
  const B = hex(b);
  return toHex(A.map((v, i) => v + (B[i] - v) * t));
};

const CUSTOM_KEY = 'slatewave:theme-custom';
/** Every colour the Theme editor offers: [key, label, what it colours]. */
export const COLOR_SLOTS = [
  ['background', 'Background', 'behind everything'],
  ['panel', 'Panels', 'bars, cards, dialogs'],
  ['sidebar', 'Sidebar', 'the right-hand sidebar'],
  ['timeline', 'Timeline', 'behind the tracks'],
  ['trackHeaders', 'Track headers', 'track names and controls'],
  ['mixer', 'Mixer', 'behind the channel strips'],
  ['text', 'Text', 'all writing'],
  ['buttons', 'Buttons', 'button faces'],
  ['accent', 'Selected / accent', 'what is on or selected'],
  ['borders', 'Borders', 'lines between areas'],
  ['scrollbars', 'Scrollbars', 'scrollbar handles'],
  ['meters', 'Meters', 'level meters'],
  ['waveform', 'Waveforms', 'audio clip drawings'],
  ['midi', 'MIDI notes', 'notes inside clips'],
  ['plugins', 'Plugins', 'plugin cards and their accents'],
  ['player', 'Music player', 'the sidebar player'],
  ['lyric1', 'Lyrics: singer 1', 'bubble colour'],
  ['lyric2', 'Lyrics: singer 2', 'bubble colour'],
];
const MY_THEMES_KEY = 'slatewave:my-themes';
/** Your saved colour sets: { name: { themeId, colors } }. */
export function myThemes() {
  try { return JSON.parse(localStorage.getItem(MY_THEMES_KEY) || '{}') || {}; } catch { return {}; }
}
export function saveMyThemes(all) {
  localStorage.setItem(MY_THEMES_KEY, JSON.stringify(all));
}
/** Keep only known colour slots holding #rrggbb values (imported themes are data, never code). */
export function sanitizeColors(c) {
  const keys = new Set(COLOR_SLOTS.map(([k]) => k));
  return Object.fromEntries(Object.entries(c || {}).filter(([k, v]) => keys.has(k) && /^#[0-9a-fA-F]{6}$/.test(String(v))).map(([k, v]) => [k, String(v).toLowerCase()]));
}
export function themeFile(name, themeId, colors) {
  return JSON.stringify({ format: 'slatewave-theme', version: 1, name, themeId, colors: sanitizeColors(colors) }, null, 2);
}
export function parseThemeFile(text) {
  const d = JSON.parse(text);
  if (d?.format !== 'slatewave-theme') throw new Error('This file is not a Velstave theme.');
  return { name: String(d.name || 'Imported theme').slice(0, 60), themeId: THEMES.some((t) => t.id === d.themeId) ? d.themeId : DEFAULT_THEME, colors: sanitizeColors(d.colors) };
}
/** WCAG contrast ratio of two #rrggbb colours (4.5 is the usual minimum for text). */
export function contrastRatio(a, b) {
  const lum = (h) => {
    const [r, g, bb] = hex(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bb;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Colours the song-maker chose on top of the theme (empty = the theme's own). */
export function loadCustomColors() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '{}') || {}; } catch { return {}; }
}
export function saveCustomColors(c) {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(c)); } catch { /* not remembered in private mode */ }
}

/** Every studio colour token for one theme, as CSS custom properties. */
/**
 * Move a colour toward `toward` in small steps until it reaches `target`
 * contrast (WCAG 2.2) against every background in `on`. Colours that already
 * pass are returned unchanged, so a theme keeps its character.
 */
export function ensureContrast(color, on, target, toward) {
  let c = color;
  for (let i = 0; i <= 40 && Math.min(...on.map((b) => contrastRatio(c, b))) < target; i++) c = mix(color, toward, i / 40);
  return c;
}

export function themeTokens(base, custom = {}) {
  const t = {
    ...base,
    ...(custom.accent ? { accent: custom.accent } : {}),
    ...(custom.panel ? { surface: custom.panel } : {}),
    ...(custom.background ? { bg: custom.background } : {}),
    ...(custom.text ? { text: custom.text } : {}),
  };
  const light = !!t.light;
  const away = light ? '#FFFFFF' : '#000000'; // "deeper" than the background
  const toward = light ? '#000000' : '#FFFFFF'; // "brighter" than the text for a dark theme, darker for a light one
  const panel2 = mix(t.surface, t.text, 0.05);
  const raised = mix(t.surface, t.text, 0.1);
  const ink = mix(t.bg, away, light ? 0.55 : 0.35);
  // every surface text is written on
  const surfaces = [t.bg, t.surface, panel2, raised, ink];
  // readable by WCAG 2.2 AA (4.5:1) on every surface: text, secondary text, accent and highlight used as text
  const text = ensureContrast(t.text, surfaces, 7, toward);
  const mute = ensureContrast(mix(text, t.bg, light ? 0.32 : 0.36), surfaces, 4.5, text);
  const dim = ensureContrast(mix(text, t.bg, light ? 0.5 : 0.56), surfaces, 4.5, text);
  const accent = ensureContrast(t.accent, surfaces, 4.5, toward);
  const highlight = ensureContrast(t.highlight, surfaces, 4.5, toward);
  const rec = ensureContrast(light ? '#D7263D' : '#F2545B', surfaces, 4.5, toward);
  const second = ensureContrast(mix(highlight, accent, 0.35), surfaces, 4.5, toward); // a second accent for plugins and solo
  // borders of controls: 3:1 against the panels they sit on (WCAG 1.4.11)
  const line = ensureContrast(mix(t.surface, text, light ? 0.2 : 0.17), [t.surface, panel2, t.bg], 3, text);
  const onAccent = contrastRatio('#0B0B0C', accent) >= contrastRatio('#FFFFFF', accent) ? '#0B0B0C' : '#FFFFFF';
  t.text = text; t.accent = accent; t.highlight = highlight;
  return {
    '--color-ink': ink,
    '--color-deck': t.bg,
    '--color-panel': t.surface,
    '--color-panel-2': panel2,
    '--color-raised': raised,
    '--color-line': line,
    '--color-line-soft': mix(t.surface, t.text, light ? 0.1 : 0.08),
    '--color-mute': mute,
    '--color-dim': dim,
    '--color-text': t.text,
    '--color-teal': t.accent,
    '--color-teal-strong': mix(t.accent, '#000000', 0.12),
    '--color-teal-deep': mix(t.accent, '#000000', 0.35),
    '--color-amber': t.highlight,
    '--color-rec': rec,
    '--color-sky-400': second,
    '--color-sky-300': mix(second, t.text, light ? 0 : 0.25),
    '--color-key-white': mix('#FFFFFF', t.highlight, 0.1),
    '--color-key-black': mix('#0B0705', t.surface, light ? 0.15 : 0.25),
    '--color-key-label': mix('#0B0705', t.highlight, 0.35),
    // the accent's readable text colour (black on a white accent, white on a dark one)
    '--color-on-accent': onAccent,
    '--color-wave': custom.waveform || '',
    '--color-midi': custom.midi || '',
    '--color-lyric-1': custom.lyric1 || LYRIC_COLORS[0],
    '--color-lyric-2': custom.lyric2 || LYRIC_COLORS[1],
    // areas the song-maker can colour on their own (they follow the theme until set)
    '--color-sidebar': custom.sidebar || t.surface,
    '--color-timeline': custom.timeline || t.bg,
    '--color-mixer': custom.mixer || t.bg,
    '--color-trackhead': custom.trackHeaders || t.surface,
    '--color-player': custom.player || mix(t.surface, t.text, 0.05),
    '--color-scroll': custom.scrollbars || mix(t.text, t.bg, light ? 0.5 : 0.56),
    '--color-meter': custom.meters || t.accent,
    ...(custom.buttons ? { '--color-panel-2': custom.buttons } : {}),
    ...(custom.borders ? { '--color-line': custom.borders, '--color-line-soft': mix(custom.borders, t.surface, 0.5) } : {}),
    ...(custom.plugins ? { '--color-sky-400': custom.plugins, '--color-sky-300': mix(custom.plugins, t.text, 0.25) } : {}),
    colorScheme: light ? 'light' : 'dark',
  };
}

// ---------- track colours that suit the theme ----------
function toHsl(h) {
  const [r, g, b] = hex(h).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, s, l];
}
function fromHsl(hh, s, l) {
  const k = (n) => (n + hh / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex([f(0), f(8), f(4)].map((v) => v * 255));
}

const paletteCache = new Map();
/** Eight clip colours harmonised with a theme: hues spread around its accent. */
export function trackPalette(t) {
  if (paletteCache.has(t.id)) return paletteCache.get(t.id);
  const [h] = toHsl(t.accent);
  const sat = 0.62;
  const light = t.light ? 0.46 : 0.6;
  const steps = [0, 38, 165, 205, 285, 325, 70, 125];
  const p = steps.map((d) => fromHsl((h + d) % 360, sat, light));
  paletteCache.set(t.id, p);
  return p;
}

/** The colour to show for a track: default colours follow the theme. */
export function themedTrackColor(color, t, defaults) {
  const i = defaults.indexOf(String(color).toLowerCase());
  return i < 0 ? color : trackPalette(t)[i];
}

export function themeById(id) {
  return THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === DEFAULT_THEME);
}

export function loadThemeId() {
  try {
    // 1.2: orange is no longer the default. A song-maker who was simply left on the
    // old default moves to Dark Monochrome once; Warm Amber stays one click away.
    if (!localStorage.getItem('slatewave:theme-v2')) {
      localStorage.setItem('slatewave:theme-v2', '1');
      if (localStorage.getItem(KEY) === 'warm-studio') localStorage.setItem(KEY, DEFAULT_THEME);
    }
    return themeById(localStorage.getItem(KEY)).id;
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveThemeId(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: the theme just won't be remembered */
  }
}
