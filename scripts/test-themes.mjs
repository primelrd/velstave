// Theme editor in the packaged app: theme presets by name, a HEX colour for an
// area really recolours it, a hard-to-read text colour is flagged, colours are
// saved as a named theme, a theme file with junk imports safely, colours
// survive a restart, and "Use the theme's" resets them.
//   node scripts/test-themes.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const openSettings = async () => {
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`document.querySelector('[data-theme-editor]')`, 30);
};
const hex = async (label, value) => {
  await evaluate(`(() => { const i = document.querySelector('input[aria-label="${label} HEX"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
  await delay(150);
};
const bg = (sel) => evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor`);
const result = {};
try {
  await openSettings();
  const names = await evaluate(`[...document.querySelectorAll('[role="dialog"] button[aria-pressed]')].map(b => b.textContent.trim()).filter(Boolean)`);
  for (const n of ['Monochrome', 'Deep Ocean', 'Dusky Rose', 'Midnight Purple', 'Dark Forest', 'Noir Red', 'Warm Amber', 'Daylight']) assert.ok(names.includes(n), `theme ${n} offered (${names.join(', ')})`);
  result.presets = names.length;

  // areas take their own colours
  await hex('Sidebar', '#123456');
  await hex('Timeline', '#0a2a1a');
  await hex('Meters', '#ff00aa');
  assert.equal(await bg('aside[aria-label="Sidebar"]'), 'rgb(18, 52, 86)', 'sidebar recoloured');
  assert.equal(await bg('[data-timeline-scroller]'), 'rgb(10, 42, 26)', 'timeline recoloured');
  const meter = await evaluate(`[...document.querySelectorAll('[style]')].map(e => e.style.getPropertyValue('--color-meter')).find(Boolean)`);
  assert.equal(meter, '#ff00aa', 'meter colour token set');
  result.recoloured = { sidebar: '#123456', timeline: '#0a2a1a', meters: '#ff00aa' };

  // hard-to-read text is flagged
  await hex('Text', '#222222');
  await until(`document.querySelector('[data-contrast-warning]')`, 20);
  await hex('Text', '#f5f5f5');
  await until(`!document.querySelector('[data-contrast-warning]')`, 20);
  result.contrastWarning = true;

  // save as a named theme
  await evaluate(`(() => { const i = document.querySelector('input[aria-label="Theme name"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Night Studio'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`[...document.querySelectorAll('[data-theme-editor] button')].find(b => b.textContent.trim() === 'Save theme').click()`);
  await until(`[...document.querySelectorAll('ul[aria-label="Your themes"] button')].some(b => b.textContent === 'Night Studio')`, 20);

  // import a theme file with junk: only real colours for known areas are kept
  await evaluate(`(() => {
    const data = { format: 'slatewave-theme', version: 1, name: 'Shared Rose', themeId: 'dusky-rose', colors: { accent: '#C9849A', panel: 'url(javascript:alert(1))', notASlot: '#000000', player: '#2a1d22' } };
    const dt = new DataTransfer(); dt.items.add(new File([JSON.stringify(data)], 'rose.slatewave-theme.json', { type: 'application/json' }));
    const input = document.querySelector('[data-theme-editor] input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`[...document.querySelectorAll('ul[aria-label="Your themes"] button')].some(b => b.textContent === 'Shared Rose')`, 20);
  const imported = await evaluate(`JSON.parse(localStorage.getItem('slatewave:theme-custom'))`);
  assert.deepEqual(imported, { accent: '#c9849a', player: '#2a1d22' }, `junk dropped: ${JSON.stringify(imported)}`);
  assert.equal(await evaluate(`localStorage.getItem('slatewave:theme')`), 'dusky-rose');
  result.import = imported;

  // back to the saved one, survives a restart
  await evaluate(`[...document.querySelectorAll('ul[aria-label="Your themes"] button')].find(b => b.textContent === 'Night Studio').click()`);
  await delay(200);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]')`);
  await delay(500);
  assert.equal(await bg('aside[aria-label="Sidebar"]'), 'rgb(18, 52, 86)', 'saved colours back after restart');
  await openSettings();
  await evaluate(`[...document.querySelectorAll('[data-theme-editor] button')].find(b => b.textContent.includes('Use the theme')).click()`);
  await delay(200);
  assert.equal(await evaluate(`localStorage.getItem('slatewave:theme-custom')`), '{}', 'reset to the theme’s colours');
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
