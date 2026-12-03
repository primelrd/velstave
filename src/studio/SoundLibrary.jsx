// Velstave's own sound library (public/library, made by
// scripts/make-sample-library.mjs): browse by category, preview, and load a
// sound onto a drum pad or into the sampler through the normal import path.
import { useEffect, useState } from 'react';
import { Library, Play, Check } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';

let manifest = null;
async function loadManifest() {
  if (!manifest) manifest = fetch('library/library.json').then((r) => { if (!r.ok) throw new Error('The sound library is missing from this build.'); return r.json(); });
  return manifest;
}

export default function SoundLibrary({ onPick, notify, initialCategory = null }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [category, setCategory] = useState(initialCategory);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!open || data) return;
    loadManifest().then(setData, (e) => { manifest = null; notify?.(e.message, 'error'); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const fetchFile = async (s) => {
    const res = await fetch(`library/${s.file}`);
    if (!res.ok) throw new Error(`Could not read ${s.name}.`);
    return new File([await res.blob()], `${s.name}.wav`, { type: 'audio/wav' });
  };
  const preview = async (s) => {
    try {
      engine.ensure();
      const buf = await engine.decode(await (await fetchFile(s)).arrayBuffer());
      const src = engine.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(engine.master.input);
      src.start();
    } catch (e) { notify?.(e.message, 'error'); }
  };
  const cats = data ? [...new Set(data.sounds.map((s) => s.category))] : [];
  const shown = data ? data.sounds.filter((s) => (!category || s.category === category) && s.name.toLowerCase().includes(query.toLowerCase())) : [];
  return (
    <div className="w-full">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-xs font-semibold text-text hover:border-teal">
        <Library size={13} /> Sound library
      </button>
      {open && (
        <div className="mt-2 rounded-md border border-line bg-ink/60 p-2 text-xs" data-sound-library="">
          <div className="mb-2 flex flex-wrap items-center gap-1">
            <input aria-label="Search sounds" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" className="w-28 rounded border border-line bg-ink px-1.5 py-0.5 text-text" />
            <button type="button" aria-pressed={!category} onClick={() => setCategory(null)} className={`rounded px-1.5 py-0.5 ${!category ? 'bg-teal/20 text-teal' : 'text-mute hover:text-text'}`}>All</button>
            {cats.map((c) => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`rounded px-1.5 py-0.5 capitalize ${category === c ? 'bg-teal/20 text-teal' : 'text-mute hover:text-text'}`}>{c}</button>)}
          </div>
          {!data && <p className="text-dim">Loading…</p>}
          <ul className="studio-scroll max-h-44 space-y-0.5 overflow-auto" aria-label="Library sounds">
            {shown.map((s) => (
              <li key={s.file} className="flex items-center gap-1.5">
                <button type="button" aria-label={`Preview ${s.name}`} onClick={() => preview(s)} className="rounded p-1 text-mute hover:text-teal"><Play size={11} /></button>
                <span className="min-w-0 flex-1 truncate text-text" title={`${s.licence} · ${s.provenance}`}>{s.name}</span>
                <span className="text-dim">{s.durationSec.toFixed(1)}s</span>
                <button type="button" aria-label={`Use ${s.name}`} onClick={async () => { try { onPick(await fetchFile(s)); setOpen(false); } catch (e) { notify?.(e.message, 'error'); } }} className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-text hover:border-teal"><Check size={10} /> Use</button>
              </li>
            ))}
          </ul>
          {data && <p className="mt-1 text-[10px] text-dim">{data.sounds.length} original sounds made by Velstave · {data.licence}</p>}
        </div>
      )}
    </div>
  );
}
