import { AudioWaveform, Piano, Drum, Trash2, Mic, Headphones, Spline, SlidersHorizontal, ChevronUp, ChevronDown, Music2, AlignLeft } from 'lucide-react';
import LyricsHeaderBar, { hasLyricsHeader, lyricsHeaderOf } from './LyricsHeader.jsx';
import { Meter, Toggle, IconButton } from './controls.jsx';
import { useT } from './i18n.jsx';
import { engine } from '../audio/AudioEngine.js';

const ICONS = { audio: AudioWaveform, midi: Piano, drums: Drum };
const asHex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#2dd4bf');

export default function TrackHeader({ track, index, count, selected, onSelect, update, snapshot, onDelete, onToggleMonitor, onShowFx, onMove }) {
  const t = useT();
  const Icon = track.sampler ? Music2 : ICONS[track.type];
  const set = (fn, opts) => update((p) => fn(p.tracks.find((x) => x.id === track.id)), opts);
  const lyricHead = track.type === 'audio' ? lyricsHeaderOf(track, index) : null;
  const showLyricsHeader = hasLyricsHeader(track) && lyricHead.show;
  return (
    <div
      onPointerDown={onSelect}
      className={`group flex h-full flex-col justify-between border-b border-r border-line px-2 ${showLyricsHeader ? 'py-1' : 'py-1.5'} ${selected ? 'bg-raised' : 'bg-panel'}`}
      style={{ boxShadow: `inset 3px 0 0 ${track.color}`, ...(selected ? {} : { background: 'var(--color-trackhead)' }) }}
    >
      {/* the track's Lyrics header, above its own controls */}
      {showLyricsHeader && <LyricsHeaderBar track={track} index={index} update={update} snapshot={snapshot} />}
      <div className="flex items-center gap-1.5">
        {/* the track icon doubles as a colour picker */}
        <label className="relative shrink-0 cursor-pointer" title={t('track.color')}>
          <Icon size={15} style={{ color: track.color }} aria-hidden="true" />
          <input
            type="color"
            aria-label={t('track.color')}
            value={asHex(track.color)}
            onPointerDown={snapshot}
            onChange={(e) => set((x) => (x.color = e.target.value), { record: false })}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
        <input
          aria-label={t('track.name')}
          value={track.name}
          onChange={(e) => set((x) => (x.name = e.target.value), { record: false })}
          className="min-w-0 flex-1 rounded bg-transparent px-1 text-[13px] font-semibold text-text outline-none focus:bg-ink"
        />
        <div className="hidden items-center group-hover:flex">
          <IconButton title={t('track.moveUp')} className="h-5 w-5" disabled={index === 0} onClick={() => onMove(-1)}><ChevronUp size={13} /></IconButton>
          <IconButton title={t('track.moveDown')} className="h-5 w-5" disabled={index === count - 1} onClick={() => onMove(1)}><ChevronDown size={13} /></IconButton>
        </div>
        {track.type === 'audio' && !showLyricsHeader && (
          <span className="hidden group-hover:inline-flex"><IconButton title="Show a Lyrics header above this track" className="h-6 w-6" onClick={() => set((x) => { x.lyricsHeader = { ...lyricsHeaderOf(x, index), show: true }; })}><AlignLeft size={12} /></IconButton></span>
        )}
        <IconButton title={t('track.delete')} className="h-6 w-6" onClick={onDelete}><Trash2 size={13} /></IconButton>
      </div>
      <div className="flex items-center gap-1">
        <Toggle on={track.mute} tone="amber" title={`${t('track.mute')} ${track.name}`} className="h-6 w-6" onClick={() => set((x) => (x.mute = !x.mute))}>M</Toggle>
        <Toggle on={track.solo} tone="sky" title={`${t('track.solo')} ${track.name}`} className="h-6 w-6" onClick={() => set((x) => (x.solo = !x.solo))}>S</Toggle>
        {track.type !== 'drums' && (
          <Toggle on={track.armed} tone="rec" title={track.type === 'audio' ? t('track.armAudio') : t('track.armMidi')} className="h-6 w-6" onClick={() => { if (track.type === 'audio' && !track.armed) engine.prepareMic(); set((x) => (x.armed = !x.armed)); }}>
            <Mic size={12} />
          </Toggle>
        )}
        {track.type === 'audio' && (
          <Toggle on={track.monitor} tone="teal" title={t('track.monitor')} className="h-6 w-6" onClick={onToggleMonitor}>
            <Headphones size={12} />
          </Toggle>
        )}
        <Toggle
          on={!!track.autoLane}
          title={t('track.automation')}
          className="h-6 px-1.5 gap-1"
          onClick={() => set((x) => (x.autoLane = x.autoLane == null ? 'volume' : x.autoLane === 'volume' ? 'pan' : null), { record: false })}
        >
          <Spline size={12} />
          <span className="text-[10px]">{track.autoLane === 'pan' ? 'Pan' : track.autoLane === 'volume' ? 'Vol' : ''}</span>
        </Toggle>
        <IconButton title={t('track.effects')} className="h-6 w-6" onClick={onShowFx}><SlidersHorizontal size={13} /></IconButton>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          className="fader min-w-0 flex-1"
          aria-label={t('track.volume')}
          min={0}
          max={1.25}
          step={0.01}
          value={track.volume}
          onPointerDown={snapshot}
          onChange={(e) => set((x) => (x.volume = Number(e.target.value)), { record: false })}
          title={`${t('track.volume')} ${Math.round(track.volume * 100)}%`}
        />
        <Meter trackId={track.id} vertical={false} className="h-1.5 w-12" />
      </div>
    </div>
  );
}
