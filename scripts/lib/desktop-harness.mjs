// Drive the packaged Velstave app over the DevTools protocol, with a
// throwaway profile (the musician's own songs are never touched) and native
// dialogs resolved to a test folder.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// SLATEWAVE_DEV=1 runs the freshly built studio (npm run build:studio) in the
// project's own Electron instead of the packaged app: quicker while working
export const defaultExe = process.env.SLATEWAVE_DEV ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe') : path.join(root, 'release', 'win-unpacked', 'Velstave.exe');
export const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// `work`: reuse a folder (its profile) across launches, to test what survives a restart; the caller removes it
export async function openApp({ exe = defaultExe, offline = true, skipSetup = true, minimized = false, models = null, visible = !!process.env.SLATEWAVE_VISIBLE, work: keep = null, extraArgs = [] } = {}) {
  const work = keep || mkdtempSync(path.join(tmpdir(), 'slatewave-harness-'));
  const profile = path.join(work, 'profile');
  const dialogs = path.join(work, 'files');
  mkdirSync(dialogs, { recursive: true });
  const port = await new Promise((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, [...(exe.endsWith('electron.exe') ? [root] : []), '--slatewave-smoke-test', `--user-data-dir=${profile}`, `--slatewave-test-dialog-dir=${dialogs}`, `--remote-debugging-port=${port}`, '--remote-allow-origins=http://localhost', ...(minimized ? ['--slatewave-test-minimized'] : []), ...(visible ? ['--slatewave-test-visible'] : []), ...(models ? [`--slatewave-test-models=${models}`] : []), ...extraArgs], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  // what the app reports in smoke-test mode (lifecycle, window-state changes and their sources), with the time since start
  const logs = [];
  const t0 = Date.now();
  let partial = '';
  child.stdout.on('data', (b) => { const lines = (partial + b.toString()).split(/\r?\n/); partial = lines.pop(); for (const l of lines) if (l.startsWith('slatewave:')) logs.push(`${Date.now() - t0}ms ${l}`); });
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page' && t.url.startsWith('app://slatewave/')); } catch { /* starting */ }
    if (!target) await delay(100);
  }
  if (!target) throw new Error('Velstave did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  const warnings = [];
  ws.onmessage = ({ data }) => {
    const e = JSON.parse(data);
    if (e.id && pending.has(e.id)) { const p = pending.get(e.id); pending.delete(e.id); e.error ? p.reject(new Error(JSON.stringify(e.error))) : p.resolve(e.result); }
    if (e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
    if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'warning') warnings.push(e.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(new Error(`Timed out: ${method}`)); }, 300000);
    pending.set(n, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (er) => { clearTimeout(timer); reject(er); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, tries = 300) => {
    for (let i = 0; i < tries; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await delay(100);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  await command('Runtime.enable');
  await command('Network.enable');
  if (offline) await command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  if (skipSetup) {
    await until(`location.protocol === 'app:' && document.readyState !== 'loading'`);
    await evaluate(`localStorage.setItem('slatewave:setup-done', '1'); localStorage.setItem('slatewave:lang', 'en'); localStorage.setItem('slatewave:skip-start', '1')`);
    await command('Page.reload', { ignoreCache: true });
    await until(`document.querySelector('button[aria-label="Play"]')`);
  }
  const key = async (k, code, type) => command('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) });
  const close = async () => {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill();
    } catch { /* already gone */ }
    ws.close();
    await delay(500);
    if (!keep) try { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* temp */ }
  };
  return { dialogs, command, evaluate, until, key, close, errors, warnings, child, logs, mark: (what) => logs.push(`${Date.now() - t0}ms test:${what}`) };
}
