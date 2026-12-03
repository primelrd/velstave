// Idea Space: try another chorus, other drums, a different arrangement, without
// touching the main song. Each idea is a full copy of the arrangement kept in
// the song file; one click switches between the main song and any idea (the
// playhead stays where it is), a good idea can replace the main song (which is
// kept as an idea) or hand over just some of its tracks, and a bad one is thrown
// away. Every change can be undone.
import { useState } from 'react';
import { Lightbulb, Plus, Copy, Trash2, Crown, ArrowRightLeft, Check, Pencil, FilePlus2, Home } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { storage } from '../audio/storage.js';
import { ideasOf, addIdea, switchTo, promoteIdea, copyTracksToMain, duplicateIdea, discardIdea, renameIdea } from './ideas.js';
import { formatDate } from '../site/locale.js';

const btn = 'inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal disabled:opacity-40';

export default function IdeaSpace({ project, update, getProject, notify, onSwitched }) {
  const ideas = ideasOf(project);
  const active = project.activeIdea || null;
  const [picking, setPicking] = useState(null); // idea id whose tracks are being picked
  const [picked, setPicked] = useState([]);
  const [renaming, setRenaming] = useState(null);
  const tracksOf = (i) => (i.id === active ? project.tracks : i.arrangement.tracks);
  const mainTracks = active ? project.mainArrangement?.tracks || [] : project.tracks;
  // keep a checkpoint in the song's history before big moves
  const checkpoint = (note) => storage.putVersion(getProject(), note).catch(() => {});
  const go = (id) => {
    const beat = engine.position;
    update((p) => switchTo(p, id), { record: true });
    onSwitched?.(beat);
  };
  const row = (selected) => `rounded-lg border p-2 ${selected ? 'border-teal bg-teal/10' : 'border-line bg-panel-2'}`;
  return (
    <div className="studio-scroll h-full overflow-auto bg-deck p-3 text-xs text-mute" data-idea-space="">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-text"><Lightbulb size={15} className="text-teal" /> Idea Space</div>
      <p className="mb-3 leading-relaxed">Try things without touching the main song: another chorus, different drums, a new arrangement. Each idea keeps its own tracks, clips, effects and tempo, and is saved inside the song.</p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button type="button" className={btn} onClick={() => { update((p) => { const i = addIdea(p); switchTo(p, i.id); }, { record: true }); notify?.('New idea made from the song as it is now. Change anything: the main song stays as it was.'); }}><Plus size={11} /> New idea from {active ? 'this idea' : 'the song'}</button>
        <button type="button" className={btn} onClick={() => { update((p) => { const i = addIdea(p, { empty: true }); switchTo(p, i.id); }, { record: true }); }}><FilePlus2 size={11} /> New empty idea</button>
      </div>
      <ul className="space-y-1.5" aria-label="Main song and ideas">
        <li className={row(!active)} data-idea-row="main">
          <div className="flex items-center gap-2">
            <Home size={13} className="shrink-0 text-teal" />
            <span className="min-w-0 flex-1 truncate font-semibold text-text">Main song</span>
            <span className="text-[10px] text-dim">{mainTracks.length} tracks</span>
            {active ? <button type="button" className={btn} onClick={() => go(null)}><ArrowRightLeft size={11} /> Switch to</button> : <span className="inline-flex items-center gap-1 text-[10px] text-teal"><Check size={11} /> in the studio</span>}
          </div>
        </li>
        {ideas.map((i) => {
          const on = i.id === active;
          const tracks = tracksOf(i);
          return (
            <li key={i.id} className={row(on)} data-idea-row={i.name}>
              <div className="flex items-center gap-2">
                <Lightbulb size={13} className="shrink-0 text-amber" />
                {renaming === i.id ? (
                  <input autoFocus aria-label="Idea name" defaultValue={i.name} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value; setRenaming(null); update((p) => renameIdea(p, i.id, v), { record: true }); }} className="min-w-0 flex-1 rounded border border-line bg-ink px-1 py-0.5 text-text" />
                ) : <span className="min-w-0 flex-1 truncate font-semibold text-text" title={i.note || ''}>{i.name}</span>}
                <span className="text-[10px] text-dim">{tracks.length} tracks</span>
                {on ? <span className="inline-flex items-center gap-1 text-[10px] text-teal"><Check size={11} /> in the studio</span> : <button type="button" className={btn} onClick={() => go(i.id)}><ArrowRightLeft size={11} /> Switch to</button>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-dim">changed {formatDate(i.updatedAt, true)}</span>
                <span className="flex-1" />
                <button type="button" aria-label={`Rename ${i.name}`} title="Rename" className="rounded p-1 hover:text-text" onClick={() => setRenaming(i.id)}><Pencil size={11} /></button>
                <button type="button" aria-label={`Duplicate ${i.name}`} title="Duplicate" className="rounded p-1 hover:text-text" onClick={() => update((p) => duplicateIdea(p, i.id), { record: true })}><Copy size={11} /></button>
                <button type="button" className={btn} title="Copy some of this idea's tracks into the main song" onClick={() => { setPicking(picking === i.id ? null : i.id); setPicked([]); }}>Tracks to main song…</button>
                <button type="button" className={btn} title="This idea becomes the main song; the main song as it was is kept as an idea" onClick={async () => {
                  if (!window.confirm(`Make “${i.name}” the main song? The main song as it is now is kept as an idea, so you can switch back.`)) return;
                  await checkpoint(`Before making “${i.name}” the main song`);
                  update((p) => promoteIdea(p, i.id), { record: true });
                  notify?.(`“${i.name}” is now the main song. The old main song is kept in Idea Space.`);
                }}><Crown size={11} /> Make main song</button>
                <button type="button" aria-label={`Discard ${i.name}`} title="Throw this idea away (Ctrl+Z brings it back)" className="rounded p-1 hover:text-rec" onClick={() => {
                  if (!window.confirm(`Throw away “${i.name}”? Ctrl+Z brings it back.`)) return;
                  update((p) => discardIdea(p, i.id), { record: true });
                }}><Trash2 size={12} /></button>
              </div>
              {picking === i.id && (
                <div className="mt-2 space-y-1 rounded border border-line bg-ink p-2" data-pick-tracks="">
                  {tracks.length === 0 && <p>This idea has no tracks yet.</p>}
                  {tracks.map((t) => (
                    <label key={t.id} className="flex items-center gap-2 text-text"><input type="checkbox" className="accent-teal" checked={picked.includes(t.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, t.id] : x.filter((y) => y !== t.id)))} /> {t.name} <span className="text-dim">({t.regions.length} clips)</span></label>
                  ))}
                  <button type="button" className={btn} disabled={!picked.length} onClick={() => {
                    let n = 0;
                    update((p) => { n = copyTracksToMain(p, i.id, picked); }, { record: true });
                    setPicking(null);
                    notify?.(`Copied ${n || picked.length} track(s) into the main song.`);
                  }}>Copy {picked.length || ''} to the main song</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!ideas.length && <p className="mt-3 text-dim">No ideas yet. “New idea from the song” copies the song so you can change it freely.</p>}
      <p className="mt-3 text-[10px] text-dim">Export and Play use what is in the studio. Saved versions of the whole song (with every idea) are in Projects → History.</p>
    </div>
  );
}
