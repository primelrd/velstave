// Real filesystem checks of safe project extension migration. Every path is disposable.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createFileService, PROJECT_EXT } = require('../electron/files.cjs');
const { isProjectPath } = require('../electron/project-paths.cjs');

const root = await mkdtemp(path.join(tmpdir(), 'velstave-file-migration-'));
const profile = path.join(root, 'profile');
await mkdir(profile);
const bytes = Buffer.from('SLATEWAVE-PROJECT\noriginal test project');
const changed = Buffer.from('SLATEWAVE-PROJECT\nchanged test project');
const legacy = path.join(root, 'Café.東京.SLATEWAVE');
const modern = path.join(root, 'Café.東京.velstave');
let selection = null;
let saveOptions;
let openOptions;
let answer = 1;
let confirmations = 0;
const dialog = {
  async showSaveDialog(_win, options) { saveOptions = options; return selection ? { filePath: selection, canceled: false } : { canceled: true }; },
  async showOpenDialog(_win, options) { openOptions = options; return selection ? { filePaths: [selection], canceled: false } : { filePaths: [], canceled: true }; },
  async showMessageBox() { confirmations++; return { response: answer }; },
};
const service = () => createFileService({ userDataDir: profile, dialog });
try {
  assert.equal(PROJECT_EXT, '.velstave');
  assert.ok(isProjectPath('Song.VELSTAVE'));
  assert.ok(isProjectPath('Song.SLATEWAVE'));
  assert.ok(!isProjectPath('Song.velstave.exe'));
  assert.ok(!isProjectPath('Song.txt'));
  await writeFile(legacy, bytes);
  await writeFile(path.join(profile, 'recent-projects.json'), JSON.stringify([
    { path: legacy, name: 'stale old display', openedAt: 1 },
    { path: path.join(root, 'not-a-project.txt'), name: 'invalid' },
  ]));
  const files = service();
  let recents = await files.listRecents();
  assert.equal(recents.length, 1);
  assert.equal(recents[0].name, 'Café.東京');
  assert.equal(recents[0].filename, 'Café.東京.SLATEWAVE');
  assert.equal(recents[0].extension, '.SLATEWAVE');

  const opened = await files.openPath(legacy);
  assert.deepEqual(opened.bytes, bytes);
  assert.equal(opened.name, 'Café.東京');
  assert.equal(await files.save(null, { path: legacy, bytes: changed }), null, 'cancel leaves legacy untouched');
  assert.equal(saveOptions.defaultPath, modern, 'legacy Save suggests a sibling modern file');
  assert.deepEqual(saveOptions.filters[0].extensions, ['velstave']);
  assert.deepEqual(await readFile(legacy), bytes);
  assert.ok(!(await readdir(root)).includes(path.basename(modern)));

  selection = modern;
  const migrated = await files.save(null, { path: legacy, bytes: changed });
  assert.equal(migrated.path, modern);
  assert.equal(migrated.filename, 'Café.東京.velstave');
  assert.equal(migrated.extension, '.velstave');
  assert.deepEqual(await readFile(modern), changed);
  assert.deepEqual(await readFile(legacy), bytes, 'migration preserves legacy bytes');
  assert.deepEqual((await files.listRecents()).map((r) => r.filename), ['Café.東京.velstave', 'Café.東京.SLATEWAVE']);
  await files.save(null, { path: modern, bytes });
  assert.deepEqual(await readFile(modern), bytes, 'new extension supports ordinary Save');

  selection = legacy;
  const openedFromPicker = await files.open(null);
  assert.equal(openedFromPicker.filename, path.basename(legacy));
  assert.deepEqual(openOptions.filters[0].extensions, ['velstave', 'slatewave']);

  // Typing the old extension in Save As cannot create new legacy files. If the
  // normalized destination exists, replacement requires its own confirmation.
  assert.equal(await files.saveAs(null, { kind: 'project', suggestedName: 'Café.東京.SLATEWAVE', bytes: changed }), null);
  assert.equal(confirmations, 1);
  assert.deepEqual(await readFile(legacy), bytes);
  assert.deepEqual(await readFile(modern), bytes);
  answer = 0;
  const replaced = await files.saveAs(null, { kind: 'project', suggestedName: 'Café.東京.SLATEWAVE', bytes: changed });
  assert.equal(replaced.filename, path.basename(modern));
  assert.deepEqual(await readFile(modern), changed);
  assert.deepEqual(await readFile(legacy), bytes);
  assert.equal(saveOptions.defaultPath, 'Café.東京.velstave');

  selection = path.join(root, 'new.multi.part');
  const created = await files.saveAs(null, { kind: 'project', suggestedName: 'new.multi.part.velstave', bytes });
  assert.equal(created.filename, 'new.multi.part.velstave');
  assert.deepEqual(await readFile(created.path), bytes);
  await assert.rejects(files.save(null, { path: path.join(root, 'ungranted.velstave'), bytes }), /Save As/);
  await assert.rejects(files.openPath(path.join(root, 'Song.velstave.exe')), /not a Velstave project/);
  const broken = path.join(root, 'broken.velstave');
  await writeFile(broken, 'not a project');
  await assert.rejects(files.openPath(broken), /damaged/);
  recents = await service().listRecents();
  assert.ok(!recents.some((r) => r.path === broken));
  assert.ok(recents.some((r) => r.path === legacy));
  assert.ok(recents.some((r) => r.path === modern));
  console.log('Project file migration: new saves, both open paths, legacy preservation, cancel, normalized overwrite confirmation, recents and access checks pass.');
} finally {
  await rm(root, { recursive: true, force: true });
}
