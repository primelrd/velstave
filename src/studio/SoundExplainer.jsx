// "How this sound was made": an optional, compact panel in the effects rack that
// explains the selected track from what is really in the project: its instrument,
// what it plays, each plugin in processing order with its preset and the settings
// that differ from the plugin's defaults, and why it is there (the project's own
// notes when it has them, otherwise the plugin's
// description). "Hear without effects" uses the real bypass on every plugin of the
// track and turns back on exactly the ones it turned off.
import { useState } from 'react';
import { Info, Power, X } from 'lucide-react';
import { NATIVE_EFFECTS } from '../audio/nativeEffects.js';

const round = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100);

/** The settings of a plugin that differ from its defaults, as "Name value" strings (at most `max`). */
export function changedSettings(inst, max = 6) {
  const defs = inst.kind === 'native' ? NATIVE_EFFECTS[inst.nativeType]?.params || [] : inst.def?.params || [];
  const out = [];
  for (const p of defs) {
    const v = inst.params?.[p.id];
    if (v === undefined || Math.abs(v - (p.default ?? 0)) < 1e-9) continue;
    // a band that is switched off doesn't matter, nor do its other settings
    const band = /^b(\d)(on|f|g|q)$/.exec(p.id);
    if (band && band[2] !== 'on' && !(inst.params?.[`b${band[1]}on`] ?? defs.find((d) => d.id === `b${band[1]}on`)?.default)) continue;
    out.push(`${p.name || p.id} ${p.step === 1 && p.max === 1 ? (v ? 'on' : 'off') : round(v)}`);
  }
  if (inst.kind === 'native' && (inst.mix ?? 1) !== 1) out.push(`card mix ${Math.round(inst.mix * 100)}%`);
  return out.length > max ? [...out.slice(0, max), `+${out.length - max} more`] : out;
}

function instrumentOf(track) {
  if (track.type === 'drums') return `Drum kit${track.kitName ? ` "${track.kitName}"` : ''}`;
  if (track.type === 'audio') return 'Audio recording';
  if (track.instrument) return track.instrument.label || track.instrument.name || 'Instrument plugin';
  if (track.sampler?.bufferId) return 'Sampler';
  return track.synth?.presetName ? `Velstave ${track.synth.presetName}` : 'Velstave synth';
}

export default function SoundExplainer({ track, update, onOpenPlugin }) {
  const [open, setOpen] = useState(false);
  const plugins = track.plugins || [];
  const notes = track.soundNotes || {};
  // which plugins "Hear without effects" turned off (kept with the track, so switching tracks or reopening doesn't lose it)
  const silenced = Array.isArray(track.compareBypassed) ? track.compareBypassed : null;
  const toggleCompare = () => update((p) => {
    const t = p.tracks.find((x) => x.id === track.id);
    if (Array.isArray(t.compareBypassed)) {
      for (const inst of t.plugins || []) if (t.compareBypassed.includes(inst.id)) inst.enabled = true;
      delete t.compareBypassed;
    } else {
      t.compareBypassed = (t.plugins || []).filter((inst) => inst.enabled !== false).map((inst) => inst.id);
      for (const inst of t.plugins || []) if (t.compareBypassed.includes(inst.id)) inst.enabled = false;
    }
  }, { record: true });
  const bypass = (id) => update((p) => { const inst = p.tracks.find((x) => x.id === track.id).plugins.find((x) => x.id === id); if (inst) inst.enabled = inst.enabled === false; }, { record: true });
  return (
    <>
      <button type="button" aria-expanded={open} data-sound-explainer-toggle="" title="How this sound was made: instrument, effects and their settings" onClick={() => setOpen((v) => !v)} className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${open ? 'border-teal text-teal' : 'border-line text-text hover:border-teal'}`}>
        <Info size={12} /> How this sound was made
      </button>
      {open && (
        <section data-sound-explainer="" aria-label="How this sound was made" className="studio-scroll order-last mt-1 max-h-56 w-full basis-full overflow-auto rounded-lg border border-line bg-panel px-3 py-2 text-xs text-mute">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1"><span className="font-semibold text-text">{track.name}</span> · <span data-explainer-instrument="">{instrumentOf(track)}</span>{notes.instrument ? <span> — {notes.instrument.replace(/^[^:]*:\s*/, '')}</span> : null}</p>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="rounded p-0.5 text-dim hover:text-text"><X size={13} /></button>
          </div>
          {notes.plays && <p className="mt-1" data-explainer-plays="">{notes.plays}</p>}
          {plugins.length === 0 ? <p className="mt-1">No effects on this track: this is the instrument's own sound.</p> : (
            <ol className="mt-1.5 space-y-1" data-explainer-chain="">
              {plugins.map((inst, i) => {
                const on = inst.enabled !== false;
                const settings = changedSettings(inst);
                // the project's own note starts "Plugin name: why"; the name is already shown, so it is dropped
                const own = notes.plugins?.[inst.id];
                const why = own ? own.replace(/^[^:]{2,40}:\s*/, '') : NATIVE_EFFECTS[inst.nativeType]?.description || inst.def?.description || '';
                return (
                  <li key={inst.id} data-explainer-plugin={inst.nativeType || inst.kind} className="flex items-start gap-2">
                    <span className="mt-0.5 w-4 shrink-0 text-right tabular-nums text-dim">{i + 1}.</span>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onOpenPlugin?.(inst.id)} className={`font-semibold hover:underline ${on ? 'text-text' : 'text-dim line-through'}`} title="Open its editor">{inst.label || inst.name}</button>
                      <span className="text-dim"> · {inst.preset ? `preset “${inst.preset}”` : 'custom settings'}</span>
                      {settings.length > 0 && <span className="text-dim" data-explainer-settings=""> · {settings.join(', ')}</span>}
                      {why && <div>{why}</div>}
                    </div>
                    <button type="button" aria-pressed={on} aria-label={`${on ? 'Bypass' : 'Enable'} ${inst.label || inst.name}`} onClick={() => bypass(inst.id)} className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${on ? 'border-teal bg-teal text-ink' : 'border-line text-dim hover:text-text'}`}><Power size={10} /></button>
                  </li>
                );
              })}
            </ol>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {plugins.length > 0 && (
              <button type="button" aria-pressed={!!silenced} data-explainer-compare="" onClick={toggleCompare} className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${silenced ? 'border-amber text-amber' : 'border-line text-text hover:border-teal'}`}>
                {silenced ? 'Hear with effects' : 'Hear without effects'}
              </button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
