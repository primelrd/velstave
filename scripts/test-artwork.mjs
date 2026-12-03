// Song artwork: image kinds come from the bytes, GIF frames are counted by
// walking the file, view settings are clamped, and a song file with bad
// artwork data opens without it.
//   node scripts/test-artwork.mjs
import assert from 'node:assert/strict';
import { sniffImage, gifFrameCount, artworkFromBytes, sanitizeArtwork, sanitizeView, ARTWORK_MAX_BYTES } from '../src/studio/artwork.js';

export function gif(frames) {
  const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255];
  const frame = [0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0];
  return new Uint8Array([...head, ...Array.from({ length: frames }, () => frame).flat(), 0x3b]);
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const webp = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0))));

assert.equal(sniffImage(png), 'png');
assert.equal(sniffImage(jpeg), 'jpeg');
assert.equal(sniffImage(webp), 'webp');
assert.equal(sniffImage(gif(1)), 'gif');
assert.equal(sniffImage(new TextEncoder().encode('<svg onload="x()">')), null, 'SVG (scriptable) is refused');
assert.equal(gifFrameCount(gif(1)), 1);
assert.equal(gifFrameCount(gif(5)), 5);
assert.equal(gifFrameCount(gif(3).slice(0, 30)), 0, 'a cut-short GIF has no whole frame');

const a = artworkFromBytes(gif(4), 'loop.gif');
assert.ok(a.artwork.animated && a.artwork.frames === 4 && a.artwork.data.startsWith('data:image/gif;base64,'));
assert.equal(artworkFromBytes(png, 'cover.png').artwork.animated, false);
assert.match(artworkFromBytes(new Uint8Array([1, 2, 3]), 'notes.txt').error, /isn't a PNG, JPEG, WebP or GIF/);
assert.match(artworkFromBytes(new Uint8Array(ARTWORK_MAX_BYTES + 1), 'huge.png').error, /up to 12 MB/);

// a file claiming PNG but holding something else, or script in the view, is cleaned
assert.equal(sanitizeArtwork({ data: `data:image/png;base64,${Buffer.from('<script>').toString('base64')}` }), null);
assert.equal(sanitizeArtwork({ data: `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}` }), null);
assert.equal(sanitizeArtwork({ data: `data:image/png;base64,${Buffer.from(jpeg).toString('base64')}` }), null, 'type must match the bytes');
const kept = sanitizeArtwork({ ...a.artwork, view: { zoom: 99, x: -5, blur: '3', dim: 2, background: 'red;evil', motion: 'spin', onload: 'x()' } });
assert.deepEqual(kept.view, { fit: 'fill', zoom: 4, x: 0, y: 50, blur: 3, dim: 0.85, radius: 6, background: '#111111', motion: 'play', lyricsBlur: 12, lyricsDim: 0.55 });
assert.equal(sanitizeView({ fit: 'fit', motion: 'static' }).fit, 'fit');
console.log('Artwork checks passed.');
