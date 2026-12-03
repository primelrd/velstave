// Timeline editing with real mouse events in the packaged app: rectangle
// selection across tracks, moving the group, delete / undo, duplicate,
// copy / paste, and audio fade handles with linear / equal-power curves.
//   node scripts/test-editing.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, key, close, errors } = app;
const mouse = async (type, x, y, extra = {}) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0, ...extra });
const drag = async (from, to, steps = 12, modifiers = 0) => {
  await mouse('mousePressed', from.x, from.y, { modifiers });
  for (let i = 1; i <= steps; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, { modifiers });
  await mouse('mouseReleased', to.x, to.y, { modifiers });
  await delay(150);
};
const clips = (track) => evaluate(`[...document.querySelectorAll('[role="button"][aria-label$=" on ${track}"]')].map(c => ({ name: c.getAttribute('aria-label'), x: Math.round(c.getBoundingClientRect().left), selected: c.getAttribute('aria-pressed') === 'true' }))`);
const laneOf = (track) => evaluate(`(() => { const names = [...document.querySelectorAll('input[aria-label="Track name"]')].map(i => i.value); const lane = [...document.querySelectorAll('[data-lane-track]')][names.indexOf(${JSON.stringify(track)})]; const r = lane.getBoundingClientRect(); return { left: r.left, top: r.top, height: r.height, id: lane.dataset.laneTrack }; })()`);
const result = {};
try {
  await evaluate(`document.querySelector('[data-timeline-scroller]').scrollLeft = 0`);
  const bass = await laneOf('Sub Bass');
  const keys = await laneOf('Keys');
  const bassBefore = await clips('Sub Bass');
  const keysBefore = await clips('Keys');
  const clipEnd = await evaluate(`(() => { const c = document.querySelector('[role="button"][aria-label$=" on Keys"]').getBoundingClientRect(); return c.right; })()`);

  // 1. rectangle selection from empty space (right of the clips) across two tracks
  await drag({ x: clipEnd + 60, y: bass.top + bass.height * 0.6 }, { x: bass.left + 20, y: keys.top + keys.height * 0.5 });
  const sel = [...(await clips('Sub Bass')), ...(await clips('Keys'))];
  assert.ok(sel.every((c) => c.selected), `marquee selected both clips: ${JSON.stringify(sel)}`);
  assert.equal((await clips('Pluck')).filter((c) => c.selected).length, 0, 'clips on other tracks are not selected');
  assert.equal((await clips('Beat')).filter((c) => c.selected).length, 0, 'clips above are not selected');
  result.marquee = sel.length;

  // 2. dragging one selected clip moves the whole group by the same amount
  const k0 = keysBefore[0].x;
  const b0 = bassBefore[0].x;
  await drag({ x: k0 + 60, y: keys.top + keys.height * 0.6 }, { x: k0 + 60 + 160, y: keys.top + keys.height * 0.6 });
  const k1 = (await clips('Keys'))[0].x;
  const b1 = (await clips('Sub Bass'))[0].x;
  assert.ok(k1 - k0 > 100, `group moved right (${k1 - k0}px)`);
  assert.equal(k1 - k0, b1 - b0, 'both clips moved by the same amount');
  result.groupMovePx = k1 - k0;

  // 3. undo puts them back; Delete removes both; undo restores both
  await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }))`);
  await until(`document.querySelector('[role="button"][aria-label$=" on Keys"]').getBoundingClientRect().left === ${k0}`, 30);
  assert.equal((await clips('Sub Bass'))[0].x, b0, 'undo moved the group back');
  // re-select with the rectangle (undo keeps the selection ids)
  await drag({ x: clipEnd + 60, y: bass.top + bass.height * 0.6 }, { x: bass.left + 20, y: keys.top + keys.height * 0.5 });
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }))`);
  await until(`!document.querySelector('[role="button"][aria-label$=" on Keys"]') && !document.querySelector('[role="button"][aria-label$=" on Sub Bass"]')`, 30);
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }))`);
  await until(`document.querySelector('[role="button"][aria-label$=" on Keys"]') && document.querySelector('[role="button"][aria-label$=" on Sub Bass"]')`, 30);
  result.deleteUndo = true;

  // 4. duplicate the group (Ctrl+D) and copy/paste it (Ctrl+C, move playhead, Ctrl+V)
  await drag({ x: clipEnd + 60, y: bass.top + bass.height * 0.6 }, { x: bass.left + 20, y: keys.top + keys.height * 0.5 });
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true }))`);
  await until(`document.querySelectorAll('[role="button"][aria-label$=" on Keys"]').length === 2 && document.querySelectorAll('[role="button"][aria-label$=" on Sub Bass"]').length === 2`, 30);
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true }))`);
  const ruler = await evaluate(`(() => { const r = document.querySelector('[title^="Click or drag to move the playhead"]').getBoundingClientRect(); return { left: r.left, y: r.top + r.height / 2 }; })()`);
  await mouse('mousePressed', ruler.left + 400, ruler.y); await mouse('mouseReleased', ruler.left + 400, ruler.y); await delay(150);
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', ctrlKey: true, bubbles: true }))`);
  await until(`document.querySelectorAll('[role="button"][aria-label$=" on Keys"]').length === 3 && document.querySelectorAll('[role="button"][aria-label$=" on Sub Bass"]').length === 3`, 30);
  // the pasted group is the selection: one clip per track, side by side, at the playhead
  const keysNow = await clips('Keys');
  const pasted = keysNow.filter((c) => c.selected);
  const pastedBass = (await clips('Sub Bass')).filter((c) => c.selected);
  assert.equal(pasted.length, 1, 'one pasted Keys clip selected');
  assert.equal(pastedBass.length, 1, 'one pasted Sub Bass clip selected');
  assert.equal(pasted[0].x, pastedBass[0].x, 'pasted clips keep their relative position');
  assert.ok(keysNow.filter((c) => c.x === pasted[0].x).length === 1, 'pasted at the playhead, not on top of an existing clip');
  result.duplicateAndPaste = true;

  // 5. fade handle on an imported audio clip, then the equal-power curve
  const wav = (() => {
    const rate = 44100; const frames = rate; const b = Buffer.alloc(44 + frames * 2);
    b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(frames * 2, 40);
    for (let i = 0; i < frames; i++) b.writeInt16LE(Math.round(Math.sin((i * 2 * Math.PI * 330) / rate) * 9000), 44 + i * 2);
    return b.toString('base64');
  })();
  await evaluate(`document.querySelector('[data-timeline-scroller]').scrollLeft = 0; document.querySelector('[data-transport-stop]').click()`);
  await evaluate(`(() => { const bytes = Uint8Array.from(atob('${wav}'), c => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bytes], 'fade-tone.wav', { type: 'audio/wav' })); const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"] [aria-label="Fade in handle"]')`, 100);
  await evaluate(`document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"]').scrollIntoView({ block: 'center', inline: 'nearest' })`);
  await delay(200);
  const handle = await evaluate(`(() => { const h = document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"] [aria-label="Fade in handle"]').getBoundingClientRect(); return { x: h.left + h.width / 2, y: h.top + h.height / 2 }; })()`);
  await drag(handle, { x: handle.x + 50, y: handle.y });
  await until(`document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"] svg[data-fade-curve]')`, 30);
  assert.equal(await evaluate(`document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"] svg[data-fade-curve]').dataset.fadeCurve`), 'linear');
  const clipBox = await evaluate(`(() => { const r = document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: clipBox.x, y: clipBox.y, button: 'right', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clipBox.x, y: clipBox.y, button: 'right', clickCount: 1 });
  await until(`document.querySelector('[role="group"][aria-label="Fade curve"]')`, 30);
  await evaluate(`[...document.querySelectorAll('[role="group"][aria-label="Fade curve"] button')].find(b => b.textContent === 'Equal power').click()`);
  await until(`document.querySelector('[role="button"][aria-label="fade-tone on fade-tone"] svg[data-fade-curve]').dataset.fadeCurve === 'equal'`, 30);
  result.fade = { handleDrag: true, curve: 'equal' };
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
