// The studio tools in the packaged app, on the demo's playing Sub Bass: the
// Tuner names the bass note, the Stereo Analyzer reads the stereo picture, a
// Dynamic EQ band set low enough cuts while the bass plays (its curve shows
// it), and Spatial's sound can be dragged around the listener.
//   node scripts/test-studio-tools-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { PRO_EFFECTS } from '../src/audio/proEffects.js';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const mouse = (type, x, y) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0 });
const setValue = (sel, value) => evaluate(`(() => { const el = ${sel}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const openEditor = async (type) => {
  await evaluate(`(() => { const c = document.querySelector('[data-rack-card][data-plugin-type="${type}"]'); c.scrollIntoView({ inline: 'center' }); c.click(); })()`);
  await until(`document.querySelector('[data-native-editor="${type}"]')`, 50);
};
const result = {};
try {
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Sub Bass')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  for (const n of Object.values(PRO_EFFECTS).map((d) => d.name)) {
    await setValue(`document.querySelector('aside input[aria-label="Search plugins"]')`, n);
    await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes(${JSON.stringify(n)}))`, 30);
    await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
    await delay(120);
  }
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await evaluate(`(() => { const b = document.querySelector('header button svg.lucide-repeat')?.closest('button'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Sub Bass').effects.every(e => e.endsWith(': ready'))`, 100);

  // Tuner: a bass note with a cents reading
  await openEditor('tuner');
  await until(`/^[A-G]#?[0-3]$/.test(document.querySelector('[data-tuner-note]').dataset.tunerNote)`, 150);
  result.tuner = await evaluate(`({ note: document.querySelector('[data-tuner-note]').dataset.tunerNote, cents: Number(document.querySelector('[data-tuner-note]').dataset.tunerCents) })`);
  assert.ok(Math.abs(result.tuner.cents) <= 50, JSON.stringify(result.tuner));

  // Stereo Analyzer: a reading of the bass
  await openEditor('stereo-analyzer');
  await until(`document.querySelector('[data-stereo-readout]').dataset.correlation`, 80);
  result.stereo = await evaluate(`({ correlation: Number(document.querySelector('[data-stereo-readout]').dataset.correlation), width: Number(document.querySelector('[data-stereo-readout]').dataset.width) })`);
  assert.ok(result.stereo.correlation > 0.5, `bass is near mono: ${JSON.stringify(result.stereo)}`);

  // Dynamic EQ: band 1 on the bass at a low threshold cuts while it plays
  await openEditor('dynamic-eq');
  await evaluate(`[...document.querySelectorAll('[aria-label="Dynamic EQ bands"] button')].find(b => b.textContent.includes('Band 1')).click()`);
  await evaluate(`(() => { const i = document.querySelector('[data-native-editor="dynamic-eq"] input[aria-label="Band 1 on"]'); if (!i.checked) i.click(); })()`);
  // turn the threshold knob all the way down with the keyboard
  await evaluate(`(() => { const k = [...document.querySelectorAll('[data-native-editor="dynamic-eq"] [role="slider"]')].find(k => (k.getAttribute('aria-label') || '').startsWith('Threshold')); k.focus(); for (let i = 0; i < 4; i++) k.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })); })()`);
  await until(`(document.querySelector('[aria-label="Dynamic EQ curve"]').dataset.cuts || '').split(',')[0] < -1`, 100);
  result.dynamicEqCut = await evaluate(`document.querySelector('[aria-label="Dynamic EQ curve"]').dataset.cuts`);

  // Spatial: drag the sound to the listener's right
  await openEditor('spatial');
  const box = await evaluate(`(() => { const s = document.querySelector('[data-native-editor="spatial"] svg'); s.scrollIntoView({ block: 'center', inline: 'center' }); const r = s.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; })()`);
  await mouse('mousePressed', box.x + box.w / 2 + 20, box.y + box.w / 2);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', box.x + box.w / 2 + 20 + i * 8, box.y + box.w / 2);
  await mouse('mouseReleased', box.x + box.w / 2 + 68, box.y + box.w / 2);
  await delay(200);
  result.spatial = await evaluate(`document.querySelector('[data-spatial-source]').dataset.spatialSource`);
  assert.equal(Number(result.spatial.split(',')[0]), 90, `dragged to the right: ${result.spatial}`);
  await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
