// Mix levels of a .slatewave project, measured with the studio's own renderer
// in Electron's Chromium. The analysis code is bundled once with esbuild and
// served from a private mix:// scheme (no dev server, nothing that reloads).
//   npx electron scripts/mix-report.cjs "<project.slatewave>" '<sections JSON>'
// Progress goes to stderr; the JSON report to stdout.
const { app, BrowserWindow, protocol, net } = require('electron');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

app.disableHardwareAcceleration();
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--') && !a.endsWith('mix-report.cjs') && a !== '.');
const file = path.resolve(args.find((a) => /\.(velstave|slatewave)$/i.test(a)));
const sections = JSON.parse(args.find((a) => a.trim().startsWith('{')) || '{"all":[0,1e9]}');
const bundle = path.join(root, 'test-results', 'mix-bundle.js');
execFileSync(path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild'),
  [path.join(root, 'scripts', 'mix-analysis.js'), '--bundle', '--format=esm', '--platform=browser', `--outfile=${bundle}`, '--log-level=warning'], { shell: process.platform === 'win32', stdio: 'inherit' });

protocol.registerSchemesAsPrivileged([{ scheme: 'mix', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
app.whenReady().then(async () => {
  protocol.handle('mix', (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/index.html') return new Response('<!doctype html><title>mix</title>', { headers: { 'content-type': 'text/html' } });
    if (url.pathname === '/bundle.js') return net.fetch(pathToFileURL(bundle).toString());
    if (url.pathname === '/project.slatewave') return net.fetch(pathToFileURL(file).toString());
    return new Response('not found', { status: 404 });
  });
  try {
    const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    win.webContents.on('console-message', (d) => { if (!/outside nominal range/.test(d.message)) console.error(`[page] ${d.message}`); });
    await win.loadURL('mix://local/index.html');
    const probeTrack = process.env.SLATEWAVE_PROBE_TRACK;
    const call = process.env.SLATEWAVE_IDLE ? `m.idle('mix://local/project.slatewave')` : probeTrack ? `m.probe('mix://local/project.slatewave', ${JSON.stringify(probeTrack)})` : `m.analyse('mix://local/project.slatewave', ${JSON.stringify(sections)})`;
    const report = await win.webContents.executeJavaScript(`import('mix://local/bundle.js').then(m => ${call})`);
    process.stdout.write(`${JSON.stringify(report, null, 1)}\n`);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
