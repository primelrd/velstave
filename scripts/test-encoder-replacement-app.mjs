// Prove the packaged LGPL encoder can be replaced without editing the app archive.
// Only the isolated build output is modified, and its original bytes are restored.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { openApp, defaultExe } from './lib/desktop-harness.mjs';

const exe = path.resolve(process.argv[2] || defaultExe);
const resources = path.join(path.dirname(exe), 'resources');
const library = path.join(resources, 'vendor/lamejs/lame.min.js');
const archive = path.join(resources, 'app.asar');
const original = readFileSync(library);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const archiveHash = hash(readFileSync(archive));
let app;
try {
  writeFileSync(library, Buffer.concat([original, Buffer.from('\nself.__velstaveEncoderReplacement = "replacement-loaded";\n')]));
  app = await openApp({ exe });
  const result = await app.evaluate(`(async () => {
    const source = 'try { importScripts(' + JSON.stringify(location.origin + '/vendor/lamejs/lame.min.js') + '); const encoder = new lamejs.Mp3Encoder(1, 44100, 128); const first = encoder.encodeBuffer(new Int16Array(4410)); const last = encoder.flush(); self.postMessage({ marker: self.__velstaveEncoderReplacement, encodedBytes: first.length + last.length }); } catch(e) { self.postMessage({ error: String(e) }); }';
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { worker.terminate(); URL.revokeObjectURL(url); reject(new Error('Encoder worker timed out')); }, 20000);
      worker.onmessage = ({ data }) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); resolve(data); };
      worker.onerror = (e) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); reject(new Error(e.message)); };
    });
  })()`);
  assert.equal(result.marker, 'replacement-loaded');
  assert.ok(result.encodedBytes > 0, JSON.stringify(result));
  assert.equal(hash(readFileSync(archive)), archiveHash, 'app archive is unchanged');
  assert.deepEqual(app.errors, []);
  console.log(JSON.stringify({ status: 'pass', externalEncoderExecuted: true, encodedBytes: result.encodedBytes, appArchiveUnchanged: true }));
} finally {
  if (app) await app.close();
  writeFileSync(library, original);
  assert.equal(hash(readFileSync(library)), hash(original), 'original release encoder restored');
}
