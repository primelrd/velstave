// The effects rack in the packaged app at 1366 x 768: one horizontal row that
// never wraps, its own scrollbar and Shift+wheel, drag-to-reorder that changes
// the real processing order (read back from the audio engine), an insertion
// marker while dragging, the order saved with the song, and every plugin's
// editor fitting on screen with its name and bypass visible.
//   node scripts/test-rack.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { NATIVE_EFFECTS } from '../src/audio/nativeEffects.js';

const W = Number(process.env.RACK_W || 1366), H = Number(process.env.RACK_H || 768);
const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const mouse = (type, x, y, extra = {}) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0, ...extra });
const setValue = (sel, value) => evaluate(`(() => { const el = ${sel}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const result = { viewport: `${W}x${H}` };
const order = () => evaluate(`(() => { const t = window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys'); return { effects: t.effects.map(e => e.split(':')[0]), wired: t.wiredOrder }; })()`);
try {
  await command('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await delay(300);
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  const all = Object.values(NATIVE_EFFECTS).map((d) => d.name);
  for (const n of all) {
    await setValue(`document.querySelector('aside input[aria-label="Search plugins"]')`, n);
    await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes(${JSON.stringify(n)}))`, 30);
    await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
    await delay(60);
  }
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await until(`document.querySelectorAll('[data-rack-strip] [data-drag-handle]').length === ${all.length}`, 80);
  // the audio engine must have wired every plugin before we compare orders
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').wiredOrder.length === ${all.length}`, 150);
  await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);

  // 1. one row
  const rows = await evaluate(`new Set([...document.querySelectorAll('[data-rack-card]')].map(c => Math.round(c.getBoundingClientRect().top))).size`);
  assert.equal(rows, 1, 'every card is on one row');
  const sw = await evaluate(`(() => { const s = document.querySelector('[data-rack-strip]'); return { scroll: s.scrollWidth, client: s.clientWidth }; })()`);
  assert.ok(sw.scroll > sw.client * 2, `a long chain overflows sideways instead of wrapping (${sw.scroll} > ${sw.client})`);
  result.oneRow = { cards: await evaluate(`document.querySelectorAll('[data-rack-card]').length`), ...sw };

  // 2. Shift+wheel and the scrollbar thumb scroll it
  const strip = await evaluate(`(() => { const r = document.querySelector('[data-rack-strip]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: strip.x, y: strip.y, deltaX: 0, deltaY: 300, modifiers: 8 });
  await delay(200);
  const afterWheel = await evaluate(`document.querySelector('[data-rack-strip]').scrollLeft`);
  assert.ok(afterWheel > 100, `Shift+wheel scrolled the rack (${afterWheel})`);
  const thumb = await evaluate(`(() => { const r = document.querySelector('[role="scrollbar"][aria-label="Effect chain horizontal scroll"] [data-hscrollbar-thumb]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await mouse('mousePressed', thumb.x, thumb.y);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', thumb.x - i * 40, thumb.y);
  await mouse('mouseReleased', thumb.x - 240, thumb.y);
  const afterThumb = await evaluate(`document.querySelector('[data-rack-strip]').scrollLeft`);
  assert.ok(afterThumb < afterWheel, `dragging the thumb scrolled back (${afterWheel} -> ${afterThumb})`);
  result.scrolling = { shiftWheel: afterWheel, thumbDrag: afterThumb };

  // 3. drag the 3rd plugin before the 1st: the engine's wiring follows
  // bring the first plugins into view (the built-in units come first)
  await evaluate(`(() => { const s = document.querySelector('[data-rack-strip]'); const c = s.querySelector('[data-drag-handle]').closest('[data-rack-card]'); s.scrollLeft = c.offsetLeft - 20; })()`);
  await delay(100);
  const before = await order();
  const handles = await evaluate(`[...document.querySelectorAll('[data-rack-strip] [data-drag-handle]')].slice(0, 3).map(h => { const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })`);
  await mouse('mousePressed', handles[2].x, handles[2].y);
  for (let i = 1; i <= 12; i++) await mouse('mouseMoved', handles[2].x + ((handles[0].x - 30 - handles[2].x) * i) / 12, handles[2].y);
  const marker = await evaluate(`!!document.querySelector('[data-insert-marker]')`);
  await mouse('mouseReleased', handles[0].x - 30, handles[0].y);
  await delay(300);
  await until(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').wiredOrder[0] === ${JSON.stringify(before.effects[2])}`, 100);
  const after = await order();
  assert.ok(marker, 'an insertion marker showed while dragging');
  assert.deepEqual(after.effects.slice(0, 3), [before.effects[2], before.effects[0], before.effects[1]], `the chain order changed: ${after.effects.slice(0, 3)}`);
  assert.deepEqual(after.wired.slice(0, 3), after.effects.slice(0, 3), 'the audio is wired in the new order');
  result.reorder = { before: before.wired.slice(0, 3), after: after.wired.slice(0, 3), marker };

  // 4. every editor fits on screen with its name and bypass visible
  const tooBig = [];
  const ids = await evaluate(`[...document.querySelectorAll('[data-rack-strip] [data-drag-handle]')].map(h => h.closest('[data-rack-card]').dataset.rackCard)`);
  for (const id of ids) {
    await evaluate(`(() => { const c = document.querySelector('[data-rack-card="${id}"]'); c.scrollIntoView({ inline: 'center' }); c.click(); })()`);
    await delay(120);
    const fit = await evaluate(`(() => {
      const box = document.querySelector('[data-rack-editor]').getBoundingClientRect();
      const title = document.querySelector('[data-rack-editor] [data-plugin-title]').getBoundingClientRect();
      const power = document.querySelector('[data-rack-editor] button[aria-label^="Turn "]').getBoundingClientRect();
      return { name: document.querySelector('[data-rack-editor] [data-plugin-title]').textContent, editorBottom: box.bottom, viewport: innerHeight, titleVisible: title.top >= box.top - 1 && title.bottom <= innerHeight, powerVisible: power.top >= 0 && power.bottom <= innerHeight && power.right <= innerWidth };
    })()`);
    if (fit.editorBottom > fit.viewport + 1 || !fit.titleVisible || !fit.powerVisible) tooBig.push(fit);
  }
  assert.deepEqual(tooBig, [], `editors that do not fit: ${JSON.stringify(tooBig)}`);
  result.editorsFit = ids.length;

  // 5. the order is saved with the song
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1500);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]')`);
  await delay(1500);
  const stored = await evaluate(`(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const p = await new Promise((res, rej) => { const r = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close(); return p.data.tracks.find(t => t.name === 'Keys').plugins.slice(0, 3).map(p => p.name);
  })()`);
  assert.deepEqual(stored, after.effects.slice(0, 3), 'the new order is saved');
  result.saved = stored;
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
