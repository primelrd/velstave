// Exercise the packaged desktop renderer and real IndexedDB with networking
// disabled. Runs the actual executable, with a hidden window and temporary data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { resolveAppPath } = require('../electron/protocol-path.cjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// SLATEWAVE_DEV=1 runs the freshly built studio (npm run build:studio) in the project's own Electron
const executable = process.argv[2] || (process.env.SLATEWAVE_DEV ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe') : path.join(root, 'release', 'win-unpacked', 'Velstave.exe'));
assert.ok(existsSync(executable), `Build the package first: ${executable}`);
const assetRoot = path.join(root, 'dist-app');
assert.equal(resolveAppPath(assetRoot, 'app://slatewave/assets/test.js'), path.join(assetRoot, 'assets', 'test.js'));
assert.equal(resolveAppPath(assetRoot, 'app://wrong/assets/test.js'), null);
assert.equal(resolveAppPath(assetRoot, 'app://slatewave/%2e%2e%2foutside.js'), null);
assert.equal(resolveAppPath(assetRoot, 'app://slatewave/%'), null);
assert.equal(resolveAppPath(assetRoot, 'app://slatewave/a%5cb.js'), null);

const profile = mkdtempSync(path.join(tmpdir(), 'slatewave-desktop-test-'));
const downloadPath = path.join(profile, 'downloads');
mkdirSync(downloadPath);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errors = [];
let pianoRollScrolled = 0;
let child;
let ws;
let nextId = 0;
let pending = new Map();
let logs = '';

function testTone() {
  const rate = 44100;
  const frames = rate / 2;
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 8000), 44 + i * 2);
  return wav;
}

async function importTone(selector, name) {
  await evaluate(`(() => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(testTone().toString('base64'))}), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], ${JSON.stringify(name)}, { type: 'audio/wav' }));
    const input = document.querySelector(${JSON.stringify(selector)});
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function storedProject() {
  return evaluate(`(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const project = await new Promise((resolve, reject) => { const r = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const audio = await new Promise((resolve, reject) => { const r = db.transaction('audio').objectStore('audio').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close(); return { project: project?.data, audio: audio.map(a => ({ id: a.id, name: a.name, size: a.blob.size })) };
  })()`);
}

async function launch() {
  const port = await new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(executable, [...(executable.endsWith('electron.exe') ? [root] : []), '--slatewave-smoke-test', `--user-data-dir=${profile}`, `--slatewave-test-dialog-dir=${profile}`, `--remote-debugging-port=${port}`, '--remote-allow-origins=http://localhost'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => { logs += chunk; });
  child.stderr.on('data', (chunk) => { logs += chunk; });
  let target;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error(`Desktop exited (${child.exitCode}): ${logs}`);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = targets.find((t) => t.type === 'page' && t.url.startsWith('app://slatewave/'));
      if (target) break;
    } catch { /* wait for Chromium's debugger */ }
    await delay(100);
  }
  assert.ok(target, `Desktop did not open the local studio: ${logs}`);
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = ({ data }) => {
    const event = JSON.parse(data);
    if (event.id && pending.has(event.id)) {
      const { resolve, reject } = pending.get(event.id);
      pending.delete(event.id);
      if (event.error) reject(new Error(JSON.stringify(event.error)));
      else resolve(event.result);
    }
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.text + ': ' + (event.params.exceptionDetails.exception?.description || ''));
  };
  await command('Runtime.enable');
  await command('Network.enable');
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath });
  await command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await evaluate(`localStorage.setItem('slatewave:skip-start', '1')`); // the start window has its own test
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('header input')`);
}

function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 30000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

async function until(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${expression}`);
}

async function close() {
  if (ws?.readyState === WebSocket.OPEN) {
    await evaluate('window.close()').catch(() => {});
    ws.close();
  }
  if (child && child.exitCode === null) {
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), delay(5000)]);
    if (child.exitCode === null) child.kill();
  }
}

async function clickText(text) {
  await evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!button) throw new Error('Missing button: ' + ${JSON.stringify(text)}); button.click(); })()`);
  await delay(80);
}

async function field(label, value) {
  await evaluate(`(() => { const el = document.querySelector('[aria-label=' + ${JSON.stringify(JSON.stringify(label))} + ']'); if (!el) throw new Error('Missing field: ' + ${JSON.stringify(label)}); const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await delay(80);
}

async function openClip(track) {
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on ' + ${JSON.stringify(track)})); if (!el) throw new Error('No clip on ' + ${JSON.stringify(track)}); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await delay(80);
}

async function key(key, code, down = true) {
  await command('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key, code, windowsVirtualKeyCode: key === 'Enter' ? 13 : key.toUpperCase().charCodeAt(0) });
  await delay(80);
}

async function readProject() {
  return evaluate(`(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('slatewave-studio'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const result = await new Promise((resolve, reject) => { const request = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); request.onsuccess = () => resolve(request.result?.data); request.onerror = () => reject(request.error); });
    db.close(); return result;
  })()`);
}

async function screenshot(name) {
  const result = await command('Page.captureScreenshot', { format: 'png' });
  const folder = path.join(root, 'test-results');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, name), Buffer.from(result.data, 'base64'));
}

try {
  await launch();
  await evaluate(`localStorage.setItem('slatewave:lang', 'en'); localStorage.setItem('slatewave:setup-done', '1')`);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]') && !document.querySelector('[role="dialog"]')`);
  assert.equal(await evaluate('navigator.onLine'), false);

  await openClip('Keys');
  await evaluate(`document.querySelector('button[title^="Play the selected instrument"]').click()`);
  await until(`document.querySelector('section[aria-label="Keyboard"] select[aria-label="Instrument patch"]')`);
  assert.equal(await evaluate(`document.querySelector('button[title^="Play the selected instrument"]').getAttribute('aria-pressed')`), 'true', 'Keys button enables typing and opens the keyboard dock');
  const requestedPatches = ['Grand Piano', 'Electric Piano (Rhodes)', 'Church/Jazz Organ', 'Warm Strings', 'Pluck Synth', 'Dreamy Pad', '808 Sub Bass', 'Synth Bass', 'Acoustic/Clean Guitar'];
  const patchNames = await evaluate(`[...document.querySelectorAll('select[aria-label="Instrument patch"] option')].map(o => o.textContent)`);
  for (const name of requestedPatches) assert.ok(patchNames.includes(name), `Requested patch appears in dock: ${name}`);
  await field('Instrument patch', 'Grand Piano');
  await until(`document.querySelector('[aria-label="Chord mode"]')`);
  await field('Keyboard velocity', '0.42');
  await field('Scale lock', 'major');
  await field('Scale root', '0');
  await field('Chord mode', 'major');
  await field('Keyboard octave', '4');
  await evaluate(`document.querySelector('button[aria-label="Octave down"]').click()`);
  await until(`document.querySelector('[aria-label="Keyboard octave"]').value === '3' && document.querySelector('button[aria-label="C3"]')`);
  await evaluate(`document.querySelector('button[aria-label="Octave up"]').click()`);
  await until(`document.querySelector('[aria-label="Keyboard octave"]').value === '4' && document.querySelector('button[aria-label="C4"]')`);
  assert.ok(await evaluate(`document.querySelector('button[aria-label="C4"]').style.boxShadow`), 'scale tones are visibly highlighted');
  await evaluate(`[...document.querySelectorAll('label')].find(l => l.textContent.trim() === 'Highlight scale').querySelector('input').click()`);
  await until(`!document.querySelector('button[aria-label="C4"]').style.boxShadow`);
  await evaluate(`[...document.querySelectorAll('label')].find(l => l.textContent.trim() === 'Highlight scale').querySelector('input').click()`);
  await until(`document.querySelector('button[aria-label="C4"]').style.boxShadow`);
  await clickText('Sustain');
  await evaluate(`document.querySelector('button[aria-label="C4"]').focus()`);
  await key('Enter', 'Enter');
  await key('Enter', 'Enter', false);
  await until(`['C4', 'E4', 'G4'].every(n => document.querySelector('button[aria-label="' + n + '"]').classList.contains('bg-teal'))`);
  assert.equal(await evaluate(`document.querySelector('button[aria-label="C4"]').classList.contains('bg-teal')`), true, 'Sustain retains the full visual chord after key-up');
  await clickText('Sustain');
  await until(`!document.querySelector('button[aria-label="C4"]').classList.contains('bg-teal')`);

  // A real typing-key event drives the same voice path and visual keyboard.
  await evaluate(`document.activeElement.blur()`);
  await key('a', 'KeyA');
  await until(`document.querySelector('button[aria-label="E4"]').classList.contains('bg-teal')`);
  await key('a', 'KeyA', false);
  await until(`!document.querySelector('button[aria-label="E4"]').classList.contains('bg-teal')`);

  // Browser MIDI is simulated; notes, velocity and CC64 still travel through
  // the production connection handler rather than a stubbed audio engine.
  await evaluate(`window.testMidiInput = { id: 'smoke-midi', state: 'connected', type: 'input', onmidimessage: null }; navigator.requestMIDIAccess = async () => ({ inputs: new Map([['smoke-midi', window.testMidiInput]]), outputs: new Map(), onstatechange: null }); [...document.querySelectorAll('button')].find(b => /^MIDI/.test(b.textContent.trim())).click()`);
  await until(`window.testMidiInput.onmidimessage`);
  await evaluate(`window.testMidiInput.onmidimessage({ data: [0x90, 61, 64] })`);
  await until(`document.querySelector('button[aria-label="D4"]').classList.contains('bg-teal')`);
  await evaluate(`window.testMidiInput.onmidimessage({ data: [0xb0, 64, 127] }); window.testMidiInput.onmidimessage({ data: [0x80, 61, 0] })`);
  assert.equal(await evaluate(`document.querySelector('button[aria-label="D4"]').classList.contains('bg-teal')`), true, 'MIDI CC64 retains notes');
  await evaluate(`window.testMidiInput.onmidimessage({ data: [0xb0, 64, 0] })`);
  await until(`!document.querySelector('button[aria-label="D4"]').classList.contains('bg-teal')`);
  await screenshot('studio-keyboard.png');

  // Piano roll: zoom in, then drag its own scrollbar with real mouse events.
  await openClip('Keys');
  const rollBar = `document.querySelector('[role="scrollbar"][aria-label="Piano roll horizontal scroll"]')`;
  await until(rollBar);
  const rollScroller = `${rollBar}.parentElement.previousElementSibling`;
  for (let i = 0; i < 5; i++) await evaluate(`[...${rollBar}.closest('.flex.h-full').querySelectorAll('button[title="Zoom in"]')].at(-1).click()`);
  await until(`${rollScroller}.scrollWidth > ${rollScroller}.clientWidth + 200`);
  const rollThumb = await evaluate(`(() => { const r = ${rollBar}.querySelector('[data-hscrollbar-thumb]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: rollThumb.x, y: rollThumb.y, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 8; i++) await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rollThumb.x + i * 25, y: rollThumb.y, button: 'left', buttons: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rollThumb.x + 200, y: rollThumb.y, button: 'left', clickCount: 1 });
  pianoRollScrolled = await evaluate(`${rollScroller}.scrollLeft`);
  assert.ok(pianoRollScrolled > 100, `dragging the piano roll scrollbar moved the notes (scrollLeft ${pianoRollScrolled})`);
  await screenshot('studio-piano-roll-scrolled.png');

  await openClip('Beat');
  assert.ok(await evaluate(`Boolean(document.querySelector('[role="scrollbar"][aria-label="Drum sequencer horizontal scroll"]'))`), 'drum sequencer has its scrollbar');
  await field('Genre drum pattern', 'Trap');
  await field('Drum swing', '0.37');
  await field('Step roll repeats', '3');
  await evaluate(`document.querySelector('button[aria-label^="Kick step 2"]').click()`);
  await until(`document.querySelector('button[aria-label^="Kick step 2"]').getAttribute('aria-label').includes('3 hit roll')`);
  await evaluate(`document.querySelector('button[aria-label="Mute Snare"]').click()`);
  await until(`document.querySelector('button[aria-label="Mute Snare"]').getAttribute('aria-pressed') === 'true'`);
  await evaluate(`document.querySelector('button[aria-label="Solo Kick"]').click()`);
  await until(`document.querySelector('button[aria-label="Solo Kick"]').getAttribute('aria-pressed') === 'true'`);
  // Row editor is the adjacent pad button; translated aria-label is stable in English.
  await evaluate(`(() => { const row = document.querySelector('button[aria-label="Solo Kick"]').parentElement; const editor = [...row.querySelectorAll('button')].find(b => b.hasAttribute('aria-pressed') && b.getAttribute('aria-label') !== 'Mute Kick' && b.getAttribute('aria-label') !== 'Solo Kick'); editor.click(); })()`);
  await until(`document.querySelector('[aria-label="Drum row level"]')`);
  await field('Drum row level', '0.63');
  await field('Drum row pan', '-0.35');
  await field('Drum row tuning', '-3');
  await field('Drum pad color', '#e04488');
  await screenshot('studio-drums.png');

  // Import real PCM through the same file input musicians use.
  await evaluate(`(() => {
    const frames = 22050; const bytes = new Uint8Array(44 + frames * 2); const view = new DataView(bytes.buffer);
    const word = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    word(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); word(8, 'WAVE'); word(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 22050, true); view.setUint32(28, 44100, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); word(36, 'data'); view.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, Math.sin(i * Math.PI * 2 * 220 / 22050) * 12000, true);
    const data = new DataTransfer(); data.items.add(new File([bytes], 'controls-test.wav', { type: 'audio/wav' })); const input = document.querySelector('header input[type="file"]'); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`document.querySelector('[role="button"][aria-label^="controls-test"]')`);
  await evaluate(`document.querySelector('[role="button"][aria-label^="controls-test"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await until(`document.querySelector('[role="slider"][aria-label="Pitch"]')`);
  const reverseCheckbox = `[...document.querySelectorAll('label')].find(l => l.textContent.includes('Reverse audio')).querySelector('input')`;
  await evaluate(`(${reverseCheckbox}).click()`);
  await until(`(${reverseCheckbox}).checked`);
  await evaluate(`document.querySelector('button[title="Undo (Ctrl+Z)"]').click()`);
  await until(`!(${reverseCheckbox}).checked`);
  await evaluate(`document.querySelector('button[title="Redo (Ctrl+Shift+Z)"]').click()`);
  await until(`(${reverseCheckbox}).checked`);
  await evaluate(`[...document.querySelectorAll('label')].find(l => l.textContent.includes('Loop the audio')).querySelector('input').click(); document.querySelector('[role="slider"][aria-label="Pitch"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); document.querySelector('[role="slider"][aria-label="Fade in"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); document.querySelector('[role="slider"][aria-label="Fade out"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))`);
  await field('Clip colour', '#8f59dd');
  await screenshot('studio-clips.png');
  await evaluate(`document.querySelector('[role="button"][aria-label^="controls-test"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 300 }))`);
  await until(`document.querySelector('[role="dialog"][aria-label="Audio clip menu"]')`);
  assert.equal(await evaluate(`document.querySelector('button[aria-label="Reverse clip"]').getAttribute('aria-pressed')`), 'true');
  assert.equal(await evaluate(`document.querySelector('button[aria-label="Loop clip"]').getAttribute('aria-pressed')`), 'true');
  assert.equal(await evaluate(`document.querySelector('[aria-label="Clip pitch shift"]').value`), '5');
  await field('Clip pitch shift', '-7');
  await field('Clip color', '#7a6bd8');
  await key('Escape', 'Escape');
  await key('Escape', 'Escape', false);
  await until(`!document.querySelector('[role="dialog"][aria-label="Audio clip menu"]')`);

  await clickText('Mixer');
  await until(`document.querySelector('canvas[aria-label="Live master spectrum"]')`);
  await clickText('Waveform');
  await until(`document.querySelector('canvas[aria-label="Live master waveform"]')`);
  // Play answers at once: instrument notes are synthesised ahead in the background, never on the click (it took 1.6 s with the piano)
  const playClickMs = await evaluate(`(() => { const t = performance.now(); document.querySelector('button[aria-label="Play"]').click(); return performance.now() - t; })()`);
  assert.ok(playClickMs < 250, `Play blocked the studio for ${Math.round(playClickMs)} ms`);
  await delay(500);
  const signalPixels = `(() => { const c = document.querySelector('canvas[aria-label="Live master waveform"]'); const g = c.getContext('2d'); const p = g.getImageData(0, 0, c.width, c.height).data; let count = 0; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const at = (y * c.width + x) * 4; if (Math.abs(y - c.height / 2) > 3 && p[at + 3] > 100) count++; } return count; })()`;
  await until(`(${signalPixels}) > 20`);
  const signal = await evaluate(signalPixels);
  assert.ok(signal > 20, `Master waveform draws actual nonzero audio (${signal} colored pixels away from silence line)`);
  await screenshot('studio-mixer.png');
  await evaluate(`document.querySelector('button[aria-label="Stop"]').click(); document.querySelector('button[title^="Save"]').click()`);
  await delay(700);
  const project = await readProject();
  assert.equal(project.keyboard.velocity, 0.42);
  assert.equal(project.keyboard.scale, 'major');
  assert.equal(project.keyboard.chord, 'major');
  const drums = project.tracks.find(t => t.name === 'Beat');
  assert.equal(drums.regions[0].pattern.swing, 0.37);
  assert.equal(drums.regions[0].pattern.rolls.kick[1], 3);
  assert.equal(drums.kit.rows.snare.mute, true);
  assert.equal(drums.kit.rows.kick.solo, true);
  assert.equal(drums.kit.rows.kick.volume, 0.63);
  assert.equal(drums.kit.rows.kick.pan, -0.35);
  assert.equal(drums.kit.rows.kick.tune, -3);
  assert.equal(drums.kit.rows.kick.color, '#e04488');
  const clip = project.tracks.flatMap(t => t.regions).find(r => r.name.startsWith('controls-test'));
  assert.equal(clip.reverse, true); assert.equal(clip.loop, true); assert.equal(clip.pitch, -7);
  assert.equal(clip.fadeIn, 0.05); assert.equal(clip.fadeOut, 0.05); assert.equal(clip.color, '#7a6bd8');

  // Supply a real generated MediaStream to the browser microphone API. Only
  // the physical input is substituted: monitoring, MediaRecorder, decoding,
  // waveform drawing and IndexedDB use the production graph and UI actions.
  await evaluate(`(async () => {
    const context = new AudioContext(); await context.resume();
    const oscillator = context.createOscillator(); oscillator.frequency.value = 330;
    const gain = context.createGain(); gain.gain.value = 0.2;
    const destination = context.createMediaStreamDestination();
    oscillator.connect(gain).connect(destination); oscillator.start();
    window.testMicrophone = { context, oscillator, gain, destination, requests: [] };
    navigator.mediaDevices.getUserMedia = async (constraints) => { window.testMicrophone.requests.push(constraints); return destination.stream.clone(); };
  })()`);
  await clickText('+ Audio');
  await evaluate(`(() => {
    const inputs = [...document.querySelectorAll('input[aria-label="Track name"]')];
    window.testAudioName = inputs[inputs.length - 1].value;
    const header = inputs[inputs.length - 1].closest('.group');
    document.querySelectorAll('button[title^="Arm"][aria-pressed="true"]').forEach(b => b.click());
    header.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  })()`);
  await delay(100);
  await evaluate(`(() => {
    const header = [...document.querySelectorAll('input[aria-label="Track name"]')].find(e => e.value === window.testAudioName).closest('.group');
    header.querySelector('button[title^="Arm"]').click();
  })()`);
  await until(`window.testMicrophone.requests.length > 0`);
  await until(`(() => { const header = [...document.querySelectorAll('input[aria-label="Track name"]')].find(e => e.value === window.testAudioName).closest('.group'); return parseFloat(header.querySelector('[aria-hidden="true"] > div')?.style.width || '0') > 15; })()`);
  await until(`(${signalPixels}) > 20`);
  const monitoredPixels = await evaluate(signalPixels);
  assert.ok(monitoredPixels > 20, 'armed microphone reaches the master waveform with transport stopped');
  assert.deepEqual(await evaluate(`window.testMicrophone.requests[0].audio`), { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, 'microphone requests raw audio processing');
  await evaluate(`(() => { const count = document.querySelector('button[title="Count in one bar before recording"]'); if (count.getAttribute('aria-pressed') === 'true') count.click(); })()`);
  await until(`document.querySelector('button[title="Count in one bar before recording"]').getAttribute('aria-pressed') === 'false'`);
  await evaluate(`document.querySelector('button[aria-label="Record"]').click()`);
  await until(`document.querySelector('button[aria-label="Record"]').getAttribute('aria-pressed') === 'true'`);
  await delay(650);
  await evaluate(`document.querySelector('button[aria-label="Stop"]').click()`);
  await until(`[...document.querySelectorAll('[role="button"]')].some(e => e.getAttribute('aria-label')?.startsWith('Take 1 on ' + window.testAudioName))`);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(300);
  const microphoneTake = await storedProject();
  const micTrackName = await evaluate('window.testAudioName');
  const micTrack = microphoneTake.project.tracks.find(t => t.name === micTrackName);
  assert.ok(micTrack?.regions.some(r => r.name === 'Take 1' && r.bufferId && r.length > 0), 'microphone take added to the selected armed audio track');
  const micRegion = micTrack.regions.find(r => r.name === 'Take 1');
  assert.ok(microphoneTake.audio.some(a => a.id === micRegion.bufferId && a.size > 100), 'real MediaRecorder audio bytes persisted');
  await evaluate(`(() => { const header = [...document.querySelectorAll('input[aria-label="Track name"]')].find(e => e.value === window.testAudioName).closest('.group'); header.querySelector('button[title^="Arm"]').click(); })()`);

  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`document.querySelector('[role="dialog"] input[aria-label="Mic Timing Offset"]')`);
  await field('Mic Timing Offset', '-37');
  await until(`JSON.parse(localStorage.getItem('slatewave:devices')).micTimingOffsetMs === -37`);
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Mic Timing Offset slider"]').value`), '-37', 'manual timing number and slider stay synchronized');
  assert.ok(await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].some(b => b.textContent.trim() === 'Auto-Calibrate Mic Delay' && !b.disabled)`), 'calibration control is available');
  await close();
  await launch();
  await until(`document.querySelector('button[aria-label="Play"]') && !document.querySelector('[role="dialog"]')`);
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`document.querySelector('[role="dialog"] input[aria-label="Mic Timing Offset"]')`);
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Mic Timing Offset"]').value`), '-37', 'timing offset survives full process relaunch');
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Mic Timing Offset slider"]').value`), '-37');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'pass', offline: true, pianoRollScrollbarDraggedTo: pianoRollScrolled, keyboardDock: true, requestedPatches: requestedPatches.length, octaveButtons: true, scaleHighlight: true, visualChordSustain: true, typingKeyAudio: true, simulatedMidiScaleAndCC64: true, drumControlsPersisted: true, clipUndoRedo: true, audioClipContextMenu: true, clipControlsPersisted: true, liveWaveformSignalPixels: signal, generatedMicrophoneMonitoringPixels: monitoredPixels, microphoneTakePersisted: true, micTimingSurvivesProcessRelaunch: true, playClickMs: Math.round(playClickMs), rendererErrors: errors }, null, 2));
} finally {
  await close(); await delay(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
