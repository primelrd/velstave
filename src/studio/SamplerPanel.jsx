// Melodic sampler for an instrument track: any audio file becomes a playable
// instrument, transposed from its root key across the piano roll and keyboard.
import { Music2, Piano as PianoIcon } from 'lucide-react';
import SampleEditor from './SampleEditor.jsx';
import { OnScreenKeys } from './SynthPanel.jsx';
import { useT } from './i18n.jsx';
import SavedSounds from './SavedSounds.jsx';
import { DRUM_ROWS } from '../audio/instruments.js';
import { createTrack, drumRegion } from './model.js';

export default function SamplerPanel({ track, update, snapshot, octave, keyboard, setKeyboard, setOctave, importSample, notify }) {
  const t = useT();
  const s = track.sampler || {};
  const set = (patch, opts) =>
    update((p) => {
      const tr = p.tracks.find((x) => x.id === track.id);
      tr.sampler = { ...(tr.sampler || {}), ...patch };
    }, opts);
  const load = async (file) => {
    try {
      const { bufferId, name } = await importSample(file);
      set({ bufferId, name, start: 0, end: 1 });
    } catch (e) {
      notify(t('toast.readFail', { name: file.name }), 'error');
    }
  };
  // the chopped slices onto a new drum track's pads (up to six), one hit per pad
  const slicesToPads = () => update((p) => {
    const edges = [s.start ?? 0, ...(s.slices || []).filter((x) => x > (s.start ?? 0) && x < (s.end ?? 1)).sort((a, b) => a - b), s.end ?? 1];
    const tr = createTrack('drums', p.tracks.length);
    tr.name = `${s.name || 'Sample'} pads`;
    const region = drumRegion(0, 4 * ((p.timeSig?.[0] || 4) / 4));
    DRUM_ROWS.slice(0, Math.min(6, edges.length - 1)).forEach((row, i) => {
      tr.kit.samples[row.id] = { bufferId: s.bufferId, name: `${s.name || 'Sample'} ${i + 1}`, start: edges[i], end: edges[i + 1], pitch: 0, reverse: false, gain: 1 };
      region.pattern.rows[row.id][(i * 2) % region.pattern.steps] = 1;
    });
    tr.regions.push(region);
    p.tracks.push(tr);
  });
  return (
    <div className="studio-scroll flex h-full flex-wrap content-start items-start gap-4 overflow-auto bg-deck p-4">
      <section className="w-full rounded-lg border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.source')}</h3>
          <button
            type="button"
            onClick={() => update((p) => {
              const tr = p.tracks.find((x) => x.id === track.id);
              tr.instrument = null;
              tr.sampler = null;
            })}
            className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs font-semibold text-mute hover:text-text"
          >
            <PianoIcon size={12} /> {t('synth.builtin')}
          </button>
          <span className="inline-flex items-center gap-1 rounded-md border border-teal bg-teal/10 px-2.5 py-1 text-xs font-semibold text-teal">
            <Music2 size={12} /> {t('sampler.title')}
          </span>
          <span className="text-[11px] text-dim">{t('sampler.hint')}</span>
        </div>
      </section>
      <section className="min-w-[320px] max-w-2xl flex-1 rounded-lg border border-line bg-panel p-3">
        <SampleEditor s={s} melodic snapshot={snapshot} color={track.color} onChange={set} onLoad={load} notify={notify} onSlicesToPads={slicesToPads} />
        <div className="mt-3 border-t border-line pt-3"><SavedSounds kind="sampler" label="Instrument" value={s.bufferId ? s : null} onLoad={(v) => set(v, { record: true })} notify={notify} /></div>
      </section>
      <section className="rounded-lg border border-line bg-panel p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">{t('synth.playIt')}</h3>
        <OnScreenKeys track={track} octave={octave} keyboard={keyboard} setKeyboard={setKeyboard} setOctave={setOctave} />
      </section>
    </div>
  );
}
