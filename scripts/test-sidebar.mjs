// The approved layout in the packaged app: start window over the blurred studio,
// studio left/centre, sidebar right with five horizontal tabs (one visible at a
// time), a player that stays beneath every tab, and the tabs doing real work.
//   node scripts/test-sidebar.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const mouse = (type, x, y) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0 });
const clickText = (text, scope = 'document') => evaluate(`[...${scope}.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)})).click()`);
// the rack shows one editor at a time: open a plugin's by clicking its card
const openEditor = async (type) => {
  await evaluate(`(() => { const c = document.querySelector('[data-rack-card][data-plugin-type="${type}"]'); c.scrollIntoView({ inline: 'center' }); c.click(); })()`);
  await until(`document.querySelector('[data-native-editor="${type}"]')`, 50);
};
const result = {};

// a 100 BPM kick pattern over an A minor chord, as a WAV for the Analyze tab
function wav() {
  const rate = 44100, secs = 12, n = rate * secs, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  const beat = (60 / 100) * rate;
  for (let i = 0; i < n; i++) {
    const t = i / rate, k = i % beat;
    let v = 0;
    for (const m of [57, 60, 64, 45]) v += 0.06 * Math.sin(2 * Math.PI * 440 * 2 ** ((m - 69) / 12) * t);
    v += 0.6 * Math.exp(-k / 400) * Math.sin(2 * Math.PI * 60 * (k / rate));
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 30000), 44 + i * 2);
  }
  return b.toString('base64');
}

try {
  // ---- start window ----
  await evaluate(`localStorage.removeItem('slatewave:skip-start')`);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('[role="dialog"][aria-label="Start"]')`);
  const start = await evaluate(`(() => { const d = document.querySelector('[role="dialog"][aria-label="Start"]').getBoundingClientRect(); const backdrop = getComputedStyle(document.querySelector('[role="dialog"][aria-label="Start"]').parentElement).backdropFilter; return { w: d.width, h: d.height, vw: innerWidth, vh: innerHeight, backdrop, studioBehind: !!document.querySelector('button[aria-label="Play"]') }; })()`);
  assert.ok(start.w < start.vw * 0.6 && start.h < start.vh, 'start window is smaller than the app');
  assert.ok(/blur/.test(start.backdrop) && start.studioBehind, 'studio is visible, blurred, behind it');
  await clickText('New Empty Project', `document.querySelector('[role="dialog"][aria-label="Start"]')`);
  await until(`!document.querySelector('[role="dialog"][aria-label="Start"]')`);
  assert.equal(await evaluate(`document.querySelectorAll('input[aria-label="Track name"]').length`), 0, 'New project is a clean studio');
  result.startWindow = start;

  // ---- layout ----
  const layout = await evaluate(`(() => {
    const side = document.querySelector('aside[aria-label="Sidebar"]').getBoundingClientRect();
    const tl = document.querySelector('[data-timeline-scroller]').getBoundingClientRect();
    const tabs = [...document.querySelectorAll('[role="tablist"][aria-label="Sidebar sections"] [role="tab"]')].map(t => ({ name: t.textContent.trim(), top: Math.round(t.getBoundingClientRect().top) }));
    return { sideLeft: side.left, sideRight: side.right, vw: innerWidth, timelineRight: tl.right, tabs };
  })()`);
  assert.ok(layout.sideRight >= layout.vw - 1 && layout.sideLeft >= layout.timelineRight - 2, 'sidebar is on the right of the studio');
  assert.deepEqual(layout.tabs.map((t) => t.name), ['Discover', 'Plugins', 'Projects', 'Master', 'Analyze'], 'five tabs');
  assert.equal(new Set(layout.tabs.map((t) => t.top)).size, 1, 'tabs are horizontal (one row)');
  for (const name of ['Discover', 'Plugins', 'Projects', 'Master', 'Analyze']) {
    await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === ${JSON.stringify(name)}).click()`);
    await until(`document.querySelectorAll('aside [role="tabpanel"]').length === 1 && document.querySelector('aside [role="tabpanel"]').getAttribute('aria-label') === ${JSON.stringify(name)}`, 30);
    assert.ok(await evaluate(`!!document.querySelector('aside section[aria-label="Music player"]')`), `player stays under ${name}`);
  }
  result.layout = { tabs: layout.tabs.length, onePanelAtATime: true, playerPersistent: true };

  // ---- Plugins: add a real effect to a selected track ----
  await clickText('+ Audio');
  await until(`document.querySelectorAll('input[aria-label="Track name"]').length === 1`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes('Chorus / Doubler'))`);
  await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes('Chorus / Doubler')).querySelector('[data-add-plugin]').click()`);
  await until(`/Added “Chorus \\/ Doubler”/.test(document.body.textContent)`, 30);
  await evaluate(`(() => { const i = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'walkie'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`document.querySelectorAll('ul[aria-label="Plugin library"] > li').length === 1`, 30);
  // the built-in effects: added from the library, each with its own editor
  await evaluate(`(() => { const i = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'built-in'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`document.querySelectorAll('ul[aria-label="Plugin library"] > li').length === 34`, 30);
  for (const n of ['Spectrum EQ', 'Peak Catcher', 'Soft S']) {
    await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
    await delay(150);
  }
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  for (const type of ['peak-catcher', 'soft-s', 'spectrum-eq']) await openEditor(type);
  await evaluate(`document.querySelector('[aria-label="EQ band 3"]').scrollIntoView({ block: 'center', inline: 'center' })`);
  await delay(200);
  const band = await evaluate(`(() => { const c = document.querySelector('[aria-label="EQ band 3"]'); const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, f: Number(c.getAttribute('aria-valuenow')), d: document.querySelector('[data-eq-curve]').getAttribute('d') }; })()`);
  await mouse('mousePressed', band.x, band.y);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', band.x + i * 12, band.y - i * 6);
  await mouse('mouseReleased', band.x + 72, band.y - 36);
  await delay(200);
  const after = await evaluate(`({ f: Number(document.querySelector('[aria-label="EQ band 3"]').getAttribute('aria-valuenow')), d: document.querySelector('[data-eq-curve]').getAttribute('d') })`);
  assert.ok(after.f > band.f * 1.3, `dragging the EQ point raised its frequency (${band.f} -> ${after.f})`);
  assert.notEqual(after.d, band.d, 'the EQ curve changed with it');
  result.plugins = { library: 'Chorus / Doubler added; search filters', native: 'Spectrum EQ, Peak Catcher, Soft S editors shown', eqDrag: `${band.f} Hz -> ${after.f} Hz` };

  // ---- Projects: a version ----
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Projects').click()`);
  await until(`[...document.querySelectorAll('aside button')].some(b => b.textContent.includes('Save version'))`);
  await clickText('Save version', `document.querySelector('aside')`);
  await until(`document.querySelectorAll('ol[aria-label="Version history"] > li').length >= 1 && /Restore/.test(document.querySelector('ol[aria-label="Version history"]').textContent)`, 50);
  result.versions = await evaluate(`document.querySelectorAll('ol[aria-label="Version history"] > li').length`);

  // ---- Master ----
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Master').click()`);
  await until(`[...document.querySelectorAll('aside button')].some(b => /Mastering (on|off)/.test(b.textContent))`);
  await clickText('Mastering off', `document.querySelector('aside')`);
  await until(`[...document.querySelectorAll('aside button')].some(b => b.textContent.startsWith('Mastering on') && b.getAttribute('aria-pressed') === 'true')`, 30);
  await evaluate(`(() => { const s = document.querySelector('aside select[aria-label="Mastering preset"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Warm lo-fi'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('aside input[aria-label="Saturation"]').value === '0.25'`, 30);
  result.master = 'on, Warm lo-fi preset applied';

  // ---- Analyze (file chooser answered with a generated WAV) ----
  await evaluate(`(() => { const bytes = Uint8Array.from(atob('${wav()}'), c => c.charCodeAt(0)); window.__nextFile = new File([bytes], 'test-100bpm-am.wav', { type: 'audio/wav' });
    const orig = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file' && window.__nextFile) { const dt = new DataTransfer(); dt.items.add(window.__nextFile); this.files = dt.files; this.dispatchEvent(new Event('change')); return; } return orig.call(this); }; })()`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Analyze').click()`);
  await until(`[...document.querySelectorAll('aside button')].some(b => b.textContent.includes('Analyze an audio file'))`);
  await clickText('Analyze an audio file', `document.querySelector('aside')`);
  await until(`document.querySelector('aside [data-result="tempo"]')`, 200);
  const analysis = await evaluate(`({ tempo: document.querySelector('aside [data-result="tempo"]').textContent, key: document.querySelector('aside [data-result="key"]').textContent, lufs: document.querySelector('aside [data-result="lufs"]').textContent })`);
  assert.match(analysis.tempo, /^(99|99\.5|100|100\.5|101) BPM/, `tempo read as ${analysis.tempo}`);
  assert.match(analysis.key, /^A minor/, `key read as ${analysis.key}`);
  await clickText('Play in player', `document.querySelector('aside')`);
  await until(`document.querySelector('[data-player-title]')?.textContent === 'test-100bpm-am'`, 50);
  // the player keeps playing across tab changes
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Discover').click()`);
  assert.equal(await evaluate(`document.querySelector('[data-player-title]')?.textContent`), 'test-100bpm-am', 'player survives switching tabs');
  result.analyze = analysis;

  // ---- resize, collapse, persistence ----
  const edge = await evaluate(`(() => { const r = document.querySelector('aside [role="separator"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200, w: document.querySelector('aside').getBoundingClientRect().width }; })()`);
  await mouse('mousePressed', edge.x, edge.y);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', edge.x - i * 10, edge.y);
  await mouse('mouseReleased', edge.x - 80, edge.y);
  await delay(200);
  const wider = await evaluate(`document.querySelector('aside').getBoundingClientRect().width`);
  assert.ok(wider > edge.w + 40, `sidebar widened by dragging its edge (${edge.w} -> ${wider})`);
  await evaluate(`document.querySelector('aside button[aria-label="Collapse sidebar"]').click()`);
  await until(`document.querySelector('aside[data-sidebar="collapsed"]')`);
  await evaluate(`document.querySelector('aside button[aria-label="Open sidebar"]').click()`);
  await until(`document.querySelector('aside[data-sidebar="open"]')`);
  await evaluate(`localStorage.setItem('slatewave:skip-start', '1')`);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('aside[data-sidebar="open"]')`);
  const kept = await evaluate(`document.querySelector('aside').getBoundingClientRect().width`);
  assert.ok(Math.abs(kept - wider) < 2, `width remembered after reload (${kept})`);
  result.resize = { from: edge.w, to: wider, remembered: kept };
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
