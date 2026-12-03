// Piano roll ghost notes in the packaged app: opening the demo's Keys clip shows
// the other instrument tracks' notes under it (faint, not clickable); the
// Ghosts button hides them and the choice is remembered.
//   node scripts/test-ghost-notes-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
try {
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
  await until(`document.querySelector('[aria-label="MIDI note grid"]')`, 50);
  await until(`document.querySelectorAll('[data-ghost-note]').length > 0`, 30);
  const ghosts = await evaluate(`[...new Set([...document.querySelectorAll('[data-ghost-note]')].map(g => g.dataset.ghostNote))]`);
  assert.ok(!ghosts.includes('Keys'), `the clip's own track is not a ghost: ${ghosts}`);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('[data-ghost-note]')).pointerEvents`), 'none', 'ghosts cannot be clicked');
  const own = await evaluate(`document.querySelectorAll('[aria-label="MIDI note grid"] [data-note-id]').length`);
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ghosts').click()`);
  await until(`document.querySelectorAll('[data-ghost-note]').length === 0`, 20);
  assert.equal(await evaluate(`document.querySelectorAll('[aria-label="MIDI note grid"] [data-note-id]').length`), own, 'own notes unchanged');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('slatewave:edit') || '{}').ghostNotes`), false, 'choice remembered');
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ghostTracks: ghosts, ownNotes: own }, null, 2));
} finally {
  await close();
}
