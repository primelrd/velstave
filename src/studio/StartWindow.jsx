import { projectFileName } from './projectNames.js';
// The compact project chooser shown when Velstave opens (and after the setup wizard):
// the studio stays visible, blurred, behind it. New Empty Project, Open Existing Project,
// or one of your recent projects. There are no demo or starter songs.
// Also the "leave this song?" question when its file has unsaved changes.
import { useEffect, useState } from 'react';
import { FilePlus2, FileUp, X, FileWarning } from 'lucide-react';
import { storage } from '../audio/storage.js';

export default function StartWindow({ current, onClose, onNew, onOpenFile, onOpenSong, onForgetRecent, fileOf }) {
  const [recents, setRecents] = useState([]);
  const [songs, setSongs] = useState([]);
  const loadRecents = () => window.slatewaveDesktop?.files?.recents().then(setRecents).catch(() => {});
  useEffect(() => {
    loadRecents();
    storage.listProjects().then((l) => setSongs(l.slice(0, 6))).catch(() => {});
  }, []);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  // a missing file is only taken off this list; nothing on disk is touched
  const forget = async (path) => { await onForgetRecent?.(path); loadRecents(); };
  // a song kept in Velstave whose project file is already listed is shown once, as the file
  const sameFile = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const currentFile = fileOf?.(current.id);
  const listedSongs = songs.filter((s) => !recents.some((r) => sameFile(r.path, fileOf?.(s.id))));
  return (
    <div className="fixed inset-0 z-[85] grid place-items-center bg-black/35 p-4 backdrop-blur-[6px]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Start" className="w-full max-w-md rounded-xl border border-line bg-panel/95 shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-base font-semibold text-text">Velstave</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1.5 text-mute hover:bg-raised hover:text-text"><X size={18} /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 px-5 py-4">
          <button type="button" data-start-new="" onClick={() => onNew('clean')} className="flex flex-col items-start gap-1 rounded-lg bg-teal px-3 py-3 text-left text-ink transition hover:bg-teal-strong active:scale-[0.98] motion-reduce:transition-none"><FilePlus2 size={18} /><span className="text-sm font-semibold">New Empty Project</span><span className="text-[11px] opacity-80">No tracks: add what you need</span></button>
          <button type="button" data-start-open="" onClick={() => onOpenFile()} className="flex flex-col items-start gap-1 rounded-lg border border-line px-3 py-3 text-left text-text transition hover:border-teal active:scale-[0.98] motion-reduce:transition-none"><FileUp size={18} /><span className="text-sm font-semibold">Open Existing Project…</span><span className="text-[11px] text-mute">A .velstave or legacy .slatewave file</span></button>
        </div>
        <div className="max-h-[40vh] overflow-auto border-t border-line px-5 py-3">
          <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">Recent projects</h3>
          <ul className="space-y-0.5" aria-label="Recent projects">
            {recents.map((r) => (
              <li key={r.path} className="flex items-center gap-1" data-recent-file={r.exists ? 'present' : 'missing'}>
                <button type="button" title={r.exists ? r.path : `Not found: ${r.path}`} onClick={() => onOpenFile(r.path)} disabled={!r.exists} className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-raised disabled:opacity-50">
                  <span className="min-w-0 flex-1 truncate text-text">{projectFileName(r)}{sameFile(r.path, currentFile) && <span className="ml-1.5 text-[10px] text-teal">open now</span>}</span>
                  <span className="shrink-0 text-[11px] text-dim">{r.exists ? `modified ${day(r.modifiedAt || r.openedAt)}` : 'moved or deleted'}</span>
                </button>
                {!r.exists && <button type="button" data-recent-forget="" title="Remove from this list (the file itself is not touched)" onClick={() => forget(r.path)} className="shrink-0 rounded px-1.5 py-1 text-[11px] text-mute hover:bg-raised hover:text-text">Remove from list</button>}
              </li>
            ))}
            {listedSongs.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => (s.id === current.id ? onClose() : onOpenSong(s.id))} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-raised">
                  <span className="min-w-0 flex-1 truncate text-text">{s.name || 'Untitled song'}{s.id === current.id && <span className="ml-1.5 text-[10px] text-teal">open now</span>}</span>
                  <span className="shrink-0 text-[11px] text-dim">modified {day(s.updatedAt)}</span>
                </button>
              </li>
            ))}
            {!recents.length && !listedSongs.length && <li className="text-xs text-mute">No projects yet. Start a new one, or open a .velstave or legacy .slatewave file.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}

export function LeaveDialog({ name, file, onChoose }) {
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center bg-black/50 p-4">
      <div role="alertdialog" aria-modal="true" aria-label="Unsaved changes" className="w-full max-w-sm rounded-xl border border-line bg-panel p-5 shadow-2xl">
        <h2 className="flex items-center gap-2 text-base font-semibold text-text"><FileWarning size={18} className="text-amber" /> Save “{name}” first?</h2>
        <p className="mt-2 text-sm text-mute">Changes since you last saved {file} aren't in that file yet. Velstave still keeps them in its own song list either way.</p>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" data-leave="save" onClick={() => onChoose('save')} className="rounded-md bg-teal px-3 py-2 text-sm font-semibold text-ink">Save Current Project</button>
          <button type="button" data-leave="discard" onClick={() => onChoose('discard')} className="rounded-md border border-line px-3 py-2 text-sm text-text hover:border-teal">Discard Changes</button>
          <button type="button" data-leave="cancel" onClick={() => onChoose('cancel')} className="rounded-md px-3 py-2 text-sm text-mute hover:text-text">Cancel</button>
        </div>
      </div>
    </div>
  );
}
