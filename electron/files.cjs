// Project files and audio exports on the musician's own disk.
// The renderer never names a path it may write to: every path comes from a
// native dialog (or the recent-projects list those dialogs filled), and writes
// go to a temporary file that replaces the target only once it is complete.
const fs = require('node:fs/promises');
const path = require('node:path');

const { PROJECT_EXT, LEGACY_PROJECT_EXT, isProjectPath, stripProjectExtension, projectInfo } = require('./project-paths.cjs');
const PROJECT_MAGIC = Buffer.from('SLATEWAVE-PROJECT\n'); // the start of every project file (src/studio/projectFile.js)
const MAX_PROJECT_BYTES = 1536 * 1024 * 1024; // 1.5 GB
const MAX_RECENTS = 12;

const KINDS = {
  project: { ext: PROJECT_EXT, filters: [{ name: 'Velstave project', extensions: ['velstave'] }] },
  wav: { ext: '.wav', filters: [{ name: 'WAV audio', extensions: ['wav'] }] },
  mp3: { ext: '.mp3', filters: [{ name: 'MP3 audio', extensions: ['mp3'] }] },
};

const keyOf = (file) => (process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file));

/** A file name a user could have typed: no folders, no reserved characters. */
function safeName(name, fallback) {
  const cleaned = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 120);
  return cleaned || fallback;
}

function toBuffer(bytes) {
  if (Buffer.isBuffer(bytes)) return bytes;
  if (bytes instanceof Uint8Array) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes instanceof ArrayBuffer) return Buffer.from(bytes);
  throw new Error('Expected file bytes.');
}

/** Write `bytes` to `file` without ever leaving a half-written file behind. */
async function atomicWrite(file, bytes) {
  const tmp = `${file}.${process.pid}-${Date.now()}.saving`;
  let handle;
  try {
    handle = await fs.open(tmp, 'wx');
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tmp, file);
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(tmp).catch(() => {});
    throw error;
  }
}

function createFileService({ userDataDir, dialog, testDialogDir = null, trashItem = null }) {
  const recentsFile = path.join(userDataDir, 'recent-projects.json');
  let recents = null;
  const granted = new Set();

  async function loadRecents() {
    if (recents) return recents;
    try {
      const parsed = JSON.parse(await fs.readFile(recentsFile, 'utf8'));
      recents = Array.isArray(parsed) ? parsed.filter((r) => r && isProjectPath(r.path)).map((r) => ({ ...r, ...projectInfo(r.path) })) : [];
    } catch {
      recents = [];
    }
    for (const r of recents) granted.add(keyOf(r.path));
    return recents;
  }

  async function remember(file) {
    await loadRecents();
    granted.add(keyOf(file));
    recents = [{ ...projectInfo(file), openedAt: Date.now() }, ...recents.filter((r) => keyOf(r.path) !== keyOf(file))].slice(0, MAX_RECENTS);
    await atomicWrite(recentsFile, Buffer.from(JSON.stringify(recents, null, 2))).catch(() => {});
  }

  async function chooseSavePath(kind, suggestedName, win, suggestedPath = null) {
    const { ext, filters } = KINDS[kind];
    const baseName = kind === 'project' ? stripProjectExtension(suggestedName) : suggestedName;
    const name = `${safeName(baseName, kind === 'project' ? 'Untitled song' : 'mixdown')}${ext}`;
    if (testDialogDir) return path.join(testDialogDir, name);
    const defaultPath = suggestedPath ? path.join(path.dirname(suggestedPath), name) : name;
    const result = await dialog.showSaveDialog(win, { defaultPath, filters, properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (result.canceled || !result.filePath) return null;
    const selected = result.filePath;
    const normalized = selected.toLowerCase().endsWith(ext) ? selected : `${kind === 'project' ? stripProjectExtension(selected) : selected}${ext}`;
    // The native dialog confirms the selected path. If enforcing the extension changes
    // it, independently confirm replacement of an existing normalized target.
    if (keyOf(normalized) !== keyOf(selected) && await fs.stat(normalized).then(() => true, () => false)) {
      const answer = await dialog.showMessageBox(win, { type: 'warning', title: 'Replace project file?', message: `Replace “${path.basename(normalized)}”?`, detail: 'A file already exists at the chosen destination.', buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1 });
      if (answer.response !== 0) return null;
    }
    return normalized;
  }

  async function chooseOpenPath(win) {
    if (testDialogDir) {
      const entries = await fs.readdir(testDialogDir);
      const projects = await Promise.all(entries.filter(isProjectPath).map(async (n) => ({ n, t: (await fs.stat(path.join(testDialogDir, n))).mtimeMs })));
      projects.sort((a, b) => b.t - a.t);
      return projects[0] ? path.join(testDialogDir, projects[0].n) : null;
    }
    const result = await dialog.showOpenDialog(win, { filters: [{ name: 'Velstave projects (including legacy)', extensions: ['velstave', 'slatewave'] }], properties: ['openFile'] });
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
  }

  async function readProject(file) {
    if (!isProjectPath(file)) throw new Error('Choose a Velstave project (.velstave or legacy .slatewave).');
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error('That is not a file.');
    if (stat.size > MAX_PROJECT_BYTES) throw new Error('That project file is too large to open.');
    const bytes = await fs.readFile(file);
    // only real Velstave projects go into Recent (the studio checks the rest when it opens it)
    if (!bytes.subarray(0, PROJECT_MAGIC.length).equals(PROJECT_MAGIC)) throw new Error(`${path.basename(file)} is not a Velstave project: it was not saved by Velstave, or it is damaged.`);
    await remember(file);
    return { ...projectInfo(file), bytes };
  }

  return {
    async saveAs(win, { kind, suggestedName, bytes }) {
      if (!KINDS[kind]) throw new Error('Unknown file type.');
      const data = toBuffer(bytes);
      if (kind === 'project' && data.length > MAX_PROJECT_BYTES) throw new Error('The project is too large to save as one file.');
      const file = await chooseSavePath(kind, suggestedName, win);
      if (!file) return null;
      await atomicWrite(file, data);
      if (kind === 'project') await remember(file);
      return kind === 'project' ? { ...projectInfo(file), bytes: data.length } : { path: path.resolve(file), name: path.basename(file, KINDS[kind].ext), bytes: data.length };
    },
    async save(win, { path: file, bytes }) {
      await loadRecents();
      if (!isProjectPath(file) || !granted.has(keyOf(file))) {
        throw new Error('Choose where to save this project first (Save As).');
      }
      const data = toBuffer(bytes);
      if (data.length > MAX_PROJECT_BYTES) throw new Error('The project is too large to save as one file.');
      if (path.extname(file).toLowerCase() === LEGACY_PROJECT_EXT) {
        const destination = await chooseSavePath('project', projectInfo(file).name, win, file);
        if (!destination) return null;
        await atomicWrite(destination, data);
        await remember(destination);
        return { ...projectInfo(destination), bytes: data.length };
      }
      await atomicWrite(file, data);
      await remember(file);
      return { ...projectInfo(file), bytes: data.length };
    },
    async open(win) {
      const file = await chooseOpenPath(win);
      return file ? readProject(file) : null;
    },
    /** A project named by Windows (double-click, Open With) or dropped on the studio. */
    async openPath(file) {
      if (typeof file !== 'string' || !file) throw new Error('No file was given.');
      if (!isProjectPath(file)) throw new Error(`${path.basename(file)} is not a Velstave project (.velstave or legacy .slatewave).`);
      const stat = await fs.stat(file).catch(() => null);
      if (!stat?.isFile()) throw new Error(`${path.basename(file)} could not be found. It may have been moved or deleted.`);
      return readProject(file);
    },
    async openRecent(_win, file) {
      await loadRecents();
      if (typeof file !== 'string' || !granted.has(keyOf(file))) throw new Error('That file is not in your recent projects.');
      return readProject(file);
    },
    async listRecents() {
      const list = await loadRecents();
      return Promise.all(list.map(async (r) => { const st = await fs.stat(r.path).catch(() => null); return { ...r, exists: !!st?.isFile(), modifiedAt: st?.isFile() ? st.mtimeMs : null }; }));
    },
    /**
     * Move a project file the person opened or saved to the Recycle Bin, after a
     * native confirmation that names it. Never deletes outright; a file Velstave
     * didn't open or save is refused. In automated checks the "bin" is a folder
     * beside the test dialogs, so nothing reaches the computer's real Recycle Bin.
     */
    async trashFile(win, file) {
      await loadRecents();
      if (!isProjectPath(file) || !granted.has(keyOf(file))) throw new Error('Only project files you opened or saved in Velstave can be moved to the Recycle Bin from here.');
      const stat = await fs.stat(file).catch(() => null);
      if (!stat?.isFile()) throw new Error('That file is no longer there.');
      const name = path.basename(file);
      let ok;
      if (testDialogDir) ok = (await fs.readFile(path.join(testDialogDir, 'confirm-answer.txt'), 'utf8').catch(() => 'yes')).trim() === 'yes';
      else ok = (await dialog.showMessageBox(win, { type: 'warning', buttons: ['Move to Recycle Bin', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Move to Recycle Bin', message: `Move “${name}” to the Recycle Bin?`, detail: `${path.resolve(file)}\n\nYou can restore it from the Recycle Bin. Songs inside Velstave are not affected.` })).response === 0;
      if (!ok) return { moved: false };
      if (testDialogDir) { const bin = path.join(testDialogDir, 'recycle-bin'); await fs.mkdir(bin, { recursive: true }); await fs.rename(file, path.join(bin, name)); }
      else await trashItem(path.resolve(file));
      recents = recents.filter((r) => keyOf(r.path) !== keyOf(file));
      await atomicWrite(recentsFile, Buffer.from(JSON.stringify(recents, null, 2))).catch(() => {});
      return { moved: true };
    },
    async forgetRecent(_win, file) {
      await loadRecents();
      recents = recents.filter((r) => keyOf(r.path) !== keyOf(String(file)));
      await atomicWrite(recentsFile, Buffer.from(JSON.stringify(recents, null, 2))).catch(() => {});
      return true;
    },
  };
}

module.exports = { createFileService, atomicWrite, safeName, PROJECT_EXT };
