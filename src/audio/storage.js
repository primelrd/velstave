// IndexedDB persistence: project documents in one store, original audio file
// bytes (imports and recordings) in another, so large audio survives offline.
import { upgradeBuiltinPlugins } from './builtinUpgrades.js';

const DB_NAME = 'slatewave-studio';
const DB_VERSION = 3;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', { keyPath: 'id' });
        // plugin library: custom definitions, external plugin entries and their files
        if (!db.objectStoreNames.contains('plugins')) db.createObjectStore('plugins', { keyPath: 'id' });
        // version history: snapshots of project documents (audio is shared by id, never copied)
        if (!db.objectStoreNames.contains('versions')) db.createObjectStore('versions', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const req = fn(s);
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export const TRASH_DAYS = 30;

export const storage = {
  saveProject(project) {
    const record = { id: project.id, name: project.name, updatedAt: Date.now(), data: project };
    return tx('projects', 'readwrite', (s) => s.put(record));
  },
  loadProject(id) {
    // older saves get fixed copies of built-in effects (see builtinUpgrades.js)
    return tx('projects', 'readonly', (s) => s.get(id)).then((r) => { if (r) upgradeBuiltinPlugins(r.data); return r ? r.data : null; });
  },
  listProjects() {
    return tx('projects', 'readonly', (s) => s.getAll()).then((all) =>
      (all || [])
        .filter((r) => !r.deletedAt)
        .map(({ id, name, updatedAt, data }) => ({ id, name, updatedAt, tracks: data.tracks.length, bpm: data.bpm }))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    );
  },
  /** Delete for good (only from "Recently deleted"). */
  deleteProject(id) {
    return tx('projects', 'readwrite', (s) => s.delete(id));
  },
  /** Move a song to "Recently deleted": hidden from the list, restorable for TRASH_DAYS days. */
  async trashProject(id) {
    const r = await tx('projects', 'readonly', (s) => s.get(id));
    if (r) await tx('projects', 'readwrite', (s) => s.put({ ...r, deletedAt: Date.now() }));
  },
  async restoreProject(id) {
    const r = await tx('projects', 'readonly', (s) => s.get(id));
    if (r) { const { deletedAt, ...rest } = r; void deletedAt; await tx('projects', 'readwrite', (s) => s.put(rest)); }
  },
  /** Songs in "Recently deleted", newest first; ones older than TRASH_DAYS are deleted for good. */
  async listTrashedProjects(now = Date.now()) {
    const all = (await tx('projects', 'readonly', (s) => s.getAll())) || [];
    const out = [];
    for (const r of all.filter((x) => x.deletedAt)) {
      if (now - r.deletedAt > TRASH_DAYS * 86400000) await tx('projects', 'readwrite', (s) => s.delete(r.id));
      else out.push({ id: r.id, name: r.name, deletedAt: r.deletedAt, tracks: r.data.tracks.length });
    }
    return out.sort((a, b) => b.deletedAt - a.deletedAt);
  },
  putAudio(id, blob, name) {
    return tx('audio', 'readwrite', (s) => s.put({ id, blob, name, savedAt: Date.now() }));
  },
  getAudio(id) {
    return tx('audio', 'readonly', (s) => s.get(id));
  },
  deleteAudio(id) {
    return tx('audio', 'readwrite', (s) => s.delete(id));
  },
  putPlugin(record) {
    return tx('plugins', 'readwrite', (s) => s.put({ ...record, savedAt: Date.now() }));
  },
  getPlugin(id) {
    return tx('plugins', 'readonly', (s) => s.get(id));
  },
  listPlugins() {
    return tx('plugins', 'readonly', (s) => s.getAll()).then((all) => (all || []).filter((r) => r.kind !== 'asset').sort((a, b) => b.savedAt - a.savedAt));
  },
  deletePlugin(id) {
    return tx('plugins', 'readwrite', (s) => s.delete(id));
  },
  /** Keep a checkpoint of a project; at most `keep` per project (oldest removed). */
  async putVersion(project, note = '', keep = 40) {
    const record = { id: `ver_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, projectId: project.id, name: project.name, note, at: Date.now(), tracks: project.tracks.length, data: project };
    await tx('versions', 'readwrite', (s) => s.put(record));
    const all = await this.listVersions(project.id);
    for (const old of all.slice(keep)) await this.deleteVersion(old.id);
    return record.id;
  },
  listVersions(projectId) {
    return tx('versions', 'readonly', (s) => s.index('projectId').getAll(projectId)).then((all) =>
      (all || []).map(({ id, projectId: p, name, note, at, tracks }) => ({ id, projectId: p, name, note, at, tracks })).sort((a, b) => b.at - a.at),
    );
  },
  getVersion(id) {
    return tx('versions', 'readonly', (s) => s.get(id)).then((r) => { if (r) upgradeBuiltinPlugins(r.data); return r || null; });
  },
  deleteVersion(id) {
    return tx('versions', 'readwrite', (s) => s.delete(id));
  },
  async estimate() {
    if (navigator.storage && navigator.storage.estimate) return navigator.storage.estimate();
    return null;
  },
};
