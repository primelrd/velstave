// Every built-in theme is readable without changing a colour: WCAG 2.2 AA
// contrast, measured on the colours the studio really uses. Text, secondary
// text, accent text, highlight, record red and the plugin accent reach 4.5:1 on
// every surface (background, panels, buttons, raised and sunken areas); button
// labels on the accent reach 4.5:1; control borders reach 3:1 on panels.
// Reference: https://www.w3.org/TR/WCAG22/#contrast-minimum and #non-text-contrast
//   node scripts/test-theme-contrast.mjs
import assert from 'node:assert/strict';
import { THEMES, themeTokens, contrastRatio } from '../src/studio/themes.js';

const rows = [];
let worst = Infinity;
for (const th of THEMES) {
  const t = themeTokens(th);
  const surfaces = ['--color-deck', '--color-panel', '--color-panel-2', '--color-raised', '--color-ink'].map((k) => t[k]);
  const check = (fgKey, on, target, label) => {
    for (const bg of on) {
      const r = contrastRatio(t[fgKey], bg);
      worst = Math.min(worst, r / target);
      assert.ok(r >= target - 1e-9, `${th.name}: ${label} ${t[fgKey]} on ${bg} is ${r.toFixed(2)}:1 (needs ${target}:1)`);
    }
    return Math.min(...on.map((bg) => contrastRatio(t[fgKey], bg)));
  };
  const row = { theme: th.name };
  row.text = check('--color-text', surfaces, 4.5, 'text');
  row.mute = check('--color-mute', surfaces, 4.5, 'secondary text');
  row.dim = check('--color-dim', surfaces, 4.5, 'small labels');
  row.accent = check('--color-teal', surfaces, 4.5, 'accent text');
  row.highlight = check('--color-amber', surfaces, 4.5, 'highlight text');
  row.rec = check('--color-rec', surfaces, 4.5, 'record red');
  row.plugin = check('--color-sky-400', surfaces, 4.5, 'plugin accent');
  // labels on accent buttons (bg-teal text-ink, and the on-accent colour)
  row.onAccent = check('--color-on-accent', [t['--color-teal']], 4.5, 'on-accent label');
  row.inkOnAccent = check('--color-ink', [t['--color-teal']], 4.5, 'dark label on accent buttons');
  row.border = check('--color-line', [t['--color-panel'], t['--color-panel-2'], t['--color-deck']], 3, 'control border');
  rows.push(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v])));
}
console.table(rows);
console.log(`Theme contrast checks passed for ${THEMES.length} themes (closest to its minimum: ${worst.toFixed(2)}x).`);
