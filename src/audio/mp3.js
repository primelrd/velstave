// MP3 export. The encoding is LAME, through lamejs (LGPL-3.0), which ships as
// its own unmodified file (vendor/lamejs/lame.min.js) and is loaded by a worker
// only while an MP3 is made: replacing that file replaces the encoder. Tags
// (title, artist, artwork) are written here as an ID3v2.3 header.
export const MP3_BITRATES = [128, 192, 256, 320];

const WORKER = `
self.onmessage = ({ data }) => {
  try {
    importScripts(data.lameUrl);
    const { left, right, sampleRate, kbps } = data;
    const enc = new lamejs.Mp3Encoder(right ? 2 : 1, sampleRate, kbps);
    const block = 1152, parts = [];
    const toInt = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; } return o; };
    const L = toInt(left), R = right ? toInt(right) : null;
    for (let i = 0; i < L.length; i += block) {
      const out = R ? enc.encodeBuffer(L.subarray(i, i + block), R.subarray(i, i + block)) : enc.encodeBuffer(L.subarray(i, i + block));
      if (out.length) parts.push(new Uint8Array(out));
      if ((i / block) % 200 === 0) self.postMessage({ progress: i / L.length });
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    self.postMessage({ done: parts }, parts.map((p) => p.buffer));
  } catch (e) {
    self.postMessage({ error: String(e && e.message || e) });
  }
};
`;

/** Encode an AudioBuffer (mono or stereo) as MP3 frames; resolves to a Uint8Array. */
export function encodeMp3(buffer, { kbps = 192, lameUrl = `${location.origin}/vendor/lamejs/lame.min.js`, onProgress } = {}) {
  if (!MP3_BITRATES.includes(kbps)) return Promise.reject(new Error(`MP3 bit rate must be one of ${MP3_BITRATES.join(', ')} kbps.`));
  if (![32000, 44100, 48000].includes(buffer.sampleRate)) return Promise.reject(new Error('MP3 needs a 32, 44.1 or 48 kHz sample rate.'));
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    const w = new Worker(url);
    const done = () => { w.terminate(); URL.revokeObjectURL(url); };
    w.onmessage = ({ data }) => {
      if (data.progress != null) { onProgress?.(data.progress); return; }
      done();
      if (data.error) { reject(new Error(`MP3 encoding failed: ${data.error}`)); return; }
      const total = data.done.reduce((n, p) => n + p.length, 0), out = new Uint8Array(total);
      let at = 0;
      for (const p of data.done) { out.set(p, at); at += p.length; }
      resolve(out);
    };
    w.onerror = (e) => { done(); reject(new Error(`MP3 encoding failed: ${e.message || 'the encoder could not start'}`)); };
    const left = buffer.getChannelData(0).slice();
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : null;
    w.postMessage({ left, right, sampleRate: buffer.sampleRate, kbps, lameUrl }, right ? [left.buffer, right.buffer] : [left.buffer]);
  });
}

const syncsafe = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
const be32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
/** UTF-16 text with a byte-order mark (ID3v2.3 encoding 1). */
const utf16 = (s) => { const o = [0xff, 0xfe]; for (const ch of String(s)) { const c = ch.codePointAt(0); if (c > 0xffff) { const v = c - 0x10000; const hi = 0xd800 + (v >> 10), lo = 0xdc00 + (v & 0x3ff); o.push(hi & 0xff, hi >> 8, lo & 0xff, lo >> 8); } else o.push(c & 0xff, c >> 8); } return o; };
const frame = (id, body) => [...[...id].map((c) => c.charCodeAt(0)), ...be32(body.length), 0, 0, ...body];

/**
 * An ID3v2.3 tag: title (TIT2), artist (TPE1), encoder (TSSE) and, for a PNG or
 * JPEG, the front-cover picture (APIC). `picture` is { mime, bytes }.
 */
export function id3Tag({ title, artist, picture } = {}) {
  const frames = [];
  if (title) frames.push(...frame('TIT2', [1, ...utf16(title)]));
  if (artist) frames.push(...frame('TPE1', [1, ...utf16(artist)]));
  frames.push(...frame('TSSE', [0, ...[...'Velstave (LAME via lamejs)'].map((c) => c.charCodeAt(0))]));
  const chunks = [Uint8Array.from(frames)];
  if (picture && ['image/png', 'image/jpeg'].includes(picture.mime)) {
    const head = [0, ...[...picture.mime].map((c) => c.charCodeAt(0)), 0, 3, 0]; // latin-1, mime, front cover, empty description
    const size = head.length + picture.bytes.length;
    chunks.push(Uint8Array.from([...[...'APIC'].map((c) => c.charCodeAt(0)), ...be32(size), 0, 0, ...head]), picture.bytes);
  }
  const bodyLen = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(10 + bodyLen);
  out.set([0x49, 0x44, 0x33, 3, 0, 0, ...syncsafe(bodyLen)], 0);
  let at = 10;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** The artwork of a song as { mime, bytes } for the tag (PNG or JPEG only), or null. */
export function artworkForTag(artwork) {
  const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(artwork?.data || '');
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime: m[1], bytes };
}
