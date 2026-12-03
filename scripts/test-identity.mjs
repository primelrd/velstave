// The product's name and version, and what songs made before the rename keep: the version
// shown to people, older effect names, the data-folder and project-file identifiers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { upgradeBuiltinPlugins, LEGACY_EFFECT_NAMES } from '../src/audio/builtinUpgrades.js';

const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const brand = readFileSync(new URL('../src/brand.js', import.meta.url), 'utf8');
// brand.js imports package.json (a Vite import); evaluate its displayVersion on its own
const displayVersion = new Function(`${brand.match(/export function displayVersion[\s\S]*?\n}\n/)[0].replace('export ', '').replace("v = version", 'v')}; return displayVersion;`)();

assert.equal(pkg.version, '0.1.0-beta.1');
assert.equal(displayVersion(pkg.version), '0.1.0 Beta');
assert.equal(displayVersion('0.1.0-beta.2'), '0.1.0 Beta 2');
assert.equal(displayVersion('0.2.0-rc.1'), '0.2.0 RC');
assert.equal(displayVersion('1.0.0'), '1.0.0');
assert.equal(pkg.productName, pkg.build.productName, 'one product name');
assert.equal(pkg.build.appId, 'com.slatewave.studio', 'the Windows app id stays, so an update replaces the earlier install');
assert.equal(pkg.legacyDataFolder, 'Slatewave Studio', 'the data folder made before the rename is kept');
assert.deepEqual(pkg.build.fileAssociations.map((a) => a.ext), ['velstave', 'slatewave'], 'new and legacy project files keep opening');
assert.ok(!/slatewave/i.test(pkg.build.nsis.artifactName + pkg.build.nsis.shortcutName + pkg.build.nsis.uninstallDisplayName), 'public installer names use the new name');

// the project file header and the studio's private address are internal and unchanged
assert.match(readFileSync(new URL('../src/studio/projectFile.js', import.meta.url), 'utf8'), /SLATEWAVE-PROJECT/);
assert.match(readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8'), /const HOST = 'slatewave';/);

// a song saved with the old effect names opens with the new ones; settings untouched
const song = { tracks: [{ plugins: [
  { kind: 'native', nativeType: 'hall-reverb', name: 'Slatewave Hall', params: { decay: 2.1 } },
  { kind: 'native', nativeType: 'master-limiter', name: 'Slatewave Limiter', params: { ceiling: -1 } },
  { kind: 'native', nativeType: 'master-limiter', name: 'My own label', params: {} },
  { kind: 'custom', name: 'Slatewave Hall', def: { name: 'Slatewave Hall', code: 'x' } },
] }] };
assert.equal(upgradeBuiltinPlugins(song), 2);
assert.deepEqual(song.tracks[0].plugins.map((p) => p.name), ['Hall Reverb', 'Limiter', 'My own label', 'Slatewave Hall']);
assert.equal(song.tracks[0].plugins[0].params.decay, 2.1);
assert.equal(upgradeBuiltinPlugins(song), 0, 'running again changes nothing');
assert.ok(Object.values(LEGACY_EFFECT_NAMES).every((n) => !/slatewave|velstave/i.test(n)), 'built-in effect names carry no product name');

// the main process reads package.json for the legacy data folder
assert.equal(require('../package.json').legacyDataFolder, 'Slatewave Studio');
console.log(`Identity: ${pkg.productName} ${displayVersion(pkg.version)} (${pkg.version}); ${Object.keys(LEGACY_EFFECT_NAMES).length} older effect names mapped.`);
