// Idea Space and project portability in the packaged app. On one "computer"
// (a throwaway profile): an idea is made from the song and changed (tempo and a
// track), the main song stays as it was, one track is copied into the main song,
// artwork, timed lyrics and an effect order are added, and the song is saved as a
// .velstave file. On a second, empty profile the file is opened: the idea, the
// main song, the artwork, the lyrics, the effect order and every sound are there.
//   node scripts/test-ideas-portability-app.mjs [exe]
import assert from 'node:assert/strict';
import { copyFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const exe = process.argv[2] || defaultExe;
const result = {};
const bpmOf = (ev) => ev(`Number(document.querySelector('input[aria-label="BPM"]').value)`);
const tracksOf = (ev) => ev(`[...document.querySelectorAll('input[aria-label="Track name"]')].map(i => i.value)`);
// type, let React take the draft, then leave the field (that commits it)
const setBpm = async (ev, v) => { await ev(`(() => { const i = document.querySelector('input[aria-label="BPM"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${v}'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await delay(150); await ev(`document.querySelector('input[aria-label="BPM"]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`); await delay(150); };
const ideaRow = (name) => `document.querySelector('[data-idea-row="${name}"]')`;
const clickIn = (ev, scope, text) => ev(`[...${scope}.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)})).click()`);

// ---------------- computer A ----------------
let fileA;
{
  const app = await openApp({ exe });
  const { evaluate: ev, until, close, errors, dialogs } = app;
  try {
    await ev('window.confirm = () => true');
    const mainTracks = await tracksOf(ev);
    const mainBpm = await bpmOf(ev);
    // a new idea from the song, then change it
    await ev(`document.querySelector('button[aria-label="Idea Space"]').click()`);
    await until(`document.querySelector('[data-idea-space]')`, 30);
    await clickIn(ev, `document.querySelector('[data-idea-space]')`, 'New idea from the song');
    await until(`document.querySelector('[data-active-idea="Idea 1"]')`, 30);
    await setBpm(ev, mainBpm + 30);
    await until(`window.slatewaveDiagnostics && Number(document.querySelector('input[aria-label="BPM"]').value) === ${mainBpm + 30}`, 30);
    await ev(`(() => { const i = document.querySelectorAll('input[aria-label="Track name"]')[0]; i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Idea drums'); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
    await until(`document.querySelectorAll('input[aria-label="Track name"]')[0].value === 'Idea drums'`, 30);
    // back to the main song: untouched
    await clickIn(ev, ideaRow('main'), 'Switch to');
    await until(`!document.querySelector('[data-active-idea]')`, 30);
    assert.equal(await bpmOf(ev), mainBpm, 'main song tempo untouched');
    assert.deepEqual(await tracksOf(ev), mainTracks, 'main song tracks untouched');
    // and the idea kept its changes
    await clickIn(ev, ideaRow('Idea 1'), 'Switch to');
    await until(`document.querySelector('[data-active-idea="Idea 1"]')`, 30);
    assert.equal(await bpmOf(ev), mainBpm + 30);
    assert.equal((await tracksOf(ev))[0], 'Idea drums');
    result.switching = { mainBpm, ideaBpm: mainBpm + 30 };
    // copy the changed track into the main song
    await clickIn(ev, ideaRow('Idea 1'), 'Tracks to main song');
    await until(`document.querySelector('[data-pick-tracks] input[type="checkbox"]')`, 20);
    await ev(`document.querySelector('[data-pick-tracks] input[type="checkbox"]').click()`);
    await clickIn(ev, `document.querySelector('[data-pick-tracks]')`, 'Copy 1');
    await clickIn(ev, ideaRow('main'), 'Switch to');
    await until(`!document.querySelector('[data-active-idea]')`, 30);
    const mainNow = await tracksOf(ev);
    assert.deepEqual(mainNow, [...mainTracks, 'Idea drums'], `copied into the main song: ${mainNow}`);
    result.copiedTrack = 'Idea drums';

    // artwork, lyrics and an effect order
    await ev(`document.querySelector('button[aria-label="Edit artwork"]').click()`);
    await until(`document.querySelector('input[data-artwork-file]')`, 20);
    await ev(`(async () => { const c = new OffscreenCanvas(320, 320); const g = c.getContext('2d'); g.fillStyle = '#16a34a'; g.fillRect(0, 0, 320, 320); const f = new File([await c.convertToBlob({ type: 'image/png' })], 'cover.png', { type: 'image/png' }); const dt = new DataTransfer(); dt.items.add(f); const i = document.querySelector('input[data-artwork-file]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(`document.querySelector('[aria-label="Music player"] [data-artwork="still"]')`, 30);
    await ev(`document.querySelector('[aria-label="Song artwork"] button[aria-label="Close"]').click()`);
    await ev(`document.querySelector('button[aria-label="Lyrics Writer"]').click()`);
    await until(`document.querySelector('[data-lyrics-writer] input[type="file"]')`, 30);
    await ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['[00:01.00]carry this song\\n[00:03.00]to another computer'], 'l.lrc', { type: 'text/plain' })); const i = document.querySelector('[data-lyrics-writer] input[type="file"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(`document.querySelectorAll('[data-lyrics-writer] [data-lyric-line]').length === 2`, 30);
    await ev(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on Keys')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
    await ev(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
    for (const n of ['Chorus', 'Hall Reverb', 'Tape Echo']) {
      await ev(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(n)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes(${JSON.stringify(n)}))`, 30);
      await ev(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
      await delay(150);
    }
    await ev(`document.querySelector('button[aria-label="Play"]').click()`);
    await until(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').wiredOrder.length >= 3`, 100);
    result.effectOrder = await ev(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').wiredOrder`);
    await ev(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
    // save as a file
    await ev(`document.querySelector('button[title^="Save"]').click()`);
    for (let i = 0; i < 80 && !readdirSync(dialogs).some((n) => n.endsWith('.velstave')); i++) await delay(100);
    await delay(800);
    fileA = path.join(dialogs, readdirSync(dialogs).find((n) => n.endsWith('.velstave')));
    const carry = path.join(mkdtempSync(path.join(tmpdir(), 'slatewave-carry-')), 'carried.velstave');
    copyFileSync(fileA, carry);
    fileA = carry;
    assert.deepEqual(errors, [], 'no renderer errors on A');
    result.saved = path.basename(fileA);
    result.mainTracks = mainNow;
  } finally {
    await close();
  }
}

// ---------------- computer B: an empty profile ----------------
{
  const app = await openApp({ exe });
  const { evaluate: ev, until, close, errors, dialogs } = app;
  try {
    copyFileSync(fileA, path.join(dialogs, 'carried.velstave'));
    await ev(`document.querySelector('button[title="Your songs"]').click()`);
    await until(`document.querySelector('[role="dialog"][aria-label="Your songs"]')`, 30);
    await clickIn(ev, `document.querySelector('[role="dialog"][aria-label="Your songs"]')`, 'Open project file');
    await until(`document.body.textContent.includes('Opened carried.velstave') || document.body.textContent.includes('Opened carried')`, 150);
    await delay(1500);
    assert.ok(!(await ev(`document.body.textContent.includes('could not be reopened')`)), 'every sound came along');
    assert.deepEqual(await tracksOf(ev), result.mainTracks, 'main song tracks');
    // artwork, lyrics
    await until(`document.querySelector('[aria-label="Music player"] [data-artwork="still"] img')`, 30);
    await ev(`document.querySelector('[aria-label="Music player"] button[aria-label="Lyrics"]').click()`);
    await until(`document.querySelectorAll('[data-player-line]').length === 2`, 30);
    // effect order
    await ev(`document.querySelector('button[aria-label="Play"]').click()`);
    await until(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').wiredOrder.length >= 3`, 100);
    assert.deepEqual(await ev(`window.slatewaveDiagnostics().tracks.find(t => t.name === 'Keys').wiredOrder`), result.effectOrder, 'effect order');
    await ev(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
    // the idea, with its own tempo and track
    await ev(`document.querySelector('button[aria-label="Idea Space"]').click()`);
    await until(`${ideaRow('Idea 1')}`, 30);
    await clickIn(ev, ideaRow('Idea 1'), 'Switch to');
    await until(`document.querySelector('[data-active-idea="Idea 1"]')`, 30);
    assert.equal(await bpmOf(ev), result.switching.ideaBpm, 'idea tempo');
    assert.equal((await tracksOf(ev))[0], 'Idea drums', 'idea track');
    assert.deepEqual(errors, [], 'no renderer errors on B');
    result.openedElsewhere = { artwork: true, lyrics: 2, effectOrder: true, idea: true };
    console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
  } finally {
    await close();
  }
}
