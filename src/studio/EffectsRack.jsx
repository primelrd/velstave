// The insert chain for one track as ONE horizontal row, in the order the sound
// flows: built-in EQ → compressor → drive → delay → reverb, then the plugins.
// The row never wraps: it scrolls (its own scrollbar, Shift+wheel, trackpad,
// or drag on empty space). Drag a plugin card left or right to change the real
// processing order. Click a card to open its editor below the row.
import { useEffect, useRef, useState } from 'react';
import { Power, Plus, GripVertical, Sparkle, Code2, Globe, Cable, ChevronsUpDown, SlidersHorizontal } from 'lucide-react';
import { PluginCard } from './PluginRack.jsx';
import { PluginIcon } from './PluginPersonalize.jsx';
import HScrollbar from './HScrollbar.jsx';
import { DEFAULT_FX } from '../audio/chain.js';
import { engine } from '../audio/AudioEngine.js';
import { Knob } from './controls.jsx';
import { useT } from './i18n.jsx';
import { FX_PRESETS, clone } from './model.js';
import SoundExplainer from './SoundExplainer.jsx';

const db = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}dB`;
const ms = (v) => (v < 1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`);
const pct = (v) => `${Math.round(v * 100)}%`;

const UNITS = [
  {
    id: 'eq',
    name: 'fx.eq',
    knobs: [
      ['low', 'fx.low', -18, 18, 0.5, db],
      ['mid', 'fx.mid', -18, 18, 0.5, db],
      ['high', 'fx.high', -18, 18, 0.5, db],
    ],
  },
  {
    id: 'comp',
    name: 'fx.comp',
    knobs: [
      ['threshold', 'fx.thresh', -60, 0, 1, (v) => `${v}dB`],
      ['ratio', 'fx.ratio', 1, 20, 0.5, (v) => `${v}:1`],
      ['attack', 'synth.attack', 0.001, 0.5, 0.001, ms],
      ['release', 'synth.release', 0.02, 1, 0.01, ms],
    ],
  },
  { id: 'dist', name: 'fx.dist', knobs: [['amount', 'fx.drive', 0, 1, 0.01, pct]] },
  {
    id: 'delay',
    name: 'fx.delay',
    knobs: [
      ['time', 'fx.time', 0.02, 2, 0.005, ms],
      ['feedback', 'fx.feedback', 0, 0.9, 0.01, pct],
      ['mix', 'fx.mix', 0, 1, 0.01, pct],
    ],
  },
  {
    id: 'reverb',
    name: 'fx.reverb',
    knobs: [
      ['decay', 'fx.size', 0.3, 8, 0.1, (v) => `${v.toFixed(1)}s`],
      ['mix', 'fx.mix', 0, 1, 0.01, pct],
    ],
  },
];

const kindIcon = (inst) => (inst.kind === 'native' ? Sparkle : inst.kind === 'custom' ? Code2 : inst.kind === 'external' ? Globe : Cable);

/** Index a dragged plugin would move to, from the pointer's x and the cards' centres. */
export function dropIndex(x, centres, from) {
  let to = centres.findIndex((c) => x < c);
  if (to < 0) to = centres.length;
  return to > from ? to - 1 : to;
}

export default function EffectsRack({ track, project, update, snapshot, onOpenPlugins, onRecordReturn, notify, focusPlugin }) {
  const t = useT();
  const fx = { ...DEFAULT_FX, ...(track.fx || {}) };
  const plugins = track.plugins || [];
  const [selected, setSelected] = useState(() => plugins[0]?.id || 'eq');
  const [expanded, setExpanded] = useState(() => localStorage.getItem('slatewave:rack-expanded') !== '0');
  const [dragging, setDragging] = useState(null); // { id, from, to }
  const strip = useRef(null);
  const cardRefs = useRef(new Map());
  useEffect(() => { if (!plugins.some((p) => p.id === selected) && !UNITS.some((u) => u.id === selected) && selected !== 'gate') setSelected(plugins[0]?.id || 'eq'); }, [plugins.map((p) => p.id).join(), track.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // a plugin just added from the library opens straight away, its card in view (the rack may only now be mounting)
  const focused = useRef(0);
  useEffect(() => {
    if (!focusPlugin?.n || focused.current === focusPlugin.n || !plugins.some((p) => p.id === focusPlugin.id)) return;
    focused.current = focusPlugin.n;
    setSelected(focusPlugin.id);
    setExpanded(true);
    setTimeout(() => cardRefs.current.get(focusPlugin.id)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }), 0);
  }, [focusPlugin?.n, plugins.map((p) => p.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const setFx = (unit, key, value, opts = { record: false }) =>
    update((p) => {
      const tr = p.tracks.find((x) => x.id === track.id);
      tr.fx = { ...DEFAULT_FX, ...(tr.fx || {}) };
      tr.fx[unit] = { ...tr.fx[unit], [key]: value };
    }, opts);
  const setPlugin = (id, fn) => update((p) => { const inst = p.tracks.find((x) => x.id === track.id).plugins.find((x) => x.id === id); if (inst) fn(inst); }, { record: true });
  const beat = 60 / project.bpm;

  // Shift+wheel and vertical wheels scroll the row sideways; drag on empty space pans it
  const onWheel = (e) => {
    const el = strip.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (e.shiftKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) { el.scrollLeft += e.shiftKey ? e.deltaY || e.deltaX : e.deltaY; e.preventDefault(); }
  };
  useEffect(() => {
    const el = strip.current;
    if (!el) return undefined;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });
  const onStripDown = (e) => {
    if (e.button !== 0 || e.target !== strip.current && !e.target.dataset?.rackSpace) return;
    const el = strip.current;
    const x0 = e.clientX, s0 = el.scrollLeft;
    const move = (ev) => { el.scrollLeft = s0 - (ev.clientX - x0); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // drag a plugin card to reorder the real chain
  const onCardDragStart = (inst, from) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    let moved = false;
    let to = from;
    const centres = () => plugins.map((p) => { const r = cardRefs.current.get(p.id)?.getBoundingClientRect(); return r ? r.left + r.width / 2 : 0; });
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      to = dropIndex(ev.clientX, centres(), from);
      setDragging({ id: inst.id, from, to, x: ev.clientX });
      // keep the drop point in view while dragging near the row's edges
      const r = strip.current.getBoundingClientRect();
      if (ev.clientX > r.right - 30) strip.current.scrollLeft += 12;
      else if (ev.clientX < r.left + 30) strip.current.scrollLeft -= 12;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDragging(null);
      if (!moved) { setSelected(inst.id); return; }
      if (to === from) return;
      update((p) => {
        const list = p.tracks.find((x) => x.id === track.id).plugins;
        const [it] = list.splice(from, 1);
        list.splice(to, 0, it);
      });
      notify?.(`Moved ${inst.label || inst.name} to position ${to + 1} of the plugins.`);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const moveBy = (from, dir) => {
    const to = from + dir;
    if (to < 0 || to >= plugins.length) return;
    update((p) => { const list = p.tracks.find((x) => x.id === track.id).plugins; [list[from], list[to]] = [list[to], list[from]]; });
  };

  // insertion marker position: the left edge of the card the plugin will land before
  const markerX = (() => {
    if (!dragging || dragging.to === dragging.from) return null;
    const order = plugins.filter((p) => p.id !== dragging.id);
    const target = order[dragging.to];
    const box = strip.current?.getBoundingClientRect();
    const el = target ? cardRefs.current.get(target.id) : cardRefs.current.get(order[order.length - 1]?.id);
    if (!el || !box) return null;
    const r = el.getBoundingClientRect();
    return (target ? r.left - 5 : r.right + 4) - box.left + strip.current.scrollLeft;
  })();

  const chip = ({ key, label, on, active, accent, icon, onClick, onToggle, extra, dragProps, refFn, dim, type }) => (
    <div
      key={key}
      ref={refFn}
      data-rack-card={key}
      data-plugin-type={type}
      role="button"
      tabIndex={0}
      aria-pressed={active}
      aria-label={`${label}${on ? '' : ' (bypassed)'}`}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } extra?.onKey?.(e); }}
      className={`group relative flex h-12 w-40 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-1.5 text-xs transition-colors ${active ? 'border-white/80 bg-raised' : 'border-line bg-panel hover:border-dim'} ${dim ? 'opacity-40' : ''}`}
      style={accent ? { boxShadow: `inset 3px 0 0 ${accent}` } : undefined}
    >
      {dragProps ? (
        <span {...dragProps} title="Drag to change the order" className="cursor-grab text-dim hover:text-text" data-drag-handle=""><GripVertical size={14} /></span>
      ) : <span className="w-[14px]" />}
      <span className="shrink-0">{icon}</span>
      <span className={`min-w-0 flex-1 truncate font-semibold ${on ? 'text-text' : 'text-dim line-through decoration-1'}`} style={accent && on ? { color: accent } : undefined}>{label}</span>
      <button
        type="button"
        aria-pressed={on}
        aria-label={`${on ? 'Bypass' : 'Enable'} ${label}`}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
        className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${on ? 'border-teal bg-teal text-ink' : 'border-line text-dim hover:text-text'}`}
      >
        <Power size={11} />
      </button>
    </div>
  );

  const arrow = (k) => <span key={k} aria-hidden="true" className="shrink-0 text-dim">›</span>;
  const cards = [];
  if (track.type === 'audio') {
    cards.push(chip({ key: 'gate', label: t('mic.noiseGate'), on: (track.noiseGateDb ?? -80) > -80, active: selected === 'gate', icon: <SlidersHorizontal size={13} className="text-mute" />, onClick: () => setSelected('gate'), onToggle: () => update((p) => { const tr = p.tracks.find((x) => x.id === track.id); tr.noiseGateDb = (tr.noiseGateDb ?? -80) > -80 ? -80 : -45; }) }));
    cards.push(arrow('a-gate'));
  }
  UNITS.forEach((u) => {
    cards.push(chip({ key: u.id, label: t(u.name), on: fx[u.id].on, active: selected === u.id, icon: <SlidersHorizontal size={13} className="text-mute" />, onClick: () => setSelected(u.id), onToggle: () => setFx(u.id, 'on', !fx[u.id].on, { record: true }) }));
    cards.push(arrow(`a-${u.id}`));
  });
  plugins.forEach((inst, i) => {
    const status = engine.pluginStatus.get(inst.id);
    cards.push(chip({
      key: inst.id,
      label: inst.label || inst.name,
      on: inst.enabled !== false,
      active: selected === inst.id,
      accent: inst.color,
      icon: <PluginIcon inst={inst} Fallback={kindIcon(inst)} />,
      onClick: () => setSelected(inst.id),
      onToggle: () => setPlugin(inst.id, (q) => { q.enabled = q.enabled === false; }),
      refFn: (el) => (el ? cardRefs.current.set(inst.id, el) : cardRefs.current.delete(inst.id)),
      dragProps: { onPointerDown: onCardDragStart(inst, i), onClick: (e) => e.stopPropagation() },
      dim: dragging?.id === inst.id,
      type: inst.nativeType || inst.kind,
      extra: { onKey: (e) => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); moveBy(i, e.key === 'ArrowLeft' ? -1 : 1); } } },
    }));
    if (status?.state === 'error') cards.push(<span key={`e-${inst.id}`} className="shrink-0 text-[10px] text-rec" title={status.message}>!</span>);
    cards.push(arrow(`a-${inst.id}`));
  });

  const unit = UNITS.find((u) => u.id === selected);
  const inst = plugins.find((p) => p.id === selected);
  return (
    <div className="flex h-full min-h-0 flex-col bg-deck" data-effects-rack="">
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2 text-xs text-mute">
        <span className="h-3 w-3 rounded-sm" style={{ background: track.color }} />
        <span className="font-semibold text-text">{track.name}</span> {t('fx.chain')}
        <span className="ml-auto mr-1 text-[10px] font-semibold uppercase tracking-wider text-dim">{t('fx.presets')}</span>
        {Object.keys(FX_PRESETS).map((name) => (
          <button type="button" key={name} onClick={() => update((p) => (p.tracks.find((x) => x.id === track.id).fx = clone(FX_PRESETS[name])))} className="rounded-md border border-line px-2 py-0.5 text-[11px] text-mute hover:border-teal hover:text-text">{name}</button>
        ))}
        <button type="button" onClick={() => update((p) => (p.tracks.find((x) => x.id === track.id).fx = clone(DEFAULT_FX)))} className="rounded-md px-2 py-0.5 text-[11px] text-dim hover:text-text">{t('fx.reset')}</button>
        <button type="button" aria-pressed={expanded} title={expanded ? 'Show the chain only' : 'Show the selected effect’s editor'} onClick={() => { setExpanded(!expanded); localStorage.setItem('slatewave:rack-expanded', expanded ? '0' : '1'); }} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[11px] text-text hover:border-teal"><ChevronsUpDown size={12} /> {expanded ? 'Collapse' : 'Expand'}</button>
        <SoundExplainer track={track} update={update} onOpenPlugin={(id) => { setSelected(id); setExpanded(true); setTimeout(() => cardRefs.current.get(id)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }), 0); }} />
      </div>
      <div className="relative px-3 pt-2">
        <div
          ref={strip}
          className="no-hbar studio-scroll relative flex flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden pb-1"
          role="list"
          aria-label="Effect chain"
          onPointerDown={onStripDown}
          data-rack-strip=""
        >
          {cards}
          <button type="button" onClick={() => onOpenPlugins(track.id)} className="flex h-12 shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-line px-3 text-xs font-semibold text-mute hover:border-sky-400 hover:text-sky-300" title={t('fx.addPluginHint')}>
            <Plus size={16} /> {t('synth.addPlugin')}
          </button>
          <span data-rack-space="1" className="h-12 w-16 shrink-0" />
          {markerX != null && <span data-insert-marker="" className="pointer-events-none absolute top-0 bottom-1 w-1 rounded bg-teal" style={{ left: markerX }} />}
        </div>
        <HScrollbar target={strip} label="Effect chain horizontal scroll" />
      </div>
      {expanded && (
        <div className="studio-scroll min-h-0 flex-1 overflow-auto px-3 pb-3 pt-2" data-rack-editor="">
          {selected === 'gate' && track.type === 'audio' && (
            <section className="w-fit rounded-lg border border-line bg-panel p-3">
              <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('mic.noiseGate')}</h3>
              <Knob label={t('mic.threshold')} value={track.noiseGateDb ?? -80} min={-80} max={-15} step={1} defaultValue={-80} format={(v) => (v <= -80 ? t('common.off') : `${v} dB`)} onStart={snapshot} onChange={(value) => update((p) => { p.tracks.find((x) => x.id === track.id).noiseGateDb = value; }, { record: false })} />
            </section>
          )}
          {unit && (
            <section className={`w-fit max-w-full rounded-lg border p-3 ${fx[unit.id].on ? 'border-teal/60 bg-panel' : 'border-line bg-panel/60'}`}>
              <h3 className={`mb-3 text-[11px] font-semibold uppercase tracking-wider ${fx[unit.id].on ? 'text-teal' : 'text-mute'}`}>{t(unit.name)}</h3>
              <div className={`flex flex-wrap gap-3 ${fx[unit.id].on ? '' : 'opacity-60'}`}>
                {unit.knobs.map(([key, label, min, max, step, fmt]) => (
                  <Knob key={key} label={t(label)} value={fx[unit.id][key]} min={min} max={max} step={step} format={fmt} defaultValue={DEFAULT_FX[unit.id][key]} onStart={snapshot} onChange={(v) => setFx(unit.id, key, v)} />
                ))}
              </div>
              {unit.id === 'delay' && (
                <div className="mt-2 flex gap-1">
                  {[['1/4', 1], ['1/8', 0.5], ['3/16', 0.75], ['1/16', 0.25]].map(([l, b]) => (
                    <button type="button" key={l} onClick={() => setFx('delay', 'time', Math.min(2, Number((b * beat).toFixed(3))), { record: true })} className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-mute hover:border-teal hover:text-text" title={`Set the delay to a ${l} note at ${project.bpm} BPM`}>{l}</button>
                  ))}
                </div>
              )}
            </section>
          )}
          {inst && (
            <PluginCard key={inst.id} inst={inst} slot="effect" index={plugins.indexOf(inst)} count={plugins.length} trackId={track.id} update={update} snapshot={snapshot} onRecordReturn={onRecordReturn} notify={notify} />
          )}
        </div>
      )}
    </div>
  );
}
