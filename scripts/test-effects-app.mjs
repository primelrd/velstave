// The effect collection in the packaged app: every new effect added from the
// Plugins tab to a playing track shows its own editor fed by the running audio,
// the reverb's sound source and the delay's first echo can be dragged, and the
// loudness meter reads the music. No renderer errors.
//   node scripts/test-effects-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { FX_EFFECTS } from '../src/audio/fxEffects.js';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const mouse = (type, x, y) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0 });
const drag = async (from, to) => { await mouse('mousePressed', from.x, from.y); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8); await mouse('mouseReleased', to.x, to.y); await delay(150); };
const setValue = (sel, value) => evaluate(`(() => { const el = ${sel}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
// the rack shows one editor at a time: open a plugin's by clicking its card
const openEditor = async (type) => {
  await evaluate(`(() => { const c = document.querySelector('[data-rack-card][data-plugin-type="${type}"]'); c.scrollIntoView({ inline: 'center' }); c.click(); })()`);
  await until(`document.querySelector('[data-native-editor="${type}"]')`, 50);
};
const result = {};
try {
  // play from the start so the music is still going while the effects are checked
  await evaluate(`document.querySelector('[data-transport-stop]')?.click()`);
  // the Keys track (a playing instrument) gets every effect
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  const names = Object.values(FX_EFFECTS).map((d) => d.name);
  for (const n of names) {
    await setValue(`document.querySelector('aside input[aria-label="Search plugins"]')`, n);
    await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes(${JSON.stringify(n)}))`, 30);
    await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
    await delay(120);
  }
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  const types = Object.keys(FX_EFFECTS);
  for (const type of types) await openEditor(type);
  result.editors = types.length;
  // the audio starts with playback
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').effects.every(e => e.endsWith(': ready'))`, 100);
  const diag = await evaluate(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').effects`);
  assert.equal(diag.length, types.length, 'all effects on the track');
  assert.ok(diag.every((e) => e.endsWith(': ready')), `every effect running: ${diag.filter((e) => !e.endsWith(': ready'))}`);
  // drag the reverb's sound source: the reflection paths follow it
  await openEditor('room-reverb');
  await evaluate(`document.querySelector('[data-native-editor="room-reverb"] [aria-label="Sound source position"]').scrollIntoView({ block: 'center', inline: 'center' })`);
  await delay(200);
  const before = await evaluate(`document.querySelector('[data-native-editor="room-reverb"] [data-reflection="left"]').getAttribute('points')`);
  const src = await evaluate(`(() => { const r = document.querySelector('[data-native-editor="room-reverb"] [aria-label="Sound source position"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await drag(src, { x: src.x - 80, y: src.y + 30 });
  const after = await evaluate(`document.querySelector('[data-native-editor="room-reverb"] [data-reflection="left"]').getAttribute('points')`);
  assert.notEqual(after, before, 'dragging the source moved the reflection paths');
  // drag the delay's first echo later
  await openEditor('stereo-delay');
  await evaluate(`document.querySelector('[data-native-editor="stereo-delay"] [aria-label="First echo"]').scrollIntoView({ block: 'center', inline: 'center' })`);
  await delay(200);
  const echo = await evaluate(`(() => { const el = document.querySelector('[data-native-editor="stereo-delay"] [aria-label="First echo"]'); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, v: el.getAttribute('aria-valuetext') }; })()`);
  await drag(echo, { x: echo.x + 60, y: echo.y + 20 });
  const echoAfter = await evaluate(`document.querySelector('[data-native-editor="stereo-delay"] [aria-label="First echo"]').getAttribute('aria-valuetext')`);
  assert.notEqual(echoAfter, echo.v, `the first echo moved (${echo.v} -> ${echoAfter})`);
  result.drags = { reverbSource: true, delayEcho: `${echo.v} -> ${echoAfter}` };
  // still playing: the loudness meter reads the music
  await openEditor('loudness-meter');
  await until(`/^-?[0-9]/.test(document.querySelector('[data-native-editor="loudness-meter"] [data-lufs="integrated"]')?.textContent || '')`, 100);
  // (integrated: the short demo may already have ended by now)
  result.loudnessIntegrated = await evaluate(`document.querySelector('[data-native-editor="loudness-meter"] [data-lufs="integrated"]').textContent`);
  await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
