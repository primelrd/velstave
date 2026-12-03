import { projectFileName } from './projectNames.js';
import { useEffect, useState } from 'react';
import { X, FolderOpen, Trash2, Plus, Copy, FileUp, FileDown, HardDrive, Undo2, ChevronRight } from 'lucide-react';
import { storage, TRASH_DAYS } from '../audio/storage.js';
import { formatDate } from '../site/locale.js';

export default function ProjectsDialog({ currentId, onClose, onOpen, onNewBlank, onSaveCopy, fileInfo, desktop, onOpenFile, onSaveFileAs }) {
  const [list, setList] = useState(null);
  const [recents, setRecents] = useState([]);
  useEffect(() => {
    window.slatewaveDesktop?.files?.recents().then(setRecents).catch(() => setRecents([]));
  }, []);
  const [usage, setUsage] = useState(null);
  const [trashed, setTrashed] = useState([]);
  const [showTrash, setShowTrash] = useState(false);
  const [note, setNote] = useState('');
  const refresh = () => {
    storage.listProjects().then(setList).catch(() => setList([]));
    storage.listTrashedProjects().then(setTrashed).catch(() => setTrashed([]));
    storage.estimate().then(setUsage).catch(() => {});
  };
  useEffect(refresh, []);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Your songs" className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-text">Your songs</h2>
            <p className="text-xs text-mute">Kept inside Velstave on this device and saved automatically. Nothing is uploaded.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1.5 text-mute hover:bg-raised hover:text-text"><X size={18} /></button>
        </div>
        <div className="flex flex-wrap gap-2 border-b border-line px-5 py-3">
          <button type="button" onClick={onNewBlank} className="inline-flex items-center gap-1.5 rounded-md bg-teal px-3 py-1.5 text-xs font-semibold text-ink hover:bg-teal-strong"><Plus size={14} /> New empty song</button>
          <button type="button" onClick={onSaveCopy} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-teal"><Copy size={14} /> Save a copy of this song</button>
        </div>
        <section aria-label="Project files" className="border-b border-line px-5 py-3">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-dim">
            <HardDrive size={13} /> Project files on this computer
          </div>
          <p className="mb-2 text-xs text-mute">
            {fileInfo ? <>This song is saved as <span className="font-semibold text-text">{projectFileName(fileInfo)}</span>{fileInfo.path ? <> in <span className="break-all">{fileInfo.path}</span></> : null}. Save (Ctrl+S) updates .velstave files. For legacy projects it asks where to save a new .velstave copy, leaving the original intact.</> : 'A .velstave file holds the whole song, including every imported and recorded sound, so you can back it up or move it to another computer.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onOpenFile()} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-teal"><FileUp size={14} /> Open project file… <kbd className="text-[10px] text-dim">Ctrl+O</kbd></button>
            <button type="button" onClick={onSaveFileAs} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-teal"><FileDown size={14} /> {desktop ? 'Save as file…' : 'Download project file'} <kbd className="text-[10px] text-dim">Ctrl+Shift+S</kbd></button>
          </div>
          {recents.length > 0 && (
            <ul aria-label="Recent project files" className="mt-2 space-y-0.5">
              {recents.map((r) => (
                <li key={r.path} className="flex items-center gap-2 text-xs">
                  <button type="button" disabled={!r.exists} onClick={() => onOpenFile(r.path)} title={r.path} className="min-w-0 flex-1 truncate rounded px-2 py-1 text-left text-text hover:bg-panel-2 disabled:text-dim">
                    {projectFileName(r)} {!r.exists && <span className="text-rec">(moved or deleted)</span>}
                  </button>
                  <button type="button" aria-label={`Remove ${r.name} from recent files`} title="Remove from this list (the file stays where it is)" onClick={async () => setRecents(await window.slatewaveDesktop.files.forgetRecent(r.path).then(() => window.slatewaveDesktop.files.recents()))} className="rounded p-1 text-mute hover:text-text"><X size={12} /></button>
                  {r.exists && window.slatewaveDesktop.files.trash && (
                    <button type="button" aria-label={`Move ${r.name} to the Recycle Bin`} title="Move the file to the Recycle Bin (asks first)" onClick={async () => {
                      try {
                        const res = await window.slatewaveDesktop.files.trash(r.path);
                        if (res?.moved) setNote(`${projectFileName(r)} was moved to the Recycle Bin. You can restore it from there.`);
                        setRecents(await window.slatewaveDesktop.files.recents());
                      } catch (err) { setNote(err.message); }
                    }} className="rounded p-1 text-mute hover:text-rec"><Trash2 size={12} /></button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="studio-scroll min-h-0 flex-1 overflow-auto px-2 py-2">
          {list === null && <p className="p-4 text-sm text-mute">Loading…</p>}
          {list && list.length === 0 && <p className="p-4 text-sm text-mute">No saved songs yet. Press Save in the studio to keep one here.</p>}
          {list?.map((p) => (
            <div key={p.id} className={`flex items-center gap-3 rounded-lg px-3 py-2 ${p.id === currentId ? 'bg-raised' : 'hover:bg-panel-2'}`}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-text">{p.name || 'Untitled song'} {p.id === currentId && <span className="ml-1 text-[10px] font-normal text-teal">open now</span>}</div>
                <div className="text-[11px] text-mute">
                  {p.tracks} tracks · {p.bpm} BPM · saved {formatDate(p.updatedAt, true)}
                </div>
              </div>
              <button type="button" onClick={() => onOpen(p.id)} className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs text-text hover:border-teal"><FolderOpen size={13} /> Open</button>
              <button
                type="button"
                aria-label={`Delete ${p.name}`}
                disabled={p.id === currentId}
                title={p.id === currentId ? 'Open another song before deleting this one' : `Move to Recently deleted (restorable for ${TRASH_DAYS} days)`}
                onClick={async () => {
                  if (!window.confirm(`Move “${p.name}” to Recently deleted? You can restore it for ${TRASH_DAYS} days. Project files you saved elsewhere are not touched.`)) return;
                  await storage.trashProject(p.id);
                  setNote(`“${p.name}” is in Recently deleted.`);
                  refresh();
                }}
                className="rounded-md p-1.5 text-mute hover:bg-rec/15 hover:text-rec disabled:opacity-30"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        {note && <p role="status" className="border-t border-line px-5 py-1.5 text-[11px] text-text" data-delete-note="">{note}</p>}
        {trashed.length > 0 && (
          <section aria-label="Recently deleted" className="border-t border-line px-5 py-2">
            <button type="button" aria-expanded={showTrash} onClick={() => setShowTrash((v) => !v)} className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-dim hover:text-text"><ChevronRight size={12} className={showTrash ? 'rotate-90' : ''} /> Recently deleted ({trashed.length})</button>
            {showTrash && (
              <ul className="mt-1 space-y-0.5">
                {trashed.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 text-xs" data-trashed-song={p.name}>
                    <span className="min-w-0 flex-1 truncate text-mute">{p.name || 'Untitled song'} <span className="text-dim">· deleted {formatDate(p.deletedAt, true)} · kept until {formatDate(p.deletedAt + TRASH_DAYS * 86400000)}</span></span>
                    <button type="button" onClick={async () => { await storage.restoreProject(p.id); setNote(`“${p.name}” is back in your songs.`); refresh(); }} className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-text hover:border-teal"><Undo2 size={11} /> Restore</button>
                    <button type="button" aria-label={`Delete ${p.name} forever`} onClick={async () => {
                      if (!window.confirm(`Delete “${p.name}” forever? This can't be undone.`)) return;
                      await storage.deleteProject(p.id);
                      refresh();
                    }} className="rounded p-1 text-mute hover:text-rec"><Trash2 size={12} /></button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {usage && (
          <div className="border-t border-line px-5 py-2 text-[11px] text-dim">
            Studio storage used: {(usage.usage / 1048576).toFixed(1)} MB of about {(usage.quota / 1073741824).toFixed(1)} GB available
          </div>
        )}
      </div>
    </div>
  );
}
