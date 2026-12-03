// Copies the single-page app's index.html to every route folder so each
// path works when the build is served as plain static files.
import { mkdirSync, copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
// `studio` stays as a route so old links to the retired browser studio land on
// the download page rather than a missing page.
const routes = ['studio', 'download', 'features', 'mastering'];

for (const route of routes) {
  mkdirSync(join(dist, route), { recursive: true });
  copyFileSync(join(dist, 'index.html'), join(dist, route, 'index.html'));
}
console.log(`postbuild: copied index.html to ${routes.length} routes`);

// Offer only packages that actually exist, rather than dead download buttons
// for unbuilt platforms. Keep the marketing build separate from dist-app/.
//
// SLATEWAVE_DOWNLOAD_BASE_URL (e.g. a GitHub release's download folder) makes
// the buttons point at that host instead, and the large files are not copied.
// Without it the installers are copied into dist/downloads/, so they are
// public only once this whole dist/ folder is deployed to a web host.
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const base = (process.env.SLATEWAVE_DOWNLOAD_BASE_URL || '').replace(/\/+$/, '');
const downloads = join(dist, 'downloads');
mkdirSync(downloads, { recursive: true });
const releaseDir = join(root, 'release');
const releases = [];
// One installer for the current version: Velstave-Setup-<version>-Windows-x64.exe.
const pattern = new RegExp(`^Velstave-Setup-${version.replace(/[.]/g, '\\.')}-Windows-x64\\.exe$`);
if (existsSync(releaseDir)) {
  for (const filename of readdirSync(releaseDir).filter((name) => pattern.test(name))) {
    const source = join(releaseDir, filename);
    const entry = { filename, platform: 'win', arch: 'x64', bytes: statSync(source).size };
    if (base) entry.url = `${base}/${encodeURIComponent(filename)}`;
    else copyFileSync(source, join(downloads, filename));
    releases.push(entry);
  }
}
writeFileSync(join(downloads, 'releases.json'), JSON.stringify({ version, releases }, null, 2));
console.log(`postbuild: listed ${releases.length} Windows downloads for version ${version}${base ? ` hosted at ${base}` : ' (copied into dist/downloads)'}`);
