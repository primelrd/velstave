// Sound library, sample chopper and saved kits in the packaged app: a sampler
// takes a library sound, a four-hit loop is chopped by Find hits, the slices
// go onto drum pads of a new track, and a saved kit loads into another drum
// track.
//   node scripts/test-samples-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
const click = (text, scope = 'document') => evaluate(`[...${scope}.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`);
const result = {};

function loopWav() {
  const rate = 44100, n = Math.round(1.5 * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  const x = new Float32Array(n);
  for (const [k, t0] of [0.1, 0.42, 0.61, 1.05].entries()) for (let i = 0; i < 6000; i++) x[Math.round(t0 * rate) + i] += (k % 2 ? 0.3 : 0.6) * Math.sin(2 * Math.PI * (k % 2 ? 900 : 120) * i / rate) * Math.exp(-i / 1500);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(x[i] * 32767), 44 + i * 2);
  return b.toString('base64');
}

try {
  // a sampler track with a sound from Velstave's library
  await click('+ Sampler');
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Sound library')`);
  await click('Sound library');
  await until(`document.querySelector('[data-sound-library] li')`, 50);
  result.librarySounds = await evaluate(`document.querySelectorAll('[data-sound-library] li').length`);
  assert.ok(result.librarySounds >= 30, `the library lists its sounds (${result.librarySounds})`);
  await evaluate(`document.querySelector('[data-sound-library] button[aria-label="Use Dusty Kick"]').click()`);
  await until(`document.querySelector('[role="slider"][aria-label="Trim start"]') && [...document.querySelectorAll('.studio-scroll span')].some(s => s.textContent.trim() === 'Dusty Kick')`, 80);
  result.libraryLoaded = 'Dusty Kick';

  // replace it with a four-hit loop, find the hits, chop
  await evaluate(`(() => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(loopWav())}), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'four-hits.wav', { type: 'audio/wav' }));
    const input = document.querySelector('.studio-scroll input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`[...document.querySelectorAll('.studio-scroll span')].some(s => s.textContent.trim() === 'four-hits')`, 80);
  await click('Find hits', `document.querySelector('[data-chopper]')`);
  await until(`document.querySelector('[data-slice-count="4"]')`, 50);
  result.slices = 4;
  assert.equal(await evaluate(`document.querySelector('[data-chopper] button[title^="Play one slice"]').getAttribute('aria-pressed')`), 'true', 'chop mode is on');

  // the slices go onto a new drum track's pads
  await click('Slices to drum pads', `document.querySelector('[data-chopper]')`);
  await until(`[...document.querySelectorAll('input[aria-label="Track name"]')].some(i => i.value === 'four-hits pads')`, 50);
  const saved = await evaluate(`(async () => {
    document.querySelector('button[title^="Save"]').click();
    await new Promise(r => setTimeout(r, 1200));
    const db = await new Promise((res, rej) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const p = await new Promise((res, rej) => { const r = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close();
    const pads = p.data.tracks.find(t => t.name === 'four-hits pads');
    const sampler = p.data.tracks.find(t => t.sampler?.name === 'four-hits');
    return { pads: Object.entries(pads.kit.samples).map(([row, s]) => [row, +s.start.toFixed(3), +s.end.toFixed(3)]), hits: Object.values(pads.regions[0].pattern.rows).filter(r => r.some(Boolean)).length, chop: sampler.sampler.chop, slices: sampler.sampler.slices.length };
  })()`);
  assert.equal(saved.pads.length, 4, `four pads: ${JSON.stringify(saved.pads)}`);
  assert.ok(saved.pads.every(([, a, b], i, all) => b > a && (i === 0 || Math.abs(a - all[i - 1][2]) < 1e-6)), 'pads hold consecutive slices');
  assert.ok(saved.chop && saved.slices === 3 && saved.hits === 4, `saved with the song: ${JSON.stringify(saved)}`);
  result.pads = saved.pads;

  // save that kit, then load it into another drum track
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on four-hits pads')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await until(`document.querySelector('[data-saved-sounds="kit"]')`, 50);
  await click('Save kit', `document.querySelector('[data-saved-sounds="kit"]')`);
  await evaluate(`(() => { const i = document.querySelector('[data-saved-sounds="kit"] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Chopped Loop Kit'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await click('Save', `document.querySelector('[data-saved-sounds="kit"]')`);
  await until(`[...document.querySelectorAll('[data-saved-sounds="kit"] option')].some(o => o.value === 'Chopped Loop Kit')`, 30);
  // the starter's own drum track gets the saved kit
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Beat')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await until(`[...document.querySelectorAll('[data-saved-sounds="kit"] option')].some(o => o.value === 'Chopped Loop Kit')`, 50);
  await evaluate(`(() => { const s = document.querySelector('[data-saved-sounds="kit"] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Chopped Loop Kit'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.body.textContent.includes('Chopped Loop Kit') && /Loaded/.test(document.body.textContent)`, 30);
  result.savedKit = 'saved, then loaded into the Beat track';
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
