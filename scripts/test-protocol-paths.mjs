import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { resolveAppPath, resolveLamePath } = require('../electron/protocol-path.cjs');
const root = path.resolve('test-vendor-root');
assert.equal(resolveLamePath(root, 'app://slatewave/vendor/lamejs/lame.min.js'), path.join(root, 'lame.min.js'));
assert.equal(resolveLamePath(root, 'app://slatewave/vendor/lamejs/src/js/index.js'), path.join(root, 'src/js/index.js'));
for (const url of [
  'https://slatewave/vendor/lamejs/lame.min.js',
  'app://other/vendor/lamejs/lame.min.js',
  'app://slatewave/vendor/lamejs/%2f..%2fsecret.txt',
  'app://slatewave/vendor/lamejs/%5csecret.txt',
  'app://slatewave/vendor/lamejs/%00.js',
  'app://slatewave/vendor/lamejs/%zz.js',
  'app://slatewave/index.html',
]) assert.equal(resolveLamePath(root, url), null, url);
assert.equal(resolveAppPath(root, 'app://slatewave/index.html'), path.join(root, 'index.html'));
assert.equal(resolveAppPath(root, 'app://slatewave/%2f..%2fsecret.txt'), null);
const pkg = require('../package.json');
assert.ok(pkg.build.extraResources.some(r => r.from === 'dist-app/vendor/lamejs' && r.to === 'vendor/lamejs'));
assert.ok(pkg.build.files.includes('!dist-app/vendor/lamejs/**/*'));
assert.equal(pkg.build.electronFuses.enableEmbeddedAsarIntegrityValidation, true);
console.log('Local encoder paths: containment, external packaging and app integrity pass');
