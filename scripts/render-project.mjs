// Render a .slatewave project to WAV with the real desktop app: open it in the
// packaged Velstave (temporary profile, network off), then use Export WAV.
//   node scripts/render-project.mjs "<project.slatewave>" "<output folder>" [exe]
// The musician's own songs are never touched (a throwaway profile is used).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tailArg = process.argv.find((a) => a.startsWith('--tail='));
const tail = tailArg ? tailArg.slice(7) : '2.5'; // the Export dialog offers 0.5, 2.5 and 5 seconds
// --mp3: export MP3 (Velstave's own LAME export) instead of WAV
const ext = process.argv.includes('--mp3') ? 'mp3' : 'wav';
const [projectFile, outDir, exe = path.join(root, 'release', 'win-unpacked', 'Velstave.exe')] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
assert.ok(projectFile && existsSync(projectFile), 'Give the .slatewave file to render');
assert.ok(outDir, 'Give the output folder');
const name = path.basename(projectFile).replace(/\.(velstave|slatewave)$/i, '');
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-render-'));
const profile = path.join(work, 'profile');
const dialogs = path.join(work, 'files');
mkdirSync(dialogs, { recursive: true });
copyFileSync(projectFile, path.join(dialogs, path.basename(projectFile)));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let child;
let ws;
let id = 0;
const pending = new Map();
const errors = [];

const command = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => { pending.delete(n); reject(new Error(`Timed out: ${method}`)); }, 300000);
  pending.set(n, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
  ws.send(JSON.stringify({ id: n, method, params }));
});
async function evaluate(expression) {
  const r = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression, tries = 600) {
  for (let i = 0; i < tries; i++) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${expression}`);
}

try {
  const port = await new Promise((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(exe, ['--slatewave-smoke-test', `--user-data-dir=${profile}`, `--slatewave-test-dialog-dir=${dialogs}`, `--remote-debugging-port=${port}`, '--remote-allow-origins=http://localhost'], { env, windowsHide: true, stdio: 'ignore' });
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page' && t.url.startsWith('app://slatewave/')); } catch { /* starting */ }
    if (!target) await delay(100);
  }
  assert.ok(target, 'Velstave did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = ({ data }) => {
    const e = JSON.parse(data);
    if (e.id && pending.has(e.id)) { const p = pending.get(e.id); pending.delete(e.id); e.error ? p.reject(new Error(JSON.stringify(e.error))) : p.resolve(e.result); }
    if (e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
  };
  await command('Runtime.enable');
  await command('Network.enable');
  await command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await until(`document.querySelector('body')`);
  await evaluate(`localStorage.setItem('slatewave:setup-done', '1'); localStorage.setItem('slatewave:lang', 'en'); localStorage.setItem('slatewave:skip-start', '1')`);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]')`);
  // Open the project file with Ctrl+O, exactly like a musician would
  await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, bubbles: true }))`);
  await until(`document.querySelector('header input')?.value === ${JSON.stringify(name)}`);
  await delay(1500);
  assert.equal(await evaluate(`document.body.textContent.includes('could not be reopened')`), false, 'all sounds reopened');
  const opened = await evaluate(`({ tracks: document.querySelectorAll('input[aria-label="Track name"]').length, clips: document.querySelectorAll('[role="button"][aria-label*=" on "]').length })`);
  // Export: whole song, 44.1 kHz, chosen tail, in the chosen format
  await evaluate(`localStorage.setItem('slatewave:export-format', ${JSON.stringify(ext)})`);
  await evaluate(`document.querySelector('button[title^="Bounce the song"]').click()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Export audio"]')`);
  await evaluate(`(() => {
    const d = document.querySelector('[role="dialog"]');
    const input = d.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(name)}); input.dispatchEvent(new Event('input', { bubbles: true }));
    const tail = d.querySelector('select[aria-label="Tail after the end"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(tail, ${JSON.stringify(tail)}); tail.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await delay(200);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'Render and save…').click()`);
  const wav = path.join(dialogs, `${name}.${ext}`);
  // long songs with heavy plugins (pitch shifting) can take several minutes offline
  for (let i = 0; i < 12000 && !existsSync(wav); i++) await delay(100);
  assert.ok(existsSync(wav), `Velstave exported the ${ext.toUpperCase()}`);
  await until(`!document.querySelector('[role="dialog"]')`);
  const toast = await evaluate(`[...document.querySelectorAll('div')].map(d => d.textContent).find(t => /^Exported /.test(t)) || ''`);
  assert.deepEqual(errors, [], 'no errors in the studio');
  mkdirSync(outDir, { recursive: true });
  const dest = path.join(outDir, `${name}.${ext}`);
  rmSync(dest, { force: true });
  renameSync(wav, dest);
  console.log(JSON.stringify({ status: 'pass', project: projectFile, opened, wav: dest, bytes: readFileSync(dest).length, studioMessage: toast }, null, 2));
} finally {
  child?.kill();
  await delay(500);
  try { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* temp */ }
}
