// Draws the Velstave app icon (a rounded tile with a wave line) into
// electron/icon.png at 512×512, with a tiny built-in PNG encoder.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const N = 512;
const S = N / 32; // the logo is designed on a 32-unit grid
const bg = [0x2a, 0x1a, 0x0e];
const line = [0xf4, 0xae, 0x52];
const px = new Uint8Array(N * N * 4);

// the wave from the logo, as straight segments sampled from its curve
const pts = [];
const curve = [
  [5, 18], [8, 18], [9, 10], [11, 10], [14, 10], [14, 22], [17, 22], [20, 22], [20, 8], [23, 8], [26, 8], [26, 18], [27, 18],
];
for (let i = 0; i < curve.length - 1; i++) pts.push([curve[i], curve[i + 1]]);
const distToSeg = (x, y, [a, b]) => {
  const [ax, ay] = a, [bx, by] = b;
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
};
const roundedInside = (x, y) => {
  const r = 7;
  const cx = Math.max(r, Math.min(32 - r, x));
  const cy = Math.max(r, Math.min(32 - r, y));
  return Math.hypot(x - cx, y - cy) <= r;
};

for (let j = 0; j < N; j++) {
  for (let i = 0; i < N; i++) {
    // 2×2 supersampling for smooth edges
    let a = 0, l = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const x = (i + ox) / S, y = (j + oy) / S;
      if (!roundedInside(x, y)) continue;
      a++;
      if (Math.min(...pts.map((s) => distToSeg(x, y, s))) < 1.45) l++;
    }
    const o = (j * N + i) * 4;
    const k = a ? l / a : 0;
    for (let c = 0; c < 3; c++) px[o + c] = Math.round(bg[c] * (1 - k) + line[c] * k);
    px[o + 3] = Math.round((a / 4) * 255);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0);
ihdr.writeUInt32BE(N, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let j = 0; j < N; j++) {
  raw[j * (N * 4 + 1)] = 0;
  Buffer.from(px.buffer, j * N * 4, N * 4).copy(raw, j * (N * 4 + 1) + 1);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'electron', 'icon.png');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`icon.png: ${png.length} bytes`);
