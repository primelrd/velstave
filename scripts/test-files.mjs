// Real filesystem checks of Velstave project opening and safe saving.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createFileService, PROJECT_EXT } = require('../electron/files.cjs');
const { isProjectPath } = require('../electron/project-paths.cjs');

const root = await mkdtemp(path.join(tmpdir(), 'velstave-files-'));
const profile = path.join(root, 'profile');
await mkdir(profile);
const bytes = Buffer.from('VELSTAVE-PROJECT\noriginal test project');
const changed = Buffer.from('VELSTAVE-PROJECT\nchanged test project');
const project = path.join(root, 'Café.東京.VELSTAVE');
let selection = null;
let saveOptions;
let openOptions;
let answer = 1;
let confirmations = 0;
let saveDialogs = 0;
const dialog = {
  async showSaveDialog(_win, options) { saveDialogs++; saveOptions = options; return selection ? { filePath: selection, canceled: false } : { canceled: true }; },
  async showOpenDialog(_win, options) { openOptions = options; return selection ? { filePaths: [selection], canceled: false } : { filePaths: [], canceled: true }; },
  async showMessageBox() { confirmations++; return { response: answer }; },
};
const service = () => createFileService({ userDataDir: profile, dialog });
try {
  assert.equal(PROJECT_EXT, '.velstave');
  assert.ok(isProjectPath('Song.VELSTAVE'));
  assert.ok(isProjectPath('Song.velstave'));
  assert.ok(!isProjectPath('Song.velstave.exe'));
  assert.ok(!isProjectPath('Song.other'));
  await writeFile(project, bytes);
  await writeFile(path.join(profile, 'recent-projects.json'), JSON.stringify([
    { path: project, name: 'cached title', openedAt: 1 },
    { path: path.join(root, 'not-a-project.txt'), name: 'invalid' },
  ]));
  const files = service();
  let recents = await files.listRecents();
  assert.equal(recents.length, 1);
  assert.equal(recents[0].name, 'Café.東京');
  assert.equal(recents[0].filename, 'Café.東京.VELSTAVE');
  assert.equal(recents[0].extension, '.VELSTAVE');

  const opened = await files.openPath(project);
  assert.deepEqual(opened.bytes, bytes);
  assert.equal(opened.name, 'Café.東京');
  const saved = await files.save(null, { path: project, bytes: changed });
  assert.equal(saved.path, project);
  assert.deepEqual(await readFile(project), changed, 'Save updates the opened file');
  assert.equal(saveDialogs, 0, 'Save needs no destination picker');
  assert.deepEqual((await files.listRecents()).map((r) => r.filename), ['Café.東京.VELSTAVE']);

  selection = project;
  const openedFromPicker = await files.open(null);
  assert.equal(openedFromPicker.filename, path.basename(project));
  assert.deepEqual(openOptions.filters, [{ name: 'Velstave projects', extensions: ['velstave'] }]);
  selection = null;
  assert.equal(await files.open(null), null, 'Cancel leaves the project picker without a file');
  assert.equal(await files.saveAs(null, { kind: 'project', suggestedName: 'Cancelled', bytes }), null);
  assert.ok(!(await readdir(root)).includes('Cancelled.velstave'));

  // Adding the required extension can select a different existing file. Replacing
  // that destination requires confirmation in addition to the native picker.
  const destination = path.join(root, 'new.multi.part.velstave');
  await writeFile(destination, bytes);
  selection = path.join(root, 'new.multi.part');
  assert.equal(await files.saveAs(null, { kind: 'project', suggestedName: 'new.multi.part.velstave', bytes: changed }), null);
  assert.equal(confirmations, 1);
  assert.deepEqual(await readFile(destination), bytes);
  answer = 0;
  const replaced = await files.saveAs(null, { kind: 'project', suggestedName: 'new.multi.part.velstave', bytes: changed });
  assert.equal(replaced.filename, 'new.multi.part.velstave');
  assert.deepEqual(await readFile(destination), changed);
  assert.deepEqual(await readFile(project), changed, 'Save As leaves the other project unchanged');
  assert.equal(saveOptions.defaultPath, 'new.multi.part.velstave');
  assert.deepEqual(saveOptions.filters[0].extensions, ['velstave']);
  await files.save(null, { path: destination, bytes });
  assert.deepEqual(await readFile(destination), bytes);

  await assert.rejects(files.save(null, { path: path.join(root, 'ungranted.velstave'), bytes }), /Save As/);
  await assert.rejects(files.openPath(path.join(root, 'Song.other')), /not a Velstave project/);
  await assert.rejects(files.openPath(path.join(root, 'missing.velstave')), /could not be found/);
  const broken = path.join(root, 'broken.velstave');
  await writeFile(broken, 'not a project');
  await assert.rejects(files.openPath(broken), /damaged/);
  recents = await service().listRecents();
  assert.ok(!recents.some((r) => r.path === broken));
  assert.equal(recents.length, 2);
  assert.ok(recents.some((r) => r.path === project));
  assert.ok(recents.some((r) => r.path === destination));
  assert.ok(!(await readdir(root)).some((name) => name.endsWith('.saving')), 'atomic saves leave no temporary files');
  console.log('Project files: Save, Save As, picker cancellation, normalized overwrite confirmation, recents and access checks pass.');
} finally {
  await rm(root, { recursive: true, force: true });
}
