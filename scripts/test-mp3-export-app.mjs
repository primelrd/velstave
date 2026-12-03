// MP3 export in the packaged app: the demo song with artwork is exported as an
// MP3 from the Export dialog; the file has an ID3 tag with the song title and
// the cover picture, its frames decode back to stereo music of the song's
// length, and its size matches the chosen bit rate.
//   node scripts/test-mp3-export-app.mjs [exe]
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors, dialogs } = app;
const setSelect = (label, v) => evaluate(`(() => { const s = document.querySelector('[role="dialog"] select[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${v}'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const result = {};
try {
  // a cover picture for the tag
  await evaluate(`document.querySelector('button[aria-label="Edit artwork"]').click()`);
  await until(`document.querySelector('input[data-artwork-file]')`, 20);
  await evaluate(`(async () => { const c = new OffscreenCanvas(64, 64); const g = c.getContext('2d'); g.fillStyle = '#7c3aed'; g.fillRect(0, 0, 64, 64); const f = new File([await c.convertToBlob({ type: 'image/png' })], 'cover.png', { type: 'image/png' }); const dt = new DataTransfer(); dt.items.add(f); const i = document.querySelector('input[data-artwork-file]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('[aria-label="Music player"] [data-artwork="still"]')`, 30);
  await evaluate(`document.querySelector('[aria-label="Song artwork"] button[aria-label="Close"]').click()`);
  const title = await evaluate(`document.querySelector('header input')?.value`);
  // export
  await evaluate(`document.querySelector('button[title^="Bounce the song"]').click()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Export audio"]')`, 30);
  await setSelect('Format', 'mp3');
  await until(`document.querySelector('[role="dialog"] select[aria-label="MP3 bit rate"]')`, 20);
  await setSelect('MP3 bit rate', '192');
  await evaluate(`(() => { const input = document.querySelector('[role="dialog"] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'mp3-export'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const expectSeconds = await evaluate(`Number((/The whole song \\((\\d+):(\\d+)/.exec(document.querySelector('[role="dialog"]').textContent) || []).slice(1).reduce((s, v, i) => s + Number(v) * (i ? 1 : 60), 0))`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'Render and save…').click()`);
  const file = path.join(dialogs, 'mp3-export.mp3');
  for (let i = 0; i < 1200 && !existsSync(file); i++) await delay(100);
  assert.ok(existsSync(file), 'the MP3 was written');
  await until(`!document.querySelector('[role="dialog"][aria-label="Export audio"]')`, 100);
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('latin1', 0, 3), 'ID3', 'ID3 tag first');
  const tagLen = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const tag = bytes.subarray(10, 10 + tagLen);
  assert.ok(tag.includes(Buffer.from('TIT2')) && tag.includes(Buffer.from(title, 'utf16le')), `title "${title}" is tagged`);
  assert.ok(tag.includes(Buffer.from('APIC')) && tag.includes(Buffer.from('image/png')) && tag.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'cover picture is tagged');
  const audio = bytes.subarray(10 + tagLen);
  assert.ok(audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0, 'MPEG frames follow the tag');
  const decoded = await evaluate(`(async () => {
    const b = Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), c => c.charCodeAt(0));
    const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(b.buffer);
    let l = 0, r = 0, diff = 0; const L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let i = 0; i < L.length; i++) { l += L[i] * L[i]; r += R[i] * R[i]; diff += (L[i] - R[i]) ** 2; }
    return { seconds: buf.duration, channels: buf.numberOfChannels, rmsL: Math.sqrt(l / L.length), rmsR: Math.sqrt(r / R.length), stereo: Math.sqrt(diff / L.length) };
  })()`);
  result.mp3 = { bytes: bytes.length, tagBytes: tagLen + 10, title, ...decoded, expectSeconds };
  assert.equal(decoded.channels, 2);
  assert.ok(decoded.rmsL > 0.01 && decoded.rmsR > 0.01 && decoded.stereo > 0.001, `decodes to stereo music: ${JSON.stringify(decoded)}`);
  assert.ok(decoded.seconds > expectSeconds && decoded.seconds < expectSeconds + 4, `song length plus tail: ${decoded.seconds} vs ${expectSeconds}`);
  const kbps = ((bytes.length - tagLen - 10) * 8) / decoded.seconds / 1000;
  result.mp3.measuredKbps = Math.round(kbps);
  assert.ok(Math.abs(kbps - 192) < 8, `about 192 kbps: ${kbps}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
