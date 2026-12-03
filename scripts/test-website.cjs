// Smoke-test the built website (dist/) in real Chromium. It serves dist/ itself
// on a private loopback port for the length of the test, then stops.
// Run: npx electron scripts/test-website.cjs   (after npm run build)
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const dist = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let file = path.join(dist, decodeURIComponent(url.pathname));
    if (!file.startsWith(dist)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end('not found');
    const size = fs.statSync(file).size;
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-length': size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

app.whenReady().then(async () => {
  const server = process.env.SLATEWAVE_PREVIEW_URL ? null : await serve();
  const base = process.env.SLATEWAVE_PREVIEW_URL || `http://127.0.0.1:${server.address().port}`;
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  const checked = [];
  try {
    for (const width of [1440, 768, 390]) {
      win.setContentSize(width, 900);
      for (const route of ['/', '/download', '/features', '/mastering']) {
        await win.loadURL(base + route);
        await new Promise((resolve) => setTimeout(resolve, 250));
        const page = await win.webContents.executeJavaScript(`({
          title: document.title,
          heading: document.querySelector('h1')?.textContent,
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          accounts: [...document.querySelectorAll('a')].filter(a => ['/login', '/sign-up', '/profile', '/membership'].includes(new URL(a.href).pathname)).length,
          studioLinks: [...document.querySelectorAll('a')].filter(a => new URL(a.href).pathname === '/studio').length,
          passwordFields: document.querySelectorAll('input[type="password"]').length,
          nav: !!document.querySelector('nav'),
          downloadCta: [...document.querySelectorAll('header a')].some(a => a.textContent.includes('Download Velstave') && new URL(a.href).pathname === '/download'),
          downloads: [...document.querySelectorAll('a[download]')].map(a => a.getAttribute('href')),
          browserWording: /one browser tab|runs entirely in your browser|Save to this browser/i.test(document.body.textContent),
        })`);
        assert.ok(page.heading, `${route} must render its heading`);
        assert.ok(page.nav, `${route} must render navigation`);
        assert.equal(page.overflow, false, `${route} overflows at ${width}px`);
        assert.equal(page.accounts, 0, `${route} exposes removed account links`);
        assert.equal(page.passwordFields, 0, `${route} has a password field`);
        assert.equal(page.studioLinks, 0, `${route} still links to the retired browser studio`);
        assert.equal(page.browserWording, false, `${route} still describes a browser studio`);
        if (width >= 768) assert.ok(page.downloadCta, `${route} header must offer Download Velstave`);
        if (route === '/download') {
          // 1.3.6: one Windows installer (the portable ZIP is no longer built)
          assert.deepEqual(page.downloads.map((h) => decodeURIComponent(h.split('/').pop())), ['Velstave-Setup-Windows-x64.exe'], 'the Windows installer must be offered');
          for (const href of page.downloads) {
            const head = await fetch(new URL(href, base), { method: 'HEAD' });
            assert.equal(head.status, 200, `${href} must be downloadable`);
          }
          assert.ok(await win.webContents.executeJavaScript(`[...document.images].every(i => i.complete && i.naturalWidth > 0) || new Promise(r => setTimeout(() => r([...document.images].every(i => i.naturalWidth > 0)), 1500))`), 'download page screenshots load');
        }
        if (width === 1440) {
          // full-page pictures for a person to look at (test-results/ is not committed)
          const height = await win.webContents.executeJavaScript('document.documentElement.scrollHeight');
          win.setContentSize(width, Math.min(height, 6000));
          await new Promise((resolve) => setTimeout(resolve, 300));
          fs.mkdirSync(path.join(__dirname, '..', 'test-results'), { recursive: true });
          fs.writeFileSync(path.join(__dirname, '..', 'test-results', `site${route === '/' ? '-home' : route.replace('/', '-')}.png`), (await win.webContents.capturePage()).toPNG());
          win.setContentSize(width, 900);
        }
        checked.push({ route, width, heading: page.heading });
      }
    }
    // the old browser-studio address lands on the download page, not a studio
    await win.loadURL(base + '/studio');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const studio = await win.webContents.executeJavaScript(`({ heading: document.querySelector('h1')?.textContent, transport: !!document.querySelector('button[aria-label="Play"]') })`);
    assert.equal(studio.heading, 'Download Velstave', '/studio shows the download page');
    assert.equal(studio.transport, false, 'no browser studio on the website');
    const manifest = await (await fetch(base + '/downloads/releases.json')).json();
    assert.ok(manifest.version === require('../package.json').version && manifest.releases.length === 1 && manifest.releases[0].filename === 'Velstave-Setup-Windows-x64.exe' && manifest.releases[0].bytes > 1e7, 'release manifest lists the version and the installer');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ status: 'pass', pages: checked.length, oldStudioAddress: 'download page', version: manifest.version, downloads: manifest.releases.map((r) => `${r.filename} ${r.bytes}`), consoleErrors: errors }, null, 2));
    server?.close();
    app.exit(0);
  } catch (error) {
    console.error(error.stack);
    server?.close();
    app.exit(1);
  }
});
