// Your own sampler instruments and drum kits, kept on this computer and
// usable in any song. The audio they use stays in Velstave's local sound
// store, so a saved kit opens anywhere on this computer (and travels inside
// any .slatewave file that uses it).
import { useState } from 'react';
import { Save, FolderOpen, Trash2 } from 'lucide-react';

const KEY = 'slatewave:my-sounds';
const readAll = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const writeAll = (all) => localStorage.setItem(KEY, JSON.stringify(all));

export default function SavedSounds({ kind, label, value, onLoad, notify }) {
  const [list, setList] = useState(() => readAll()[kind] || []);
  const [name, setName] = useState('');
  const [naming, setNaming] = useState(false);
  const save = () => {
    const n = name.trim() || `My ${label.toLowerCase()} ${list.length + 1}`;
    const all = readAll();
    const next = [...(all[kind] || []).filter((x) => x.name !== n), { name: n, value: JSON.parse(JSON.stringify(value)), at: Date.now() }];
    all[kind] = next;
    writeAll(all);
    setList(next);
    setNaming(false);
    setName('');
    notify?.(`Saved “${n}”.`);
  };
  const remove = (n) => {
    const all = readAll();
    all[kind] = (all[kind] || []).filter((x) => x.name !== n);
    writeAll(all);
    setList(all[kind]);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-mute" data-saved-sounds={kind}>
      {naming ? (
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input autoFocus aria-label={`${label} name`} value={name} onChange={(e) => setName(e.target.value)} placeholder={`${label} name`} className="w-36 rounded border border-line bg-ink px-1.5 py-1 text-text" />
          <button type="submit" className="rounded border border-line px-2 py-1 text-text hover:border-teal">Save</button>
        </form>
      ) : (
        <button type="button" disabled={!value} onClick={() => setNaming(true)} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-text hover:border-teal disabled:opacity-40"><Save size={12} /> Save {label.toLowerCase()}</button>
      )}
      {list.length > 0 && (
        <select aria-label={`Load a saved ${label.toLowerCase()}`} value="" onChange={(e) => { const x = list.find((y) => y.name === e.target.value); if (x) { onLoad(JSON.parse(JSON.stringify(x.value))); notify?.(`Loaded “${x.name}”.`); } }} className="rounded border border-line bg-ink px-1.5 py-1 text-text">
          <option value="">Your {label.toLowerCase()}s…</option>
          {list.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
        </select>
      )}
      {list.length > 0 && (
        <details className="relative">
          <summary className="cursor-pointer list-none rounded px-1 py-1 hover:text-text" aria-label={`Manage saved ${label.toLowerCase()}s`}><FolderOpen size={12} /></summary>
          <ul className="absolute z-20 mt-1 w-48 rounded border border-line bg-panel p-1 shadow-xl">
            {list.map((x) => (
              <li key={x.name} className="flex items-center gap-1 px-1 py-0.5"><span className="min-w-0 flex-1 truncate text-text">{x.name}</span>
                <button type="button" aria-label={`Delete ${x.name}`} onClick={() => remove(x.name)} className="rounded p-0.5 hover:text-rec"><Trash2 size={11} /></button></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
