// Lyrics transcription in the packaged app, fully offline: a spoken recording
// (made with Windows' own speech synthesiser) becomes timed lines in the Lyrics
// Writer and bubbles on its clip; an instrumental tone produces no lyrics.
// The speech model is the one bundled with the app (SLATEWAVE_MODELS may point at another
// copy); nothing is downloaded and this test has no network. The spoken take is made with
// scripts/lib/speech-reference.ps1 (Windows' speech synthesiser).
//   SLATEWAVE_SPEECH=<speech.wav> node scripts/test-transcribe-app.mjs [exe]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const models = process.env.SLATEWAVE_MODELS;
const speech = process.env.SLATEWAVE_SPEECH;
assert.ok(speech, 'set SLATEWAVE_SPEECH (a spoken WAV, see scripts/lib/speech-reference.ps1)');
const app = await openApp({ exe: process.argv[2] || defaultExe, models: models || null });
const { evaluate, until, close, errors } = app;
const importWav = (b64, name) => evaluate(`(() => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([bytes], ${JSON.stringify(name)}, { type: 'audio/wav' }));
  const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
function tone(seconds) {
  const rate = 16000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 220 / rate) * 9000 + Math.sin(i * 2 * Math.PI * 330 / rate) * 6000), 44 + i * 2);
  return b.toString('base64');
}
const selectClip = (track) => evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on ${track}')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
const result = {};
try {
  await importWav(readFileSync(speech).toString('base64'), 'spoken-take.wav');
  await until(`[...document.querySelectorAll('[role="button"]')].some(el => el.getAttribute('aria-label')?.endsWith(' on spoken-take'))`, 80);
  await selectClip('spoken-take');
  await evaluate(`document.querySelector('button[aria-label="Lyrics Writer"]').click()`);
  await until(`document.querySelector('[data-lyrics-writer]')`, 30);
  await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] button')].find(b => b.textContent.includes('Generate from audio')).click()`);
  await until(`[...document.querySelectorAll('[data-generate-lyrics] button')].some(b => b.textContent.startsWith('From the selected clip'))`, 50);
  const t0 = Date.now();
  await evaluate(`[...document.querySelectorAll('[data-generate-lyrics] button')].find(b => b.textContent.startsWith('From the selected clip')).click()`);
  await until(`document.querySelector('[data-generate-result]')`, 1200);
  result.seconds = (Date.now() - t0) / 1000;
  const lines = await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] [aria-label="Lyric line"]')].map(i => i.value)`);
  const text = lines.join(' ').toLowerCase();  for (const w of ['night', 'lights', 'low', 'moving', 'sing', 'time']) assert.ok(text.includes(w), `heard "${w}" in: ${text}`);
  const times = await evaluate(`[...document.querySelectorAll('[data-line-time]')].map(b => b.textContent)`);
  assert.ok(times.length >= 2 && times.every((t) => /\d:\d\d\.\d\d/.test(t)), `lines are timed: ${times}`);
  await until(`document.querySelectorAll('[data-lyric]').length === ${lines.length}`, 30);
  result.speech = { lines, times, bubbles: lines.length };

  // an instrumental tone: nothing invented
  await evaluate(`[...document.querySelectorAll('[data-generate-lyrics] button')].find(b => b.getAttribute('aria-label') === 'Close').click()`);
  await importWav(tone(6), 'instrumental.wav');
  await until(`[...document.querySelectorAll('[role="button"]')].some(el => el.getAttribute('aria-label')?.endsWith(' on instrumental'))`, 80);
  await selectClip('instrumental');
  await delay(300);
  await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] button')].find(b => b.textContent.includes('Generate from audio')).click()`);
  await until(`[...document.querySelectorAll('[data-generate-lyrics] button')].some(b => b.textContent.startsWith('From the selected clip (instrumental'))`, 50);
  await evaluate(`[...document.querySelectorAll('[data-generate-lyrics] button')].find(b => b.textContent.startsWith('From the selected clip')).click()`);
  await until(`document.querySelector('[data-generate-result]')`, 600);
  result.instrumental = await evaluate(`({ n: document.querySelector('[data-generate-result]').dataset.generateResult, text: document.querySelector('[data-generate-result]').textContent })`);
  assert.equal(result.instrumental.n, '0', `no lyrics for an instrumental: ${result.instrumental.text}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
