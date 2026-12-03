// Exercise the packaged desktop renderer and real IndexedDB with networking
// disabled. Runs the actual executable, with a hidden window and temporary data.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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
let fileReopen = null;
let diagnosticsLevel = null;
let microphone = null;
let clipPaste = false;
let scrollbarDrag = null;
let reopenSameFile = false;
let leaveDialog = false;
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

async function launch(dataDir = profile) {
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
  child = spawn(executable, [...(executable.endsWith('electron.exe') ? [root] : []), '--slatewave-smoke-test', `--user-data-dir=${dataDir}`, `--slatewave-test-dialog-dir=${downloadPath}`, `--remote-debugging-port=${port}`, '--remote-allow-origins=http://localhost', ...(process.env.VELSTAVE_TEST_REAL_DEVICES === '1' ? [] : ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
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
    // Send the same native message as the title-bar Close button. Calling
    // window.close() through DevTools can skip BrowserWindow's close lifecycle.
    if (process.platform === 'win32') {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
        Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class VelstaveTestWindow {
  public delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
  public static void Close(uint target) { EnumWindows((window, data) => { uint pid; GetWindowThreadProcessId(window, out pid); if (pid == target) PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero); }
}
'@
        [VelstaveTestWindow]::Close(${child.pid})
      `], { windowsHide: true, stdio: 'pipe' });
    } else await command('Browser.close').catch(() => {});
  }
  if (child && child.exitCode === null) {
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), delay(5000)]);
    if (child.exitCode === null) {
      // Stop only this test process tree; orphaned renderers can keep its profile locked.
      try {
        if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else child.kill();
      } catch { /* it exited while closing */ }
      await delay(500);
    }
  }
  ws?.close();
}

try {
  await launch();
  assert.equal(await evaluate('location.origin'), 'app://slatewave');
  assert.equal(await evaluate('navigator.onLine'), false, 'renderer has no network connection');
  // the setup wizard, eight steps: welcome, language, look, workspace, output, microphone, MIDI, start
  const next = `([...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim().startsWith('Next'))).click()`;
  const step = (name) => until(`document.querySelector('[data-wizard-step="${name}"]')`);
  await step('welcome');
  assert.match(await evaluate(`document.querySelector('[role="dialog"]').textContent`), /Step 1 of 7/);
  await evaluate(next);
  await step('language');
  assert.equal(await evaluate(`document.querySelectorAll('[role="dialog"] [role="radio"]').length`), 7, 'seven onboarding languages');
  assert.equal(await evaluate(`[...document.querySelectorAll('[role="dialog"] [role="radio"]')].find(b => b.getAttribute('aria-checked') === 'true')?.textContent.trim()`), 'English', 'English is the default');
  await evaluate(`localStorage.setItem('slatewave:lang', 'en'); [...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'English').click()`);
  await evaluate(next);
  await step('theme');
  assert.equal(await evaluate(`document.querySelectorAll('[role="dialog"] [role="radio"]').length`), 7, 'seven onboarding themes');
  await evaluate(`document.querySelector('[role="dialog"] [role="radio"][aria-label="Dark Forest"]').click()`);
  await evaluate(next);
  // step 4: the workspace; customise it: Beginner Studio with the sidebar on the left
  await step('workspace');
  assert.ok(await evaluate(`[...document.querySelectorAll('[role="dialog"] [role="radio"]')].find(b => b.textContent.includes('Use the Velstave default workspace')).getAttribute('aria-checked') === 'true'`), 'default workspace is preselected');
  await evaluate(`[...document.querySelectorAll('[role="dialog"] [role="radio"]')].find(b => b.textContent.includes('Customize my workspace')).click()`);
  await until(`document.querySelector('[data-wizard-workspace]')`);
  await evaluate(`[...document.querySelectorAll('[aria-label="Workspace layout"] [role="radio"]')].find(b => b.textContent.startsWith('Beginner Studio')).click()`);
  await evaluate(`(() => { const s = document.querySelector('select[aria-label="Sidebar position"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'left'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await evaluate(next);
  // steps 5-7: output with a test sound, microphone with a level check, an optional MIDI test
  await step('output');
  assert.equal(await evaluate(`document.querySelectorAll('[data-wizard-step="output"] select').length`), 1, 'one question: the output');
  await evaluate(`document.querySelector('[data-test-sound]').click()`);
  await delay(400);
  assert.ok((await evaluate(`window.slatewaveDiagnostics().masterDb`)) > -60, 'the test sound plays');
  await evaluate(next);
  await step('microphone');
  assert.equal(await evaluate(`document.querySelectorAll('[data-wizard-step="microphone"] select').length`), 1, 'one question: the microphone');
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'Skip').click()`);
  await step('midi');
  // 1.3.8: the wizard ends at MIDI (seven steps); no 'how to start' step, no demo or pre-made beat
  assert.equal(await evaluate(`(t => /demo|beat|starter/i.test(t))(document.querySelector('[role="dialog"]').textContent)`), false, 'no demo or starter music offered');
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim().startsWith('Start making music')).click()`);
  await until(`!document.querySelector('[data-wizard-step]')`);
  await until(`document.querySelector('button[aria-label="Play"]')`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-lane-track]').length`), 0, 'the new project is completely empty');
  assert.equal(await evaluate(`window.slatewaveDiagnostics().playing`), false, 'nothing plays by itself');
  // the rest of this test works on tracks: add one of each kind, as a musician would
  for (const kind of ['Drums', 'Instrument', 'Audio']) await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '+ ${kind}').click()`);
  await until(`document.querySelectorAll('[data-lane-track]').length === 3`);
  assert.equal(await evaluate(`localStorage.getItem('slatewave:theme')`), 'deep-forest');
  assert.equal(await evaluate(`localStorage.getItem('slatewave:setup-done')`), '1');
  const ws = await evaluate(`({ name: localStorage.getItem('slatewave:workspace-name'), layout: JSON.parse(localStorage.getItem('slatewave:workspace') || '{}'), sidebarSide: document.querySelector('[data-sidebar="open"]') ? (document.querySelector('[data-sidebar="open"]').getBoundingClientRect().left < 200 ? 'left' : 'right') : 'none' })`);
  assert.deepEqual([ws.name, ws.layout.sidebar, ws.sidebarSide], ['Beginner Studio', 'left', 'left'], `the chosen workspace is applied: ${JSON.stringify(ws)}`);
  assert.equal(await evaluate(`document.querySelector('a[href="/login"], a[href="/sign-up"], input[type="password"]') !== null`), false);
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`document.querySelector('[data-transport-play]').getAttribute('aria-pressed') === 'true'`);
  await delay(400);
  await evaluate(`document.querySelector('button[aria-label="Stop"]').click()`);
  await until(`document.querySelector('[data-transport-play]').getAttribute('aria-pressed') === 'false'`);

  // The timeline's own scrollbar, dragged with real mouse events: the handle
  // must move the arrangement (ruler, lanes and grid share one scroller), the
  // track headers stay pinned, and Go to start brings everything back.
  const bar = `document.querySelector('[role="scrollbar"][aria-label="Timeline horizontal scroll"]')`;
  const timeline = `document.querySelector('[data-timeline-scroller]')`;
  await until(`${bar} && ${bar}.getBoundingClientRect().width > 100`);
  const thumb = await evaluate(`(() => { const r = ${bar}.querySelector('[data-hscrollbar-thumb]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, track: ${bar}.getBoundingClientRect().width }; })()`);
  assert.ok(thumb.w >= 48 && thumb.w < thumb.track, 'scrollbar handle is visible and smaller than the bar');
  const headerBefore = await evaluate(`document.querySelector('[data-lane-track]').closest('.relative.flex').firstElementChild.getBoundingClientRect().left`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: thumb.x, y: thumb.y, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++) await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: thumb.x + i * 30, y: thumb.y, button: 'left', buttons: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: thumb.x + 300, y: thumb.y, button: 'left', clickCount: 1 });
  const dragged = await evaluate(`({ left: ${timeline}.scrollLeft, thumb: ${bar}.querySelector('[data-hscrollbar-thumb]').getBoundingClientRect().left, header: document.querySelector('[data-lane-track]').closest('.relative.flex').firstElementChild.getBoundingClientRect().left, rulerVsLane: Math.abs(document.querySelector('[data-lane-track]').getBoundingClientRect().left - document.querySelector('[title^="Click or drag to move the playhead"]').getBoundingClientRect().left) })`);
  assert.ok(dragged.left > 200, `dragging the scrollbar moved the timeline (scrollLeft ${dragged.left})`);
  assert.ok(dragged.thumb > thumb.x - thumb.w / 2 + 200, 'the handle followed the mouse');
  assert.equal(dragged.header, headerBefore, 'track headers stay pinned while the arrangement scrolls');
  assert.ok(dragged.rulerVsLane < 1, 'ruler and lanes stay aligned');
  // Shift + mouse wheel scrolls sideways too
  await command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: thumb.x, y: thumb.y - 200, deltaX: 0, deltaY: 300, modifiers: 8 });
  await until(`${timeline}.scrollLeft > ${dragged.left + 100}`);
  scrollbarDrag = { draggedTo: dragged.left, afterShiftWheel: await evaluate(`${timeline}.scrollLeft`) };
  // Resetting the transport must restore the arrangement viewport as well.
  await evaluate(`(() => {
    const scroller = document.querySelector('[data-lane-track]').closest('.studio-scroll');
    scroller.scrollLeft = 1400;
  })()`);
  assert.ok(await evaluate(`[...document.querySelectorAll('.studio-scroll')].some(e => e.scrollLeft > 0)`), 'timeline was actually scrolled');
  await evaluate(`document.querySelector('[data-transport-stop]').click()`);
  await until(`[...document.querySelectorAll('.studio-scroll')].every(e => e.scrollLeft === 0)`);
  await until(`document.querySelector('header .tabular-nums').textContent === '1.1.00'`);
  await until(`${bar}.querySelector('[data-hscrollbar-thumb]').getBoundingClientRect().left - ${bar}.getBoundingClientRect().left < 1`);

  // Feed a real WAV file through the same file input used by the Import button.
  await importTone('header input[type="file"]', 'desktop-tone.wav');
  await until(`[...document.querySelectorAll('input[aria-label="Track name"]')].some(e => e.value === 'desktop-tone')`);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  // In the desktop app Save also writes a self-contained .velstave file (the
  // native Save dialog resolves to the test folder in smoke-test mode).
  const projectFileName = () => readdirSync(downloadPath).find((n) => n.endsWith('.velstave'));
  for (let i = 0; i < 100 && !projectFileName(); i++) await delay(100);
  assert.ok(projectFileName(), 'Save wrote a .velstave project file');
  await delay(300);
  const imported = await storedProject();
  const audioTrack = imported.project.tracks.find(t => t.name === 'desktop-tone');
  assert.ok(audioTrack?.regions[0]?.bufferId, 'imported audio has a stored region');
  assert.ok(imported.audio.some(a => a.id === audioTrack.regions[0].bufferId && a.size === testTone().length), 'original WAV bytes persisted');

  // Exercise the actual export dialog and downloaded file, not a mock render.
  await evaluate(`document.querySelector('button[title^="Bounce the song"]').click()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Export audio"]')`);
  await evaluate(`(() => { const input = document.querySelector('[role="dialog"] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'desktop-export'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'Render and save…').click()`);
  const wavPath = path.join(downloadPath, 'desktop-export.wav');
  for (let i = 0; i < 300 && !existsSync(wavPath); i++) await delay(100);
  assert.ok(existsSync(wavPath), 'export created a downloadable WAV');
  await until(`!document.querySelector('[role="dialog"]')`);
  const exported = readFileSync(wavPath);
  assert.equal(exported.toString('ascii', 0, 4), 'RIFF');
  assert.equal(exported.toString('ascii', 8, 12), 'WAVE');
  assert.equal(exported.readUInt16LE(22), 2, 'stereo WAV');
  assert.equal(exported.readUInt32LE(24), 44100, 'selected export sample rate');
  assert.ok(exported.length > 44 + 44100 * 4, 'export contains more than one second of PCM');
  let peak = 0;
  for (let i = 44; i + 1 < exported.length; i += 2) peak = Math.max(peak, Math.abs(exported.readInt16LE(i)));
  assert.ok(peak > 100 && peak < 32767, 'export contains audible audio below clipping');

  // Clip clipboard: Ctrl+C on the selected imported clip, then the Paste button.
  const toneClips = `document.querySelectorAll('[aria-label$=" on desktop-tone"]').length`;
  assert.equal(await evaluate(toneClips), 1);
  await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true }))`);
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Paste' && !b.disabled)`);
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Paste').click()`);
  await until(`${toneClips} === 2`);
  clipPaste = true;

  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '+ Sampler').click()`);
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Load a sound')`);
  await importTone('.studio-scroll input[type="file"]', 'desktop-sampler.wav');
  await until(`document.querySelector('[role="slider"][aria-label="Trim start"]')`);
  await evaluate(`document.querySelector('button[title="Reverse"]').click()`);
  await evaluate(`document.querySelector('button[title="Loop"]').click()`);
  await evaluate(`document.querySelector('[role="slider"][aria-label="Trim start"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(500);
  const stored = await evaluate(`(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const projects = await new Promise((resolve, reject) => { const r = db.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close();
    return projects.map(p => ({ id: p.id, name: p.name, tracks: p.data.tracks.length }));
  })()`);
  assert.ok(stored.length > 0 && stored[0].tracks > 0, 'starter project saved to actual IndexedDB');
  const lastProject = await evaluate(`localStorage.getItem('slatewave:last-project')`);
  assert.ok(lastProject);
  const closeName = 'Desktop close save regression';
  await evaluate(`(() => {
    const input = document.querySelector('header input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(closeName)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until(`document.querySelector('button[title^="Save"]').textContent.includes('•')`);
  console.log('close-save precondition', await evaluate(`({ bridge: typeof window.slatewaveDesktop?.onBeforeClose, name: document.querySelector('header input').value, dirty: document.querySelector('button[title^="Save"]').textContent })`));
  // Close well before the 2.5 second autosave debounce. The native close/save
  // acknowledgement must commit this edit before the process can terminate.
  await close();
  console.log(logs.split(/\r?\n/).filter(l => l.includes('slatewave:lifecycle:')).join('\n'));
  await launch();
  await until(`document.querySelector('button[aria-label="Play"]')`);
  assert.equal(await evaluate(`document.querySelector('[role="dialog"]') !== null`), false, 'setup stays complete after process relaunch');
  assert.equal(await evaluate(`localStorage.getItem('slatewave:theme')`), 'deep-forest', 'theme survives process relaunch');
  assert.equal(await evaluate(`localStorage.getItem('slatewave:last-project')`), lastProject, 'same saved project reopened');
  assert.equal(await evaluate(`document.querySelector('header input').value`), closeName, 'pending edit flushed before process exit and restored to studio');
  const reopened = await storedProject();
  assert.ok(reopened.project.tracks.some(t => t.regions.some(r => r.bufferId === audioTrack.regions[0].bufferId)), 'imported clip survives process restart');
  const sampler = reopened.project.tracks.find(t => t.sampler?.name === 'desktop-sampler');
  assert.ok(sampler?.sampler.reverse && sampler.sampler.loop && sampler.sampler.start > 0, 'sampler edits survive process restart');
  assert.ok(reopened.audio.some(a => a.id === sampler.sampler.bufferId && a.size === testTone().length), 'sampler WAV bytes survive process restart');

  // Close while a typing-key MIDI note is still held. Native close must end the
  // take, commit it, and only then acknowledge the window can exit.
  // Locate by the persisted sampler track id rather than relying on its name.
  await evaluate(`(() => {
    const lane = document.querySelector('[data-lane-track=${JSON.stringify(sampler.id)}]');
    lane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  })()`);
  // Selection is a React state update. Let it commit before starting Record so
  // the transport uses the newly selected sampler rather than the old track.
  await until(`document.querySelector('[data-lane-track=${JSON.stringify(sampler.id)}]').className.includes('bg-white')`);
  await evaluate(`(() => {
    const count = document.querySelector('button[title="Count in one bar before recording"]');
    if (count.getAttribute('aria-pressed') === 'true') count.click();
    document.activeElement?.blur();
    document.querySelector('[data-transport-stop]').click();
  })()`);
  await until(`document.querySelector('button[title="Count in one bar before recording"]').getAttribute('aria-pressed') === 'false'`);
  await evaluate(`(() => {
    document.querySelector('button[aria-label="Record"]').click();
  })()`);
  await until(`document.querySelector('button[aria-label="Record"]').getAttribute('aria-pressed') === 'true'`);
  await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true }))`);
  await delay(200);
  await close();
  await launch();
  const recorded = await storedProject();
  const take = recorded.project.tracks.find(t => t.id === sampler.id)?.regions.find(r => r.name === 'Recorded notes');
  assert.ok(take?.notes.some(n => n.pitch === 60 && n.length > 0), 'held typing note recorded and saved on native close');

  // The generated microphone, through the app's own permission handling.
  // A real device is used only when VELSTAVE_TEST_REAL_DEVICES=1 is explicitly set.
  // Only the level is read; nothing is recorded or kept.
  microphone = await evaluate(`(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(2048); let peak = 0; let nonZero = false;
      for (let i = 0; i < 25; i++) { await new Promise(r => setTimeout(r, 40)); an.getFloatTimeDomainData(buf); for (const v of buf) { peak = Math.max(peak, Math.abs(v)); if (v) nonZero = true; } }
      const label = stream.getAudioTracks()[0].label; stream.getTracks().forEach(t => t.stop()); await ctx.close();
      return { opened: true, label, receivedSignal: nonZero, peakDb: peak > 0 ? Math.round(20 * Math.log10(peak)) : null };
    } catch (e) { return { opened: false, error: e.name + ': ' + e.message }; }
  })()`);

  // Hardware tests screen: real UI, fed by a generated tone in place of a microphone.
  await evaluate(`(() => {
    const ctx = new AudioContext(); const osc = ctx.createOscillator(); osc.frequency.value = 440;
    const gain = ctx.createGain(); gain.gain.value = 0.5; const dest = ctx.createMediaStreamDestination();
    osc.connect(gain).connect(dest); osc.start(); window.__testTone = { ctx, osc };
    navigator.mediaDevices.getUserMedia = async () => dest.stream.clone();
    document.querySelector('button[title="Settings"], button[aria-label="Settings"]').click();
  })()`);
  await until(`[...document.querySelectorAll('[role="dialog"] button')].some(b => b.textContent.includes('Hardware tests'))`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes('Hardware tests')).click()`);
  await until(`document.querySelector('section[aria-label="MIDI keyboard"]')`);
  await until(`/No MIDI input detected/.test(document.querySelector('section[aria-label="MIDI keyboard"]').textContent)`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes('Start microphone test')).click()`);
  await until(`Number(document.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')) > -20`);
  diagnosticsLevel = await evaluate(`Number(document.querySelector('[role="meter"]').getAttribute('aria-valuenow'))`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes('Record 5-second test')).click()`);
  for (let i = 0; i < 100 && !(await evaluate(`/sound was captured/.test(document.querySelector('[role="dialog"] [role="status"]')?.textContent || '')`)); i++) await delay(100);
  const diagnosticsTake = await evaluate(`document.querySelector('[role="dialog"] [role="status"]')?.textContent || ''`);
  assert.match(diagnosticsTake, /sound was captured/, 'diagnostics recording captured the generated tone');
  assert.ok(await evaluate(`Boolean(document.querySelector('audio[aria-label="Test recording"]')?.src)`), 'test recording can be played back');
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes('Stop test')).click(); window.__testTone.osc.stop(); window.__testTone.ctx.close(); document.querySelector('[role="dialog"] button[aria-label="Close"]').click()`);
  await until(`!document.querySelector('[role="dialog"]')`);

  // Save the whole song (with the take) to its file, then open that file in a
  // brand-new profile: the file alone must restore tracks, sounds and settings.
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await until(`/Saved [^.]*\\.velstave/.test(document.body.textContent)`);
  const savedFile = path.join(downloadPath, projectFileName());
  const savedBytes = readFileSync(savedFile);
  assert.equal(savedBytes.toString('ascii', 0, 18), 'SLATEWAVE-PROJECT\n', 'project file has the Velstave header');
  assert.ok(!readdirSync(downloadPath).some((n) => n.endsWith('.saving')), 'no temporary half-written files left behind');
  await close();
  const freshProfile = mkdtempSync(path.join(tmpdir(), 'slatewave-fresh-profile-'));
  try {
    await launch(freshProfile);
    await evaluate(`localStorage.setItem('slatewave:setup-done', '1'); localStorage.setItem('slatewave:lang', 'en'); localStorage.setItem('slatewave:skip-start', '1')`);
    await command('Page.reload', { ignoreCache: true });
    await until(`document.querySelector('button[aria-label="Play"]')`);
    await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, bubbles: true }))`);
    await until(`document.querySelector('header input')?.value === ${JSON.stringify(closeName)}`);
    await delay(500);
    const fromFile = await storedProject();
    const fileSampler = fromFile.project.tracks.find(t => t.id === sampler.id);
    assert.ok(fileSampler?.sampler.reverse && fileSampler.sampler.loop && fileSampler.sampler.start > 0, 'sampler settings restored from the file alone');
    assert.ok(fromFile.audio.some(a => a.id === fileSampler.sampler.bufferId && a.size === testTone().length), 'sampler audio bytes restored from the file alone');
    assert.ok(fromFile.audio.some(a => a.id === audioTrack.regions[0].bufferId && a.size === testTone().length), 'imported clip audio restored from the file alone');
    assert.ok(fileSampler.regions.some(r => r.name === 'Recorded notes' && r.notes.some(n => n.pitch === 60)), 'recorded MIDI take restored from the file alone');
    assert.equal(await evaluate(`document.body.textContent.includes('could not be reopened')`), false, 'no missing-audio warning after opening the file');
    assert.equal(fileSampler && fromFile.project.tracks.find(t => t.name === 'desktop-tone')?.regions.length, 2, 'pasted clip saved in the file');
    // Re-open the same file over unsaved edits to the same song: the file wins.
    await evaluate(`(() => { const input = document.querySelector('header input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Unsaved rename'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until(`document.querySelector('header input')?.value === 'Unsaved rename'`);
    await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, bubbles: true }))`);
    // the song's file has unsaved changes: Velstave asks before switching
    await until(`document.querySelector('[role="alertdialog"][aria-label="Unsaved changes"]')`);
    leaveDialog = true;
    await evaluate(`[...document.querySelectorAll('[role="alertdialog"] button')].find(b => b.textContent.trim() === 'Discard Changes').click()`);
    await until(`document.querySelector('header input')?.value === ${JSON.stringify(closeName)}`);
    reopenSameFile = true;
    // the reopened song still renders: export it again from the fresh profile
    await evaluate(`document.querySelector('button[title^="Bounce the song"]').click()`);
    await until(`document.querySelector('[role="dialog"][aria-label="Export audio"]')`);
    await evaluate(`(() => { const input = document.querySelector('[role="dialog"] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'fresh-profile-export'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'Render and save…').click()`);
    const freshWav = path.join(downloadPath, 'fresh-profile-export.wav');
    for (let i = 0; i < 300 && !existsSync(freshWav); i++) await delay(100);
    assert.ok(existsSync(freshWav), 'reopened file exports a WAV');
    await until(`!document.querySelector('[role="dialog"]')`);
    const freshBytes = readFileSync(freshWav);
    let freshPeak = 0;
    for (let i = 44; i + 1 < freshBytes.length; i += 2) freshPeak = Math.max(freshPeak, Math.abs(freshBytes.readInt16LE(i)));
    assert.ok(freshPeak > 100, 'export from the reopened file is audible');
    fileReopen = { projectFileBytes: savedBytes.length, freshProfileWavBytes: freshBytes.length, freshProfileWavPeak: freshPeak };
    await close();
  } finally {
    await close();
    await delay(300);
    try { rmSync(freshProfile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (error) { console.warn('could not remove fresh test profile', error.message); }
  }
  assert.deepEqual(errors, [], 'no renderer exceptions during offline launch/play/save/reopen');
  console.log(JSON.stringify({ status: 'pass', executable, offlineLaunch: true, onboardingLanguages: 7, onboardingThemes: 7, audioDevicePickers: 2, playbackControls: true, rewindViewport: true, importedAudioPersistence: true, samplerPersistence: true, wavDownload: { bytes: exported.length, peak }, saveAndProcessRelaunch: true, pendingEditFlushedOnClose: true, midiTakeSavedOnClose: true, projectFileReopenedInFreshProfile: fileReopen, diagnosticsMicLevelDb: diagnosticsLevel, microphone, clipCopyPaste: clipPaste, timelineScrollbar: scrollbarDrag, reopenSameFileOverUnsavedEdits: reopenSameFile, unsavedChangesDialog: leaveDialog, project: lastProject, rendererErrors: errors }, null, 2));
} finally {
  await close();
  await delay(200);
  const resolvedProfile = path.resolve(profile);
  assert.equal(path.dirname(resolvedProfile), path.resolve(tmpdir()), 'cleanup stays inside the test temp directory');
  assert.ok(path.basename(resolvedProfile).startsWith('slatewave-desktop-test-'));
  try { rmSync(resolvedProfile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (error) { console.warn('could not remove test profile', error.message); }
}
