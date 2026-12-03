// The .velstave project file (also reads legacy .slatewave files): one self-contained file holding the project
// document plus every imported or recorded sound and local plugin file it uses,
// so a song opens on any computer (or a fresh install) without losing audio.
//
// Layout: "SLATEWAVE-PROJECT\n" · u32 LE header length · UTF-8 JSON header ·
// the audio/plugin bytes back to back (offsets in the header's `files`).
import { upgradeBuiltinPlugins } from '../audio/builtinUpgrades.js';
import { sanitizeArtwork } from './artwork.js';
import { allTrackLists, validateIdeas } from './ideas.js';
import { sanitizeLyricStyle, sanitizeLyricsHeader } from './lyricsDoc.js';

export const MAGIC ='SLATEWAVE-PROJECT\n';
export const FORMAT = 'slatewave-project';
export const FILE_VERSION = 1;
const MAX_HEADER = 64 * 1024 * 1024;

/** Every audio buffer id a project's clips, pads and sampler point at (in the song and its ideas). */
export function audioIdsOf(project) {
  const ids = new Set();
  const want = (id) => typeof id === 'string' && id && ids.add(id);
  for (const tr of allTrackLists(project).flat()) {
    for (const r of tr.regions || []) { want(r.bufferId); want(r.sculpt?.sourceId); }
    for (const s of Object.values(tr.kit?.samples || {})) want(s?.bufferId);
    want(tr.sampler?.bufferId);
  }
  return [...ids];
}

/** Local plugin files (imported .js / .wasm) referenced anywhere in the tracks. */
export function pluginAssetIdsOf(project) {
  const ids = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (k === 'assetId' && typeof x === 'string' ? ids.add(x) : walk(x));
  };
  walk(allTrackLists(project));
  return [...ids];
}

/**
 * Build the file bytes. `getAudio(id)` / `getPluginAsset(id)` resolve to records
 * with a `blob`. Resolves to { bytes, missing } where `missing` lists sounds that
 * were already unavailable on this device (they cannot be packed).
 */
export async function packProject(project, { getAudio, getPluginAsset, appVersion = '' }) {
  const files = [];
  const chunks = [];
  const missing = [];
  let offset = 0;
  const add = async (kind, id, record) => {
    if (!record?.blob) return missing.push(id);
    const data = new Uint8Array(await record.blob.arrayBuffer());
    files.push({ kind, id, name: record.name || '', type: record.blob.type || '', offset, length: data.byteLength });
    chunks.push(data);
    offset += data.byteLength;
  };
  for (const id of audioIdsOf(project)) await add('audio', id, await getAudio(id));
  for (const id of pluginAssetIdsOf(project)) await add('plugin-asset', id, await getPluginAsset(id));
  const header = new TextEncoder().encode(JSON.stringify({ format: FORMAT, version: FILE_VERSION, app: appVersion, savedAt: new Date().toISOString(), project, files }));
  const magic = new TextEncoder().encode(MAGIC);
  const out = new Uint8Array(magic.length + 4 + header.length + offset);
  out.set(magic, 0);
  new DataView(out.buffer).setUint32(magic.length, header.length, true);
  out.set(header, magic.length + 4);
  let at = magic.length + 4 + header.length;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return { bytes: out, missing };
}

function fail(message) {
  throw new Error(`This is not a usable Velstave project file: ${message}`);
}

/** Check that a parsed project document has the shape the studio relies on. */
export function validateProject(p) {
  if (!p || typeof p !== 'object') fail('the project is missing.');
  if (typeof p.id !== 'string' || !p.id) fail('the project has no id.');
  if (!Number.isFinite(p.bpm) || p.bpm < 20 || p.bpm > 400) fail('the tempo is invalid.');
  if (!Array.isArray(p.tracks)) fail('the track list is missing.');
  for (const t of p.tracks) {
    if (!t || typeof t.id !== 'string' || !['audio', 'midi', 'drums'].includes(t.type)) fail('a track is damaged.');
    if (!Array.isArray(t.regions)) fail(`track “${t.name || t.id}” has no clip list.`);
    for (const r of t.regions) if (!r || !Number.isFinite(r.start) || !Number.isFinite(r.length)) fail(`a clip on “${t.name || t.id}” is damaged.`);
  }
  if (!p.loop || typeof p.loop !== 'object') p.loop = { enabled: false, start: 0, end: 16 };
  if ('followPlayhead' in p && typeof p.followPlayhead !== 'boolean') delete p.followPlayhead;
  if (!Array.isArray(p.timeSig)) p.timeSig = [4, 4];
  validateIdeas(p, fail);
  return p;
}

/** Parse file bytes into { project, files: [{ kind, id, name, type, blob }] }. */
export function unpackProject(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const magic = new TextEncoder().encode(MAGIC);
  if (bytes.length < magic.length + 4 || magic.some((b, i) => bytes[i] !== b)) fail('it was not saved by Velstave.');
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(magic.length, true);
  const dataStart = magic.length + 4 + headerLength;
  if (headerLength <= 2 || headerLength > MAX_HEADER || dataStart > bytes.length) fail('the file is cut short or damaged.');
  let header;
  try {
    header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(magic.length + 4, dataStart)));
  } catch {
    fail('its contents are damaged.');
  }
  if (header?.format !== FORMAT) fail('it was not saved by Velstave.');
  if (!Number.isInteger(header.version) || header.version < 1) fail('its version is unknown.');
  if (header.version > FILE_VERSION) throw new Error('This project was saved by a newer version of Velstave. Update Velstave to open it.');
  const project = validateProject(header.project);
  // older saves get fixed copies of built-in effects (see builtinUpgrades.js)
  upgradeBuiltinPlugins(project);
  (project.tracks || []).forEach((t, i) => { if (t && 'lyricsHeader' in t) { const h = sanitizeLyricsHeader(t.lyricsHeader, i); if (h) t.lyricsHeader = h; else delete t.lyricsHeader; } });
  if ('lyricStyle' in project) { const st = sanitizeLyricStyle(project.lyricStyle); if (st) project.lyricStyle = st; else delete project.lyricStyle; }
  // artwork is kept only if it really is a PNG, JPEG, WebP or GIF
  if ('artwork' in project) { const art = sanitizeArtwork(project.artwork); if (art) project.artwork = art; else delete project.artwork; }
  if (!Array.isArray(header.files)) fail('its sound list is missing.');
  const files = header.files.map((f) => {
    if (!f || typeof f.id !== 'string' || !['audio', 'plugin-asset'].includes(f.kind)) fail('its sound list is damaged.');
    if (!Number.isInteger(f.offset) || !Number.isInteger(f.length) || f.offset < 0 || f.length < 0 || dataStart + f.offset + f.length > bytes.length) fail('a sound inside it is cut short.');
    const slice = bytes.slice(dataStart + f.offset, dataStart + f.offset + f.length);
    return { kind: f.kind, id: f.id, name: String(f.name || ''), type: String(f.type || ''), blob: new Blob([slice], { type: String(f.type || '') }) };
  });
  return { project, files, savedAt: header.savedAt, app: header.app };
}
