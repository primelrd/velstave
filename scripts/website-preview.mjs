// Local preview of the Velstave marketing website (the built dist/ folder).
//
//   Double-click "Open Velstave Website.cmd", or run:  npm run website
//   --rebuild   build the website first even if dist/ is up to date
//   --no-open   don't open a browser
//   --check     start, request every page and download, print the result, stop
//
// The address only works while this window is open: closing it stops the site.
import { createServer } from 'node:http';
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const args = new Set(process.argv.slice(2));
const PORT = 4173;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.exe': 'application/vnd.microsoft.portable-executable', '.zip': 'application/zip',
};

function newestTime(dir) {
  let t = 0;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    t = Math.max(t, name.isDirectory() ? newestTime(p) : statSync(p).mtimeMs);
  }
  return t;
}

function needsBuild() {
  const entry = join(dist, 'index.html');
  if (!existsSync(entry) || !existsSync(join(dist, 'download', 'index.html'))) return true;
  const built = statSync(entry).mtimeMs;
  return [join(root, 'src'), join(root, 'public')].some((d) => newestTime(d) > built) || statSync(join(root, 'index.html')).mtimeMs > built;
}

function build() {
  console.log('Building the website (dist/)…');
  const r = spawnSync('npm run build', { cwd: root, stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.error('The website build failed; see the messages above.');
    process.exit(1);
  }
}

/** Serve dist/: real files, route folders (/download → download/index.html), and the home page for unknown routes. */
export function serveDist(port) {
  const server = createServer((req, res) => {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      return res.writeHead(400).end();
    }
    let file = normalize(join(dist, path));
    if (file !== dist && !file.startsWith(dist + sep)) return res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      if (extname(path)) return res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      file = join(dist, 'index.html');
    }
    const headers = { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': 'no-store' };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function listen() {
  for (let port = PORT; port < PORT + 20; port++) {
    try {
      return await serveDist(port);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
    }
  }
  return serveDist(0);
}

function firefox() {
  if (process.platform !== 'win32') return null;
  const candidates = [
    join(process.env.ProgramFiles || 'C:\\Program Files', 'Mozilla Firefox', 'firefox.exe'),
    join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Mozilla Firefox', 'firefox.exe'),
    join(process.env.LOCALAPPDATA || '', 'Mozilla Firefox', 'firefox.exe'),
  ];
  for (const key of ['HKLM', 'HKCU']) {
    const q = spawnSync('reg', ['query', `${key}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\firefox.exe`, '/ve'], { encoding: 'utf8' });
    const m = q.stdout?.match(/REG_SZ\s+(.+firefox\.exe)/i);
    if (m) candidates.unshift(m[1].trim().replace(/^"|"$/g, ''));
  }
  return candidates.find((p) => p && existsSync(p)) || null;
}

function openBrowser(url) {
  const ff = firefox();
  if (ff) {
    spawn(ff, [url], { detached: true, stdio: 'ignore' }).unref();
    return 'Firefox';
  }
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  return 'your default browser (Firefox was not found on this computer)';
}

async function check(base) {
  const results = [];
  for (const route of ['/', '/download', '/features', '/mastering', '/studio', '/downloads/releases.json', '/screenshots/studio-piano-roll.png']) {
    const r = await fetch(base + route);
    results.push({ route, status: r.status });
  }
  const manifest = await (await fetch(base + '/downloads/releases.json')).json();
  for (const release of manifest.releases) {
    const r = await fetch(release.url || `${base}/downloads/${encodeURIComponent(release.filename)}`, { method: 'HEAD' });
    results.push({ route: release.filename, status: r.status, bytes: Number(r.headers.get('content-length')), expected: release.bytes });
  }
  const ok = results.every((r) => r.status === 200 && (r.expected === undefined || r.bytes === r.expected));
  console.log(JSON.stringify({ status: ok ? 'pass' : 'fail', base, results }, null, 2));
  return ok;
}

if (args.has('--rebuild') || needsBuild()) build();
const server = await listen();
const base = `http://127.0.0.1:${server.address().port}`;
if (args.has('--check')) {
  const ok = await check(base);
  server.closeAllConnections();
  server.close();
  process.exitCode = ok ? 0 : 1;
} else {
console.log('');
console.log('  Velstave website preview');
console.log(`  Address:  ${base}/`);
console.log(`  Website files: ${dist}`);
if (!args.has('--no-open')) console.log(`  Opened in ${openBrowser(base + '/')}.`);
console.log('');
console.log('  Keep this window open while you look at the site.');
console.log('  Close it (or press Ctrl+C) to stop the preview; the address then stops working.');
}
