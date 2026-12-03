// Opening projects every way a person can, in the packaged app (no demo music anywhere):
//  - the start chooser: New Empty Project, Open Existing Project, Recent projects with dates;
//    no demo, starter or sample song; nothing plays by itself
//  - a .slatewave path given at launch (what Windows does on a double-click / Open With)
//  - a second launch with a file while Velstave runs: the running studio opens it, no second window
//  - real file drops (CDP Input.dispatchDragEvent with file paths, as from File Explorer):
//    paths with spaces and Unicode, an older project, missing plugins, an invalid file, a
//    non-project file
//  - unsaved changes: Cancel keeps the song, Discard Changes opens the new one, Save Current
//    Project writes the file first
//  - a missing recent file can be removed from the list without touching anything on disk
//   node scripts/test-open-projects-app.mjs [exe]      (SLATEWAVE_DEV=1 for the development build)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { createProject, createTrack, midiRegion, uid } from '../src/studio/model.js';
import { nativeInstance } from '../src/audio/nativeEffects.js';
import { packProject, unpackProject } from '../src/studio/projectFile.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.argv[2] || defaultExe;
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-open-'));
const songs = path.join(work, 'My Songs — Café Ñandú 東京');
mkdirSync(songs, { recursive: true });
const result = {};

// projects made with Velstave's own file format
async function makeSong(name, { tracks = 2, missingPlugin = false } = {}) {
  const p = createProject(name);
  for (let i = 0; i < tracks; i++) {
    const t = createTrack('midi', i);
    t.name = `Part ${i + 1}`;
    const r = midiRegion(0, 2); r.notes = [{ id: uid('n'), pitch: 60 + i * 4, start: 0, length: 1, velocity: 0.7 }];
    t.regions.push(r);
    t.plugins = [nativeInstance('room-reverb')];
    if (missingPlugin && i === 0) t.plugins.push({ ...nativeInstance('room-reverb'), id: uid('fx'), nativeType: 'no-such-effect', name: 'An effect this version does not have' });
    p.tracks.push(t);
  }
  const { bytes } = await packProject(p, { getAudio: async () => null, getPluginAsset: async () => null, appVersion: 'test' });
  const file = path.join(songs, `${name}.velstave`);
  writeFileSync(file, bytes);
  return file;
}
const launchSong = await makeSong('Launch Song');
const dropSong = await makeSong('Dropped Café — two', { tracks: 3 });
const secondSong = await makeSong('Second Window Song', { tracks: 1 });
const pluginSong = await makeSong('Missing Plugin Song', { tracks: 2, missingPlugin: true });
// an older project: saved by a 1.2 build under the earlier product name, without the fields
// added since (master chain, fade curves, lyrics, follow playhead) and with effects named the old way
async function makeOlderSong(name) {
  const p = createProject(name);
  for (const field of ['master', 'fadeCurve', 'lyrics', 'lyricStyle', 'followPlayhead', 'ideas', 'activeIdea', 'mainArrangement', 'artwork']) delete p[field];
  for (let i = 0; i < 4; i++) {
    const t = createTrack(i === 3 ? 'drums' : 'midi', i);
    t.name = `Old part ${i + 1}`;
    if (t.type === 'midi') { const r = midiRegion(0, 2); r.notes = [{ id: uid('n'), pitch: 57 + i * 3, start: 0, length: 1, velocity: 0.6 }]; t.regions.push(r); }
    t.plugins = [{ ...nativeInstance('hall-reverb'), name: 'Slatewave Hall' }, { ...nativeInstance('master-limiter'), name: 'Slatewave Limiter' }];
    delete t.lyricsHeader;
    p.tracks.push(t);
  }
  const { bytes } = await packProject(p, { getAudio: async () => null, getPluginAsset: async () => null, appVersion: '1.2.0' });
  const file = path.join(songs, `${name}.slatewave`);
  writeFileSync(file, bytes);
  return file;
}
const oldSong = await makeOlderSong('Older Project');
const broken = path.join(songs, 'Broken.slatewave');
writeFileSync(broken, Buffer.from('this is not a Velstave project'));
const textFile = path.join(songs, 'notes.txt');
writeFileSync(textFile, 'not a project');

// launched with a project path, exactly as Windows does for a double-click
const app = await openApp({ exe, work, visible: true, extraArgs: [launchSong] });
const { evaluate, until, close, errors, command, logs, dialogs } = app;
const header = () => evaluate(`document.querySelector('header input')?.value`);
const trackCount = () => evaluate(`document.querySelectorAll('input[aria-label="Track name"]').length`);
const toast = () => evaluate(`[...document.querySelectorAll('div')].map(d => d.textContent).filter(t => /could not|Opened|drop \\.velstave|not a Velstave|could not be found/i.test(t)).slice(-1)[0] || ''`);
const drop = async (file) => {
  const at = await evaluate(`(() => { const r = document.querySelector('[data-timeline-scroller]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 80 }; })()`);
  const data = { items: [], files: [file], dragOperationsMask: 1 };
  await command('Input.dispatchDragEvent', { type: 'dragEnter', x: at.x, y: at.y, data });
  await command('Input.dispatchDragEvent', { type: 'dragOver', x: at.x, y: at.y, data });
  await command('Input.dispatchDragEvent', { type: 'drop', x: at.x, y: at.y, data });
};
try {
  await until(`document.querySelector('header input')?.value === 'Launch Song'`, 150);
  result.launchPath = { opened: await header(), tracks: await trackCount() };
  assert.equal(result.launchPath.tracks, 2, 'the launched file opened with its tracks');

  // the start chooser: only empty / open / recent, no demo music, nothing playing
  await evaluate(`localStorage.removeItem('slatewave:skip-start'); location.reload()`);
  await until(`document.querySelector('[role="dialog"][aria-label="Start"]')`, 150);
  await delay(800);
  result.chooser = await evaluate(`(() => { const d = document.querySelector('[role="dialog"][aria-label="Start"]'); return { text: d.textContent, buttons: [...d.querySelectorAll('button')].map(b => b.textContent.trim()).filter(Boolean), recents: [...d.querySelectorAll('[data-recent-file]')].map(li => li.textContent) }; })()`);
  assert.ok(result.chooser.buttons.some((b) => b.startsWith('New Empty Project')) && result.chooser.buttons.some((b) => b.startsWith('Open Existing Project')), `New Empty / Open Existing: ${result.chooser.buttons}`);
  assert.ok(!/demo|starter|pre-made|sample song/i.test(result.chooser.text), `no demo music offered: ${result.chooser.text}`);
  assert.ok(result.chooser.recents.some((t) => /Launch Song/.test(t) && /modified/.test(t)), `the real recent project with its date: ${result.chooser.recents}`);
  const silent = [];
  for (let i = 0; i < 10; i++) { const d = await evaluate(`window.slatewaveDiagnostics()`); silent.push(d.playing || (Number.isFinite(d.masterDb) && d.masterDb > -70)); await delay(150); }
  result.silentAtStart = !silent.some(Boolean);
  assert.ok(result.silentAtStart, 'nothing plays by itself at startup');
  await evaluate(`document.querySelector('[data-start-new]').click()`);
  await until(`!document.querySelector('[role="dialog"][aria-label="Start"]')`, 30);
  result.newEmpty = { tracks: await trackCount() };
  assert.equal(result.newEmpty.tracks, 0, 'New Empty Project has no tracks at all');

  // dropped from File Explorer: a path with spaces and Unicode
  await drop(dropSong);
  await until(`document.querySelector('header input')?.value === 'Dropped Café — two'`, 60);
  result.drop = { opened: await header(), tracks: await trackCount() };
  assert.equal(result.drop.tracks, 3, 'the dropped project opened with all its tracks');

  // unsaved changes in a file-backed song: Cancel keeps it, Discard opens the other one
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '+ Instrument').click()`);
  await until(`document.querySelectorAll('input[aria-label="Track name"]').length === 4`, 20);
  await drop(pluginSong);
  await until(`document.querySelector('[role="alertdialog"][aria-label="Unsaved changes"]')`, 20);
  result.unsaved = { buttons: await evaluate(`[...document.querySelectorAll('[role="alertdialog"] button')].map(b => b.textContent.trim())`) };
  assert.deepEqual(result.unsaved.buttons, ['Save Current Project', 'Discard Changes', 'Cancel']);
  await evaluate(`document.querySelector('[data-leave="cancel"]').click()`);
  await delay(800);
  result.unsaved.afterCancel = { name: await header(), tracks: await trackCount() };
  assert.deepEqual([result.unsaved.afterCancel.name, result.unsaved.afterCancel.tracks], ['Dropped Café — two', 4], 'Cancel leaves the current project as it was');
  const sizeBefore = statSync(dropSong).size;
  await drop(pluginSong);
  await until(`document.querySelector('[role="alertdialog"][aria-label="Unsaved changes"]')`, 20);
  await evaluate(`document.querySelector('[data-leave="save"]').click()`);
  await until(`document.querySelector('header input')?.value === 'Missing Plugin Song'`, 60);
  result.unsaved.savedFirst = statSync(dropSong).size !== sizeBefore;
  assert.ok(result.unsaved.savedFirst, 'Save Current Project wrote the file before opening the other one');
  // a project naming an effect this version doesn't have still opens
  result.missingPlugin = { tracks: await trackCount() };
  assert.equal(result.missingPlugin.tracks, 2, 'the project with a missing plugin opened');

  // an older project (a 1.2 build, made under the earlier name)
  await drop(oldSong);
  await until(`document.querySelector('header input')?.value === 'Older Project'`, 60);
  result.olderProject = { tracks: await trackCount() };
  assert.ok(result.olderProject.tracks > 3, 'the older project opened');

  // Saving an edited legacy project creates a current-format filename, while the
  // original remains byte-for-byte identical. The song's audio/track format stays shared.
  const legacyBytes = readFileSync(oldSong);
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '+ Instrument').click()`);
  await until(`document.querySelectorAll('input[aria-label="Track name"]').length === 5`, 20);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  const migrated = path.join(dialogs, 'Older Project.velstave');
  for (let i = 0; i < 80 && !existsSync(migrated); i++) await delay(100);
  assert.ok(existsSync(migrated), 'legacy Save writes a new .velstave copy');
  assert.deepEqual(readFileSync(oldSong), legacyBytes, 'legacy original bytes are preserved');
  await delay(400);
  const recentNames = (await evaluate(`window.slatewaveDesktop.files.recents()`)).map(r => r.filename);
  assert.ok(recentNames.includes('Older Project.slatewave') && recentNames.includes('Older Project.velstave'), 'both actual filenames remain in Recent');
  const migratedSong = unpackProject(readFileSync(migrated)).project;
  assert.equal(migratedSong.tracks.length, 5, 'the new file contains the edited song');
  assert.deepEqual(migratedSong.tracks[0].plugins.map((p) => p.name), ['Hall Reverb', 'Limiter'], 'legacy effect settings migrate with their current names');
  const shape = (p) => ({ name: p.name, bpm: p.bpm, tracks: p.tracks.map((t) => ({ id: t.id, type: t.type, name: t.name, regions: t.regions, plugins: t.plugins })) });
  const firstSaveTime = statSync(migrated).mtimeMs;
  await delay(1100);
  await evaluate(`document.querySelector('button[title^="Save"]').click()`);
  for (let i = 0; i < 80 && statSync(migrated).mtimeMs === firstSaveTime; i++) await delay(100);
  assert.notEqual(statSync(migrated).mtimeMs, firstSaveTime, 'subsequent Save updates the modern file');
  assert.deepEqual(readFileSync(oldSong), legacyBytes, 'subsequent Save also leaves legacy bytes intact');
  assert.deepEqual(shape(unpackProject(readFileSync(migrated)).project), shape(migratedSong), 'subsequent Save preserves notes, regions and effect settings');
  await drop(migrated);
  await delay(1500);
  assert.equal(await header(), 'Older Project');
  assert.equal(await trackCount(), 5, 'the migrated file reopens with all five edited tracks');
  result.legacySave = { newExtension: path.extname(migrated), originalUnchanged: true, bothRecents: true, secondSaveUpdatesModern: true, reopenedTracks: 5 };

  // an invalid project file: an understandable error, nothing changes
  await drop(broken);
  await delay(1500);
  result.invalid = { toast: await toast(), stillOpen: await header() };
  assert.ok(/not a Velstave project|could not be opened/i.test(result.invalid.toast) && result.invalid.stillOpen === 'Older Project', `invalid file: ${JSON.stringify(result.invalid)}`);
  result.invalid.notInRecents = !(await evaluate(`window.slatewaveDesktop.files.recents()`)).some((r) => r.name === 'Broken');
  assert.ok(result.invalid.notInRecents, 'an invalid file is not added to Recent projects');
  // a file that isn't a project, dropped outside the timeline: explained, nothing opened
  const side = await evaluate(`(() => { const r = document.querySelector('header').getBoundingClientRect(); return { x: r.left + 40, y: r.bottom - 6 }; })()`);
  for (const type of ['dragEnter', 'dragOver', 'drop']) await command('Input.dispatchDragEvent', { type, x: side.x, y: side.y, data: { items: [], files: [textFile], dragOperationsMask: 1 } });
  await delay(800);
  result.nonProject = await toast();
  assert.ok(/notes\.txt/.test(result.nonProject), `a non-project file is explained: ${result.nonProject}`);

  // a second launch with a file while Velstave runs: this window opens it, no second window
  const second = spawn(exe, [...(exe.endsWith('electron.exe') ? [root] : []), '--slatewave-smoke-test', `--user-data-dir=${path.join(work, 'profile')}`, secondSong], { stdio: 'ignore' });
  const secondExit = await new Promise((resolve) => { const t = setTimeout(() => resolve('still running'), 20000); second.on('exit', (code) => { clearTimeout(t); resolve(code); }); });
  await until(`document.querySelector('header input')?.value === 'Second Window Song'`, 100);
  const targets = await command('Target.getTargets');
  result.secondInstance = { secondProcessExit: secondExit, opened: await header(), pages: targets.targetInfos.filter((t) => t.type === 'page' && t.url.startsWith('app://slatewave/')).length, logged: logs.some((l) => l.includes('slatewave:second-instance')) };
  assert.ok(result.secondInstance.secondProcessExit === 0 && result.secondInstance.pages === 1 && result.secondInstance.logged, `the running studio opened it, no second window: ${JSON.stringify(result.secondInstance)}`);
  // a second launch naming a file that isn't there: an error, the song stays
  const gone = path.join(songs, 'Not There.slatewave');
  const s2 = spawn(exe, [...(exe.endsWith('electron.exe') ? [root] : []), '--slatewave-smoke-test', `--user-data-dir=${path.join(work, 'profile')}`, gone], { stdio: 'ignore' });
  await new Promise((resolve) => s2.on('exit', resolve));
  await delay(1500);
  result.missingFile = { toast: await toast(), stillOpen: await header() };
  assert.ok(/could not be found/.test(result.missingFile.toast) && result.missingFile.stillOpen === 'Second Window Song', `missing file: ${JSON.stringify(result.missingFile)}`);

  // a recent project that was moved: shown as such, removable from the list, nothing deleted
  rmSync(launchSong);
  await evaluate(`localStorage.removeItem('slatewave:skip-start'); location.reload()`);
  await until(`!!document.querySelector('[data-recent-file="missing"]')`, 150);
  const keep = existsSync(dropSong);
  await evaluate(`document.querySelector('[data-recent-file="missing"] [data-recent-forget]').click()`);
  await until(`!document.querySelector('[data-recent-file="missing"]')`, 20);
  result.recents = { missingRemoved: true, otherFilesKept: keep && existsSync(dropSong) && existsSync(secondSong) };
  assert.ok(result.recents.otherFilesKept);
  await evaluate(`document.querySelector('[role="dialog"][aria-label="Start"] button[aria-label="Close"]').click()`);
  await until(`!document.querySelector('[role="dialog"][aria-label="Start"]')`, 20);
  result.closeLeavesUsableStudio = await evaluate(`!!document.querySelector('[data-transport-play]')`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', ...result }, null, 1));
  throw e;
} finally {
  await close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
