// Real screenshots of the packaged app for the release materials (docs/release-materials/
// screenshots/). The app is driven over CDP and each picture is Chromium's own capture of the
// window: nothing is drawn or edited afterwards. The song on screen is a small project made
// here for the pictures only (a few tracks and notes); it is not shipped with Velstave.
//   node scripts/capture-screenshots-app.mjs [exe]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { createProject, createTrack, midiRegion, drumRegion, emptyPattern, uid } from '../src/studio/model.js';
import { SYNTH_PRESETS } from '../src/audio/instruments.js';
import { nativeInstance } from '../src/audio/nativeEffects.js';
import { packProject } from '../src/studio/projectFile.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs', 'release-materials', 'screenshots');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-shots-'));

// the screenshot session: an empty project with a few parts a beginner might make
const p = createProject('My Session');
p.bpm = 96;
const keys = createTrack('midi', 0); keys.name = 'Keys'; keys.synth = { ...SYNTH_PRESETS['Electric Piano (Rhodes)'], presetName: 'Electric Piano (Rhodes)' };
const kr = midiRegion(0, 4); kr.name = 'Chords';
[[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]].forEach((ch, i) => ch.forEach((n) => kr.notes.push({ id: uid('n'), pitch: n, start: i * 4, length: 3.5, velocity: 0.7 })));
keys.regions.push(kr);
keys.plugins = [nativeInstance('spectrum-eq'), nativeInstance('plate-reverb')];
const bass = createTrack('midi', 1); bass.name = 'Bass'; bass.synth = { ...SYNTH_PRESETS['Warm Sub Bass'], presetName: 'Warm Sub Bass' };
const br = midiRegion(0, 4); br.name = 'Bass line';
[45, 41, 43, 40].forEach((n, i) => { br.notes.push({ id: uid('n'), pitch: n, start: i * 4, length: 1.5, velocity: 0.8 }, { id: uid('n'), pitch: n, start: i * 4 + 2.5, length: 1, velocity: 0.7 }); });
bass.regions.push(br);
bass.plugins = [nativeInstance('tape-saturation')];
const drums = createTrack('drums', 2); drums.name = 'Drums';
const dr = drumRegion(0, 4); dr.length = 16; dr.pattern = emptyPattern(16);
[0, 6, 10].forEach((s) => (dr.pattern.rows.kick[s] = 0.9)); [4, 12].forEach((s) => (dr.pattern.rows.snare[s] = 0.8)); for (let s = 0; s < 16; s += 2) dr.pattern.rows.hat[s] = 0.5;
drums.regions.push(dr);
p.tracks = [keys, bass, drums];
const { bytes } = await packProject(p, { getAudio: async () => null, getPluginAsset: async () => null, appVersion: 'screenshots' });
const file = path.join(work, 'My Session.velstave');
writeFileSync(file, bytes);

const app = await openApp({ exe: process.argv[2] || defaultExe, work, visible: true, extraArgs: [file] });
const { evaluate, until, command, close } = app;
const shot = async (name) => {
  await delay(500);
  const { data } = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`wrote ${name}.png`);
};
const clickText = (text) => evaluate(`(() => { const b = [...document.querySelectorAll('button, [role="tab"]')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (b) b.click(); return !!b; })()`);
try {
  await command('Emulation.setDeviceMetricsOverride', { width: 1600, height: 960, deviceScaleFactor: 1, mobile: false });
  await until(`document.querySelector('header input')?.value === 'My Session'`, 150);
  await delay(1500);
  await shot('01-studio-timeline');
  // the start chooser (the automated test profile also stored the test-only song: remove it, a
  // person's Velstave never has it)
  await evaluate(`(async () => { const db = await new Promise((res) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); }); const all = await new Promise((res) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result); }); const tx = db.transaction('projects', 'readwrite'); for (const x of all) { const pr = x.data || x; if (pr.name === 'Test fixture') tx.objectStore('projects').delete(x.id || pr.id); } await new Promise((res) => (tx.oncomplete = res)); })()`);
  await evaluate(`localStorage.removeItem('slatewave:skip-start'); location.reload()`);
  await until(`!!document.querySelector('[role="dialog"][aria-label="Start"]')`, 150);
  await shot('02-start-chooser');
  await evaluate(`document.querySelector('[role="dialog"][aria-label="Start"] button[aria-label="Close"]').click()`);
  await delay(800);
  // effects rack with a plugin editor and the explanation panel
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(e => e.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  await clickText('Effects');
  await until(`!!document.querySelector('[data-rack-strip]')`, 30);
  await evaluate(`document.querySelector('[data-sound-explainer-toggle]')?.click()`);
  await shot('03-effects-and-plugin-editor');
  // piano roll: double-click the chords clip
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(e => e.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await delay(800);
  await shot('04-piano-roll');
  // drum sequencer
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(e => e.getAttribute('aria-label')?.endsWith(' on Drums')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await delay(800);
  await shot('05-drum-sequencer');
  // mixer
  await clickText('Mixer');
  await delay(800);
  await shot('06-mixer');
  // export dialog
  await evaluate(`document.querySelector('button[title^="Bounce the song"]')?.click()`);
  await until(`!!document.querySelector('[role="dialog"][aria-label="Export audio"]')`, 30);
  await shot('07-export');
  await evaluate(`document.querySelector('[role="dialog"] button[aria-label="Close"]')?.click()`);
  await delay(400);
  // settings
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`!!document.querySelector('[role="radiogroup"][aria-label="Interface size"]')`, 30);
  await shot('08-settings');
} finally {
  await close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
