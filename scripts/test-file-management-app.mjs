// Safe deletion in the packaged app: "Remove from recent" leaves the file on
// disk; moving a project file to the Recycle Bin asks first (cancel keeps it)
// and only then moves it (into a test bin here, never the computer's real one);
// deleting a song puts it in "Recently deleted", from where it can be restored
// or deleted for good; the open song can't be deleted.
//   node scripts/test-file-management-app.mjs [exe]
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors, dialogs } = app;
const songFile = () => readdirSync(dialogs).find((n) => n.endsWith('.velstave'));
const openSongs = async () => {
  if (await evaluate(`!!document.querySelector('[role="dialog"][aria-label="Your songs"]')`)) await evaluate(`document.querySelector('[role="dialog"][aria-label="Your songs"] button[aria-label="Close"]').click()`);
  await evaluate(`document.querySelector('button[title="Your songs"]').click()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Your songs"]')`, 30);
};
const result = {};
try {
  await evaluate('window.confirm = () => true');
  // 1. save an empty song as a file
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  for (let i = 0; i < 50 && !songFile(); i++) await delay(100);
  const file = path.join(dialogs, songFile());
  await openSongs();
  await until(`document.querySelector('[aria-label="Recent project files"] li')`, 30);
  const name = path.basename(file, '.velstave');
  // 2. remove from recent: the list forgets it, the file stays
  await evaluate(`document.querySelector('button[aria-label="Remove ${name} from recent files"]').click()`);
  await until(`!document.querySelector('[aria-label="Recent project files"]')`, 30);
  assert.ok(existsSync(file), 'Remove from recent leaves the file on disk');
  result.removeFromRecentKeepsFile = true;
  // 3. back in the recents (save again), then the Recycle Bin: Cancel keeps it, OK moves it
  await evaluate(`document.querySelector('[role="dialog"][aria-label="Your songs"] button[aria-label="Close"]').click()`);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1200);
  await openSongs();
  await until(`document.querySelector('button[aria-label="Move ${name} to the Recycle Bin"]')`, 30);
  writeFileSync(path.join(dialogs, 'confirm-answer.txt'), 'no');
  await evaluate(`document.querySelector('button[aria-label="Move ${name} to the Recycle Bin"]').click()`);
  await delay(800);
  assert.ok(existsSync(file), 'Cancel keeps the file');
  writeFileSync(path.join(dialogs, 'confirm-answer.txt'), 'yes');
  await evaluate(`document.querySelector('button[aria-label="Move ${name} to the Recycle Bin"]').click()`);
  await until(`document.querySelector('[data-delete-note]')?.textContent.includes('Recycle Bin')`, 30);
  assert.ok(!existsSync(file) && existsSync(path.join(dialogs, 'recycle-bin', path.basename(file))), 'the file went to the bin, not deleted');
  result.recycleBin = 'cancel kept it; OK moved it to the bin';

  // 4. songs inside Velstave: a second song, then delete the first into Recently deleted
  const firstName = await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Your songs"] .text-sm.font-semibold')].map(e => e.textContent)[0]`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Your songs"] button')].find(b => b.textContent.includes('New empty song')).click()`);
  await delay(1500);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  await delay(1200);
  await openSongs();
  await until(`document.querySelectorAll('[role="dialog"][aria-label="Your songs"] button[aria-label^="Delete "]').length >= 2`, 30);
  const songs = await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Your songs"] button[aria-label^="Delete "]')].map(b => ({ label: b.getAttribute('aria-label'), disabled: b.disabled }))`);
  assert.ok(songs.some((s) => s.disabled), `the open song can't be deleted: ${JSON.stringify(songs)}`);
  const victim = songs.find((s) => !s.disabled).label.slice('Delete '.length);
  await evaluate(`document.querySelector('[role="dialog"][aria-label="Your songs"] button[aria-label="Delete ${victim}"]').click()`);
  await until(`document.querySelector('[aria-label="Recently deleted"]')`, 30);
  await evaluate(`document.querySelector('[aria-label="Recently deleted"] button[aria-expanded]').click()`);
  await until(`document.querySelector('[data-trashed-song="${victim}"]')`, 30);
  assert.ok(!(await evaluate(`!!document.querySelector('[role="dialog"][aria-label="Your songs"] button[aria-label="Delete ${victim}"]')`)), 'gone from the song list');
  // restore it
  await evaluate(`[...document.querySelectorAll('[data-trashed-song="${victim}"] button')].find(b => b.textContent.includes('Restore')).click()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Your songs"] button[aria-label="Delete ${victim}"]')`, 30);
  result.restore = victim;
  // delete again, then forever
  await evaluate(`document.querySelector('[role="dialog"][aria-label="Your songs"] button[aria-label="Delete ${victim}"]').click()`);
  await until(`document.querySelector('[aria-label="Recently deleted"]')`, 30);
  if (!(await evaluate(`!!document.querySelector('[data-trashed-song="${victim}"]')`))) await evaluate(`document.querySelector('[aria-label="Recently deleted"] button[aria-expanded]').click()`);
  await until(`document.querySelector('[data-trashed-song="${victim}"]')`, 30);
  await evaluate(`document.querySelector('button[aria-label="Delete ${victim} forever"]').click()`);
  await until(`!document.querySelector('[aria-label="Recently deleted"]')`, 30);
  const stillThere = await evaluate(`(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); const all = await new Promise((res) => { const r = db.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => res(r.result); }); db.close(); return all.map(p => p.name); })()`);
  assert.ok(!stillThere.includes(victim), `deleted for good: ${stillThere}`);
  result.deleteForever = true;
  result.firstListed = firstName;
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
