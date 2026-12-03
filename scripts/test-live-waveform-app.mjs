// The live recording waveform keeps growing for as long as the recording runs.
// Chromium's fake capture device feeds a generated tone (never a real
// microphone, nothing is kept) into an audio track while recording. At each
// checkpoint the waveform actually painted on the live take's canvas is
// measured (the rightmost painted column, read back from the canvas) and
// compared with how long the take is. The take must also become a clip of the
// same length when recording stops.
// (1.3.5: the canvas was sized once at the start of a take, 64 beats wide, so
//  the waveform stopped growing after 64 beats while recording carried on.)
//   node scripts/test-live-waveform-app.mjs [exe]
//   SLATEWAVE_LONG=1 adds the 3 and 10 minute checkpoints.
//   SLATEWAVE_BPM / SLATEWAVE_ZOOM_IN pick the tempo and zoom steps (default 240 BPM, 2 zoom-ins).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const exe = process.argv[2] || defaultExe;
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-livewave-'));
const checkpoints = [15, 30, 60, ...(process.env.SLATEWAVE_LONG ? [180, 600] : [])];
const bpm = Number(process.env.SLATEWAVE_BPM || 240);
const zoomIns = Number(process.env.SLATEWAVE_ZOOM_IN ?? 2);

// a 4 s tone (220 Hz, swelling) as 16-bit mono WAV for the fake capture device
const rate = 48000;
const n = rate * 4;
const wav = Buffer.alloc(44 + n * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * (0.25 + 0.5 * Math.abs(Math.sin((Math.PI * i) / rate))) * 32767), 44 + i * 2);
const tone = path.join(work, 'tone.wav');
writeFileSync(tone, wav);

const result = { bpm, checkpoints: [] };
const app = await openApp({ exe, work, visible: true, extraArgs: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${tone}`] });
const { evaluate, until, close, errors } = app;
try {
  await evaluate(`(() => { const i = document.querySelector('input[aria-label="BPM"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${bpm}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`);
  for (let i = 0; i < zoomIns; i++) await evaluate(`document.querySelector('button[title="Zoom in"]').click()`);
  // no count-in, so the take starts at once
  await evaluate(`[...document.querySelectorAll('button')].find(b => /^\\s*\\+\\s*Audio\\s*$/.test(b.textContent))?.click()`);
  await delay(500);
  const clipsBefore = await evaluate(`document.querySelectorAll('[role="button"][aria-label*=" on "]').length`);
  await evaluate(`document.querySelector('button[aria-label="Record"]').click()`);
  const TAKE = `[...document.querySelectorAll('[data-live-take]')].find((e) => e.style.display === 'block')`;
  await until(`!!${TAKE}`, 60);
  const t0 = Date.now();
  // the painted waveform versus the take's length, in seconds
  const measure = () => evaluate(`(() => {
    const box = ${TAKE}; const cv = box.querySelector('canvas');
    const s = document.querySelector('[data-timeline-scroller]'); const zoom = Number(s.dataset.zoom);
    const scale = Number(cv.dataset.scale || 1);
    const g = cv.getContext('2d'); const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let right = -1;
    for (let x = cv.width - 1; x >= 0 && right < 0; x--) for (let y = 0; y < cv.height; y++) if (d[(y * cv.width + x) * 4 + 3]) { right = x; break; }
    const spb = 60 / ${bpm};
    return { takeSec: (parseFloat(box.style.width) / zoom) * spb, paintedSec: ((right + 1) / scale / zoom) * spb, canvasPx: cv.width, scale, buckets: Number(cv.dataset.bars || 0), recording: !!window.slatewaveDiagnostics().recording };
  })()`);
  for (const at of checkpoints) {
    while (Date.now() - t0 < at * 1000) await delay(250);
    const m = await measure();
    const row = { at, ...m, gapSec: +(m.takeSec - m.paintedSec).toFixed(2) };
    result.checkpoints.push(row);
    console.error(JSON.stringify(row));
  }
  await evaluate(`document.querySelector('button[aria-label="Record"]').click()`);
  await until(`document.querySelectorAll('[role="button"][aria-label*=" on "]').length > ${clipsBefore}`, 120);
  await delay(800);
  result.clip = await evaluate(`(() => { const s = document.querySelector('[data-timeline-scroller]'); const zoom = Number(s.dataset.zoom); const c = [...document.querySelectorAll('[role="button"][aria-label*=" on "]')].at(-1); return { sec: (c.getBoundingClientRect().width / zoom) * 60 / ${bpm} }; })()`);
  const last = result.checkpoints.at(-1);
  for (const c of result.checkpoints) {
    assert.ok(c.takeSec >= c.at - 3, `the take grew for the whole recording: ${JSON.stringify(c)}`);
    assert.ok(c.gapSec <= 0.6, `the painted waveform reaches the end of the take at ${c.at} s: ${JSON.stringify(c)}`);
  }
  assert.ok(Math.abs(result.clip.sec - last.takeSec) < 3, `the finished clip is as long as the take: ${JSON.stringify(result.clip)}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', ...result }, null, 1));
  throw e;
} finally {
  await close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
