// Settings for a track's built-in polyphonic synth, plus an on-screen keyboard.
import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/AudioEngine.js';
import { DEFAULT_SYNTH, SYNTH_PRESETS } from '../audio/instruments.js';
import { Knob } from './controls.jsx';
import { noteName } from './model.js';
import { Plus, Music2 } from 'lucide-react';
import { useT } from './i18n.jsx';
import { DEFAULT_SAMPLE } from '../audio/instruments.js';
import { PluginCard } from './PluginRack.jsx';
import { PerformanceNotes, SCALES } from './performanceNotes.js';

const WAVES = [
  { id: 'sine', label: 'Sine', path: 'M2 12 C 6 2, 10 2, 14 12 S 22 22, 26 12' },
  { id: 'triangle', label: 'Triangle', path: 'M2 12 L 8 3 L 20 21 L 26 12' },
  { id: 'sawtooth', label: 'Saw', path: 'M2 20 L 14 4 L 14 20 L 26 4' },
  { id: 'square', label: 'Square', path: 'M2 20 L 2 4 L 14 4 L 14 20 L 26 20 L 26 4' },
];

export function OnScreenKeys({ track, octave = 4, keyboard = {}, setKeyboard, setOctave, expanded = false }) {
  const t = useT();
  const [down, setDown] = useState(new Set());
  const settings = useRef(keyboard);
  settings.current = keyboard;
  const held = useRef(new PerformanceNotes(engine, () => settings.current));
  useEffect(() => { held.current.setSustain(!!keyboard.sustain, 'switch'); }, [keyboard.sustain]);
  useEffect(() => {
    const notes = held.current;
    notes.setSustain(!!settings.current.sustain, 'switch');
    const release = () => {
      notes.releaseAll();
      notes.setSustain(!!settings.current.sustain, 'switch');
      setDown(new Set());
    };
    window.addEventListener('blur', release);
    let raf;
    let previous = '';
    const tick = () => {
      // Engine ownership includes notes from MIDI and typing-key input.
      const pitches = [...(engine.held?.keys() || [])].filter((key) => key.startsWith(`${track.id}:`)).map((key) => Number(key.slice(track.id.length + 1)));
      const next = pitches.join(',');
      if (next !== previous) { previous = next; setDown(new Set(pitches)); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('blur', release); notes.releaseAll(); };
  }, [track.id, octave]);
  const base = (octave + 1) * 12;
  const whites = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
  const blacks = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5, 13: 7, 15: 8, 18: 10, 20: 11, 22: 12 };
  const on = (key, m) => {
    held.current.press(key, track, m);
  };
  const off = (key) => {
    held.current.release(key);
  };
  const events = (pitch) => ({
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      on(`pointer:${e.pointerId}`, pitch);
    },
    onPointerUp: (e) => off(`pointer:${e.pointerId}`),
    onPointerCancel: (e) => off(`pointer:${e.pointerId}`),
    onLostPointerCapture: (e) => off(`pointer:${e.pointerId}`),
    onKeyDown: (e) => {
      if (e.key !== 'Enter' && e.code !== 'Space') return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat) on(`key:${pitch}`, pitch);
    },
    onKeyUp: (e) => {
      if (e.key !== 'Enter' && e.code !== 'Space') return;
      e.preventDefault(); e.stopPropagation(); off(`key:${pitch}`);
    },
    onBlur: () => off(`key:${pitch}`),
  });
  const inScale = (pitch) => !SCALES[keyboard.scale] || SCALES[keyboard.scale].includes(((pitch - (keyboard.root || 0)) % 12 + 12) % 12);
  return (
    <div className={`space-y-3 ${expanded ? 'w-full' : 'w-full max-w-[430px]'}`}>
      {setKeyboard && <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
        <label className="flex items-center gap-1">{t('keys.velocity')}
          <input aria-label="Keyboard velocity" type="range" className="fader w-20" min="0.05" max="1" step="0.01" value={keyboard.velocity ?? 0.85} onChange={(e) => setKeyboard({ velocity: Number(e.target.value) })} />
          <span className="w-6 font-mono">{Math.round((keyboard.velocity ?? 0.85) * 127)}</span>
        </label>
        <button type="button" aria-pressed={!!keyboard.sustain} onClick={() => setKeyboard({ sustain: !keyboard.sustain })} className={`rounded border px-2 py-1 ${keyboard.sustain ? 'border-teal text-teal' : 'border-line'}`}>{t('keys.sustain')}</button>
        <label className="flex items-center gap-1">{t('keys.scale')}
          <select aria-label="Scale lock" value={keyboard.scale || 'off'} onChange={(e) => setKeyboard({ scale: e.target.value })} className="rounded border border-line bg-ink p-1 text-text">
            <option value="off">{t('keys.off')}</option><option value="major">{t('keys.major')}</option><option value="minor">{t('keys.minor')}</option><option value="pentatonic">{t('keys.pentatonic')}</option>
          </select>
        </label>
        <select aria-label="Scale root" value={keyboard.root || 0} onChange={(e) => setKeyboard({ root: Number(e.target.value) })} className="rounded border border-line bg-ink p-1 text-text">
          {['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'].map((name, i) => <option key={name} value={i}>{name}</option>)}
        </select>
        <label className="flex items-center gap-1">{t('keys.chord')}
          <select aria-label="Chord mode" value={keyboard.chord || 'off'} onChange={(e) => setKeyboard({ chord: e.target.value })} className="rounded border border-line bg-ink p-1 text-text">
            <option value="off">{t('keys.off')}</option><option value="major">{t('keys.major')}</option><option value="minor">{t('keys.minor')}</option><option value="fifth">{t('keys.fifth')}</option>
          </select>
        </label>
        {setOctave && <label className="flex items-center gap-1">{t('keys.octave')}
          <button type="button" aria-label={t('keys.lower')} onClick={() => setOctave(Math.max(1, octave - 1))} className="rounded border border-line px-2 py-1">−</button>
          <input aria-label="Keyboard octave" type="number" min="1" max="7" value={octave} onChange={(e) => setOctave(Math.max(1, Math.min(7, Number(e.target.value) || 4)))} className="w-12 rounded border border-line bg-ink p-1 text-text" />
          <button type="button" aria-label={t('keys.higher')} onClick={() => setOctave(Math.min(7, octave + 1))} className="rounded border border-line px-2 py-1">+</button>
        </label>}
        <label className="flex items-center gap-1"><input type="checkbox" checked={keyboard.highlightScale !== false} onChange={(e) => setKeyboard({ highlightScale: e.target.checked })} />{t('keys.highlight')}</label>
      </div>}
      <div className={`relative w-full no-select ${expanded ? 'h-36' : 'h-24'}`}>
      {whites.map((s, i) => (
        <button
          type="button"
          key={s}
          aria-label={noteName(base + s)}
          {...events(base + s)}
          className={`absolute top-0 h-full rounded-b-md border border-line ${down.has(base + s) ? 'bg-teal' : 'bg-[var(--color-key-white)] hover:brightness-110'}`}
          style={{ left: `${i / whites.length * 100}%`, width: `calc(${100 / whites.length}% - 1px)`, touchAction: 'none', boxShadow: keyboard.highlightScale !== false && keyboard.scale !== 'off' && SCALES[keyboard.scale] && inScale(base + s) ? 'inset 0 -5px var(--color-amber)' : undefined }}
        >
          <span className="absolute bottom-2 left-0 right-0 text-center text-[10px] text-[var(--color-key-label)]">{noteName(base + s)}</span>
        </button>
      ))}
      {Object.entries(blacks).map(([s, i]) => (
        <button
          type="button"
          key={s}
          aria-label={noteName(base + Number(s))}
          {...events(base + Number(s))}
          className={`absolute top-0 z-10 h-[60%] rounded-b-md border border-ink ${down.has(base + Number(s)) ? 'bg-teal' : 'bg-[var(--color-key-black)] hover:bg-raised'}`}
          style={{ left: `${(i + 0.68) / whites.length * 100}%`, width: `${0.64 / whites.length * 100}%`, touchAction: 'none', boxShadow: keyboard.highlightScale !== false && keyboard.scale !== 'off' && SCALES[keyboard.scale] && inScale(base + Number(s)) ? 'inset 0 -5px var(--color-amber)' : undefined }}
        >{expanded && <span className="absolute bottom-2 left-0 right-0 text-center text-[9px] text-white">{noteName(base + Number(s))}</span>}</button>
      ))}
      </div>
      <p className="text-[11px] text-dim">{t('keys.help')}</p>
    </div>
  );
}

export default function SynthPanel({ track, update, snapshot, octave, keyboard, setKeyboard, setOctave, onOpenPlugins, notify }) {
  const t = useT();
  const s = { ...DEFAULT_SYNTH, ...(track.synth || {}) };
  const set = (k, v) => update((p) => (p.tracks.find((x) => x.id === track.id).synth = { ...s, [k]: v }), { record: false });
  const knob = (k, label, min, max, step, fmt) => (
    <Knob label={label} value={s[k]} min={min} max={max} step={step} defaultValue={DEFAULT_SYNTH[k]} onStart={snapshot} onChange={(v) => set(k, v)} format={fmt} />
  );
  const sec = (v) => (v < 1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`);
  const plugged = !!track.instrument;
  return (
    <div className="studio-scroll flex h-full flex-wrap content-start items-start gap-4 overflow-auto bg-deck p-4">
      <section className="w-full rounded-lg border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.source')}</h3>
          <button
            type="button"
            aria-pressed={!plugged}
            onClick={() => plugged && update((p) => (p.tracks.find((x) => x.id === track.id).instrument = null))}
            className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${!plugged ? 'border-teal bg-teal/10 text-teal' : 'border-line text-mute hover:text-text'}`}
          >
            {t('synth.builtin')}
          </button>
          <button
            type="button"
            onClick={() => update((p) => {
              const tr = p.tracks.find((x) => x.id === track.id);
              tr.instrument = null;
              tr.sampler = { ...DEFAULT_SAMPLE, bufferId: null, name: '' };
            })}
            className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs font-semibold text-mute hover:border-teal hover:text-text"
          >
            <Music2 size={12} /> {t('sampler.title')}
          </button>
          {plugged && <span className="rounded-md border border-sky-400 bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-300">{track.instrument.name}</span>}
          <button type="button" onClick={() => onOpenPlugins(track.id)} className="inline-flex items-center gap-1 rounded-md border border-dashed border-line px-2.5 py-1 text-xs font-semibold text-mute hover:border-sky-400 hover:text-sky-300">
            <Plus size={12} /> {t('synth.addPlugin')}
          </button>
          <span className="text-[11px] text-dim">{t('synth.pluginHint')}</span>
        </div>
        {plugged && (
          <div className="mt-3">
            <PluginCard inst={track.instrument} slot="instrument" index={0} count={1} trackId={track.id} update={update} snapshot={snapshot} onRecordReturn={() => {}} notify={notify} />
          </div>
        )}
      </section>
      <section className={`rounded-lg border border-line bg-panel p-3 ${plugged ? 'opacity-40' : ''}`}>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.oscillator')}</h3>
        <div className="flex gap-1.5">
          {WAVES.map((w) => (
            <button
              type="button"
              key={w.id}
              onClick={() => update((p) => (p.tracks.find((x) => x.id === track.id).synth = { ...s, patch: null, presetName: null, wave: w.id }))}
              className={`flex w-16 flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-[10px] ${s.wave === w.id ? 'border-teal bg-teal/10 text-teal' : 'border-line text-mute hover:text-text'}`}
            >
              <svg width="28" height="24" viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <path d={w.path} />
              </svg>
              {w.label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-3">
          {knob('detune', t('synth.spread'), 0, 40, 1, (v) => `${v}c`)}
          {knob('sub', t('synth.sub'), 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
          {knob('gain', t('synth.level'), 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
        </div>
      </section>
      <section className="rounded-lg border border-line bg-panel p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.envelope')}</h3>
        <div className="flex gap-3">
          {knob('attack', t('synth.attack'), 0.001, 2, 0.001, sec)}
          {knob('decay', t('synth.decay'), 0.01, 2, 0.01, sec)}
          {knob('sustain', t('synth.sustain'), 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
          {knob('release', t('synth.release'), 0.01, 3, 0.01, sec)}
        </div>
      </section>
      <section className="rounded-lg border border-line bg-panel p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.filter')}</h3>
        <div className="flex gap-3">
          {knob('cutoff', t('synth.cutoff'), 80, 12000, 10, (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`))}
          {knob('resonance', t('synth.reso'), 0.1, 18, 0.1, (v) => v.toFixed(1))}
          {knob('filterEnv', t('synth.filterEnv'), 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
        </div>
      </section>
      <section className="rounded-lg border border-line bg-panel p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.presets')}</h3>
        <div className="grid grid-cols-2 gap-1.5">
          {Object.entries(SYNTH_PRESETS).map(([name, preset]) => (
            <button
              type="button"
              key={name}
              onClick={() => update((p) => (p.tracks.find((x) => x.id === track.id).synth = { ...preset, presetName: name }))}
              className="rounded-md border border-line px-2 py-1 text-left text-[11px] text-mute hover:border-teal hover:text-text"
            >
              {name}
            </button>
          ))}
        </div>
      </section>
      <section className="rounded-lg border border-line bg-panel p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.playIt')}</h3>
        <OnScreenKeys track={track} octave={octave} keyboard={keyboard} setKeyboard={setKeyboard} setOctave={setOctave} />
      </section>
    </div>
  );
}
