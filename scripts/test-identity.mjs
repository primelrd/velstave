// Product identity used by the desktop package, project files and studio origin.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAGIC, FORMAT } from '../src/studio/projectFile.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const brand = readFileSync(new URL('../src/brand.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// brand.js imports package.json through Vite; evaluate the formatter by itself.
const displayVersion = new Function(`${brand.match(/export function displayVersion[\s\S]*?\n}\n/)[0].replace('export ', '').replace('v = version', 'v')}; return displayVersion;`)();

assert.equal(pkg.name, 'velstave');
assert.equal(pkg.productName, 'Velstave');
assert.equal(pkg.version, '0.1.0-beta.1');
assert.equal(displayVersion(pkg.version), '0.1.0 Beta');
assert.equal(displayVersion('0.1.0-beta.2'), '0.1.0 Beta 2');
assert.equal(displayVersion('0.2.0-rc.1'), '0.2.0 RC');
assert.equal(displayVersion('1.0.0'), '1.0.0');
assert.equal(pkg.productName, pkg.build.productName);
assert.equal(pkg.build.appId, 'com.velstave.studio');
assert.deepEqual(pkg.build.fileAssociations.map(({ ext, name }) => ({ ext, name })), [{ ext: 'velstave', name: 'Velstave.Project' }]);
assert.match(pkg.build.nsis.artifactName, /^Velstave-Setup-/);
assert.equal(pkg.build.nsis.shortcutName, 'Velstave');
assert.equal(pkg.build.nsis.uninstallDisplayName, 'Velstave 0.1.0 Beta');
assert.equal(MAGIC, 'VELSTAVE-PROJECT\n');
assert.equal(FORMAT, 'velstave-project');
assert.match(readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8'), /const HOST = 'velstave';/);
console.log(`Identity: ${pkg.productName} ${displayVersion(pkg.version)}; desktop origin, package and project type pass.`);
