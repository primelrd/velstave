// The 1.2 additions in the packaged app with real mouse and keyboard input:
// Dark Monochrome by default; piano-roll box selection, group drag, Ctrl+D,
// Delete, undo; the right-click setting; Velstave's vocal chain (Pitch Glide
// on a flat sung note reports and corrects it while the song plays), the
// dynamics editors; plugin personalization (name, colour, icon, user preset,
// A/B, reset) saved with the song.
//   node scripts/test-vocal-chain.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const mouse = (type, x, y, extra = {}) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0, ...extra });
const drag = async (from, to, steps = 10) => {
  await mouse('mousePressed', from.x, from.y);
  for (let i = 1; i <= steps; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  await mouse('mouseReleased', to.x, to.y);
  await delay(150);
};
const press = async (key, code, modifiers = 0, vk) => {
  for (const type of ['keyDown', 'keyUp']) await command('Input.dispatchKeyEvent', { type, key, code, modifiers, windowsVirtualKeyCode: vk ?? key.toUpperCase().charCodeAt(0) });
  await delay(120);
};
const setValue = (sel, value) => evaluate(`(() => { const el = ${sel}; const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
const card = (type) => `document.querySelector('[data-plugin-card="${type}"]')`;
const notes = () => evaluate(`[...document.querySelectorAll('[data-note-id]')].map(n => n.getAttribute('aria-label'))`);
// the rack shows one editor at a time: open a plugin's by clicking its card
const openEditor = async (type) => {
  await evaluate(`(() => { const c = document.querySelector('[data-rack-card][data-plugin-type="${type}"]'); c.scrollIntoView({ inline: 'center' }); c.click(); })()`);
  await until(`document.querySelector('[data-native-editor="${type}"]')`, 50);
};
const result = {};

/** A sung "ah" on A3 but 35 cents flat, 4 s, as a WAV. */
function flatVowel() {
  const rate = 44100, n = rate * 4, f0 = 220 * 2 ** (-35 / 1200);
  const src = new Float32Array(n), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) { ph += f0 / rate; if (ph >= 1) { ph -= 1; src[i] = 1; } }
  for (const [fc, bw, g] of [[700, 110, 1], [1220, 120, 0.5], [2600, 160, 0.25]]) {
    const r = Math.exp(-Math.PI * bw / rate), a1 = -2 * r * Math.cos(2 * Math.PI * fc / rate), a2 = r * r;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = (1 - r) * src[i] * g - a1 * y1 - a2 * y2; out[i] += y; y2 = y1; y1 = y; }
  }
  const pk = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round((out[i] / pk) * 0.5 * 32767), 44 + i * 2);
  return b.toString('base64');
}


/** A sung melody: A3, C4, E4 (half a second each), as a WAV. */
function melodyWav() {
  const rate = 44100, n = Math.round(2.4 * rate);
  const melody = [[57, 0.2, 0.8], [60, 0.9, 1.4], [64, 1.6, 2.1]];
  const src = new Float32Array(n), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, m = melody.find(([, a, b]) => t >= a && t < b);
    if (!m) { ph = 0; continue; }
    ph += 440 * 2 ** ((m[0] - 69) / 12) / rate;
    if (ph >= 1) { ph -= 1; src[i] = 1; }
  }
  for (const [fc, bw, g] of [[700, 110, 1], [1220, 120, 0.5], [2600, 160, 0.25]]) {
    const r = Math.exp(-Math.PI * bw / rate), a1 = -2 * r * Math.cos(2 * Math.PI * fc / rate), a2 = r * r;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = (1 - r) * src[i] * g - a1 * y1 - a2 * y2; out[i] += y; y2 = y1; y1 = y; }
  }
  const pk = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round((out[i] / pk) * 0.5 * 32767), 44 + i * 2);
  return b.toString('base64');
}

try {
  // ---- Dark Monochrome is the default ----
  const deck = await evaluate(`[...document.querySelectorAll('[style]')].map(e => e.style.getPropertyValue('--color-deck')).find(Boolean)`);
  assert.equal(deck.toUpperCase(), '#0B0B0C', `default theme is Dark Monochrome (deck ${deck})`);
  result.defaultTheme = 'Dark Monochrome';

  // ---- piano roll: box select, group drag, duplicate, delete, undo ----
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await until(`document.querySelector('[aria-label="MIDI note grid"]') && document.querySelectorAll('[data-note-id]').length > 2`);
  const before = await notes();
  await evaluate(`[...document.querySelectorAll('[role="group"][aria-label="Piano roll tool"] button')].find(b => b.textContent.includes('Select')).click()`);
  const box = await evaluate(`(() => { const rs = [...document.querySelectorAll('[data-note-id]')].map(n => n.getBoundingClientRect()); const g = document.querySelector('[aria-label="MIDI note grid"]').getBoundingClientRect();
    const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
    return { from: { x: Math.max(g.left + 2, l - 6), y: t - 6 }, to: { x: r + 6, y: b + 6 } }; })()`);
  await drag(box.from, box.to);
  const selected = await evaluate(`document.querySelectorAll('[data-note-id][aria-pressed="true"]').length`);
  assert.equal(selected, before.length, `box selected every note (${selected}/${before.length})`);
  // drag one selected note up two rows: all move together
  const n0 = await evaluate(`(() => { const el = document.querySelector('[data-note-id][aria-pressed="true"]'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + Math.min(8, r.width / 3), y: r.top + r.height / 2 }; })()`);
  await drag(n0, { x: n0.x, y: n0.y - 28 });
  const moved = await notes();
  const pitchOf = (label) => label.split(',')[0];
  assert.equal(moved.length, before.length);
  assert.ok(moved.every((l, i) => pitchOf(l) !== pitchOf(before[i])), `every selected note moved: ${before.slice(0, 3)} -> ${moved.slice(0, 3)}`);
  await press('d', 'KeyD', 2);
  await until(`document.querySelectorAll('[data-note-id]').length === ${before.length * 2}`, 30);
  await press('Delete', 'Delete', 0, 46);
  await until(`document.querySelectorAll('[data-note-id]').length === ${before.length}`, 30);
  await press('z', 'KeyZ', 2);
  await until(`document.querySelectorAll('[data-note-id]').length === ${before.length * 2}`, 30);
  result.pianoRoll = { boxSelected: selected, groupMoved: true, duplicated: before.length, deletedAndUndone: true };
  // right-click: with "menu" chosen a note opens its menu instead of being erased
  await evaluate(`localStorage.setItem('slatewave:edit', JSON.stringify({ rightClick: 'none', pianoTool: 'draw' }))`);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]')`);
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await until(`document.querySelectorAll('[data-note-id]').length > 2`);
  const count = await evaluate(`document.querySelectorAll('[data-note-id]').length`);
  const nr = await evaluate(`(() => { const r = document.querySelector('[data-note-id]').getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height / 2 }; })()`);
  await mouse('mousePressed', nr.x, nr.y, { button: 'right', buttons: 2 });
  await mouse('mouseReleased', nr.x, nr.y, { button: 'right' });
  await until(`document.querySelector('[role="menu"][aria-label="Note menu"]')`, 30);
  assert.equal(await evaluate(`document.querySelectorAll('[data-note-id]').length`), count, 'right-click with the menu setting did not erase');
  result.rightClickSetting = 'menu opens, nothing erased';
  await evaluate(`localStorage.setItem('slatewave:edit', JSON.stringify({ rightClick: 'notes', pianoTool: 'draw' }))`);

  // ---- vocal chain on a flat sung note ----
  await evaluate(`(() => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(flatVowel())}), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'flat-vocal.wav', { type: 'audio/wav' }));
    const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`[...document.querySelectorAll('input[aria-label="Track name"]')].some(e => e.value === 'flat-vocal')`, 100);
  // select the vocal track by pressing its lane, then add the chain from the Plugins tab
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  await setValue(`document.querySelector('aside input[aria-label="Search plugins"]')`, 'built-in');
  await until(`document.querySelectorAll('ul[aria-label="Plugin library"] > li').length === 34`, 30);
  for (const n of ['Pitch Glide', 'Voice Motion', 'Band Control', 'Mix Glue', 'Velvet Level']) {
    await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
    await delay(200);
  }
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  for (const type of ['voice-motion', 'band-control', 'mix-glue', 'velvet-level', 'pitch-glide']) await openEditor(type);
  const onVocal = await evaluate(`[...document.querySelectorAll('[data-rack-card][data-plugin-type]')].map(c => c.dataset.pluginType)`);
  result.editors = onVocal;
  // Voice Motion off for the measurement; Pitch Glide to A minor, robotic
  await evaluate(`document.querySelector('[data-rack-card][data-plugin-type="voice-motion"] button[aria-pressed]').click()`);
  await setValue(`${card('pitch-glide')}.querySelector('select[aria-label="Key"]')`, '9');
  await setValue(`${card('pitch-glide')}.querySelector('select[aria-label="Scale"]')`, '2');
  await evaluate(`[...${card('pitch-glide')}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Robotic').click()`);
  // solo the vocal and play from the start
  await evaluate(`document.querySelector('[data-transport-stop]')?.click()`);
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`document.querySelector('[data-native-editor="pitch-glide"] [data-pitch-readout]')?.dataset.inHz`, 150);
  await delay(1200);
  const heard = await evaluate(`({ ...document.querySelector('[data-native-editor="pitch-glide"] [data-pitch-readout]').dataset })`);
  await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
  const inCents = 1200 * Math.log2(Number(heard.inHz) / 220);
  assert.ok(Math.abs(inCents + 35) < 10, `Pitch Glide heard the flat note: ${heard.inHz} Hz (${inCents.toFixed(1)} cents)`);
  assert.ok(Math.abs(Number(heard.outMidi) - 57) < 0.1, `and sends it out on A3: midi ${heard.outMidi}`);
  result.pitchGlideLive = { heardHz: +Number(heard.inHz).toFixed(1), heardCents: +inCents.toFixed(1), outMidi: +Number(heard.outMidi).toFixed(2) };

  // ---- personalization on Pitch Glide ----
  const pg = card('pitch-glide');
  await evaluate(`[...${pg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Customise').click()`);
  await until(`${pg}.querySelector('[data-customise-panel]')`);
  await setValue(`${pg}.querySelector('input[aria-label="Plugin name"]')`, 'Lead Tune');
  await setValue(`${pg}.querySelector('input[aria-label="Plugin colour"]')`, '#c9849a');
  await evaluate(`${pg}.querySelector('button[aria-label="Icon 🎤"]').click()`);
  await until(`${pg}.querySelector('[data-plugin-title]').textContent === 'Lead Tune' && ${pg}.querySelector('[data-plugin-icon="🎤"]')`, 30);
  // save a user preset
  await evaluate(`[...${pg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save').click()`);
  await setValue(`${pg}.querySelector('input[aria-label="New preset name"]')`, 'My Lead');
  await evaluate(`[...${pg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save preset').click()`);
  await until(`[...${pg}.querySelectorAll('select[aria-label="Preset"] option')].some(o => o.value === 'u:My Lead')`, 30);
  // A/B: B gets a built-in preset, A keeps robotic
  await evaluate(`[...${pg}.querySelectorAll('[aria-label="Compare settings A and B"] button')].find(b => b.textContent === 'B').click()`);
  await setValue(`${pg}.querySelector('select[aria-label="Preset"]')`, 'b:Gentle Touch');
  await until(`[...${pg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Natural')?.getAttribute('aria-pressed') === 'true'`, 30);
  await evaluate(`[...${pg}.querySelectorAll('[aria-label="Compare settings A and B"] button')].find(b => b.textContent === 'A').click()`);
  await until(`[...${pg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Robotic')?.getAttribute('aria-pressed') === 'true'`, 30);
  result.abCompare = 'B = Gentle Touch (natural), A = robotic, switching restores each';
  // the song keeps all of it
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1200);
  const saved = await evaluate(`(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const p = await new Promise((res, rej) => { const r = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close();
    const inst = p.data.tracks.flatMap(t => t.plugins || []).find(x => x.nativeType === 'pitch-glide');
    return { label: inst.label, color: inst.color, icon: inst.icon, ab: inst.ab?.active, bNatural: inst.ab?.B?.natural, natural: inst.params.natural, key: inst.params.key, scale: inst.params.scale };
  })()`);
  assert.deepEqual({ label: saved.label, color: saved.color, icon: saved.icon, ab: saved.ab, key: saved.key, scale: saved.scale, natural: saved.natural }, { label: 'Lead Tune', color: '#c9849a', icon: '🎤', ab: 'A', key: 9, scale: 2, natural: 0 }, `saved with the song: ${JSON.stringify(saved)}`);
  assert.equal(saved.bNatural, 1, 'slot B kept its own settings');
  // reset goes back to defaults
  await evaluate(`[...${pg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Reset').click()`);
  await until(`${pg}.querySelector('select[aria-label="Key"]').value === '0'`, 30);
  result.personalization = { ...saved, presetSaved: 'My Lead', reset: true };

  // ---- Note Sculpt on a three-note melody ----
  await evaluate(`(() => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(melodyWav())}), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'melody.wav', { type: 'audio/wav' }));
    const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`[...document.querySelectorAll('[role="button"]')].some(el => el.getAttribute('aria-label')?.endsWith(' on melody'))`, 100);
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on melody')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await until(`[...document.querySelectorAll('[role="tablist"][aria-label="Audio clip editor"] [role="tab"]')].some(t => t.textContent === 'Note Sculpt')`, 50);
  await evaluate(`[...document.querySelectorAll('[role="tablist"][aria-label="Audio clip editor"] [role="tab"]')].find(t => t.textContent === 'Note Sculpt').click()`);
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Find the notes'))`, 50);
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Find the notes')).click()`);
  await until(`document.querySelector('[data-note-count="3"]')`, 150);
  const found = await evaluate(`[...document.querySelectorAll('[data-sculpt-note]')].map(n => n.getAttribute('aria-label'))`);
  assert.deepEqual(found.map((l) => l.split(' ')[1]), ['A3', 'C4', 'E4'], `notes found: ${found}`);
  // drag the C4 up two semitones with the mouse
  const c4 = await evaluate(`(() => { const el = document.querySelectorAll('[data-sculpt-note]')[1]; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); const svg = el.ownerSVGElement; const rows = Number(svg.getAttribute('height')) / (svg.querySelectorAll('g > rect').length - 1); return { x: r.left + r.width / 2, y: r.top + r.height / 2, row: rows * svg.getBoundingClientRect().height / Number(svg.getAttribute('height')) }; })()`);
  await drag({ x: c4.x, y: c4.y }, { x: c4.x, y: c4.y - c4.row * 2 });
  await until(`document.querySelectorAll('[data-sculpt-note]')[1].getAttribute('aria-label').startsWith('Note D4')`, 30);
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply edits').click()`);
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Applied')`, 200);
  const region = async () => evaluate(`(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const p = await new Promise((res, rej) => { const r = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const audio = await new Promise((res, rej) => { const r = db.transaction('audio').objectStore('audio').getAllKeys(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close();
    const rg = p.data.tracks.find(t => t.name === 'melody').regions[0];
    return { bufferId: rg.bufferId, sourceId: rg.sculpt.sourceId, renderedId: rg.sculpt.renderedId, shift: rg.sculpt.notes[1].shift, stored: [rg.sculpt.sourceId, rg.sculpt.renderedId].every(id => audio.includes(id)) };
  })()`);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1200);
  const after = await region();
  assert.ok(after.bufferId === after.renderedId && after.sourceId !== after.renderedId && after.stored, `the clip plays the new take and both takes are kept: ${JSON.stringify(after)}`);
  assert.ok(Math.abs(after.shift - 2) < 0.05, `the edit is saved with the song: ${after.shift}`);
  await evaluate(`[...document.querySelectorAll('[aria-label="Before or after"] button')].find(b => b.textContent === 'Before').click()`);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1200);
  const original = await region();
  assert.equal(original.bufferId, original.sourceId, 'Before switches back to the original take');
  // double-click the A3 two thirds along: it becomes two A3 notes; J joins them back
  await evaluate(`(() => { const el = document.querySelectorAll('[data-sculpt-note]')[0]; const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + r.width * 0.66, clientY: r.top + r.height / 2 })); })()`);
  await until(`document.querySelector('[data-note-count="4"]')`, 30);
  const halves = await evaluate(`[...document.querySelectorAll('[data-sculpt-note]')].map(n => n.getAttribute('aria-label'))`);
  assert.deepEqual(halves.slice(0, 2).map((l) => l.split(' ')[1]), ['A3', 'A3'], `split: ${halves}`);
  await evaluate(`(() => { const el = document.querySelectorAll('[data-sculpt-note]')[0]; el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true })); })()`);
  await until(`document.querySelector('[data-note-count="3"]')`, 30);
  result.noteSculpt = { found: found.length, dragged: 'C4 -> D4', applied: true, beforeAfter: true, split: halves.slice(0, 2), joined: true };


  // ---- lyric bubbles on the melody clip ----
  await evaluate(`[...document.querySelectorAll('[role="tablist"][aria-label="Audio clip editor"] [role="tab"]')].find(t => t.textContent === 'Lyrics').click()`);
  await until(`document.querySelector('[data-lyrics-panel]')`, 30);
  for (const [i, words] of [[0, 'hold on'], [1, 'to the night']]) {
    await evaluate(`[...document.querySelectorAll('[data-lyrics-panel] button')].find(b => b.textContent.includes('Add a line')).click()`);
    await until(`document.querySelectorAll('[data-lyrics-panel] input[aria-label="Lyric line"]').length === ${i + 1}`, 30);
    // the new (empty) line, wherever the list sorted it
    const row = `[...document.querySelectorAll('[data-lyrics-panel] li')].find(li => li.querySelector('input[aria-label="Lyric line"]').value === '')`;
    await setValue(`${row}.querySelector('input[aria-label="Lyric line"]')`, words);
    const filled = `[...document.querySelectorAll('[data-lyrics-panel] li')].find(li => li.querySelector('input[aria-label="Lyric line"]').value === ${JSON.stringify(words)})`;
    await setValue(`${filled}.querySelector('select[aria-label="Singer"]')`, String(i));
    await setValue(`${filled}.querySelector('input[aria-label="Lyric time"]')`, String(0.2 + i * 0.7));
  }
  await until(`document.querySelectorAll('[data-lyric]').length === 2`, 30);
  const bubbles = await evaluate(`[...document.querySelectorAll('[data-lyric]')].map(b => ({ text: b.textContent, bg: b.style.background, x: b.getBoundingClientRect().left, h: b.getBoundingClientRect().height }))`);
  assert.deepEqual(bubbles.map((b) => b.text), ['hold on', 'to the night']);
  assert.ok(bubbles[0].bg.includes('--color-lyric-1') && bubbles[1].bg.includes('--color-lyric-2'), `singers get their own colours: ${bubbles.map((b) => b.bg)}`);
  assert.ok(bubbles.every((b) => b.h < 32), 'bubbles are compact');
  // drag the second bubble later with the mouse
  const bub = await evaluate(`(() => { const el = document.querySelectorAll('[data-lyric]')[1]; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await drag(bub, { x: bub.x + 40, y: bub.y });
  const times = await evaluate(`[...document.querySelectorAll('[data-lyrics-panel] input[aria-label="Lyric time"]')].map(i => Number(i.value))`);
  assert.ok(times[1] > 0.95, `dragging the bubble retimed the line: ${times}`);
  await evaluate(`[...document.querySelectorAll('[data-lyrics-panel] input[type="checkbox"]')][0].click()`);
  await until(`document.querySelectorAll('[data-lyric]').length === 0`, 30);
  await evaluate(`[...document.querySelectorAll('[data-lyrics-panel] input[type="checkbox"]')][0].click()`);
  await until(`document.querySelectorAll('[data-lyric]').length === 2`, 30);
  result.lyrics = { bubbles: bubbles.length, retimedTo: times[1], showHide: true };

  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
