// One plugin library: "Add plugin" in the effects rack opens the right
// sidebar's Plugins tab for that track (even when the sidebar was collapsed),
// never the old code window; adding from it (plain or from a factory preset)
// puts the effect at the end of the horizontal chain; the plugin creator opens
// only from the library's Creator tools, on the tab asked for.
//   node scripts/test-plugin-library-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
const result = {};
const selectTrack = (name) => evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on ${name}')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
const rackTypes = () => evaluate(`[...document.querySelectorAll('[data-rack-strip] [data-rack-card]')].map(c => c.dataset.pluginType || c.textContent.trim().slice(0, 30))`);
const managerOpen = () => evaluate(`!!document.querySelector('[role="dialog"][aria-label="Plugin manager"]')`);
try {
  await selectTrack('Keys');
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Discover').click()`);
  await evaluate(`document.querySelector('button[aria-label="Collapse sidebar"]').click()`);
  await until(`document.querySelector('[data-sidebar="collapsed"]')`, 20);
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await until(`document.querySelector('[data-rack-strip]')`, 30);
  const before = await rackTypes();
  // the rack's Add plugin
  await evaluate(`[...document.querySelectorAll('[data-dock] button, button')].find(b => /^Add plugin/i.test(b.textContent.trim()) && b.closest('[data-rack-strip], [data-dock]')).click()`);
  await until(`document.querySelector('[data-plugin-library]')`, 30);
  assert.equal(await managerOpen(), false, 'the old code window does not open');
  assert.equal(await evaluate(`document.querySelector('[data-sidebar]').dataset.sidebar`), 'open', 'a collapsed sidebar opens');
  assert.equal(await evaluate(`[...document.querySelectorAll('[role="tab"][aria-selected="true"]')].map(t => t.textContent.trim()).find(t => t === 'Plugins')`), 'Plugins');
  assert.equal(await evaluate(`document.querySelector('[data-plugin-target]').dataset.pluginTarget`), 'Keys', 'the track it adds to is shown');
  await until(`document.activeElement?.getAttribute('aria-label') === 'Search plugins'`, 20);
  result.addPluginOpensLibrary = true;
  // search and add
  await evaluate(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'Hall'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`document.querySelector('[data-library-plugin="Hall Reverb"]')`, 20);
  await evaluate(`document.querySelector('[data-library-plugin="Hall Reverb"] [data-add-plugin]').click()`);
  await until(`document.querySelectorAll('[data-rack-strip] [data-plugin-type="hall-reverb"]').length === 1`, 30);
  // from a factory preset
  await evaluate(`document.querySelector('[data-library-plugin="Hall Reverb"] button[aria-expanded]').click()`);
  await until(`document.querySelector('[aria-label="Hall Reverb presets"]')`, 20);
  await evaluate(`[...document.querySelectorAll('[aria-label="Hall Reverb presets"] button')].find(b => b.textContent === 'Concert Hall').click()`);
  await until(`document.querySelectorAll('[data-rack-strip] [data-plugin-type="hall-reverb"]').length === 2`, 30);
  await until(`document.body.textContent.includes('(Concert Hall)')`, 20);
  const after = await rackTypes();
  assert.deepEqual(after.slice(-2), ['hall-reverb', 'hall-reverb'], `added at the end of the chain: ${after}`);
  assert.equal(after.length, before.length + 2);
  // the plugin just added is the one selected, its editor open and its card in view
  await until(`(() => { const c = [...document.querySelectorAll('[data-rack-strip] [data-plugin-type="hall-reverb"]')].at(-1); const s = document.querySelector('[data-rack-strip]').getBoundingClientRect(), r = c.getBoundingClientRect(); return c.getAttribute('aria-pressed') === 'true' && r.left >= s.left - 1 && r.right <= s.right + 1; })()`, 30);
  result.newPluginFocused = true;
  result.addedFromLibrary = { plain: true, preset: 'Concert Hall' };
  // the creator only from Creator tools, on the requested tab
  for (const [label, tab] of [['Create New Plugin', 'Create custom plugin'], ['Load a plugin file', 'Load plugin file'], ['DAW & hardware bridge', 'DAW & hardware bridge']]) {
    await evaluate(`[...document.querySelectorAll('[aria-label="Creator tools"] button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`);
    await until(`document.querySelector('[role="dialog"][aria-label="Plugin manager"]')`, 20);
    assert.equal(await evaluate(`document.querySelector('[role="dialog"][aria-label="Plugin manager"] [role="tab"][aria-selected="true"]').textContent.trim()`), tab);
    await evaluate(`document.querySelector('[role="dialog"][aria-label="Plugin manager"] button[aria-label="Close"]').click()`);
    await until(`!document.querySelector('[role="dialog"][aria-label="Plugin manager"]')`, 20);
  }
  result.creatorTools = 3;
  // the instrument panel's Add plugin also goes to the library
  await selectTrack('Sub Bass');
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Editor')?.click()`);
  await delay(300);
  const synthAdd = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => /^Add plugin/i.test(b.textContent.trim()) && !b.closest('[data-rack-strip]')); if (b) b.click(); return !!b; })()`);
  if (synthAdd) {
    await delay(400);
    assert.equal(await managerOpen(), false, 'instrument panel does not open the code window');
    assert.equal(await evaluate(`document.querySelector('[data-plugin-target]')?.dataset.pluginTarget`), 'Sub Bass');
    result.instrumentPanel = true;
  }
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
