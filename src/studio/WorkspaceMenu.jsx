// The Workspace menu (header): choose a layout, customise it, and manage your
// own layouts. Also the floating panel window and the drop targets shown while
// a panel tab is dragged in Customize mode.
import { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, X, Upload, Download, RotateCcw, Move } from 'lucide-react';
import { downloadBlob } from '../audio/wav.js';
import { PANELS, PANEL_NAMES, PRESETS, DEFAULT_LAYOUT_NAME, savedLayouts, writeSavedLayouts, workspaceFile, parseWorkspaceFile } from './workspace.js';

const NAME_KEY = 'slatewave:workspace-name';
const btn = 'rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal disabled:opacity-40';

export function WorkspaceMenu({ layout, setLayout, customizing, setCustomizing, themeId, customColors, onImportTheme, notify }) {
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState(savedLayouts);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || DEFAULT_LAYOUT_NAME);
  const [naming, setNaming] = useState(null); // { mode: 'saveas' | 'rename', value }
  const box = useRef(null);
  const fileRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  const isMine = Object.prototype.hasOwnProperty.call(mine, name);
  const choose = (n) => {
    const l = PRESETS[n] || mine[n];
    if (!l) return;
    setLayout(l);
    setName(n);
    localStorage.setItem(NAME_KEY, n);
    notify?.(`Workspace: ${n}.`);
  };
  const store = (all) => { writeSavedLayouts(all); setMine(all); };
  const confirmName = () => {
    const v = naming.value.trim();
    if (!v || PRESETS[v]) { notify?.(PRESETS[v] ? 'That name belongs to a Velstave layout: pick another.' : 'Give the layout a name.', 'error'); return; }
    const all = { ...mine };
    if (naming.mode === 'rename') { all[v] = all[name]; delete all[name]; } else all[v] = layout;
    store(all);
    setName(v);
    localStorage.setItem(NAME_KEY, v);
    setNaming(null);
    notify?.(`Saved workspace “${v}”.`);
  };
  const setPanel = (id, dock) => setLayout((l) => ({ ...l, panels: { ...l.panels, [id]: { dock } } }));
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-label="Workspace" title="Workspace: layouts and panel positions" onClick={() => setOpen((v) => !v)} className={`grid h-8 w-8 place-items-center rounded-lg border ${customizing ? 'border-teal text-teal' : 'border-line text-mute hover:text-text'}`}>
        <LayoutDashboard size={15} />
      </button>
      {open && (
        <div role="dialog" aria-label="Workspace menu" className="absolute right-0 top-10 z-[95] w-[330px] space-y-3 rounded-xl border border-line bg-panel p-3 text-xs text-mute shadow-2xl">
          <div className="flex items-center justify-between"><strong className="text-sm text-text">Workspace</strong><button type="button" aria-label="Close workspace menu" onClick={() => setOpen(false)} className="rounded p-1 hover:text-text"><X size={14} /></button></div>
          <label className="flex items-center gap-2">Layout
            <select aria-label="Workspace layout" value={name} onChange={(e) => choose(e.target.value)} className="min-w-0 flex-1 rounded border border-line bg-ink px-1.5 py-1 text-text">
              <optgroup label="Velstave">{Object.keys(PRESETS).map((n) => <option key={n} value={n}>{n}</option>)}</optgroup>
              {Object.keys(mine).length > 0 && <optgroup label="Yours">{Object.keys(mine).map((n) => <option key={n} value={n}>{n}</option>)}</optgroup>}
            </select>
          </label>
          <button type="button" aria-pressed={customizing} onClick={() => { setCustomizing(!customizing); setOpen(false); }} className={`inline-flex w-full items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 font-semibold ${customizing ? 'border-teal bg-teal/15 text-teal' : 'border-line text-text hover:border-teal'}`}>
            <Move size={13} /> {customizing ? 'Finish customizing' : 'Customize workspace'}
          </button>
          <div className="space-y-1.5" role="group" aria-label="Panel positions">
            {PANELS.map((id) => (
              <label key={id} className="flex items-center justify-between gap-2">{PANEL_NAMES[id]}
                <select aria-label={`${PANEL_NAMES[id]} position`} value={layout.panels[id].dock} onChange={(e) => setPanel(id, e.target.value)} className="rounded border border-line bg-ink px-1.5 py-0.5 text-text">
                  <option value="bottom">Bottom dock</option><option value="side">Side dock</option><option value="float">Floating</option><option value="hidden">Hidden</option>
                </select>
              </label>
            ))}
            <label className="flex items-center justify-between gap-2">Side dock
              <select aria-label="Side dock position" value={layout.sideDock.side} onChange={(e) => setLayout((l) => ({ ...l, sideDock: { ...l.sideDock, side: e.target.value } }))} className="rounded border border-line bg-ink px-1.5 py-0.5 text-text"><option value="left">Left of the timeline</option><option value="right">Right of the timeline</option></select>
            </label>
            <label className="flex items-center justify-between gap-2">Sidebar
              <select aria-label="Sidebar position" value={layout.sidebar} onChange={(e) => setLayout((l) => ({ ...l, sidebar: e.target.value }))} className="rounded border border-line bg-ink px-1.5 py-0.5 text-text"><option value="right">Right</option><option value="left">Left</option><option value="hidden">Hidden</option></select>
            </label>
          </div>
          {naming ? (
            <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); confirmName(); }}>
              <input autoFocus aria-label="Workspace name" value={naming.value} onChange={(e) => setNaming({ ...naming, value: e.target.value })} className="min-w-0 flex-1 rounded border border-line bg-ink px-1.5 py-1 text-text" />
              <button type="submit" className={btn}>{naming.mode === 'rename' ? 'Rename' : 'Save'}</button>
            </form>
          ) : (
            <div className="flex flex-wrap gap-1">
              <button type="button" className={btn} disabled={!isMine} title={isMine ? 'Save changes to this layout' : 'Velstave layouts can’t be changed: use Save as'} onClick={() => store({ ...mine, [name]: layout })}>Save</button>
              <button type="button" className={btn} onClick={() => setNaming({ mode: 'saveas', value: isMine ? `${name} copy` : 'My layout' })}>Save as…</button>
              <button type="button" className={btn} disabled={!isMine} onClick={() => setNaming({ mode: 'rename', value: name })}>Rename</button>
              <button type="button" className={btn} onClick={() => { let n = `${name} copy`; let i = 2; while (mine[n] || PRESETS[n]) n = `${name} copy ${i++}`; store({ ...mine, [n]: layout }); setName(n); localStorage.setItem(NAME_KEY, n); }}>Duplicate</button>
              <button type="button" className={btn} disabled={!isMine} onClick={() => { const all = { ...mine }; delete all[name]; store(all); choose(DEFAULT_LAYOUT_NAME); }}>Delete</button>
            </div>
          )}
          <div className="flex flex-wrap gap-1 border-t border-line pt-2">
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload size={11} className="mr-1 inline" />Import</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const w = parseWorkspaceFile(await f.text());
                let n = w.name; let i = 2;
                while (PRESETS[n] || mine[n]) n = `${w.name} ${i++}`;
                store({ ...mine, [n]: w.layout });
                setLayout(w.layout); setName(n); localStorage.setItem(NAME_KEY, n);
                if (w.theme) onImportTheme?.(w.theme);
                notify?.(`Imported workspace “${n}”.`);
              } catch (err) { notify?.(err.message, 'error'); }
            }} />
            <button type="button" className={btn} onClick={() => downloadBlob(new Blob([workspaceFile(name, layout, { themeId, colors: customColors })], { type: 'application/json' }), `${name.replace(/[^\w-]+/g, '_')}.velstave-workspace.json`)}><Download size={11} className="mr-1 inline" />Export</button>
            <button type="button" className={btn} onClick={() => choose(DEFAULT_LAYOUT_NAME)}><RotateCcw size={11} className="mr-1 inline" />Reset to default</button>
          </div>
          <p className="text-[10px] text-dim">In Customize mode, drag a panel&apos;s tab onto a target (bottom, side, floating, hide) and drag the dividers to resize. The timeline always stays.</p>
        </div>
      )}
    </div>
  );
}

/** A panel floating over the Studio: drag its title bar, resize from its corner. */
export function FloatPanel({ id, title, rect, onRect, onDock, children }) {
  const r = rect || { x: 120, y: 120, w: 640, h: 300 };
  const drag = (mode) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, start = { ...r };
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      // never leave the window: the title bar always stays reachable
      if (mode === 'move') onRect({ ...start, x: Math.max(0, Math.min(window.innerWidth - 120, start.x + dx)), y: Math.max(0, Math.min(window.innerHeight - 40, start.y + dy)) });
      else onRect({ ...start, w: Math.max(260, Math.min(window.innerWidth - start.x, start.w + dx)), h: Math.max(160, Math.min(window.innerHeight - start.y, start.h + dy)) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const x = Math.min(r.x, Math.max(0, window.innerWidth - 160));
  const y = Math.min(r.y, Math.max(0, window.innerHeight - 60));
  return (
    <section role="dialog" aria-label={`${title} (floating)`} data-float-panel={id} className="fixed z-[70] flex flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl" style={{ left: x, top: y, width: Math.min(r.w, window.innerWidth - x), height: Math.min(r.h, window.innerHeight - y) }}>
      <div onPointerDown={drag('move')} className="flex cursor-move items-center gap-2 border-b border-line px-3 py-1.5 text-xs font-semibold text-text" data-float-title="">
        <Move size={12} className="text-dim" /> {title}
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onDock('bottom')} className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-normal text-mute hover:text-text">Dock</button>
        <button type="button" aria-label={`Hide ${title}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onDock('hidden')} className="rounded p-0.5 text-mute hover:text-text"><X size={13} /></button>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
      <div onPointerDown={drag('size')} aria-label={`Resize ${title}`} className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize" style={{ background: 'linear-gradient(135deg, transparent 50%, var(--color-dim) 50%)' }} />
    </section>
  );
}

/** Where a dragged panel tab can go, shown over the Studio while dragging in Customize mode. */
export function DropTargets({ hover }) {
  const zone = (id, label, cls) => (
    <div key={id} data-drop-target={id} className={`pointer-events-none fixed z-[96] grid place-items-center rounded-xl border-2 border-dashed text-sm font-semibold ${hover === id ? 'border-teal bg-teal/25 text-teal' : 'border-white/40 bg-black/30 text-white/80'} ${cls}`}>{label}</div>
  );
  return (
    <>
      {zone('side-left', 'Side dock · left', 'left-3 top-24 bottom-1/3 w-44')}
      {zone('side-right', 'Side dock · right', 'right-3 top-24 bottom-1/3 w-44')}
      {zone('bottom', 'Bottom dock', 'bottom-3 left-1/4 right-1/4 h-20')}
      {zone('float', 'Floating', 'left-1/2 top-1/3 h-20 w-44 -translate-x-1/2')}
      {zone('hidden', 'Hide', 'left-1/2 top-24 h-14 w-32 -translate-x-1/2')}
    </>
  );
}

/** Which drop target is under a point (same boxes as DropTargets draws). */
export function dropTargetAt(x, y) {
  for (const el of document.querySelectorAll('[data-drop-target]')) {
    const b = el.getBoundingClientRect();
    if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return el.dataset.dropTarget;
  }
  return null;
}
