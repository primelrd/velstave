// The classic effects' own pictures in the packaged app: Phone Voice shows a
// radio band and its radio types switch the real settings; Underwater's sound
// source dragged down sinks the effect deeper; Slowed + Reverb's speed slider
// dragged right speeds it up (nightcore). Each picture reflects saved values.
//   node scripts/test-template-visuals-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe, visible: true });
const { evaluate, until, close, errors, command } = app;
const mouse = (type, x, y) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0 });
const result = {};
const openCard = async (label) => {
  await evaluate(`(() => { const c = [...document.querySelectorAll('[data-rack-strip] [data-rack-card]')].find(c => c.textContent.includes(${JSON.stringify(label)})); c.scrollIntoView({ inline: 'center' }); c.click(); })()`);
};
try {
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  for (const n of ['Phone Voice', 'Underwater', 'Slowed + Reverb']) {
    await evaluate(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(n)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(`document.querySelector('[data-library-plugin=${JSON.stringify(n)}]')`, 20);
    await evaluate(`document.querySelector('[data-library-plugin=${JSON.stringify(n)}] [data-add-plugin]').click()`);
    await delay(200);
  }
  // Phone Voice: a radio type changes the real settings
  await openCard('Phone Voice');
  await until(`document.querySelector('[data-template-visual="phone-voice"]')`, 30);
  const band0 = await evaluate(`document.querySelector('[data-template-visual="phone-voice"] text[data-band]').textContent`);
  await evaluate(`[...document.querySelectorAll('[aria-label="Radio type"] button')].find(b => b.textContent === 'Walkie-Talkie').click()`);
  await until(`document.querySelector('[data-template-visual="phone-voice"] text[data-band]').textContent !== ${JSON.stringify(band0)}`, 20);
  result.phone = { before: band0, walkieTalkie: await evaluate(`document.querySelector('[data-template-visual="phone-voice"] text[data-band]').textContent`) };
  assert.equal(result.phone.walkieTalkie, '700 Hz – 2.6 kHz');
  // Underwater: drag the source to the bottom
  await openCard('Underwater');
  await until(`document.querySelector('[data-underwater-source]')`, 30);
  const before = await evaluate(`document.querySelector('[data-underwater-source]').dataset.underwaterSource`);
  const pt = await evaluate(`(() => { const s = document.querySelector('[data-template-visual="underwater"] svg'); s.scrollIntoView({ block: 'center' }); const c = document.querySelector('[data-underwater-source]').getBoundingClientRect(), r = s.getBoundingClientRect(); return { x: c.left + c.width / 2, y: c.top + c.height / 2, bottom: r.bottom - 6 }; })()`);
  await mouse('mousePressed', pt.x, pt.y);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', pt.x, pt.y + ((pt.bottom - pt.y) * i) / 8);
  await mouse('mouseReleased', pt.x, pt.bottom);
  await delay(200);
  const after = await evaluate(`document.querySelector('[data-underwater-source]').dataset.underwaterSource`);
  result.underwater = { before, after };
  assert.ok(Number(after.split(',')[0]) > 0.95 && Number(after.split(',')[0]) > Number(before.split(',')[0]), `dragged deeper: ${before} -> ${after}`);
  // Slowed + Reverb: drag the speed knob to the right end
  await openCard('Slowed + Reverb');
  await until(`document.querySelector('[data-slowed-speed]')`, 30);
  const k = await evaluate(`(() => { const s = document.querySelector('[data-template-visual="slowed-reverb"] svg'); s.scrollIntoView({ block: 'center' }); const c = document.querySelector('[data-slowed-speed]').getBoundingClientRect(), r = s.getBoundingClientRect(); return { x: c.left + c.width / 2, y: c.top + c.height / 2, right: r.right - 2 }; })()`);
  await mouse('mousePressed', k.x, k.y);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', k.x + ((k.right - k.x) * i) / 8, k.y);
  await mouse('mouseReleased', k.right, k.y);
  await delay(200);
  result.slowedSpeed = Number(await evaluate(`document.querySelector('[data-slowed-speed]').dataset.slowedSpeed`));
  assert.ok(result.slowedSpeed > 1.3, `sped up: ${result.slowedSpeed}`);
  assert.ok((await evaluate(`document.querySelector('[data-template-visual="slowed-reverb"]').textContent`)).includes('nightcore'));
  // every other classic effect has its own picture, and its style buttons really change the settings it draws
  const others = { 'Vocal Tuning': 'vocal-tuning', 'Chorus / Doubler': 'chorus-doubler', '8D Spatial Orbit': 'spatial-orbit', 'Walkie-Talkie': 'walkie-talkie', 'Stereo Widening': 'stereo-widening', 'Bass Enhancement': 'bass-enhancement', 'Empty Big Room': 'big-room', 'Party Bathroom': 'party-bathroom', 'Vinyl / Lo-Fi Cassette': 'vinyl' };
  result.allVisuals = {};
  for (const [n, id] of Object.entries(others)) {
    await evaluate(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(n)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(`document.querySelector('[data-library-plugin=${JSON.stringify(n)}]')`, 20);
    await evaluate(`document.querySelector('[data-library-plugin=${JSON.stringify(n)}] [data-add-plugin]').click()`);
    await delay(250);
    await openCard(n.split(' ')[0]);
    await until(`document.querySelector('[data-template-visual="${id}"]')`, 30);
    const pic = () => evaluate(`document.querySelector('[data-template-visual="${id}"]').innerHTML.length + ':' + document.querySelector('[data-template-visual="${id}"] svg').innerHTML.replace(/\s+/g, '').slice(0, 4000)`);
    const before = await pic();
    const modes = await evaluate(`[...document.querySelectorAll('[data-template-visual="${id}"] [role="group"]:last-of-type button')].map(b => b.textContent)`);
    assert.ok(modes.length >= 3, `${n}: style buttons ${modes}`);
    await evaluate(`[...document.querySelectorAll('[data-template-visual="${id}"] [role="group"]:last-of-type button')].at(-1).click()`);
    await delay(200);
    const after = await pic();
    assert.notEqual(after, before, `${n}: the picture follows the chosen style`);
    result.allVisuals[n] = `${modes.length} styles, picture changes`;
  }
  // the six modulation effects each draw their own picture (not one shared LFO line)
  result.modViews = {};
  for (const n of ['Chorus', 'Vocal Doubler', 'Flanger', 'Phaser', 'Tremolo', 'Auto-Pan']) {
    await evaluate(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(n)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(`document.querySelector('[data-library-plugin=${JSON.stringify(n)}]')`, 20);
    await evaluate(`document.querySelector('[data-library-plugin=${JSON.stringify(n)}] [data-add-plugin]').click()`);
    // the plugin just added opens by itself
    await until(`document.querySelector('[data-mod-view]')?.closest('[data-native-editor]')?.dataset.nativeEditor === document.querySelector('[data-rack-strip] [data-rack-card][aria-pressed="true"]')?.dataset.pluginType`, 30);
    const v = await evaluate(`(() => { const c = document.querySelector('[data-mod-view]'); const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let lit = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) lit++; return { mode: c.dataset.modView, label: c.getAttribute('aria-label'), lit }; })()`);
    assert.ok(v.lit > 2000, `${n} draws its picture (${v.lit} px)`);
    result.modViews[v.mode] = v.label;
  }
  assert.equal(new Set(Object.values(result.modViews)).size, 6, `six different pictures: ${JSON.stringify(result.modViews)}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
