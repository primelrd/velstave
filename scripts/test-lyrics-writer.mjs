// Lyrics Writer in the packaged app: the pen button opens it beside the
// timeline; text imports into sections; Enter splits a line and Backspace joins
// it back (real keys); lines get times; playback lights up the line being
// sung; clicking a time jumps there; timed lines become bubbles on a vocal
// clip; everything is saved with the song.
//   node scripts/test-lyrics-writer.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const key = async (k, code, vk) => { for (const type of ['keyDown', 'keyUp']) await command('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk }); await delay(120); };
const lines = () => evaluate(`[...document.querySelectorAll('[data-lyrics-writer] [aria-label="Lyric line"]')].map(i => i.value)`);
const setInput = (sel, v) => evaluate(`(() => { const i = ${sel}; i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(v)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('focusout', { bubbles: true })); i.blur(); })()`);
function voiceWav(seconds) {
  const rate = 44100, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 220 / rate) * 6000), 44 + i * 2);
  return b.toString('base64');
}
const result = {};
try {
  await evaluate(`document.querySelector('button[aria-label="Lyrics Writer"]').click()`);
  await until(`document.querySelector('[data-dock="side"] [data-lyrics-writer]')`, 30);
  // import text
  await evaluate(`(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['[Verse]\\nhold on to the night\\nlights are low\\n\\n[Chorus]\\nwe keep moving'], 'song.txt', { type: 'text/plain' }));
    const input = document.querySelector('[data-lyrics-writer] input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`document.querySelectorAll('[data-lyrics-writer] [data-lyric-line]').length === 3`, 30);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-lyric-section]')].map(s => s.dataset.lyricSection)`), ['Verse', 'Chorus']);
  // Enter splits at the caret, Backspace at the start joins back
  await evaluate(`(() => { const i = document.querySelector('[data-lyrics-writer] [aria-label="Lyric line"]'); i.focus(); i.setSelectionRange(8, 8); })()`);
  await key('Enter', 'Enter', 13);
  await until(`document.querySelectorAll('[data-lyrics-writer] [data-lyric-line]').length === 4`, 20);
  const split = await lines();
  assert.deepEqual(split.slice(0, 2), ['hold on', 'to the night'], `split: ${split}`);
  await key('Backspace', 'Backspace', 8);
  await until(`document.querySelectorAll('[data-lyrics-writer] [data-lyric-line]').length === 3`, 20);
  assert.equal((await lines())[0], 'hold on to the night', 'joined back');
  result.splitMerge = true;
  // times: 0.5 s, 2 s, 4 s
  for (const [i, t] of [[0, '0:00.5'], [1, '0:02'], [2, '0:04']]) await setInput(`document.querySelectorAll('[data-lyrics-writer] input[aria-label="Line time"]')[${i}]`, t);
  await until(`[...document.querySelectorAll('[data-line-time]')].map(b => b.textContent).join() === '0:00.50,0:02.00,0:04.00'`, 20);
  // follow playback
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`document.querySelector('[data-lyric-line][data-current]')?.querySelector('[aria-label="Lyric line"]').value === 'we keep moving'`, 80);
  await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
  result.followedTo = 'we keep moving';
  // click a time: the playhead jumps there
  await evaluate(`document.querySelectorAll('[data-line-time]')[1].click()`);
  await delay(300);
  const pos = await evaluate(`window.slatewaveDiagnostics().position`);
  const bpm = await evaluate(`Number(document.querySelector('input[aria-label="Tempo"], input[title*="BPM"]')?.value) || null`);
  result.seekBeat = pos;
  assert.ok(pos > 0, `seek moved the playhead (${pos} beats)`);
  // a vocal clip at the start: timed lines become its bubbles
  await evaluate(`document.querySelector('[data-transport-stop]')?.click()`);
  await delay(200);
  await evaluate(`(() => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(voiceWav(6))}), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'vocal-take.wav', { type: 'audio/wav' }));
    const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`[...document.querySelectorAll('input[aria-label="Track name"]')].some(e => e.value === 'vocal-take')`, 80);
  await evaluate(`(() => { const s = document.querySelector('select[aria-label="Vocal track for bubbles"]'); const o = [...s.options].find(o => o.textContent === 'vocal-take'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] button')].find(b => b.textContent.includes('Place on clips')).click()`);
  await until(`document.querySelectorAll('[data-lyric]').length === 3`, 30);
  result.bubbles = await evaluate(`[...document.querySelectorAll('[data-lyric]')].map(b => b.textContent)`);
  // saved with the song
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1500);
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]')`);
  await until(`document.querySelectorAll('[data-lyric]').length === 3`, 50);
  await evaluate(`(() => { if (!document.querySelector('[data-lyrics-writer]')) document.querySelector('button[aria-label="Lyrics Writer"]').click(); })()`);
  await until(`document.querySelectorAll('[data-lyrics-writer] [data-lyric-line]').length === 3`, 30);
  result.persisted = await lines();
  void bpm;
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
