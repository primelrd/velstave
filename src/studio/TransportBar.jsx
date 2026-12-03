import { useEffect, useRef, useState } from 'react';
import {
  Play, Pause, Square, Circle, Repeat, Undo2, Redo2, Save, FolderOpen, Upload, Download,
  Timer, Magnet, Keyboard, Piano, ZoomIn, ZoomOut, Loader2, Settings, LocateFixed,
} from 'lucide-react';
import { followEnabled, resumeFollow } from './followPlayhead.js';
import { engine } from '../audio/AudioEngine.js';
import { formatPosition, formatTime } from './model.js';
import { IconButton, Toggle } from './controls.jsx';
import { Link } from '../router.jsx';
import Logo from '../site/Logo.jsx';
import ThemeMenu from './ThemeMenu.jsx';
import { useT } from './i18n.jsx';
import { IS_APP } from '../platform.js';
import MasterVisualizer from './MasterVisualizer.jsx';

function PositionDisplay({ project }) {
  const barRef = useRef(null);
  const timeRef = useRef(null);
  useEffect(() => {
    let raf;
    const loop = () => {
      const b = engine.getBeat();
      if (barRef.current) barRef.current.textContent = formatPosition(project, b);
      if (timeRef.current) timeRef.current.textContent = formatTime((Math.max(0, b) * 60) / project.bpm);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [project]);
  return (
    <div className="flex min-w-[118px] flex-col items-center justify-center rounded-lg border border-line bg-ink px-3 py-1 font-mono leading-tight">
      <span ref={barRef} data-time-display="" className="text-[17px] font-semibold text-teal tabular-nums">1.1.00</span>
      <span ref={timeRef} className="text-[11px] text-mute tabular-nums">0:00.00</span>
    </div>
  );
}

function NumberField({ value, min, max, onCommit, label, width = 'w-14' }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n * 10) / 10)));
    else setDraft(String(value));
  };
  return (
    <label className="flex flex-col items-center">
      <input
        aria-label={label}
        className={`${width} rounded-md border border-line bg-ink px-1.5 py-1 text-center font-mono text-[13px] text-text outline-none focus:border-teal`}
        value={draft}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'ArrowUp') onCommit(Math.min(max, value + 1));
          if (e.key === 'ArrowDown') onCommit(Math.max(min, value - 1));
        }}
      />
      <span className="mt-0.5 text-[9px] uppercase tracking-wider text-dim">{label}</span>
    </label>
  );
}

export default function TransportBar({
  project, update, playing, recording, onPlay, onPause, onStop, onRecord,
  undo, redo, canUndo, canRedo, onSave, saving, dirty, onOpenProjects, onImport, onExport, exporting,
  typing, setTyping, midiStatus, onConnectMidi, themeId, onThemeChange, onOpenSettings,
}) {
  const t = useT();
  const fileRef = useRef(null);
  const sep = <div className="mx-1 hidden h-8 w-px bg-line md:block" />;
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-line bg-panel px-3 py-2">
      {IS_APP ? (
        <span className="mr-1 flex items-center gap-2 text-text">
          <Logo size={26} tile="var(--color-ink)" stroke="var(--color-teal)" />
          <span className="hidden text-sm font-semibold min-[1600px]:inline">Velstave</span>
        </span>
      ) : (
        <Link to="/" className="mr-1 flex items-center gap-2 text-text" title={t('transport.home')}>
          <Logo size={26} tile="var(--color-ink)" stroke="var(--color-teal)" />
          <span className="hidden text-sm font-semibold min-[1600px]:inline">Velstave</span>
        </Link>
      )}
      <input
        aria-label={t('transport.songName')}
        value={project.name}
        onChange={(e) => update((p) => (p.name = e.target.value), { record: false })}
        className="w-32 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-text outline-none hover:border-line focus:border-teal sm:w-40"
      />
      <div className="flex items-center gap-0.5">
        <IconButton title={t('transport.undo')} onClick={undo} disabled={!canUndo} className="h-8 w-8"><Undo2 size={16} /></IconButton>
        <IconButton title={t('transport.redo')} onClick={redo} disabled={!canRedo} className="h-8 w-8"><Redo2 size={16} /></IconButton>
      </div>
      {sep}

      {/* The transport is three buttons: Play/Pause (one button whose icon and label follow the
          state), Stop (back to the start) and Record. 1.3.6 split Play and Pause into two
          always-visible buttons so Pause could be pressed twice; that read as two Play/Pause
          buttons and is gone. Space toggles Play/Pause, Enter stops, Home goes to the start. */}
      <div className="flex items-center gap-1.5" role="group" aria-label="Transport" data-transport-state={recording ? 'recording' : playing ? 'playing' : 'stopped'}>
        <button
          type="button"
          title={`${playing ? t('transport.pause') : t('transport.play')} (Space)`}
          aria-label={playing ? t('transport.pause') : t('transport.play')}
          aria-pressed={playing}
          data-transport-play=""
          onClick={playing ? onPause : onPlay}
          className={`relative grid h-10 w-10 place-items-center rounded-full text-ink transition duration-150 active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100 ${playing ? 'bg-teal-strong shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-teal)_40%,transparent)]' : 'bg-teal shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-teal)_22%,transparent)] hover:bg-teal-strong'}`}
        >
          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="translate-x-[1px]" />}
          {playing && <span aria-hidden="true" className="absolute -bottom-1 h-1 w-1 rounded-full bg-teal motion-safe:animate-pulse" />}
        </button>
        <button
          type="button"
          title={`${t('transport.stop')}: back to the start (Enter)`}
          aria-label={t('transport.stop')}
          data-transport-stop=""
          onClick={onStop}
          className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-panel-2 text-text transition duration-150 hover:border-dim hover:bg-raised active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <Square size={14} fill="currentColor" />
        </button>
        <button
          type="button"
          title={t('transport.recordHint')}
          aria-label={t('transport.record')}
          aria-pressed={!!recording}
          data-transport-record=""
          onClick={onRecord}
          className={`grid h-9 w-9 place-items-center rounded-lg border transition duration-150 active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100 ${
            recording ? 'border-rec bg-rec text-white shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-rec)_35%,transparent)] motion-safe:animate-pulse' : 'border-line bg-panel-2 text-rec hover:border-rec hover:bg-rec/10'
          }`}
        >
          <Circle size={14} fill="currentColor" />
        </button>
        {recording && <RecordingTime />}
        <Toggle
          on={project.loop.enabled}
          title={t('transport.cycle')}
          onClick={() => update((p) => (p.loop.enabled = !p.loop.enabled))}
          tone="amber"
          className="h-9 w-9"
        >
          <Repeat size={16} />
        </Toggle>
      </div>

      <PositionDisplay project={project} />

      <div className="flex items-end gap-1.5">
        <NumberField label={t('transport.bpm')} value={project.bpm} min={30} max={300} onCommit={(v) => update((p) => (p.bpm = v))} />
        <label className="flex flex-col items-center">
          <select
            aria-label="Time signature"
            value={project.timeSig.join('/')}
            onChange={(e) => update((p) => (p.timeSig = e.target.value.split('/').map(Number)))}
            className="rounded-md border border-line bg-ink px-1 py-1 font-mono text-[13px] text-text outline-none focus:border-teal"
          >
            {['4/4', '3/4', '2/4', '5/4', '6/8', '7/8', '12/8'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <span className="mt-0.5 text-[9px] uppercase tracking-wider text-dim">{t('transport.meter')}</span>
        </label>
      </div>
      <div className="flex items-center gap-1">
        <Toggle on={project.metronome} title={t('transport.clickHint')} onClick={() => update((p) => (p.metronome = !p.metronome))} className="h-8 gap-1 px-2">
          <Timer size={14} /> <span className="hidden min-[1600px]:inline">{t('transport.click')}</span>
        </Toggle>
        <Toggle on={project.countIn} title={t('transport.countInHint')} onClick={() => update((p) => (p.countIn = !p.countIn))} className="h-8 px-2">
          {t('transport.countIn')}
        </Toggle>
      </div>
      {sep}
      <div className="flex items-center gap-1">
        <Toggle on={project.snap} title={t('transport.snapHint')} onClick={() => update((p) => (p.snap = !p.snap))} className="h-8 gap-1 px-2">
          <Magnet size={14} /> <span className="hidden min-[1600px]:inline">{t('transport.snap')}</span>
        </Toggle>
        <select
          aria-label={t('transport.grid')}
          value={project.grid}
          onChange={(e) => update((p) => (p.grid = Number(e.target.value)))}
          className="h-8 rounded-md border border-line bg-ink px-1 font-mono text-[12px] text-text outline-none focus:border-teal"
        >
          <option value={4}>1/4</option>
          <option value={8}>1/8</option>
          <option value={16}>1/16</option>
          <option value={32}>1/32</option>
        </select>
        <IconButton title={t('transport.zoomOut')} className="h-8 w-8" onClick={() => update((p) => (p.zoom = Math.max(8, p.zoom / 1.25)), { record: false })}><ZoomOut size={16} /></IconButton>
        <IconButton title={t('transport.zoomIn')} className="h-8 w-8" onClick={() => update((p) => (p.zoom = Math.min(240, p.zoom * 1.25)), { record: false })}><ZoomIn size={16} /></IconButton>
        {/* Follow Playhead: saved with the song; scrolling by hand pauses it until "Back to playhead", a seek or Play */}
        <button type="button" data-follow-playhead="" aria-pressed={followEnabled(project)} title={followEnabled(project) ? 'Follow playhead: on (the view pages along while playing; scrolling by hand pauses it)' : 'Follow playhead: off (the view stays where you put it)'} aria-label="Follow playhead"
          onClick={() => { const on = !followEnabled(project); update((p) => { p.followPlayhead = on; }, { record: false }); if (on) resumeFollow(); }}
          className={`grid h-8 w-8 place-items-center rounded-md transition-colors ${followEnabled(project) ? 'bg-teal/15 text-teal' : 'text-mute hover:bg-raised hover:text-text'}`}><LocateFixed size={16} /></button>
      </div>
      {sep}
      <div className="flex items-center gap-1">
        <Toggle on={typing} title={t('transport.keysHint')} onClick={() => setTyping(!typing)} className="h-8 gap-1 px-2">
          <Keyboard size={14} /> <span className="hidden min-[1600px]:inline">{t('transport.keys')}</span>
        </Toggle>
        <Toggle on={midiStatus.connected > 0} title={midiStatus.message} onClick={onConnectMidi} tone="sky" className="h-8 gap-1 px-2">
          <Piano size={14} /> <span className="hidden min-[1600px]:inline">MIDI{midiStatus.connected ? ` ${midiStatus.connected}` : ''}</span>
        </Toggle>
      </div>

      <div className="ml-auto flex items-center gap-1">
        <MasterVisualizer compact />
        <IconButton title={t('transport.settings')} className="h-8 w-8" onClick={onOpenSettings}>
          <Settings size={15} />
        </IconButton>
        <ThemeMenu themeId={themeId} onChange={onThemeChange} />
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
          multiple
          className="hidden"
          onChange={(e) => {
            onImport([...e.target.files]);
            e.target.value = '';
          }}
        />
        <IconButton title={t('transport.importHint')} className="h-8 gap-1 px-2 text-xs" onClick={() => fileRef.current.click()}>
          <Upload size={15} /> <span className="hidden min-[1700px]:inline">{t('transport.import')}</span>
        </IconButton>
        <IconButton title={t('transport.songs')} className="h-8 gap-1 px-2 text-xs" onClick={onOpenProjects}>
          <FolderOpen size={15} /> <span className="hidden min-[1700px]:inline">{t('transport.songs')}</span>
        </IconButton>
        <button
          type="button"
          onClick={onSave}
          title={t('transport.saveHint')}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 text-xs font-semibold text-text hover:border-teal"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {t('transport.save')}{dirty ? ' •' : ''}
        </button>
        <button
          type="button"
          onClick={onExport}
          disabled={exporting}
          title={t('transport.exportHint')}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-teal px-2.5 text-xs font-semibold text-ink hover:bg-teal-strong disabled:opacity-60"
        >
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          {t('transport.export')}
        </button>
      </div>
    </header>
  );
}

/** How long the take is so far (the count-in shows as such), from the audio engine's own clock. */
function RecordingTime() {
  const ref = useRef(null);
  useEffect(() => {
    let raf;
    const tick = () => {
      const rec = engine.recording;
      if (ref.current && rec) {
        const secs = (engine.getBeat() - rec.startBeat) * (60 / (engine.project?.bpm || 120));
        ref.current.textContent = secs < 0 ? 'count-in' : `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <span ref={ref} data-recording-time="" role="timer" aria-label="Recording time" className="min-w-[3.2rem] rounded bg-rec/15 px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums text-rec">0:00</span>;
}
