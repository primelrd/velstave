// Open/close consistency in the packaged app: the Lyrics Writer and Idea Space
// buttons open on the first click and close on the second (the timeline gets its
// space back, the lyrics stay); the side dock's X closes too; an open bottom tab
// clicked again closes the panel; the player's Lyrics button expands it and,
// clicked again, shrinks it back, without stopping playback.
//   node scripts/test-toggles-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
const result = {};
const timelineW = () => evaluate(`document.querySelector('[data-timeline-scroller]').getBoundingClientRect().width`);
const click = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
const pressed = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)}).getAttribute('aria-pressed')`);
try {
  const w0 = await timelineW();
  // Lyrics Writer: open, type, close with the button, reopen (text kept), close with X
  await click('button[aria-label="Lyrics Writer"]');
  await until(`document.querySelector('[data-dock="side"] [data-lyrics-writer]')`, 30);
  assert.equal(await pressed('button[aria-label="Lyrics Writer"]'), 'true');
  assert.ok((await timelineW()) < w0 - 100, 'the writer takes room');
  await evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['[Verse]\\nkeep this line'], 'l.txt', { type: 'text/plain' })); const i = document.querySelector('[data-lyrics-writer] input[type="file"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelectorAll('[data-lyrics-writer] [data-lyric-line]').length === 1`, 30);
  await click('button[aria-label="Lyrics Writer"]');
  await until(`!document.querySelector('[data-lyrics-writer]')`, 20);
  assert.equal(await pressed('button[aria-label="Lyrics Writer"]'), 'false');
  assert.ok(Math.abs((await timelineW()) - w0) < 2, 'the timeline gets its room back');
  for (let i = 0; i < 4; i++) { await click('button[aria-label="Lyrics Writer"]'); await delay(150); }
  assert.ok(!(await evaluate(`!!document.querySelector('[data-lyrics-writer]')`)), 'an even number of clicks leaves it closed');
  await click('button[aria-label="Lyrics Writer"]');
  await until(`document.querySelector('[data-lyrics-writer] [aria-label="Lyric line"]')?.value === 'keep this line'`, 20);
  await click('button[aria-label="Close Lyrics"]');
  await until(`!document.querySelector('[data-lyrics-writer]')`, 20);
  result.lyricsWriter = 'button opens/closes, X closes, text kept';
  // Idea Space
  await click('button[aria-label="Idea Space"]');
  await until(`document.querySelector('[data-idea-space]')`, 20);
  await click('button[aria-label="Idea Space"]');
  await until(`!document.querySelector('[data-idea-space]')`, 20);
  result.ideaSpace = true;
  // bottom tabs: the open tab clicked again closes the panel
  await evaluate(`[...document.querySelectorAll('[data-panel-tab="mixer"]')][0].click()`);
  await until(`document.querySelector('[data-panel-tab="mixer"]').getAttribute('aria-pressed') === 'true'`, 20);
  await evaluate(`document.querySelector('[data-panel-tab="mixer"]').click()`);
  await until(`document.querySelector('[data-panel-tab="mixer"]').getAttribute('aria-pressed') === 'false'`, 20);
  await evaluate(`document.querySelector('[data-panel-tab="mixer"]').click()`);
  await until(`document.querySelector('[data-panel-tab="mixer"]').getAttribute('aria-pressed') === 'true'`, 20);
  result.bottomTabs = true;
  // player: compact, then lyrics, then compact again, while playing
  const ph = () => evaluate(`document.querySelector('[aria-label="Music player"]').getBoundingClientRect().height`);
  const compact = await ph();
  await click('button[aria-label="Play"]');
  await delay(500);
  await click('[aria-label="Music player"] button[aria-label="Lyrics"]');
  await until(`document.querySelector('[data-player-expanded="lyrics"]')`, 20);
  const expanded = await ph();
  const b1 = await evaluate('window.slatewaveDiagnostics().beat');
  await click('[aria-label="Music player"] button[aria-label="Lyrics"]');
  await until(`!document.querySelector('[data-player-expanded]')`, 20);
  await delay(400);
  const d = await evaluate('window.slatewaveDiagnostics()');
  assert.ok(expanded > compact + 120 && Math.abs((await ph()) - compact) < 2, `player grows and shrinks: ${compact} -> ${expanded}`);
  assert.ok(d.playing && d.beat > b1, 'playback carried on');
  assert.equal(await pressed('[aria-label="Music player"] button[aria-label="Lyrics"]'), 'false');
  result.player = { compact: Math.round(compact), expanded: Math.round(expanded) };
  await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
