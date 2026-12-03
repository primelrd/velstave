// Song artwork: a PNG, JPEG, WebP or GIF (animated or not) kept inside the song
// file as a data URL, so the song stays portable. The file's own bytes decide
// what it is (never the name or the type the system claims), and the view
// settings (fit or fill, zoom, position, blur, dim, corners, background) are
// checked and clamped like any other imported data.
export const ARTWORK_MAX_BYTES = 12 * 1024 * 1024;
export const ARTWORK_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif';

/** What kind of image the bytes are, from their signature: png, jpeg, webp, gif or null. */
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'webp';
  if (b.length >= 6 && /^GIF8[79]a$/.test(String.fromCharCode(...b.slice(0, 6)))) return 'gif';
  return null;
}

/** Number of frames in a GIF, by walking its blocks (0 when the file is broken). */
export function gifFrameCount(b) {
  if (sniffImage(b) !== 'gif' || b.length < 13) return 0;
  let i = 13;
  if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1)); // global colour table
  const skipSubBlocks = () => { while (i < b.length && b[i] !== 0) i += b[i] + 1; i++; };
  let frames = 0;
  while (i < b.length) {
    const block = b[i];
    if (block === 0x3b) return frames; // trailer
    if (block === 0x21) { i += 2; skipSubBlocks(); continue; } // extension: label, then data
    if (block === 0x2c) {
      if (i + 10 > b.length) return frames;
      const packed = b[i + 9];
      i += 10;
      if (packed & 0x80) i += 3 * (1 << ((packed & 7) + 1)); // local colour table
      i++; // LZW minimum code size
      skipSubBlocks();
      frames++;
      continue;
    }
    return frames; // unknown block: stop rather than guess
  }
  return frames;
}

export const DEFAULT_VIEW = { fit: 'fill', zoom: 1, x: 50, y: 50, blur: 0, dim: 0, radius: 6, background: '#111111', motion: 'play', lyricsBlur: 12, lyricsDim: 0.55 };
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

/** A clean copy of artwork view settings: unknown keys dropped, numbers clamped. */
export function sanitizeView(v = {}) {
  const o = v && typeof v === 'object' ? v : {};
  return {
    fit: o.fit === 'fit' ? 'fit' : 'fill',
    zoom: num(o.zoom, 1, 4, 1),
    x: num(o.x, 0, 100, 50),
    y: num(o.y, 0, 100, 50),
    blur: num(o.blur, 0, 24, 0),
    dim: num(o.dim, 0, 0.85, 0),
    radius: num(o.radius, 0, 32, 6),
    background: typeof o.background === 'string' && /^#[0-9a-f]{6}$/i.test(o.background) ? o.background.toLowerCase() : DEFAULT_VIEW.background,
    motion: ['play', 'pause', 'static'].includes(o.motion) ? o.motion : 'play',
    lyricsBlur: num(o.lyricsBlur, 0, 32, 12),
    lyricsDim: num(o.lyricsDim, 0, 0.9, 0.55),
  };
}

const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const base64 = (bytes) => {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Artwork from a file's bytes, or an error message a person can act on. */
export function artworkFromBytes(bytes, name = 'artwork') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length > ARTWORK_MAX_BYTES) return { error: `“${name}” is ${(u8.length / 1048576).toFixed(1)} MB; artwork can be up to ${ARTWORK_MAX_BYTES / 1048576} MB.` };
  const kind = sniffImage(u8);
  if (!kind) return { error: `“${name}” isn't a PNG, JPEG, WebP or GIF image.` };
  const frames = kind === 'gif' ? gifFrameCount(u8) : 1;
  if (kind === 'gif' && frames === 0) return { error: `“${name}” is a damaged GIF.` };
  return { artwork: { name: String(name).slice(0, 120), kind, animated: frames > 1, frames, bytes: u8.length, data: `data:${MIME[kind]};base64,${base64(u8)}`, view: { ...DEFAULT_VIEW } } };
}

/** Artwork read from a song file: kept only if its data really is one of the four image kinds. */
export function sanitizeArtwork(a) {
  if (!a || typeof a !== 'object' || typeof a.data !== 'string') return null;
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(a.data);
  if (!m || m[2].length > (ARTWORK_MAX_BYTES * 4) / 3 + 4) return null;
  const head = typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(m[2].slice(0, 64), 'base64')) : Uint8Array.from(atob(m[2].slice(0, 64)), (c) => c.charCodeAt(0));
  const kind = sniffImage(head);
  if (!kind || MIME[kind] !== `image/${m[1]}`) return null;
  return { name: typeof a.name === 'string' ? a.name.slice(0, 120) : 'artwork', kind, animated: kind === 'gif' && !!a.animated, frames: Number.isInteger(a.frames) ? a.frames : 1, bytes: Number(a.bytes) || 0, data: a.data, view: sanitizeView(a.view) };
}

/** CSS for the picture inside its frame. */
export function imageStyle(view) {
  const v = sanitizeView(view);
  return {
    position: 'absolute', inset: 0, width: '100%', height: '100%',
    objectFit: v.fit === 'fit' ? 'contain' : 'cover',
    objectPosition: `${v.x}% ${v.y}%`,
    transform: `scale(${v.zoom})`, transformOrigin: `${v.x}% ${v.y}%`,
    filter: v.blur ? `blur(${v.blur}px)` : undefined,
  };
}
