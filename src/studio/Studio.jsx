// The studio page: holds the project, wires the engine, and lays out the
// transport, the arrangement and the bottom editor / mixer / effects panel.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform, Piano, Drum, Scissors, CopyPlus, Repeat, Trash2, PencilRuler, SlidersVertical, Sliders,
  ChevronDown, ChevronUp, Volume2, Music2, Palette, Copy, ClipboardPaste, Move, NotebookPen, Lightbulb, X,
} from 'lucide-react';
import { engine, barLength } from '../audio/AudioEngine.js';
import { renderProject } from '../audio/render.js';
import { encodeWav, downloadBlob } from '../audio/wav.js';
import { encodeMp3, id3Tag, artworkForTag } from '../audio/mp3.js';
import { storage } from '../audio/storage.js';
import { useProject } from './useProject.js';
import { useBackground, withBackground, StudioBackgroundLayer } from './studioBackground.jsx';
import { createProject, createTrack, starterProject, findRegion, uid, clone, isInstrumentPlugin, TRACK_COLORS } from './model.js';
import SamplerPanel from './SamplerPanel.jsx';
import SetupWizard, { WIZARD_KEY } from './SetupWizard.jsx';
import SettingsDialog from './SettingsDialog.jsx';
import { LangProvider, loadLang, saveLang, translate, isRtl } from './i18n.jsx';
import { loadDevicePrefs, saveDevicePrefs } from './devices.js';
import { IS_APP } from '../platform.js';
import PluginManager from './PluginManager.jsx';
import { themeTokens, themeById, loadThemeId, saveThemeId, themedTrackColor, loadCustomColors, saveCustomColors } from './themes.js';
import TransportBar from './TransportBar.jsx';
import Timeline from './Timeline.jsx';
import PianoRoll from './PianoRoll.jsx';
import NoteSculpt from './NoteSculpt.jsx';
import { LyricsPanel } from './Lyrics.jsx';
import DrumSequencer from './DrumSequencer.jsx';
import SynthPanel, { OnScreenKeys } from './SynthPanel.jsx';
import { SYNTH_PRESETS } from '../audio/instruments.js';
import MixerPanel from './MixerPanel.jsx';
import EffectsRack from './EffectsRack.jsx';
import ProjectsDialog from './ProjectsDialog.jsx';
import ExportDialog from './ExportDialog.jsx';
import StudioSidebar from './StudioSidebar.jsx';
import { useWorkspace, PANELS, PANEL_NAMES, PRESETS } from './workspace.js';
import IdeaSpace from './IdeaSpace.jsx';
import { applyUiScale, loadUiScale } from './uiScale.js';
import { switchTo as switchIdea } from './ideas.js';
import { WorkspaceMenu, FloatPanel, DropTargets, dropTargetAt } from './WorkspaceMenu.jsx';
import LyricsWriter from './LyricsWriter.jsx';
import StartWindow, { LeaveDialog } from './StartWindow.jsx';
import { Knob } from './controls.jsx';
import { PerformanceNotes } from './performanceNotes.js';
import { splitAudioClip } from './audioClipEditing.js';
import { packProject, unpackProject, audioIdsOf } from './projectFile.js';
import { isProjectFileName, stripProjectExtension, newProjectFileName, projectFileName } from './projectNames.js';
import { version as APP_VERSION } from '../../package.json';

const LAST_KEY = 'slatewave:last-project';
// which project file on disk each project was last saved to or opened from
const FILES_KEY = 'slatewave:project-files';
const readFileMap = () => {
  try {
    return JSON.parse(localStorage.getItem(FILES_KEY)) || {};
  } catch {
    return {};
  }
};
const fileSafe = (name, fallback) => (name || fallback).replace(/[\\/:*?"<>|]+/g, '_');
/** Browser fallback for the native Open dialog. */
const pickProjectFile = () =>
  new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.velstave,.slatewave';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: stripProjectExtension(f.name), bytes: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.click();
  });
const KEYMAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 };

function ClipPanel({ track, region, project, update, snapshot, notify, onBuffers }) {
  const buffer = engine.buffers.get(region.bufferId);
  const set = (k, v, opts = { record: false }) => update((p) => (findRegion(p, region.id).region[k] = v), opts);
  const beat = 60 / project.bpm;
  const [tab, setTab] = useState(region.sculpt ? 'sculpt' : 'clip');
  useEffect(() => {
    const open = (e) => e.detail === region.id && setTab('sculpt');
    window.addEventListener('slatewave:open-sculpt', open);
    return () => window.removeEventListener('slatewave:open-sculpt', open);
  }, [region.id]);
  const tabs = (
    <div className="flex gap-1 border-b border-line bg-panel px-3 pt-1.5" role="tablist" aria-label="Audio clip editor">
      {[['clip', 'Clip'], ['sculpt', 'Note Sculpt'], ['lyrics', 'Lyrics']].map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-t-md px-3 py-1 text-xs font-semibold ${tab === id ? 'bg-deck text-teal' : 'text-mute hover:text-text'}`}>{label}</button>
      ))}
    </div>
  );
  if (tab === 'lyrics') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {tabs}
        <div className="min-h-0 flex-1"><LyricsPanel region={region} project={project} update={update} snapshot={snapshot} notify={notify} /></div>
      </div>
    );
  }
  if (tab === 'sculpt') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {tabs}
        <div className="min-h-0 flex-1"><NoteSculpt key={region.id} track={track} region={region} update={update} snapshot={snapshot} notify={notify} onBuffers={onBuffers} /></div>
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
    {tabs}
    <div className="studio-scroll flex min-h-0 flex-1 flex-wrap content-start gap-4 overflow-auto bg-deck p-4">
      <section className="rounded-lg border border-line bg-panel p-3 text-xs text-mute">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute">Audio clip</h3>
        <label className="mb-2 block">
          <span className="mb-1 block">Name</span>
          <input value={region.name || ''} onChange={(e) => set('name', e.target.value)} className="w-48 rounded-md border border-line bg-ink px-2 py-1 text-text outline-none focus:border-teal" />
        </label>
        <div>Source length: <span className="font-mono text-text">{buffer ? `${buffer.duration.toFixed(2)} s · ${buffer.numberOfChannels === 1 ? 'mono' : 'stereo'} · ${buffer.sampleRate / 1000} kHz` : 'loading…'}</span></div>
        <div>Clip starts at bar <span className="font-mono text-text">{(region.start / barLength(project) + 1).toFixed(2)}</span> on {track.name}</div>
        <label className="mt-2 flex items-center gap-2 text-text">
          <input type="checkbox" className="accent-teal" checked={!!region.loop} onChange={(e) => set('loop', e.target.checked, { record: true })} /> Loop the audio when the clip is stretched past its end
        </label>
        <label className="mt-2 flex items-center gap-2 text-text">
          <input type="checkbox" className="accent-teal" checked={!!region.reverse} onChange={(e) => set('reverse', e.target.checked, { record: true })} /> Reverse audio
        </label>
      </section>
      <section className="flex gap-4 rounded-lg border border-line bg-panel p-3">
        <Knob label="Clip gain" value={region.gain ?? 1} min={0} max={2} step={0.01} defaultValue={1} onStart={snapshot} onChange={(v) => set('gain', v)} format={(v) => (v <= 0.001 ? '-∞' : `${(20 * Math.log10(v)).toFixed(1)}dB`)} />
        <Knob label="Fade in" value={region.fadeIn || 0} min={0} max={Math.max(0.01, region.length / 2)} step={0.01} defaultValue={0} onStart={snapshot} onChange={(v) => set('fadeIn', v)} format={(v) => `${(v * beat).toFixed(2)}s`} />
        <Knob label="Fade out" value={region.fadeOut || 0} min={0} max={Math.max(0.01, region.length / 2)} step={0.01} defaultValue={0} onStart={snapshot} onChange={(v) => set('fadeOut', v)} format={(v) => `${(v * beat).toFixed(2)}s`} />
        <Knob label="Pitch" value={region.pitch || 0} min={-24} max={24} step={1} defaultValue={0} onStart={snapshot} onChange={(v) => set('pitch', v)} format={(v) => `${v > 0 ? '+' : ''}${v} st`} />
      </section>
      <p className="max-w-sm text-xs leading-relaxed text-dim">
        On the timeline: drag the clip to move it, drag its edges to trim, and drag the two white dots at its top corners to draw fades.
        Split at the playhead with S, duplicate with Ctrl+D.
        Pitch changes playback speed; the clip stays at its timeline length. Enable looping to fill the clip with repeated audio.
        For a sung part, Note Sculpt edits each note&apos;s pitch and timing without changing the speed.
      </p>
    </div>
    </div>
  );
}

export default function Studio() {
  const store = useProject(createProject());
  const { project, update, snapshot, undo, redo, replace, canUndo, canRedo, getProject } = store;
  const [loaded, setLoaded] = useState(false);
  const [selection, setSelection] = useState({ trackId: null, regionId: null });
  // ---- workspace: where each panel lives (workspace.js), shared with the Workspace menu ----
  const [layout, setLayout] = useWorkspace();
  const [bottomTab, setBottomTab] = useState('editor');
  const [sideTab, setSideTab] = useState(null);
  const [customizing, setCustomizing] = useState(false);
  const [genRequest, setGenRequest] = useState(0);
  // the interface size chosen in Settings → Appearance
  useEffect(() => { applyUiScale(loadUiScale(), { remember: false }); }, []);
  const [dragTab, setDragTab] = useState(null); // { id, hover }
  /** Show a panel wherever it is docked (a closed one comes back where it was). */
  const [justAdded, setJustAdded] = useState(null); // { id, n }: the plugin the rack should open next
  const setPanel = (id) => {
    let dock = layout.panels[id]?.dock || 'bottom';
    if (dock === 'hidden') {
      // where it was before it was closed; the Lyrics Writer and Idea Space start beside the timeline
      dock = layout.panels[id]?.last || (id === 'lyrics' || id === 'ideas' ? 'side' : 'bottom');
      setLayout((l) => ({ ...l, panels: { ...l.panels, [id]: { dock } } }));
    }
    if (dock === 'bottom') { setBottomTab(id); setPanelOpen(true); }
    else if (dock === 'side') setSideTab(id);
  };
  /** Is this panel on screen right now? */
  const panelShown = (id) => {
    const dock = layout.panels[id]?.dock;
    if (dock === 'float') return true;
    if (dock === 'side') return (sideTab && layout.panels[sideTab]?.dock === 'side' ? sideTab : PANELS.find((p) => layout.panels[p].dock === 'side')) === id;
    if (dock === 'bottom') return layout.bottom.open && (bottomTab && layout.panels[bottomTab]?.dock === 'bottom' ? bottomTab : PANELS.find((p) => layout.panels[p].dock === 'bottom')) === id;
    return false;
  };
  /** Close a panel: its space goes back to the timeline; its contents (lyrics, ideas…) stay in the song. */
  const closePanel = (id) => {
    const dock = layout.panels[id]?.dock;
    if (dock === 'bottom') { setPanelOpen(false); return; }
    if (dock === 'side' || dock === 'float') setLayout((l) => ({ ...l, panels: { ...l.panels, [id]: { dock: 'hidden', last: dock } } }));
  };
  /** Toolbar buttons that show a panel: first click opens it, the next closes it. */
  const togglePanel = (id) => (panelShown(id) ? closePanel(id) : setPanel(id));
  const [editorView, setEditorView] = useState('notes');
  const panelOpen = layout.bottom.open;
  const setPanelOpen = (v) => setLayout((l) => ({ ...l, bottom: { ...l.bottom, open: typeof v === 'function' ? v(l.bottom.open) : v } }));
  const panelH = layout.bottom.height;
  // the bottom panel never pushes past the window: it gets what is left once the
  // transport, the edit bar, its own tab bar and 120 px of timeline have their room
  // (this also keeps it inside the window at large interface sizes)
  const bottomDock = useRef(null);
  const [bottomRoom, setBottomRoom] = useState(600);
  const [frameMin, setFrameMin] = useState(480);
  // what sits between the timeline's scroll area and the panel (its scrollbar row), learned from the layout
  const tlExtra = useRef(0);
  useEffect(() => {
    const measure = () => {
      const dock = bottomDock.current;
      const tl = document.querySelector('[data-timeline-scroller]');
      const frame = document.querySelector('[data-studio]');
      if (!tl || !frame) return;
      const tabBar = dock ? dock.firstElementChild?.getBoundingClientRect().height || 36 : 0;
      const top = tl.getBoundingClientRect().top;
      // the bars above the timeline don't shrink (on a narrow window the transport wraps):
      // the studio is at least tall enough for them, a usable timeline and the open panel; the window scrolls for the rest
      setFrameMin(Math.max(480, Math.ceil(top - frame.getBoundingClientRect().top + 120 + tlExtra.current + (dock ? tabBar + 120 : 0) + 4)));
      if (!dock) return;
      // the studio's own bottom edge: below the window when it scrolls
      const bottom = () => document.querySelector('[data-studio]')?.getBoundingClientRect().bottom ?? window.innerHeight;
      setBottomRoom(Math.max(120, Math.floor(bottom() - top - 120 - tlExtra.current - tabBar)));
      // then check the result: trim by whatever still sticks out below the studio (scrollbars,
      // wrapped bars), and learn whatever keeps the timeline under 120 px, then measure again
      requestAnimationFrame(() => {
        const over = (bottomDock.current?.getBoundingClientRect().bottom || 0) - bottom();
        const tlNow = document.querySelector('[data-timeline-scroller]');
        const short = tlNow ? 120 - tlNow.getBoundingClientRect().height : 0;
        if (short > 0.5 && tlExtra.current < 200) { tlExtra.current = Math.min(200, tlExtra.current + Math.ceil(short)); measure(); return; }
        if (over > 0.5) setBottomRoom((r) => Math.max(120, Math.floor(r - over)));
      });
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(measure);
    if (document.querySelector('[data-studio] header')) ro.observe(document.querySelector('[data-studio] header'));
    return () => { window.removeEventListener('resize', measure); ro.disconnect(); };
  }, [loaded, panelOpen, bottomTab, frameMin]);
  const setPanelH = (v) => setLayout((l) => ({ ...l, bottom: { ...l.bottom, height: typeof v === 'function' ? v(l.bottom.height) : v } }));
  const [, force] = useState(0);
  const [bufferVersion, setBufferVersion] = useState(0);
  const [typing, setTyping] = useState(false);
  const [octave, setOctave] = useState(4);
  const [midiStatus, setMidiStatus] = useState({ connected: 0, message: 'Connect a MIDI keyboard (Web MIDI)' });
  const [toast, setToast] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedJson, setSavedJson] = useState(null);
  const [showProjects, setShowProjects] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [fileInfo, setFileInfo] = useState(null);
  const desktopFiles = typeof window !== 'undefined' ? window.slatewaveDesktop?.files : null;
  const [exporting, setExporting] = useState(false);
  const [pluginTrackId, setPluginTrackId] = useState(null); // the plugin creator (advanced), for this track
  const [creatorTab, setCreatorTab] = useState('create');
  const [libraryRequest, setLibraryRequest] = useState({ n: 0, trackId: null });
  /** Add plugin (rack, instrument panel): the right sidebar's plugin library, for that track. */
  const openPluginLibrary = (trackId) => {
    setSelection((s) => ({ trackId, regionId: s.trackId === trackId ? s.regionId : null }));
    setLayout((l) => (l.sidebar === 'hidden' ? { ...l, sidebar: 'right' } : l));
    setLibraryRequest((r) => ({ n: r.n + 1, trackId }));
  };
  const [themeId, setThemeId] = useState(loadThemeId);
  const [lang, setLangState] = useState(loadLang);
  const t = useCallback((k, v) => translate(lang, k, v), [lang]);
  const changeLang = (code) => {
    setLangState(code);
    saveLang(code);
  };
  const [devicePrefs, setDevicePrefs] = useState(loadDevicePrefs);
  const changeDevices = async (prefs) => {
    try {
      engine.setInputDevice(prefs.inputId);
      engine.setMicTimingOffset(prefs.micTimingOffsetMs);
      const routed = await engine.setOutputDevice(prefs.outputId);
      const accepted = { inputId: engine.inputDeviceId, outputId: engine.outputDeviceId, micTimingOffsetMs: engine.micTimingOffsetMs };
      setDevicePrefs(accepted);
      saveDevicePrefs(accepted);
      if (!routed) notify('Could not switch audio output. The previous output is still selected.', 'error');
    } catch (error) {
      notify(error.message || 'Could not change audio devices.', 'error');
    }
  };
  useEffect(() => {
    engine.inputDeviceId = devicePrefs.inputId || '';
    engine.outputDeviceId = devicePrefs.outputId || '';
    engine.setMicTimingOffset(devicePrefs.micTimingOffsetMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [showSettings, setShowSettings] = useState(false);
  // the desktop app runs the setup wizard once, on first launch
  const [showWizard, setShowWizard] = useState(() => {
    try {
      return IS_APP && !localStorage.getItem(WIZARD_KEY);
    } catch {
      return false;
    }
  });
  const [customColors, setCustomColors] = useState(loadCustomColors);
  const themeStyle = useMemo(() => themeTokens(themeById(themeId), customColors), [themeId, customColors]);
  const studioBg = useBackground();
  // with a background picture on, the studio's surfaces let some of it through
  const studioStyle = useMemo(() => withBackground(themeStyle, studioBg, studioBg.on), [themeStyle, studioBg]);
  // what the screen shows: the project with default clip colours matched to the theme
  // (plus the waveform / MIDI colours the song-maker picked, if any)
  const view = useMemo(() => {
    const theme = themeById(themeId);
    return { ...project, uiColors: customColors, tracks: project.tracks.map((t) => ({ ...t, color: themedTrackColor(t.color, theme, TRACK_COLORS) })) };
  }, [project, themeId, customColors]);
  const changeTheme = (id) => {
    setThemeId(id);
    saveThemeId(id);
  };
  const changeCustomColors = (c) => {
    setCustomColors(c);
    saveCustomColors(c);
  };
  const [compact, setCompact] = useState(() => window.innerWidth < 768);
  const toastTimer = useRef(null);
  const keyboardNotes = useRef(new PerformanceNotes(engine, () => getProject().keyboard));
  const midiNotes = useRef(new PerformanceNotes(engine, () => getProject().keyboard));
  const midiConnection = useRef(null);
  const pendingTakes = useRef(new Set());

  const notify = useCallback((msg, tone = 'info') => {
    setToast({ msg, tone });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);
  // the audio watchdog restarted (or could not restart) the sound: say so plainly
  useEffect(() => engine.onIncident((x) => notify(`${x.message} ${x.action === 'audio restarted' ? 'Velstave restarted the audio and kept your place.' : `Not restarted: ${x.action}.`}`, 'error')), [notify]);

  useEffect(() => {
    const onResize = () => setCompact(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // ---- audio buffers for the project's clips ----
  const loadBuffers = useCallback(async (p) => {
    const ids = new Set();
    const missing = [];
    const want = (id) => id && !engine.buffers.has(id) && ids.add(id);
    // the song's sounds and those of its ideas, so switching ideas never finds a sound missing
    for (const id of audioIdsOf(p)) want(id);
    for (const id of ids) {
      try {
        const rec = await storage.getAudio(id);
        if (!rec) { missing.push(id); continue; }
        const buf = await engine.decode(await rec.blob.arrayBuffer());
        engine.addBuffer(id, buf);
        setBufferVersion((v) => v + 1);
      } catch (err) {
        console.warn('Could not load audio', id, err);
        missing.push(id);
      }
    }
    if (missing.length) notify(`${missing.length} audio file(s) could not be reopened from this device. Import the missing sounds again before playing or exporting.`, 'error');
  }, [notify]);

  // ---- open the last song (or the starter) ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let p = null;
      try {
        const last = localStorage.getItem(LAST_KEY);
        if (last) p = await storage.loadProject(last);
      } catch {
        /* storage unavailable: start fresh */
      }
      if (cancelled) return;
      // Nothing saved yet: a completely empty song. The coded song in model.js is only the
      // automated tests' fixture: it loads only when the desktop app runs in test mode AND a
      // test asked for it, never for a person (it used to load whenever a leftover
      // 'skip-start' flag was present, and tests then played it through the speakers).
      const fixture = window.slatewaveDesktop?.testMode && localStorage.getItem('slatewave:skip-start');
      const proj = p || (fixture ? starterProject() : createProject());
      replace(proj);
      setSavedJson(p ? JSON.stringify(p) : null);
      setSelection({ trackId: proj.tracks[0]?.id ?? null, regionId: proj.tracks[0]?.regions[0]?.id ?? null });
      await loadBuffers(proj);
      if (!cancelled) setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [replace, loadBuffers]);

  // ---- keep the engine in step with the project ----
  useEffect(() => {
    engine.setProject(project);
    engine.setMasterVolume(project.masterVolume ?? 0.9);
  }, [project]);

  const handleRecording = useCallback(
    async (promise) => {
      try {
        const res = await promise;
        if (!res) return;
        const p = getProject();
        const spb = 60 / p.bpm;
        if (res.kind === 'audio') {
          const id = uid('aud');
          await storage.putAudio(id, res.blob, 'Recording');
          engine.addBuffer(id, res.buffer);
          const len = Math.max(0.25, (res.buffer.duration - res.offset) / spb);
          const regionId = uid('rgn');
          update((d) => {
            const t = d.tracks.find((x) => x.id === res.trackId);
            if (!t) return;
            const label = res.label || 'Take';
            const takes = t.regions.filter((r) => r.name?.startsWith(label)).length;
            t.regions.push({ id: regionId, name: `${label} ${takes + 1}`, start: res.startBeat, length: len, offset: res.offset, bufferId: id, fadeIn: 0, fadeOut: 0, loop: false, gain: 1 });
          });
          setBufferVersion((v) => v + 1);
          setSelection({ trackId: res.trackId, regionId });
          notify('Recording added to the track.');
        } else if (res.kind === 'midi') {
          if (!res.notes.length) return notify('No notes were played, so nothing was recorded.');
          const bar = barLength(p);
          const len = Math.max(bar, Math.ceil((res.endBeat - res.startBeat) / bar) * bar);
          const regionId = uid('rgn');
          update((d) => {
            const t = d.tracks.find((x) => x.id === res.trackId);
            t?.regions.push({ id: regionId, name: 'Recorded notes', start: res.startBeat, length: len, offset: 0, contentLen: len, notes: res.notes.map((n) => ({ ...n, id: uid('n') })) });
          });
          setSelection({ trackId: res.trackId, regionId });
          notify(`${res.notes.length} notes recorded.`);
        }
      } catch (err) {
        notify(`Recording failed: ${err.message}`, 'error');
        return false;
      } finally {
        // the finished clip (or nothing) replaces the live waveform/notes
        engine.clearLiveTake();
      }
      return true;
    },
    [getProject, update, notify],
  );

  useEffect(
    () =>
      engine.subscribe(() => {
        force((n) => n + 1);
        if (engine.monitorError) {
          notify(`Microphone unavailable: ${engine.monitorError}`, 'error');
          engine.monitorError = null;
          engine.monitorTrack = null;
          update((p) => p.tracks.forEach((track) => { track.monitor = false; if (track.type === 'audio') track.armed = false; }), { record: false });
        }
        if (engine.pendingRecording) {
          const pr = engine.pendingRecording;
          engine.pendingRecording = null;
          const take = handleRecording(pr);
          pendingTakes.current.add(take);
          take.finally(() => pendingTakes.current.delete(take));
        }
      }),
    [handleRecording, notify, update],
  );

  // ---- saving ----
  // the unsaved-changes check reads a deferred copy: while a knob is dragged React skips
  // the in-between versions instead of serialising the whole song on every mouse move
  const deferredProject = useDeferredValue(project);
  const json = useMemo(() => JSON.stringify(deferredProject), [deferredProject]);
  const dirty = loaded && json !== savedJson;
  const latestSaveState = useRef(null);
  latestSaveState.current = { loaded, project, savedJson };
  useEffect(() => {
    // Navigation can happen before the debounced autosave. Persist that final
    // snapshot and release live inputs when leaving the studio.
    return () => {
      keyboardNotes.current.releaseAll();
      midiNotes.current.releaseAll();
      const connection = midiConnection.current;
      if (connection) {
        connection.access.onstatechange = null;
        connection.inputs.forEach((input) => (input.onmidimessage = null));
      }
      engine.stop();
      engine.releaseMic();
      const state = latestSaveState.current;
      if (state?.loaded && JSON.stringify(state.project) !== state.savedJson) {
        storage.saveProject(state.project)
          .then(() => localStorage.setItem(LAST_KEY, state.project.id))
          .catch((err) => console.warn('Could not save the final studio edit', err));
      }
      clearTimeout(toastTimer.current);
    };
  }, []);
  const save = useCallback(
    async (quiet = false) => {
      const p = getProject();
      setSaving(true);
      try {
        await storage.saveProject(p);
        localStorage.setItem(LAST_KEY, p.id);
        setSavedJson(JSON.stringify(p));
        if (!quiet) {
          notify(t('toast.saved'));
          storage.putVersion(p, 'Saved').catch(() => {});
        }
        return true;
      } catch (err) {
        notify(`Could not save: ${err.message}`, 'error');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [getProject, notify, t],
  );
  // ---- project files on disk ----
  useEffect(() => {
    setFileInfo(readFileMap()[project.id] || null);
    fileSavedJson.current = readFileMap()[project.id] ? JSON.stringify(getProject()) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);
  const rememberFile = useCallback((id, info) => {
    const map = readFileMap();
    if (info) map[id] = info;
    else delete map[id];
    try {
      localStorage.setItem(FILES_KEY, JSON.stringify(map));
    } catch {
      /* the file itself is saved; only the shortcut is lost */
    }
    if (id === getProject().id) setFileInfo(info);
  }, [getProject]);
  const settleRef = useRef(null);
  /** Save into the studio, then write a self-contained .velstave file. */
  const saveFile = useCallback(
    async (asNew = false) => {
      if (!(await settleRef.current())) return false;
      if (!(await save(true))) return false;
      const p = getProject();
      setSaving(true);
      try {
        const { bytes, missing } = await packProject(p, { getAudio: (id) => storage.getAudio(id), getPluginAsset: (id) => storage.getPlugin(id), appVersion: APP_VERSION });
        let written = null;
        const known = !asNew && readFileMap()[p.id];
        if (desktopFiles) {
          written = known ? await desktopFiles.save(known.path, bytes) : await desktopFiles.saveAs('project', p.name, bytes);
          if (!written) return false; // the musician cancelled the dialog
          rememberFile(p.id, { path: written.path, name: written.name, filename: written.filename, extension: written.extension });
          fileSavedJson.current = JSON.stringify(p);
        } else {
          downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), newProjectFileName(p.name));
        }
        storage.putVersion(p, 'Saved').catch(() => {});
        const label = written ? projectFileName(written) : 'the project file';
        if (missing.length) notify(`Saved ${label}, but ${missing.length} sound(s) were already missing on this computer and could not be included.`, 'error');
        else notify(`Saved ${label}${written ? ` (${(written.bytes / 1048576).toFixed(1)} MB)` : ''}.`);
        return true;
      } catch (err) {
        notify(`Could not save the project file: ${err.message}`, 'error');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [desktopFiles, getProject, notify, rememberFile, save],
  );
  /** The Save button: the studio copy always, plus the project's file on disk in the desktop app. */
  const saveAll = useCallback(() => (desktopFiles ? saveFile(false) : save()), [desktopFiles, saveFile, save]);
  // ---- leaving a song whose file has unsaved changes ----
  const fileSavedJson = useRef(null);
  const [leaveAsk, setLeaveAsk] = useState(null);
  /** Resolves true when it's fine to switch songs (saving the file first if asked). */
  const askLeave = useCallback(async () => {
    const p = getProject();
    const info = readFileMap()[p.id];
    if (!info || fileSavedJson.current == null || JSON.stringify(p) === fileSavedJson.current) return true;
    const choice = await new Promise((resolve) => setLeaveAsk({ name: p.name, file: projectFileName(info), resolve }));
    setLeaveAsk(null);
    if (choice === 'save') return saveFile(false);
    return choice === 'discard';
  }, [getProject, saveFile]);
  const closeSave = useRef(save);
  closeSave.current = save;
  const settleRecording = useCallback(async () => {
    engine.stop();
    const results = await Promise.all([...pendingTakes.current]);
    return !results.some((result) => result === false);
  }, []);
  settleRef.current = settleRecording;
  useEffect(() => window.slatewaveDesktop?.onBeforeClose(async () => {
    keyboardNotes.current.releaseAll();
    midiNotes.current.releaseAll();
    // stop() finalizes a recording asynchronously (decode + store its audio).
    // Await its insertion into the project before acknowledging native close.
    if (!(await settleRecording())) {
      throw new Error('The last recording could not be saved. The studio has stayed open.');
    }
    if (latestSaveState.current?.loaded && !(await closeSave.current(true))) {
      throw new Error('The project could not be saved. The studio has stayed open.');
    }
  }), []);
  // autosave a moment after each change
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => save(true), 2500);
    return () => clearTimeout(t);
  }, [dirty, json, save]);

  const openProject = async (id, { alreadySaved = false, skipLeave = false } = {}) => {
    if (!skipLeave && id !== getProject().id && !(await askLeave())) return;
    if (!(await settleRecording())) return;
    // openFile has already saved the current song and then stored the file's
    // version, which may share its id: saving again here would overwrite it.
    if (!alreadySaved && JSON.stringify(getProject()) !== savedJson && !(await save(true))) return;
    try {
      const p = await storage.loadProject(id);
      if (!p) return notify('That song could not be found.', 'error');
      keyboardNotes.current.releaseAll();
      midiNotes.current.releaseAll();
      setLoaded(false);
      await loadBuffers(p);
      replace(p);
      setSavedJson(JSON.stringify(p));
      localStorage.setItem(LAST_KEY, p.id);
      setSelection({ trackId: p.tracks[0]?.id ?? null, regionId: null });
      setShowProjects(false);
      engine.seek(0);
    } catch (err) {
      notify(`Could not open the song: ${err.message}`, 'error');
    } finally {
      setLoaded(true);
    }
  };

  /**
   * Open a .velstave or legacy .slatewave file, wherever it comes from: the Open dialog, Recent, Windows (a
   * double-click or Open With) or a file dropped on the studio. Every way asks about unsaved
   * changes first (Save Current Project / Discard Changes / Cancel), then reads and checks
   * the file; its sounds go into the studio library, then the song opens.
   */
  const openProjectFile = async (readFile) => {
    if (!(await askLeave())) return false;
    if (!(await settleRecording())) return false;
    if (JSON.stringify(getProject()) !== savedJson && !(await save(true))) return false;
    let picked;
    try {
      picked = await readFile();
    } catch (err) {
      // (Electron prefixes errors from the main process with "Error invoking remote method …: Error: ")
      notify(`Could not open the project: ${String(err.message).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')}`, 'error');
      return false;
    }
    if (!picked) return false;
    try {
      const { project: p, files } = unpackProject(picked.bytes);
      for (const f of files) {
        if (f.kind === 'audio') await storage.putAudio(f.id, f.blob, f.name);
        else await storage.putPlugin({ id: f.id, kind: 'asset', name: f.name, blob: f.blob });
      }
      await storage.saveProject(p);
      rememberFile(p.id, picked.path ? { path: picked.path, name: picked.name, filename: picked.filename, extension: picked.extension } : null);
      await openProject(p.id, { alreadySaved: true, skipLeave: true });
      fileSavedJson.current = JSON.stringify(getProject());
      setShowStart(false);
      notify(`Opened ${picked.name}.`);
      return true;
    } catch (err) {
      notify(`“${picked.name}” could not be opened: ${err.message}`, 'error');
      return false;
    }
  };
  const openFile = (recentPath = null) => openProjectFile(() => (desktopFiles ? (recentPath ? desktopFiles.openRecent(recentPath) : desktopFiles.open()) : pickProjectFile()));
  const openFileRef = useRef(openProjectFile);
  openFileRef.current = openProjectFile;
  // Windows hands Velstave a project (double-click, Open With, or a second launch while it
  // runs): the main process queues it until the studio is ready, then this opens it
  useEffect(() => {
    if (!loaded || !desktopFiles?.onOpenRequest) return undefined;
    return desktopFiles.onOpenRequest((request) => openFileRef.current(() => desktopFiles.openRequested(request.id)));
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dropping files on the studio: either project extension opens as a project (never imported as
  // audio); audio files keep going to the timeline's import; anything else is explained.
  const [projectDrag, setProjectDrag] = useState(false);
  useEffect(() => {
    const isProjectDrag = (e) => [...(e.dataTransfer?.items || [])].some((it) => it.kind === 'file') && [...(e.dataTransfer?.types || [])].includes('Files');
    const projectIn = (e) => [...(e.dataTransfer?.files || [])].find((f) => isProjectFileName(f.name));
    const over = (e) => { if (isProjectDrag(e)) { e.preventDefault(); } };
    const enter = (e) => { if (isProjectDrag(e) && [...(e.dataTransfer?.items || [])].some((it) => it.type === '' || /velstave|slatewave/i.test(it.type))) setProjectDrag(true); };
    const leave = (e) => { if (e.target === document.documentElement || e.relatedTarget == null) setProjectDrag(false); };
    const drop = (e) => {
      setProjectDrag(false);
      const file = projectIn(e);
      if (file) {
        e.preventDefault();
        e.stopPropagation();
        openFileRef.current(async () => (desktopFiles?.openDropped ? desktopFiles.openDropped(file) : { name: stripProjectExtension(file.name), bytes: new Uint8Array(await file.arrayBuffer()) }));
        return;
      }
      // not dropped on the timeline (which imports audio) and not a project: say why nothing happened
      if (e.dataTransfer?.files?.length && !e.defaultPrevented && !e.target.closest?.('[data-timeline-scroller]')) {
        e.preventDefault();
        const names = [...e.dataTransfer.files].map((f) => f.name).join(', ');
        notify(`${names}: drop .velstave or legacy .slatewave projects anywhere to open them, or audio files (WAV, MP3, OGG, FLAC, M4A) on the timeline to import them.`, 'error');
      }
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop, true);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop, true); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // a new song is always completely empty: no tracks, no notes (there is no starter beat)
  const newProject = async (_mode, { skipLeave = false } = {}) => {
    if (!skipLeave && !(await askLeave())) return false;
    if (!(await settleRecording())) return false;
    if (JSON.stringify(getProject()) !== savedJson && !(await save(true))) return false;
    keyboardNotes.current.releaseAll();
    midiNotes.current.releaseAll();
    const p = createProject();
    replace(p);
    setSavedJson(null);
    setSelection({ trackId: p.tracks[0]?.id ?? null, regionId: null });
    setShowProjects(false);
    engine.seek(0);
    window.dispatchEvent(new Event('slatewave:rewind'));
    return true;
  };

  const saveCopy = async () => {
    if (!(await settleRecording())) return;
    try {
      const p = clone(getProject());
      p.id = uid('prj');
      p.name = `${p.name} (copy)`;
      await storage.saveProject(p);
      replace(p);
      setSavedJson(JSON.stringify(p));
      localStorage.setItem(LAST_KEY, p.id);
      setShowProjects(false);
      notify('Copy saved and opened.');
    } catch (err) {
      notify(`Could not save a copy: ${err.message}`, 'error');
    }
  };

  // ---- version history (Projects tab) ----
  const restoreVersion = async (versionId) => {
    const v = await storage.getVersion(versionId);
    if (!v) return notify('That version could not be found.', 'error');
    if (!(await settleRecording())) return;
    await storage.putVersion(getProject(), 'Before restoring an older version');
    const p = clone(v.data);
    p.id = getProject().id;
    await loadBuffers(p);
    replace(p);
    await save(true);
    notify(`Restored the version from ${new Date(v.at).toLocaleString()}.`);
  };
  const branchVersion = async (versionId) => {
    const v = await storage.getVersion(versionId);
    if (!v) return notify('That version could not be found.', 'error');
    const p = clone(v.data);
    p.id = uid('prj');
    p.name = `${p.name} (branch)`;
    await storage.saveProject(p);
    await openProject(p.id);
    notify(`Opened “${p.name}” as a new song. The original is unchanged.`);
  };
  const [showStart, setShowStart] = useState(() => {
    try {
      return IS_APP && !!localStorage.getItem(WIZARD_KEY) && !localStorage.getItem('slatewave:skip-start');
    } catch {
      return false;
    }
  });

  // ---- tracks ----
  const addTrack = (type, opts = {}) => {
    const tr = createTrack(type, getProject().tracks.length, opts);
    update((p) => p.tracks.push(tr));
    setSelection({ trackId: tr.id, regionId: null });
    if (type === 'midi') {
      setEditorView('sound');
      setPanel('editor');
      setPanelOpen(true);
    }
  };

  /** Store an audio file for a pad or the sampler; resolves to { bufferId, name }. */
  const importSample = async (file) => {
    engine.ensure();
    const buf = await engine.decode(await file.arrayBuffer());
    const bufferId = uid('aud');
    await storage.putAudio(bufferId, file, file.name);
    engine.addBuffer(bufferId, buf);
    setBufferVersion((v) => v + 1);
    return { bufferId, name: file.name.replace(/\.[^.]+$/, '') };
  };

  const rewind = () => {
    engine.seek(0);
    window.dispatchEvent(new Event('slatewave:rewind'));
  };

  // After the setup wizard: an empty song, with the project chooser over the studio. If a
  // project was already opened (a .slatewave file double-clicked before Velstave was ever set
  // up), it stays open and the chooser isn't shown.
  const finishWizard = async (workspace) => {
    const current = getProject();
    const openedFile = !!readFileMap()[current.id];
    if (!openedFile && !(await newProject('clean', { skipLeave: true }))) return;
    // the workspace chosen in the wizard (the default layout unless customised)
    if (workspace && PRESETS[workspace.preset]) {
      setLayout({ ...structuredClone(PRESETS[workspace.preset]), sidebar: workspace.sidebar });
      try { localStorage.setItem('slatewave:workspace-name', workspace.preset); } catch { /* not kept */ }
    }
    try {
      localStorage.setItem(WIZARD_KEY, '1');
    } catch {
      /* the wizard may show again next time */
    }
    setShowWizard(false);
    if (IS_APP && !openedFile && !localStorage.getItem('slatewave:skip-start')) setShowStart(true);
  };

  const deleteTrack = (id) => {
    const t = getProject().tracks.find((x) => x.id === id);
    if (t && t.regions.length && !window.confirm(`Delete the track “${t.name}” and its ${t.regions.length} clip(s)? You can undo this.`)) return;
    if (engine.monitorTrack === id) engine.setMonitor(null);
    update((p) => (p.tracks = p.tracks.filter((x) => x.id !== id)));
    setSelection((s) => (s.trackId === id ? { trackId: null, regionId: null } : s));
  };

  const toggleMonitor = async (id) => {
    const t = getProject().tracks.find((x) => x.id === id);
    const on = !t.monitor;
    try {
      await engine.setMonitor(on ? id : null);
      update((p) => p.tracks.forEach((x) => (x.monitor = on && x.id === id)), { record: false });
      if (on) notify('Monitoring on. Use headphones to avoid feedback.');
    } catch (err) {
      notify(`Microphone unavailable: ${err.message}`, 'error');
    }
  };

  // ---- importing audio ----
  const importFiles = async (files, targetTrackId = null, atBeat = engine.position) => {
    if (!files.length) return;
    engine.ensure();
    let trackId = targetTrackId;
    let count = 0;
    for (const file of files) {
      try {
        const buf = await engine.decode(await file.arrayBuffer());
        const id = uid('aud');
        await storage.putAudio(id, file, file.name);
        engine.addBuffer(id, buf);
        const spb = 60 / getProject().bpm;
        const regionId = uid('rgn');
        const name = file.name.replace(/\.[^.]+$/, '');
        const newTrack = trackId ? null : createTrack('audio', getProject().tracks.length);
        if (newTrack) newTrack.name = name.slice(0, 24);
        update((p) => {
          let t = trackId && p.tracks.find((x) => x.id === trackId);
          if (!t) {
            p.tracks.push(newTrack);
            t = newTrack;
          }
          t.regions.push({ id: regionId, name, start: atBeat, length: buf.duration / spb, offset: 0, bufferId: id, fadeIn: 0, fadeOut: 0, loop: false, gain: 1 });
        });
        if (newTrack) setSelection({ trackId: newTrack.id, regionId });
        trackId = null; // further files each get their own track
        count++;
      } catch (err) {
        notify(`Could not read “${file.name}”: ${err.message || 'unsupported format'}`, 'error');
      }
    }
    if (count) {
      setBufferVersion((v) => v + 1);
      notify(t('toast.imported', { n: count }));
    }
  };

  // ---- region actions ----
  const sel = selection.regionId ? findRegion(project, selection.regionId) : null;
  const selTrack = view.tracks.find((t) => t.id === (selection.trackId ?? sel?.track.id)) || (sel ? view.tracks.find((t) => t.id === sel.track.id) : null) || null;

  const splitAtPlayhead = () => {
    if (!sel) return notify(t('toast.selectClip'));
    const at = engine.getBeat();
    const { region } = sel;
    if (at <= region.start + 1e-6 || at >= region.start + region.length - 1e-6) return notify(t('toast.splitInside'));
    const newId = uid('rgn');
    update((p) => {
      const { track, region: r } = findRegion(p, region.id);
      const cut = at - r.start;
      const right = clone(r);
      right.id = newId;
      right.start = at;
      right.length = r.length - cut;
      if (track.type === 'audio') {
        const split = splitAudioClip(r, cut, 60 / p.bpm, engine.buffers.get(r.bufferId)?.duration);
        Object.assign(r, split.left);
        Object.assign(right, split.right);
      } else {
        right.offset = (r.offset || 0) + cut;
        if (right.notes) right.notes = right.notes.map((n) => ({ ...n, id: uid('n') }));
      }
      r.length = cut;
      track.regions.push(right);
    });
    setSelection({ trackId: sel.track.id, regionId: newId });
  };

  // ids of every selected clip (a marquee or Ctrl-click selection, or just one)
  const selectedIds = () => {
    const s = selection.regionIds?.length ? selection.regionIds : selection.regionId ? [selection.regionId] : [];
    return s.filter((id) => findRegion(getProject(), id));
  };
  const duplicateRegion = () => {
    const ids = selectedIds();
    if (ids.length > 1) {
      // the whole group again, right after itself, as one undo step
      const p0 = getProject();
      const items = ids.map((id) => findRegion(p0, id));
      const start = Math.min(...items.map((x) => x.region.start));
      const span = Math.max(...items.map((x) => x.region.start + x.region.length)) - start;
      const created = [];
      update((p) => {
        for (const { track, region } of items) {
          const copy = clone(region);
          copy.id = uid('rgn');
          copy.start = region.start + span;
          if (copy.notes) copy.notes = copy.notes.map((n) => ({ ...n, id: uid('n') }));
          p.tracks.find((x) => x.id === track.id).regions.push(copy);
          created.push(copy.id);
        }
      });
      setSelection({ trackId: items[0].track.id, regionId: created[created.length - 1], regionIds: created });
      return;
    }
    if (!sel) return notify('Select a clip first.');
    const newId = uid('rgn');
    update((p) => {
      const { track, region: r } = findRegion(p, sel.region.id);
      const copy = clone(r);
      copy.id = newId;
      copy.start = r.start + r.length;
      if (copy.notes) copy.notes = copy.notes.map((n) => ({ ...n, id: uid('n') }));
      track.regions.push(copy);
    });
    setSelection({ trackId: sel.track.id, regionId: newId });
  };

  // Clip clipboard: Ctrl+C keeps a copy of the selected clip, Ctrl+V places it
  // at the playhead on the selected track (audio clips share their sound).
  const clipboard = useRef(null);
  const copyRegion = () => {
    const ids = selectedIds();
    if (ids.length > 1) {
      const p0 = getProject();
      const items = ids.map((id) => findRegion(p0, id));
      const start = Math.min(...items.map((x) => x.region.start));
      clipboard.current = { group: items.map(({ track, region }) => ({ trackId: track.id, type: track.type, region: clone(region), offset: region.start - start })) };
      force((n) => n + 1);
      return notify(`${items.length} clips copied.`);
    }
    if (!sel) return notify(t('toast.selectClip'));
    clipboard.current = { type: sel.track.type, region: clone(sel.region) };
    force((n) => n + 1); // enable Paste
  };
  const pasteRegion = () => {
    const held = clipboard.current;
    if (!held) return;
    if (held.group) {
      // each clip back onto its own track, keeping their spacing, from the playhead
      const at = Math.max(0, engine.getBeat());
      const p0 = getProject();
      const placed = held.group.filter((g) => p0.tracks.some((x) => x.id === g.trackId && x.type === g.type));
      if (!placed.length) return notify('The tracks of the copied clips no longer exist.', 'error');
      const created = [];
      update((p) => {
        for (const g of placed) {
          const copy = clone(g.region);
          copy.id = uid('rgn');
          copy.start = at + g.offset;
          if (copy.notes) copy.notes = copy.notes.map((n) => ({ ...n, id: uid('n') }));
          p.tracks.find((x) => x.id === g.trackId).regions.push(copy);
          created.push(copy.id);
        }
      });
      setSelection({ trackId: placed[0].trackId, regionId: created[created.length - 1], regionIds: created });
      return;
    }
    const target = getProject().tracks.find((x) => x.id === selection.trackId);
    if (!target) return notify(t('toast.selectClip'));
    if (target.type !== held.type) return notify(t('toast.pasteType', { type: held.type === 'audio' ? t('edit.audio') : held.type === 'drums' ? t('edit.drums') : t('edit.instrument') }), 'error');
    const newId = uid('rgn');
    const at = Math.max(0, engine.getBeat());
    update((p) => {
      const track = p.tracks.find((x) => x.id === target.id);
      const copy = clone(held.region);
      copy.id = newId;
      copy.start = at;
      if (copy.notes) copy.notes = copy.notes.map((n) => ({ ...n, id: uid('n') }));
      track.regions.push(copy);
    });
    setSelection({ trackId: target.id, regionId: newId });
  };

  const deleteRegion = () => {
    const ids = selectedIds();
    if (ids.length > 1) {
      update((p) => p.tracks.forEach((tr) => (tr.regions = tr.regions.filter((r) => !ids.includes(r.id)))));
      setSelection((s) => ({ trackId: s.trackId, regionId: null }));
      return notify(`${ids.length} clips deleted. Ctrl+Z brings them back.`);
    }
    if (!sel) return;
    update((p) => {
      const { track } = findRegion(p, sel.region.id);
      track.regions = track.regions.filter((r) => r.id !== sel.region.id);
    });
    setSelection((s) => ({ ...s, regionId: null }));
  };

  const toggleRegionLoop = () => {
    if (!sel) return;
    update((p) => {
      const { region: r } = findRegion(p, sel.region.id);
      r.loop = !r.loop;
    });
  };

  // ---- transport ----
  const onPlay = () => engine.play();
  // Play/Pause is one button (Space): pause keeps the playhead where it is. Stop (Enter) ends
  // playback or recording and goes back to the start of the song, view included.
  const onPause = () => engine.pause();
  const onStop = () => {
    keyboardNotes.current.releaseAll();
    midiNotes.current.releaseAll();
    engine.stop();
    rewind();
  };
  const onSeek = (b) => engine.seek(b);

  const onRecord = async () => {
    if (engine.recording) {
      engine.pause();
      return;
    }
    const p = getProject();
    let track = p.tracks.find((t) => t.armed && t.type !== 'drums');
    if (!track) {
      const cand = selTrack && selTrack.type !== 'drums' ? selTrack : p.tracks.find((t) => t.type === 'audio');
      if (!cand) return notify('Add an audio or instrument track to record onto.');
      update((d) => (d.tracks.find((t) => t.id === cand.id).armed = true), { record: false });
      track = cand;
    }
    try {
      await engine.startRecording(track, { countIn: p.countIn });
      notify(track.type === 'audio' ? `Recording the microphone onto “${track.name}”…` : `Recording notes onto “${track.name}”. Play with your keys or a MIDI keyboard.`);
      if (track.type === 'midi' && !typing && midiStatus.connected === 0) setTyping(true);
    } catch (err) {
      notify(`Could not start recording: ${err.message}`, 'error');
    }
  };

  // ---- instrument input (computer keys + Web MIDI) ----
  const instrumentTrack = () => {
    const p = getProject();
    const s = p.tracks.find((t) => t.id === selection.trackId);
    if (s && s.type === 'midi') return s;
    return p.tracks.find((t) => t.type === 'midi' && t.armed) || p.tracks.find((t) => t.type === 'midi');
  };
  const instrumentRef = useRef(instrumentTrack);
  instrumentRef.current = instrumentTrack;

  const connectMidi = async ({ quiet = false } = {}) => {
    if (!navigator.requestMIDIAccess) {
      if (quiet) return;
      setMidiStatus({ connected: 0, message: 'This browser has no Web MIDI support (try Chrome or Edge).' });
      return notify('This browser has no Web MIDI support. Try Chrome or Edge, or use the computer keyboard.', 'error');
    }
    try {
      const access = await navigator.requestMIDIAccess();
      const previous = midiConnection.current;
      if (previous) {
        previous.access.onstatechange = null;
        previous.inputs.forEach((input) => (input.onmidimessage = null));
      }
      const bind = () => {
        midiNotes.current.releaseAll();
        let n = 0;
        const inputs = [];
        access.inputs.forEach((input) => {
          if (input.state === 'disconnected') return;
          n++;
          inputs.push(input);
          input.onmidimessage = (msg) => {
            const [status, note, vel] = msg.data;
            const cmd = status & 0xf0;
            const key = `${input.id}:${status & 0x0f}:${note}`;
            if (cmd === 0x90 && vel > 0) {
              const t = instrumentRef.current();
              if (t) {
                midiNotes.current.setSustain(!!getProject().keyboard?.sustain, 'ui');
                midiNotes.current.press(key, t, note, vel / 127);
              }
            } else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) midiNotes.current.release(key);
            else if (cmd === 0xb0 && note === 64) midiNotes.current.setSustain(vel >= 64, `${input.id}:${status & 0x0f}`);
            else if (cmd === 0xb0 && (note === 120 || note === 123)) midiNotes.current.releaseAll();
          };
        });
        midiConnection.current = { access, inputs };
        setMidiStatus({ connected: n, message: n ? `${n} MIDI input${n > 1 ? 's' : ''} connected` : 'No MIDI devices found. Plug one in and click again.' });
        return n;
      };
      access.onstatechange = bind;
      const n = bind();
      if (!quiet || n) notify(n ? `MIDI connected: notes play the selected instrument track.` : 'No MIDI keyboard found yet. Plug one in.');
    } catch (err) {
      if (!quiet) notify(`MIDI permission was refused: ${err.message}`, 'error');
    }
  };
  // The desktop app listens for MIDI keyboards from the start, including ones
  // plugged in later (the access object reports every connection change).
  const autoMidi = useRef(false);
  useEffect(() => {
    if (!IS_APP || !loaded || autoMidi.current) return;
    autoMidi.current = true;
    connectMidi({ quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // ---- keyboard ----
  const setKeyboard = (patch) => update((p) => { p.keyboard = { ...p.keyboard, ...patch }; });
  const openKeys = (enabled = true) => {
    setTyping(enabled);
    if (!enabled) return;
    let track = instrumentTrack();
    if (!track) {
      track = createTrack('midi', getProject().tracks.length);
      update((p) => p.tracks.push(track));
    }
    setSelection({ trackId: track.id, regionId: null });
    setPanel('keys');
    setPanelOpen(true);
    setPanelH((height) => Math.max(height, 300));
  };
  useEffect(() => {
    keyboardNotes.current.setSustain(!!project.keyboard?.sustain, 'ui');
    midiNotes.current.setSustain(!!project.keyboard?.sustain, 'ui');
  }, [project.keyboard?.sustain]);
  useEffect(() => {
    if (!typing) keyboardNotes.current.releaseAll();
  }, [typing]);
  useEffect(() => {
    const release = () => {
      keyboardNotes.current.releaseAll();
      midiNotes.current.releaseAll();
      const sustain = !!getProject().keyboard?.sustain;
      keyboardNotes.current.setSustain(sustain, 'ui');
      midiNotes.current.setSustain(sustain, 'ui');
    };
    window.addEventListener('blur', release);
    return () => window.removeEventListener('blur', release);
  }, []);
  useEffect(() => {
    const isField = () => document.activeElement?.isContentEditable || (/input|select|textarea/i.test(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'radio');
    const down = (e) => {
      if (isField()) return;
      // dialogs (plugin manager, songs, export) keep the keyboard to themselves
      if (document.querySelector('[aria-modal="true"]')) return;
      // Enter activates a focused button or tab instead of stopping playback
      if (e.key === 'Enter' && document.activeElement?.closest('button, a, summary, [role="tab"]')) return;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
      if (mod && k === 'y') return e.preventDefault(), redo();
      if (mod && k === 's') return e.preventDefault(), e.shiftKey ? saveFile(true) : saveAll();
      if (mod && k === 'o') return e.preventDefault(), openFile();
      if (mod && k === 'd') return e.preventDefault(), duplicateRegion();
      if (mod && k === 'c') return e.preventDefault(), copyRegion();
      if (mod && k === 'v') return e.preventDefault(), pasteRegion();
      if (mod) return;
      if (typing && (k in KEYMAP || k === 'z' || k === 'x')) {
        e.preventDefault();
        if (e.repeat) return;
        if (k === 'z') return setOctave((o) => Math.max(1, o - 1));
        if (k === 'x') return setOctave((o) => Math.min(7, o + 1));
        const t = instrumentRef.current();
        if (!t) return notify('Add an instrument track to play notes.');
        const pitch = (octave + 1) * 12 + KEYMAP[k];
        keyboardNotes.current.setSustain(!!getProject().keyboard?.sustain, 'ui');
        keyboardNotes.current.press(k, t, pitch);
        return;
      }
      if (e.code === 'Space') return e.preventDefault(), engine.playing ? engine.pause() : engine.play();
      if (e.key === 'Enter') return e.preventDefault(), onStop();
      if (e.key === 'Home') return e.preventDefault(), rewind();
      if (k === 'r' && !e.repeat) return onRecord();
      if (k === 'c') return update((p) => (p.loop.enabled = !p.loop.enabled));
      if (k === 's') return splitAtPlayhead();
      if (e.key === 'Delete' || e.key === 'Backspace') return deleteRegion();
    };
    const up = (e) => {
      keyboardNotes.current.release(e.key.toLowerCase());
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });

  // ---- plugins ----
  const insertPlugin = (inst) => {
    const trackId = pluginTrackId;
    const t = getProject().tracks.find((x) => x.id === trackId);
    if (!t) return;
    if (isInstrumentPlugin(inst)) {
      if (t.type !== 'midi') return notify('That is an instrument plugin: add it to an instrument track.', 'error');
      update((p) => (p.tracks.find((x) => x.id === trackId).instrument = inst));
      setPanel('editor');
      setEditorView('sound');
    } else {
      update((p) => {
        const tr = p.tracks.find((x) => x.id === trackId);
        tr.plugins = [...(tr.plugins || []), inst];
      });
      setPanel('fx');
    }
    setSelection((s) => ({ trackId, regionId: s.trackId === trackId ? s.regionId : null }));
    setPanelOpen(true);
    setPluginTrackId(null);
    notify(`Added “${inst.name}” to “${t.name}”.`);
  };

  const recordReturn = async (inst) => {
    const stream = engine.pluginRuntime(inst.id)?.returnStream;
    if (!stream) return notify('The return input is not open yet: pick a return input and allow access.', 'error');
    const p = getProject();
    const src = p.tracks.find((t) => (t.plugins || []).some((x) => x.id === inst.id));
    const nt = createTrack('audio', p.tracks.length);
    nt.name = `${src?.name || 'Bridge'} return`;
    update((d) => d.tracks.push(nt));
    try {
      await engine.startRecording(nt, { countIn: p.countIn, stream, label: 'Return' });
      notify('Recording the return input. Press record or stop to finish.');
    } catch (err) {
      notify(`Could not record the return: ${err.message}`, 'error');
    }
  };

  // ---- export ----
  const doExport = async ({ range, sampleRate, tailSeconds, name, format = 'wav', kbps = 192 }) => {
    setExporting(true);
    try {
      const p = getProject();
      const buffer = await renderProject(p, engine.buffers, {
        sampleRate,
        tailSeconds,
        masterVolume: p.masterVolume ?? 0.9,
        range,
        onPluginErrors: (errs) => errs.length && notify(`Exported without ${errs.length} plugin(s) that failed to load: ${errs[0]}`, 'error'),
      });
      let peak = 0;
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const d = buffer.getChannelData(c);
        for (let i = 0; i < d.length; i++) {
          const v = Math.abs(d[i]);
          if (v > peak) peak = v;
        }
      }
      if (peak < 1e-4) {
        notify('The export is silent: check that tracks are not muted or soloed away, and that clips have content.', 'error');
        return;
      }
      let blob;
      if (format === 'mp3') {
        const frames = await encodeMp3(buffer, { kbps });
        const tag = id3Tag({ title: p.name || name, picture: artworkForTag(p.artwork) });
        blob = new Blob([tag, frames], { type: 'audio/mpeg' });
      } else blob = encodeWav(buffer);
      const where = desktopFiles
        ? await desktopFiles.saveAs(format, name || 'mixdown', new Uint8Array(await blob.arrayBuffer()))
        : (downloadBlob(blob, `${fileSafe(name, 'mixdown')}.${format}`), {});
      if (!where) return; // save dialog cancelled: keep the export dialog open
      notify(`Exported ${buffer.duration.toFixed(1)} s as ${format === 'mp3' ? `MP3 (${kbps} kbps)` : 'WAV'}${where.path ? ` to ${where.path}` : ''} · peak ${(20 * Math.log10(peak)).toFixed(1)} dB`);
      setShowExport(false);
    } catch (err) {
      notify(`Export failed: ${err.message}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  // ---- panel splitter ----
  const onSplitterDown = (e) => {
    const y0 = e.clientY;
    const h0 = panelH;
    const move = (ev) => setPanelH(Math.max(160, Math.min(window.innerHeight - 220, h0 + (y0 - ev.clientY))));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const openEditor = (regionId) => {
    const f = findRegion(getProject(), regionId);
    if (!f) return;
    setSelection({ trackId: f.track.id, regionId });
    setPanel('editor');
    setEditorView('notes');
    setPanelOpen(true);
  };
  const showFx = (trackId) => {
    setSelection((s) => ({ trackId, regionId: s.trackId === trackId ? s.regionId : null }));
    setPanel('fx');
    setPanelOpen(true);
  };

  // ---- editor contents ----
  let editor;
  if (!selTrack) editor = <Empty text={t('empty.selectTrack')} />;
  else if (selTrack.type === 'midi') {
    const region = sel && sel.track.id === selTrack.id ? sel.region : null;
    editor = (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex gap-1 border-b border-line bg-panel-2 px-3 pt-1.5">
          {[
            ['notes', t('panel.pianoRoll')],
            ['sound', selTrack.sampler ? t('sampler.title') : t('panel.sound')],
          ].map(([id, label]) => (
            <button
              type="button"
              key={id}
              onClick={() => setEditorView(id)}
              className={`rounded-t-md px-3 py-1 text-xs font-semibold ${editorView === id ? 'bg-panel text-teal' : 'text-mute hover:text-text'}`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto self-center pb-1 text-[11px] text-dim">{t('panel.keysHelp', { n: octave })}</span>
        </div>
        <div className="min-h-0 flex-1">
          {editorView === 'sound' ? (
            selTrack.sampler && !selTrack.instrument ? (
              <SamplerPanel track={selTrack} update={update} snapshot={snapshot} octave={octave} setOctave={setOctave} keyboard={project.keyboard} setKeyboard={setKeyboard} importSample={importSample} notify={notify} />
            ) : (
              <SynthPanel track={selTrack} update={update} snapshot={snapshot} octave={octave} setOctave={setOctave} keyboard={project.keyboard} setKeyboard={setKeyboard} onOpenPlugins={openPluginLibrary} notify={notify} />
            )
          ) : region ? (
            <PianoRoll key={region.id} project={view} track={selTrack} region={region} update={update} snapshot={snapshot} />
          ) : (
            <Empty text={t('empty.midi')} />
          )}
        </div>
      </div>
    );
  } else if (selTrack.type === 'drums') {
    const region = sel && sel.track.id === selTrack.id ? sel.region : null;
    editor = region ? (
      <DrumSequencer key={region.id} project={view} track={selTrack} region={region} update={update} snapshot={snapshot} importSample={importSample} notify={notify} />
    ) : (
      <Empty text={t('empty.drums')} />
    );
  } else {
    const region = sel && sel.track.id === selTrack.id ? sel.region : null;
    editor = region ? (
      <ClipPanel track={selTrack} region={region} project={view} update={update} snapshot={snapshot} notify={notify} onBuffers={() => setBufferVersion((v) => v + 1)} />
    ) : (
      <Empty text={t('empty.audio')} />
    );
  }

  /** What a panel shows, in whichever dock it lives. */
  const panelBody = (id) => {
    if (id === 'editor') return editor;
    if (id === 'ideas') return <IdeaSpace project={view} update={update} getProject={getProject} notify={notify} onSwitched={(beat) => { const p = getProject(); setSelection({ trackId: p.tracks[0]?.id ?? null, regionId: null }); engine.seek(beat); }} />;
    if (id === 'lyrics') return <LyricsWriter generateRequest={genRequest} project={view} update={update} snapshot={snapshot} notify={notify} selectedRegion={sel?.track.type === 'audio' ? sel.region : null} />;
    if (id === 'keys') return (selTrack?.type === 'midi' ? (
              <section className="studio-scroll h-full overflow-auto bg-deck p-4" aria-label={t('keys.title')}>
                <div className="mb-3 flex flex-wrap items-center gap-3">
                  <strong className="text-sm">{selTrack.name}</strong>
                  {!selTrack.sampler && <label className="flex items-center gap-2 text-xs text-mute">{t('keys.patch')}
                    <select aria-label="Instrument patch" className="max-w-full rounded-md border border-line bg-ink p-2 text-text" value={selTrack.synth?.presetName || ''} onChange={(event) => update((p) => {
                      const tr = p.tracks.find((track) => track.id === selTrack.id);
                      tr.instrument = null;
                      tr.synth = { ...SYNTH_PRESETS[event.target.value], presetName: event.target.value };
                    })}>
                      <option value="" disabled>{t('synth.presets')}</option>
                      {Object.keys(SYNTH_PRESETS).map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </label>}
                </div>
                <OnScreenKeys track={selTrack} octave={octave} keyboard={project.keyboard} setKeyboard={setKeyboard} setOctave={setOctave} expanded />
              </section>
            ) : <Empty text={t('empty.midi')} />);
    if (id === 'mixer') return (
              <MixerPanel
                project={view}
                update={update}
                snapshot={snapshot}
                selection={selection}
                setSelection={setSelection}
                onShowFx={showFx}
                masterVolume={project.masterVolume ?? 0.9}
                setMasterVolume={(v) => update((p) => (p.masterVolume = v), { record: false })}
              />
            );
    if (id === 'fx') return (selTrack ? <EffectsRack track={selTrack} project={view} update={update} snapshot={snapshot} onOpenPlugins={openPluginLibrary} onRecordReturn={recordReturn} notify={notify} focusPlugin={justAdded} /> : <Empty text={t('empty.fx')} />);
    return null;
  };
  const inDock = (dock) => PANELS.filter((id) => layout.panels[id].dock === dock);
  const bottomPanels = inDock('bottom');
  const sidePanels = inDock('side');
  const bottomActive = bottomPanels.includes(bottomTab) ? bottomTab : bottomPanels[0];
  const sideActive = sidePanels.includes(sideTab) ? sideTab : sidePanels[0];
  const PANEL_ICONS = { editor: PencilRuler, mixer: SlidersVertical, fx: Sliders, keys: Piano, lyrics: NotebookPen, ideas: Lightbulb };
  const panelLabel = (id) => ({ editor: t('panel.editor'), mixer: t('panel.mixer'), fx: t('panel.effects'), keys: t('keys.title'), lyrics: 'Lyrics', ideas: 'Idea Space' })[id] || PANEL_NAMES[id];
  // Customize mode: drag a panel tab onto a drop target
  const onTabDragStart = (id) => (e) => {
    if (!customizing || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      moved = true;
      setDragTab({ id, hover: dropTargetAt(ev.clientX, ev.clientY) });
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const target = moved ? dropTargetAt(ev.clientX, ev.clientY) : null;
      setDragTab(null);
      if (!target) return;
      setLayout((l) => {
        const next = { ...l, panels: { ...l.panels } };
        if (target === 'side-left' || target === 'side-right') { next.panels[id] = { dock: 'side' }; next.sideDock = { ...l.sideDock, side: target === 'side-left' ? 'left' : 'right' }; }
        else next.panels[id] = { dock: target };
        if (target === 'float' && !l.floats[id]) next.floats = { ...l.floats, [id]: { x: Math.max(0, ev.clientX - 200), y: Math.max(0, ev.clientY - 40), w: 680, h: 320 } };
        return next;
      });
      if (target === 'bottom') setBottomTab(id);
      if (target.startsWith('side')) setSideTab(id);
      notify(`${panelLabel(id)}: ${target === 'hidden' ? 'hidden (Workspace menu brings it back)' : target.replace('-', ' ')}.`);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const tabButton = (id, active, onClick) => {
    const Icon = PANEL_ICONS[id];
    return (
      <button
        type="button"
        key={id}
        data-panel-tab={id}
        aria-pressed={active}
        onPointerDown={onTabDragStart(id)}
        onClick={onClick}
        title={customizing ? 'Drag to another dock' : undefined}
        className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold ${customizing ? 'cursor-grab' : ''} ${active ? 'border-teal text-teal' : 'border-transparent text-mute hover:text-text'}`}
      >
        {customizing && <Move size={12} className="text-dim" />}<Icon size={14} /> {panelLabel(id)}
      </button>
    );
  };
  // side dock: resize by dragging its inner edge
  const onSideSplitter = (e) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = layout.sideDock.width, left = layout.sideDock.side === 'left';
    const move = (ev) => setLayout((l) => ({ ...l, sideDock: { ...l.sideDock, width: Math.max(260, Math.min(window.innerWidth - 420, w0 + (left ? ev.clientX - x0 : x0 - ev.clientX))) } }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const sideDock = sidePanels.length > 0 && (
    <div data-dock="side" className={`relative flex min-h-0 shrink-0 flex-col bg-panel ${layout.sideDock.side === 'left' ? 'border-r' : 'border-l'} border-line`} style={{ width: Math.min(layout.sideDock.width, Math.max(260, (typeof window !== 'undefined' ? window.innerWidth : 1400) - 520)) }}>
      <div role="separator" aria-orientation="vertical" aria-label="Resize side dock" onPointerDown={onSideSplitter} className={`absolute top-0 bottom-0 z-40 w-2 cursor-col-resize hover:bg-teal/40 ${layout.sideDock.side === 'left' ? '-right-1' : '-left-1'}`} />
      <div className="flex items-center gap-1 border-b border-line px-2">{sidePanels.map((id) => tabButton(id, id === sideActive, () => setSideTab(id)))}<button type="button" aria-label={`Close ${panelLabel(sideActive)}`} title={`Close ${panelLabel(sideActive)} (its work is kept)`} onClick={() => closePanel(sideActive)} className="ml-auto rounded p-1 text-mute hover:bg-raised hover:text-text"><X size={15} /></button></div>
      <div className="min-h-0 flex-1">{panelBody(sideActive)}</div>
    </div>
  );

  const sidebarEl = (
      <StudioSidebar
        project={view}
        selectedTrack={selTrack}
        update={update}
        snapshot={snapshot}
        getProject={getProject}
        notify={notify}
        onRestoreVersion={restoreVersion}
        onBranchVersion={branchVersion}
        onOpenFile={openFile}
        onOpenSong={openProject}
        onNew={() => newProject('clean')}
        onExport={() => setShowExport(true)}
        onImport={(files) => importFiles(files, null, engine.position)}
        onOpenWriter={(what) => { setPanel('lyrics'); if (what === 'generate') setGenRequest((n) => n + 1); }}
        libraryRequest={libraryRequest}
        onCreatePlugin={(trackId, tab) => { if (!trackId) return; setCreatorTab(tab || 'create'); setPluginTrackId(trackId); }}
        onPluginAdded={(trackId, id) => { setJustAdded((j) => ({ id, n: (j?.n || 0) + 1 })); setPanel('fx'); setPanelOpen(true); }}
      />
  );
  if (!loaded) return <div className="grid h-screen place-items-center bg-deck text-mute" style={themeStyle}>{t('common.loading')}</div>;

  return (
    <LangProvider value={lang}>
    {/* the studio keeps the room every control needs (640 px wide, tall enough for its bars, timeline and open panel); a smaller window, or a large interface size, scrolls instead of squashing it */}
    <div data-studio-scroll="" className="studio-frame h-[100dvh] w-full overflow-auto bg-deck" style={studioStyle} data-studio-bg={studioBg.on ? 'on' : 'off'}>
    {/* the studio's own background picture, behind everything (Settings → Appearance) */}
    <StudioBackgroundLayer bg={studioBg} />
    <div data-studio="" className={`relative z-[1] flex h-full min-w-[640px] flex-col overflow-hidden text-text ${studioBg.on ? "" : "bg-deck"}`} style={{ ...studioStyle, minHeight: frameMin }} lang={lang}>
      <TransportBar
        project={view}
        update={update}
        playing={engine.playing}
        recording={engine.recording}
        onPlay={onPlay}
        onPause={onPause}
        onStop={onStop}
        onRecord={onRecord}
        undo={undo}
        redo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        onSave={saveAll}
        saving={saving}
        dirty={dirty}
        onOpenProjects={() => setShowProjects(true)}
        onImport={(files) => importFiles(files, null, engine.position)}
        onExport={() => setShowExport(true)}
        exporting={exporting}
        typing={typing}
        setTyping={openKeys}
        midiStatus={midiStatus}
        onConnectMidi={connectMidi}
        themeId={themeId}
        onThemeChange={changeTheme}
        onOpenSettings={() => setShowSettings(true)}
      />

      <div className="flex min-h-0 flex-1">
      {layout.sidebar === 'left' && sidebarEl}
      <div className="flex min-w-0 flex-1 flex-col">
      {/* edit bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-panel-2 px-3 py-1.5 text-xs">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-dim">{t('edit.addTrack')}</span>
        <AddBtn icon={AudioWaveform} label={t('edit.audio')} onClick={() => addTrack('audio')} />
        <AddBtn icon={Piano} label={t('edit.instrument')} onClick={() => addTrack('midi')} />
        <AddBtn icon={Drum} label={t('edit.drums')} onClick={() => addTrack('drums')} />
        <AddBtn icon={Music2} label={t('edit.sampler')} onClick={() => addTrack('midi', { sampler: true })} />
        <span className="mx-2 hidden h-5 w-px bg-line sm:block" />
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-dim">{t('edit.clip')}</span>
        <ActBtn icon={Scissors} label={t('edit.split')} title={t('edit.splitHint')} disabled={!sel} onClick={splitAtPlayhead} />
        <ActBtn icon={CopyPlus} label={t('edit.duplicate')} title={t('edit.duplicateHint')} disabled={!sel} onClick={duplicateRegion} />
        <ActBtn icon={Copy} label={t('edit.copy')} title={t('edit.copyHint')} disabled={!sel} onClick={copyRegion} />
        <ActBtn icon={ClipboardPaste} label={t('edit.paste')} title={t('edit.pasteHint')} disabled={!clipboard.current || !selection.trackId} onClick={pasteRegion} />
        {sel?.track.type === 'audio' && <ActBtn icon={Repeat} label={sel.region.loop ? t('edit.looping') : t('edit.loop')} active={sel.region.loop} title={t('edit.loopHint')} onClick={toggleRegionLoop} />}
        <ActBtn icon={PencilRuler} label={t('edit.edit')} title={t('edit.editHint')} disabled={!sel} onClick={() => sel && openEditor(sel.region.id)} />
        <ActBtn icon={Trash2} label={t('edit.delete')} title={t('edit.deleteHint')} disabled={!sel} onClick={deleteRegion} />
        {sel && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 font-medium text-mute hover:bg-raised hover:text-text" title={t('edit.clipColor')}>
            <Palette size={13} />
            <span className="hidden sm:inline">{t('edit.clipColor')}</span>
            <input
              type="color"
              aria-label={t('edit.clipColor')}
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
              value={/^#[0-9a-f]{6}$/i.test(sel.region.color || '') ? sel.region.color : /^#[0-9a-f]{6}$/i.test(selTrack?.color || '') ? selTrack.color : '#d4621a'}
              onPointerDown={snapshot}
              onChange={(e) => update((p) => (findRegion(p, sel.region.id).region.color = e.target.value), { record: false })}
            />
          </label>
        )}
        <div className="ml-auto flex items-center gap-2 text-mute">
          <button type="button" aria-label="Lyrics Writer" aria-pressed={panelShown('lyrics')} title={panelShown('lyrics') ? 'Close the Lyrics Writer' : 'Open the Lyrics Writer'} onClick={() => togglePanel('lyrics')} className={`grid h-8 w-8 place-items-center rounded-lg border ${panelShown('lyrics') ? 'border-teal bg-teal/15 text-teal' : 'border-line text-mute hover:text-text'}`}><NotebookPen size={15} /></button>
          <button type="button" aria-label="Idea Space" aria-pressed={panelShown('ideas')} title={panelShown('ideas') ? 'Close Idea Space' : 'Idea Space: try other arrangements without touching the main song'} onClick={() => togglePanel('ideas')} className={`grid h-8 w-8 place-items-center rounded-lg border ${panelShown('ideas') ? 'border-teal bg-teal/15 text-teal' : view.activeIdea ? 'border-amber text-amber' : 'border-line text-mute hover:text-text'}`}><Lightbulb size={15} /></button>
          {view.activeIdea && <span className="inline-flex items-center gap-1.5 rounded-full border border-amber/60 bg-amber/10 px-2 py-0.5 text-[11px] text-text" data-active-idea={view.ideas?.find((i) => i.id === view.activeIdea)?.name}>Idea: {view.ideas?.find((i) => i.id === view.activeIdea)?.name}<button type="button" onClick={() => { const beat = engine.position; update((p) => switchIdea(p, null), { record: true }); setSelection({ trackId: getProject().tracks[0]?.id ?? null, regionId: null }); engine.seek(beat); }} className="underline hover:text-teal">back to main song</button></span>}
          <WorkspaceMenu layout={layout} setLayout={setLayout} customizing={customizing} setCustomizing={setCustomizing} themeId={themeId} customColors={customColors} onImportTheme={(th) => { if (th.themeId) changeTheme(th.themeId); if (th.colors) changeCustomColors(th.colors); }} notify={notify} />
          {layout.sidebar === 'hidden' && <button type="button" onClick={() => setLayout((l) => ({ ...l, sidebar: 'right' }))} className="rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal">Show sidebar</button>}
          <Volume2 size={14} />
          <input
            type="range"
            aria-label={t('edit.master')}
            className="fader w-24"
            min={0}
            max={1.25}
            step={0.01}
            value={project.masterVolume ?? 0.9}
            onChange={(e) => update((p) => (p.masterVolume = Number(e.target.value)), { record: false })}
          />
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
      {layout.sideDock.side === 'left' && sideDock}
      <div className="flex min-w-0 flex-1 flex-col">
      <Timeline
        project={view}
        update={update}
        snapshot={snapshot}
        selection={selection}
        setSelection={setSelection}
        onOpenEditor={openEditor}
        onImportFiles={importFiles}
        onSeek={onSeek}
        bufferVersion={bufferVersion}
        onDeleteTrack={deleteTrack}
        onToggleMonitor={toggleMonitor}
        onShowFx={showFx}
        compact={compact}
      />
      </div>
      {layout.sideDock.side === 'right' && sideDock}
      </div>

      {/* bottom panel */}
      <div ref={bottomDock} className="shrink-0 border-t border-line bg-panel" data-dock="bottom">
        <div className="flex items-center gap-1 px-2" onPointerDown={(e) => panelOpen && e.target === e.currentTarget && onSplitterDown(e)} style={{ cursor: panelOpen ? 'ns-resize' : undefined }}>
          {bottomPanels.map((id) => tabButton(id, id === bottomActive && panelOpen, () => {
            // the open tab clicked again closes the panel (its work stays)
            if (id === bottomActive && panelOpen) return setPanelOpen(false);
            if (id === 'keys') return openKeys();
            setBottomTab(id);
            setPanelOpen(true);
          }))}
          {bottomPanels.length === 0 && <span className="px-2 py-2 text-[11px] text-dim">Bottom dock is empty: panels can be moved here from the Workspace menu.</span>}
          <span className="ml-2 hidden truncate text-[11px] text-dim md:inline">{selTrack ? `· ${selTrack.name}` : ''}</span>
          <button type="button" aria-label={panelOpen ? t('panel.hide') : t('panel.show')} onClick={() => setPanelOpen(!panelOpen)} className="ml-auto rounded-md p-1.5 text-mute hover:bg-raised hover:text-text">
            {panelOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
        </div>
        {panelOpen && bottomActive && (
          <div style={{ height: Math.min(compact ? Math.min(panelH, 260) : panelH, bottomRoom) }} className="min-h-0 border-t border-line">
            {panelBody(bottomActive)}
          </div>
        )}
      </div>
      </div>
      {layout.sidebar === 'right' && sidebarEl}
      </div>

      {PANELS.filter((id) => layout.panels[id].dock === 'float').map((id) => (
        <FloatPanel key={id} id={id} title={panelLabel(id)} rect={layout.floats[id]} onRect={(r) => setLayout((l) => ({ ...l, floats: { ...l.floats, [id]: r } }))} onDock={(dock) => setLayout((l) => ({ ...l, panels: { ...l.panels, [id]: { dock } } }))}>
          {panelBody(id)}
        </FloatPanel>
      ))}
      {dragTab && <DropTargets hover={dragTab.hover} />}
      {customizing && (
        <div className="fixed left-1/2 top-2 z-[94] -translate-x-1/2 rounded-full border border-teal bg-panel px-4 py-1.5 text-xs text-text shadow-xl" data-customizing="">
          Customizing: drag a panel tab to move it · drag dividers to resize ·{' '}
          <button type="button" onClick={() => setCustomizing(false)} className="font-semibold text-teal">Done</button>
        </div>
      )}
      {toast && (
        <div
          role="status"
          className={`pointer-events-none fixed bottom-4 left-1/2 z-[90] max-w-[92vw] -translate-x-1/2 rounded-lg px-4 py-2.5 text-sm font-medium shadow-2xl ${toast.tone === 'error' ? 'bg-rec text-white' : 'bg-text text-ink'}`}
        >
          {toast.msg}
        </div>
      )}
      {showProjects && (
        <ProjectsDialog
          currentId={project.id}
          onClose={() => setShowProjects(false)}
          onOpen={openProject}
          onNewBlank={() => newProject(false)}
          onSaveCopy={saveCopy}
          fileInfo={fileInfo}
          desktop={!!desktopFiles}
          onOpenFile={openFile}
          onSaveFileAs={() => saveFile(true)}
        />
      )}
      {pluginTrackId && project.tracks.some((t) => t.id === pluginTrackId) && (
        <PluginManager key={`${pluginTrackId}:${creatorTab}`} initialTab={creatorTab} track={project.tracks.find((t) => t.id === pluginTrackId)} onClose={() => setPluginTrackId(null)} onInsert={insertPlugin} notify={notify} />
      )}
      {showExport && <ExportDialog project={view} busy={exporting} onClose={() => setShowExport(false)} onExport={doExport} />}
      {showSettings && (
        <SettingsDialog
          lang={lang}
          onLang={changeLang}
          themeId={themeId}
          onTheme={changeTheme}
          customColors={customColors}
          onCustomColors={changeCustomColors}
          devicePrefs={devicePrefs}
          onDevices={changeDevices}
          onClose={() => setShowSettings(false)}
          onRerunWizard={() => {
            setShowSettings(false);
            setShowWizard(true);
          }}
        />
      )}
      {leaveAsk && <LeaveDialog name={leaveAsk.name} file={leaveAsk.file} onChoose={(c) => leaveAsk.resolve(c)} />}
      {showStart && !showWizard && (
        <StartWindow
          current={project}
          onClose={() => setShowStart(false)}
          onNew={async (mode) => { if (await newProject(mode)) setShowStart(false); }}
          onOpenFile={async (path) => { setShowStart(false); await openFile(path); }}
          onOpenSong={async (id) => { setShowStart(false); await openProject(id); }}
          onForgetRecent={(path) => desktopFiles?.forgetRecent(path)}
          fileOf={(id) => readFileMap()[id]?.path}
        />
      )}
      {showWizard && (
        <SetupWizard
          lang={lang}
          onLang={changeLang}
          themeId={themeId}
          onTheme={changeTheme}
          devicePrefs={devicePrefs}
          onDevices={changeDevices}
          onFinish={finishWizard}
        />
      )}
    </div>
    </div>
    </LangProvider>
  );
}

function Empty({ text }) {
  return <div className="grid h-full place-items-center bg-deck p-6 text-center text-sm text-mute">{text}</div>;
}

function AddBtn({ icon: Icon, label, onClick }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 font-semibold text-text hover:border-teal hover:text-teal">
      <Icon size={13} /> + {label}
    </button>
  );
}

function ActBtn({ icon: Icon, label, onClick, disabled, title, active }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium disabled:opacity-35 ${active ? 'bg-amber/20 text-amber' : 'text-mute hover:bg-raised hover:text-text'}`}
    >
      <Icon size={13} /> <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
