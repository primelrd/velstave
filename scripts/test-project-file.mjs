// .slatewave project file: round trip with embedded audio, and clean refusal of
// damaged, truncated, foreign and newer-version files.
import assert from 'node:assert/strict';
import { packProject, unpackProject, audioIdsOf, pluginAssetIdsOf, MAGIC } from '../src/studio/projectFile.js';
import { starterProject } from '../src/studio/model.js';

const project = starterProject();
project.tracks.push({
  id: 'trk_audio', type: 'audio', name: 'Vocal', regions: [{ id: 'r1', start: 4, length: 8, offset: 0.25, bufferId: 'aud_vox', reverse: true, pitch: -3, fadeIn: 0.5, fadeOut: 1, color: '#ff8800' }],
});
project.tracks.push({
  id: 'trk_s', type: 'midi', name: 'Sampler', regions: [], sampler: { bufferId: 'aud_smp', pitch: 7, trimStart: 0.1, trimEnd: 0.9, reverse: false, loop: true },
  plugins: [{ id: 'p1', kind: 'external', source: 'file', assetId: 'asset_drive', format: 'wasm' }],
});
const audio = {
  aud_vox: { name: 'vox.wav', blob: new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'audio/wav' }) },
  aud_smp: { name: 'smp.ogg', blob: new Blob([new Uint8Array(70000).fill(9)], { type: 'audio/ogg' }) },
};
const assets = { asset_drive: { name: 'drive.wasm', blob: new Blob([new Uint8Array([0, 97, 115, 109])], { type: 'application/wasm' }) } };

assert.deepEqual(audioIdsOf(project).sort(), ['aud_smp', 'aud_vox']);
assert.deepEqual(pluginAssetIdsOf(project), ['asset_drive']);

const { bytes, missing } = await packProject(project, { getAudio: async (id) => audio[id], getPluginAsset: async (id) => assets[id], appVersion: 'test' });
assert.deepEqual(missing, []);
const back = unpackProject(bytes);
assert.deepEqual(back.project, JSON.parse(JSON.stringify(project)), 'project document survives exactly');
assert.equal(back.files.length, 3);
for (const f of back.files) {
  const original = f.kind === 'audio' ? audio[f.id] : assets[f.id];
  assert.deepEqual(new Uint8Array(await f.blob.arrayBuffer()), new Uint8Array(await original.blob.arrayBuffer()), `${f.id} bytes survive`);
  assert.equal(f.type, original.blob.type);
  assert.equal(f.name, original.name);
}

// a sound already missing on this device is reported, never silently dropped
const partial = await packProject(project, { getAudio: async (id) => (id === 'aud_vox' ? null : audio[id]), getPluginAsset: async () => null });
assert.deepEqual(partial.missing.sort(), ['asset_drive', 'aud_vox']);

const rejects = (data, pattern, label) => assert.throws(() => unpackProject(data), pattern, label);
rejects(new Uint8Array(3), /not saved by Velstave/, 'tiny file');
rejects(new TextEncoder().encode('{"format":"slatewave-project"}'), /not saved by Velstave/, 'plain JSON');
rejects(bytes.slice(0, bytes.length - 10), /cut short/, 'truncated audio');
rejects(bytes.slice(0, MAGIC.length + 30), /cut short or damaged/, 'truncated header');
const corrupt = bytes.slice(); corrupt[MAGIC.length + 4 + 2] = 0xff;
rejects(corrupt, /damaged/, 'corrupt header');

const rewrite = (mutate) => {
  const enc = new TextEncoder();
  const headerLen = new DataView(bytes.buffer).getUint32(MAGIC.length, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(MAGIC.length + 4, MAGIC.length + 4 + headerLen)));
  mutate(header);
  const h = enc.encode(JSON.stringify(header));
  const m = enc.encode(MAGIC);
  const tail = bytes.subarray(MAGIC.length + 4 + headerLen);
  const out = new Uint8Array(m.length + 4 + h.length + tail.length);
  out.set(m); new DataView(out.buffer).setUint32(m.length, h.length, true); out.set(h, m.length + 4); out.set(tail, m.length + 4 + h.length);
  return out;
};
assert.throws(() => unpackProject(rewrite((h) => (h.version = 99))), /newer version/, 'newer file version');
rejects(rewrite((h) => (h.project.tracks[0].regions = null)), /no clip list/, 'damaged track');
rejects(rewrite((h) => (h.project.bpm = 'fast')), /tempo/, 'bad tempo');
rejects(rewrite((h) => (h.files[0].offset = 1e9)), /cut short/, 'sound outside file');

console.log(`Project file checks passed: ${bytes.length} bytes round trip with 3 embedded files; damaged, truncated, foreign and newer files are refused.`);
