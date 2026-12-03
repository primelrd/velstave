// Live phantom-sound test in the packaged app: open a real song with effects,
// leave it stopped and watch every meter; then hammer play/stop, keyboard
// notes and mute, and watch again. Nothing may sound while stopped.
//   node scripts/test-live-idle.mjs ["<song.slatewave>"] [exe]
import assert from 'node:assert/strict';
import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

// a song file to test, or the app's test-only fixture song (drums, bass, chords and lead
// with effects), which the harness loads; Velstave ships no songs of its own
const song = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : null;
const exe = process.argv[3] || defaultExe;
if (song) assert.ok(existsSync(song), `missing ${song}`);
const app = await openApp({ exe });
const { evaluate, until, key, close, errors, dialogs } = app;
const diag = () => evaluate('window.slatewaveDiagnostics()');

async function watchSilence(seconds, label) {
  let loudest = -Infinity;
  let loudestTrack = '';
  for (let i = 0; i < seconds * 4; i++) {
    const d = await diag();
    assert.equal(d.heldNotes, 0, `${label}: notes still held`);
    for (const t of [{ name: 'master', levelDb: d.masterDb }, ...d.tracks]) {
      // true silence (-Infinity dB) arrives as null through the DevTools bridge
      const level = t.levelDb === null ? -Infinity : t.levelDb;
      assert.ok(level === -Infinity || Number.isFinite(level), `${label}: ${t.name} meter is not a number`);
      if (level > loudest) { loudest = level; loudestTrack = t.name; }
    }
    await delay(250);
  }
  assert.ok(loudest <= -90, `${label}: ${loudestTrack} reached ${loudest} dB while stopped`);
  return loudest;
}

try {
  if (song) {
    copyFileSync(song, path.join(dialogs, path.basename(song)));
    const name = path.basename(song).replace(/\.(velstave|slatewave)$/i, '');
    await evaluate(`document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, bubbles: true }))`);
    await until(`document.querySelector('header input')?.value === ${JSON.stringify(name)}`);
  } else {
    await until(`document.querySelector('header input')?.value === 'Test fixture'`);
  }
  await delay(1500);
  const effects = (await evaluate(`window.slatewaveDiagnostics().tracks.length`));
  // start the audio engine with a short play, then stop and leave it idle
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`window.slatewaveDiagnostics().playing`);
  await delay(2000);
  await evaluate(`document.querySelector('button[aria-label="Stop"]').click()`);
  await until(`!window.slatewaveDiagnostics().playing`);
  await delay(7000); // reverb / delay tails ring out
  const idle1 = await watchSilence(20, 'idle after one play');
  assert.equal((await diag()).contextState, 'running', 'audio engine is running while idle');

  // 20 rough cycles: play/stop, a keyboard note, mute toggles
  // typing keys on (the Keys toggle in the transport bar)
  await evaluate(`[...document.querySelectorAll('header button')].find(b => b.textContent.trim() === 'Keys')?.click()`);
  for (let c = 0; c < 20; c++) {
    await evaluate(`document.querySelector('button[aria-label="Play"]')?.click()`);
    await delay(400 + (c % 3) * 200);
    await evaluate(`document.activeElement?.blur()`);
    await key('a', 'KeyA', 'keyDown');
    await delay(60 + (c % 4) * 40);
    await key('a', 'KeyA', 'keyUp');
    await evaluate(`(() => { const m = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'M')[${c % 3}]; m?.click(); m?.click(); })()`);
    await evaluate(`document.querySelector('button[aria-label="Stop"]')?.click()`);
    await delay(150);
  }
  await until(`!window.slatewaveDiagnostics().playing`);
  await delay(8000);
  const idle2 = await watchSilence(15, 'idle after 20 play/stop/note/mute cycles');
  const d = await diag();
  assert.deepEqual(d.phantomLog, [], `phantom sounds were logged: ${JSON.stringify(d.phantomLog)}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', song, tracks: effects, loudestWhileIdleDb: idle1, loudestAfterCyclesDb: idle2, heldNotes: d.heldNotes, phantomLog: d.phantomLog, contextState: d.contextState }, null, 2));
} finally {
  await close();
}
