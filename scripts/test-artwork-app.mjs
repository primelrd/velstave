// Song artwork and the player's Lyrics mode in the packaged app: a PNG is
// chosen and framed (fit, zoom, blur, dim); a fake "PNG" is refused; an
// animated GIF plays, pauses, holds its first frame and freezes while the
// window is minimized; the Lyrics mode shows the empty state, then the
// Writer's timed lines, lights the line being played, jumps when a line is
// clicked, and switching modes never stops playback; artwork is saved with the
// song.
//   node scripts/test-artwork-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { gif } from './test-artwork.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
const setRange = (label, v) => evaluate(`(() => { const i = document.querySelector('[aria-label="Song artwork"] input[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${v}'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const chooseFile = (js) => evaluate(`(async () => {
  const file = await (${js})();
  const dt = new DataTransfer(); dt.items.add(file);
  const input = document.querySelector('input[data-artwork-file]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
const player = (sel = '') => `document.querySelector('[aria-label="Music player"] ${sel}')`;
const clickBtn = (scope, text) => evaluate(`[...document.querySelectorAll('${scope} button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`);
const result = {};
try {
  await until(`${player('[data-player-source="song"]')} || document.querySelector('[data-player-source="song"]')`, 40);
  assert.equal(await evaluate(`${player('[data-artwork]')}.dataset.artwork`), 'none');
  // 1. a PNG made on the spot (400x200, two colours)
  await evaluate(`document.querySelector('button[aria-label="Edit artwork"]').click()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Song artwork"]')`, 20);
  await chooseFile(`async () => { const c = new OffscreenCanvas(400, 200); const g = c.getContext('2d'); g.fillStyle = '#e11d48'; g.fillRect(0, 0, 200, 200); g.fillStyle = '#0ea5e9'; g.fillRect(200, 0, 200, 200); return new File([await c.convertToBlob({ type: 'image/png' })], 'cover.png', { type: 'image/png' }); }`);
  await until(`${player('[data-artwork="still"] img')}?.complete`, 30);
  await clickBtn('[aria-label="Song artwork"] [aria-label="Framing"]', 'Fit');
  await setRange('Zoom', 2);
  await setRange('Blur', 4);
  await setRange('Dim', 0.3);
  await delay(300);
  const style = await evaluate(`(() => { const i = ${player('[data-artwork] img')}; return { fit: i.style.objectFit, transform: i.style.transform, filter: i.style.filter, dim: !!${player('[data-artwork] img')}.nextElementSibling }; })()`);
  assert.deepEqual(style, { fit: 'contain', transform: 'scale(2)', filter: 'blur(4px)', dim: true }, JSON.stringify(style));
  result.png = style;
  // 2. a text file named .png is refused and the artwork stays
  await chooseFile(`async () => new File(['not an image'], 'fake.png', { type: 'image/png' })`);
  await until(`document.body.textContent.includes("isn't a PNG, JPEG, WebP or GIF")`, 20);
  assert.equal(await evaluate(`${player('[data-artwork]')}.dataset.artwork`), 'still');
  result.fakeRefused = true;
  // 3. an animated GIF: plays, pauses, still frame, play again
  const gifB64 = Buffer.from(gif(4)).toString('base64');
  await chooseFile(`async () => new File([Uint8Array.from(atob('${gifB64}'), c => c.charCodeAt(0))], 'loop.gif', { type: 'image/gif' })`);
  await until(`${player('[data-artwork="moving"] img')}`, 80);
  assert.ok((await evaluate(`document.querySelector('[aria-label="Song artwork"]').textContent`)).includes('4 frames'));
  await clickBtn('[aria-label="Song artwork"] [aria-label="Animation"]', 'Pause');
  await until(`${player('[data-artwork="frozen"] canvas')} && !${player('[data-artwork] img')}`, 20);
  await clickBtn('[aria-label="Song artwork"] [aria-label="Animation"]', 'Still');
  await until(`${player('[data-artwork="frozen"]')}`, 20);
  await clickBtn('[aria-label="Song artwork"] [aria-label="Animation"]', 'Play');
  await until(`${player('[data-artwork="moving"] img')}`, 80);
  result.gif = 'play, pause, still, play';
  await evaluate(`document.querySelector('[aria-label="Song artwork"] button[aria-label="Close"]').click()`);
  // 4. minimized: the GIF stops decoding; restored: it moves again
  await evaluate(`window.slatewaveDesktop.testWindow('minimize')`);
  await until(`${player('[data-artwork="frozen"]')}`, 30);
  await evaluate(`window.slatewaveDesktop.testWindow('restore')`);
  await until(`${player('[data-artwork="moving"]')}`, 30);
  result.minimizedFreezes = true;

  // 5. Lyrics mode: empty state, then the Writer's lines
  await evaluate(`${player('button[aria-label="Lyrics"]')}.click()`);
  await until(`${player('[data-player-lyrics="empty"]')}`, 20);
  await clickBtn('[aria-label="Music player"]', 'Generate from audio');
  await until(`document.querySelector('[data-lyrics-writer] [data-generate-lyrics]')`, 30);
  await evaluate(`(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['[00:00.50]first line\\n[00:02.00]second line\\n[00:04.00]third line'], 'song.lrc', { type: 'text/plain' }));
    const input = document.querySelector('[data-lyrics-writer] input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`document.querySelectorAll('[data-player-line]').length === 3`, 30);
  // play: the current line follows; switching modes doesn't stop playback
  await evaluate(`document.querySelector('[aria-label="Music player"] button[aria-label="Play song"]').click()`);
  await until(`${player('[data-player-line][data-current]')}?.textContent.includes('second line')`, 80);
  await evaluate(`${player('button[aria-label="Artwork"]')}.click()`);
  const p1 = await evaluate(`window.slatewaveDiagnostics().beat`);
  await delay(800);
  await evaluate(`${player('button[aria-label="Lyrics"]')}.click()`);
  await delay(400);
  const d = await evaluate(`window.slatewaveDiagnostics()`);
  assert.ok(d.playing && d.beat > p1, `playback carried on through the mode switch (${p1} -> ${d.beat})`);
  await until(`${player('[data-player-line][data-current]')}?.textContent.includes('third line')`, 80);
  await evaluate(`document.querySelector('[aria-label="Music player"] button[aria-label="Pause song"]').click()`);
  result.followed = true;
  // click a line: the song jumps to it
  await evaluate(`[...document.querySelectorAll('[data-player-line]')].find(b => b.textContent.includes('first line')).click()`);
  await delay(300);
  const sec = await evaluate(`(() => { const d = window.slatewaveDiagnostics(); return d.position; })()`);
  assert.ok(sec > 0 && sec < 2, `jumped to the first line (${sec} beats)`);
  await evaluate(`${player('input[aria-label="Show lyric times"]')}.click()`);
  assert.ok((await evaluate(`${player('[data-player-lyrics]')}.textContent`)).includes('0:00.50'));
  result.seek = sec;

  // 6. saved with the song: reload and the GIF is back with its settings
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))`);
  await delay(1500);
  await evaluate('location.reload()');
  await until(`document.querySelector('[data-player-source="song"]')`, 60);
  await evaluate(`${player('button[aria-label="Artwork"]')}?.click()`);
  await until(`${player('[data-artwork="moving"] img')}`, 30);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
