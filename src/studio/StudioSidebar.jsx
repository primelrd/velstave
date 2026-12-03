import { projectFileName } from './projectNames.js';
// The right-hand sidebar: five horizontal tabs (Discover, Plugins, Projects,
// Master, Analyze), exactly one shown at a time, and a music player that stays
// underneath whichever tab is open. The studio on the left is never covered.
// The player is a plain <audio> element that is never connected to the studio's
// audio graph, so whatever it plays can't end up in recordings or exports.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Puzzle, FolderClock, Gauge, Activity, Play, Pause, Search, Star, Plus, ChevronsRight, ChevronsLeft, RotateCcw, GitBranch, FileUp, Music, Image as ImageIcon, AlignLeft, Volume2, WifiOff, History, Upload, Code2 } from 'lucide-react';
import { TEMPLATES } from '../audio/pluginTemplates.js';
import { DEFAULT_MASTER } from '../audio/chain.js';
import { analyzeAudio } from '../audio/analyze.js';
import { detectOnsets } from '../audio/onsets.js';
import { pitchFrames, findNotes } from '../audio/noteSculpt.js';
const NOTE_LETTERS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteLabel = (m) => `${NOTE_LETTERS[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
import { storage } from '../audio/storage.js';
import { engine } from '../audio/AudioEngine.js';
import { customInstance, externalInstance, clone, uid } from './model.js';
import { NATIVE_EFFECTS, nativeInstance } from '../audio/nativeEffects.js';
import { projectEndBeat } from '../audio/schedule.js';
import { useMeterLoop } from './meterLoop.js';
import { lyricsOf, fmtTime } from './lyricsDoc.js';
import { resolvedLines, activeLine, wordsReached } from './lyricsTiming.js';
import { ArtworkView, ArtworkEditor } from './Artwork.jsx';

const PREFS = 'slatewave:sidebar';
const TABS = [
  ['discover', 'Discover', Compass],
  ['plugins', 'Plugins', Puzzle],
  ['projects', 'Projects', FolderClock],
  ['master', 'Master', Gauge],
  ['analyze', 'Analyze', Activity],
];
const readPrefs = () => {
  try {
    return { tab: 'plugins', width: 340, collapsed: false, ...JSON.parse(localStorage.getItem(PREFS) || '{}') };
  } catch {
    return { tab: 'plugins', width: 340, collapsed: false };
  }
};

// ---------------------------------------------------------------- player
// Two sources: the song open in the studio (its transport, artwork and lyrics)
// or a file played on its own <audio>. Switching between Artwork and Lyrics only
// changes what is drawn; playback carries on untouched.
function useSongClock(project) {
  const spb = 60 / project.bpm;
  const [, tick] = useState(0);
  const [time, setTime] = useState(0);
  useEffect(() => engine.subscribe(() => tick((n) => n + 1)), []);
  useMeterLoop(() => {
    // what you hear (the progress bar matches the sound; lyrics read the heard clock themselves)
    const t = (engine.playing ? engine.heardBeat() : engine.position || 0) * spb;
    setTime((old) => (Math.abs(old - t) > 0.05 ? t : old));
  }, [spb]);
  return { time, duration: projectEndBeat(project) * spb, playing: engine.playing, spb };
}

/** Where the lyrics are in the song you hear now: the active line and how many of its words are reached. */
function useLyricPosition(lines, spb) {
  const [pos, setPos] = useState({ id: null, words: 0 });
  useMeterLoop(() => {
    // the heard position (the render clock minus output latency), read every frame
    const t = (engine.playing ? engine.heardBeat() : engine.position || 0) * spb;
    const l = activeLine(lines, t);
    const next = { id: l?.id || null, words: l ? wordsReached(l.at, t) : 0 };
    setPos((old) => (old.id === next.id && old.words === next.words ? old : next));
  }, [lines, spb]);
  return pos;
}

function SongLyrics({ project, spb, onOpenWriter }) {
  const doc = lyricsOf(project);
  const lines = useMemo(() => resolvedLines(project, doc), [project.lyrics, project.tracks, project.bpm]); // eslint-disable-line react-hooks/exhaustive-deps
  const timed = lines.some((l) => l.at.start != null);
  const { id: current, words: reached } = useLyricPosition(lines, spb);
  const [showTimes, setShowTimes] = useState(() => localStorage.getItem('slatewave:player-lyric-times') === '1');
  const [follow, setFollow] = useState(() => localStorage.getItem('slatewave:player-lyric-follow') !== '0');
  const box = useRef(null);
  useEffect(() => { localStorage.setItem('slatewave:player-lyric-times', showTimes ? '1' : '0'); localStorage.setItem('slatewave:player-lyric-follow', follow ? '1' : '0'); }, [showTimes, follow]);
  useEffect(() => {
    if (!follow || !current) return;
    const el = box.current?.querySelector(`[data-player-line="${current}"]`);
    if (el) box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight / 2 + el.offsetHeight / 2, behavior: 'smooth' });
  }, [current, follow]);
  if (!lines.length) {
    return (
      <div className="absolute inset-0 grid place-items-center p-3 text-center" data-player-lyrics="empty">
        <div className="space-y-2">
          <p className="text-xs text-white/80">This song has no lyrics yet.</p>
          <div className="flex flex-wrap justify-center gap-1.5">
            <button type="button" onClick={() => onOpenWriter?.()} className="rounded border border-white/30 px-2 py-1 text-[11px] text-white hover:border-white">Add lyrics</button>
            <button type="button" onClick={() => onOpenWriter?.('generate')} className="rounded border border-white/30 px-2 py-1 text-[11px] text-white hover:border-white">Generate from audio</button>
            <button type="button" onClick={() => onOpenWriter?.()} className="rounded border border-white/30 px-2 py-1 text-[11px] text-white hover:border-white">Open Lyrics Writer</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="absolute inset-0 flex flex-col" data-player-lyrics="lines">
      <div ref={box} className="studio-scroll relative min-h-0 flex-1 overflow-auto px-3 py-2" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.85)" }}>
        {lines.map((l) => (
          <button key={l.id} type="button" data-player-line={l.id} data-current={l.id === current ? '' : undefined} disabled={l.at.start == null}
            onClick={() => engine.seek(l.at.start / spb)} title={l.at.start != null ? 'Play from here' : 'No time yet'}
            className={`block w-full rounded px-1 py-0.5 text-left text-sm leading-snug transition-colors ${l.id === current ? 'font-semibold text-white' : 'text-white/80 hover:text-white'} disabled:cursor-default`}>
            {showTimes && <span className="mr-2 font-mono text-[10px] text-white/50">{l.at.start != null ? fmtTime(l.at.start) : '—'}</span>}{l.id === current && l.at.words.length ? l.at.words.map((w, i) => <span key={i} data-player-word={i < reached ? 'sung' : ''} className={i < reached ? 'text-white' : 'text-white/70'}>{i ? ' ' : ''}{w.w}</span>) : (l.text || '…')}
          </button>
        ))}
      </div>
      <div className="flex shrink-0 items-center gap-2 bg-black/30 px-2 py-1 text-[10px] text-white/80">
        <label className="flex items-center gap-1"><input type="checkbox" checked={showTimes} onChange={(e) => setShowTimes(e.target.checked)} aria-label="Show lyric times" /> Times</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} aria-label="Follow the song" /> Follow</label>
        {!timed && <span className="text-white/60">Add times in the Writer to sync</span>}
        <button type="button" onClick={() => onOpenWriter?.()} className="ml-auto hover:text-white">Edit</button>
      </div>
    </div>
  );
}

function Player({ item, onClearItem, project, update, snapshot, notify, onOpenWriter }) {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('slatewave:player-volume') || 0.8));
  // compact (just the controls), or expanded to show the artwork large or the lyrics
  const [mode, setMode] = useState(() => { const m = localStorage.getItem('slatewave:player-mode'); return m === 'lyrics' || m === 'artwork' ? m : 'compact'; });
  const toggleMode = (m) => setMode((cur) => (cur === m ? 'compact' : m));
  const [editArt, setEditArt] = useState(false);
  const song = useSongClock(project);
  useEffect(() => localStorage.setItem('slatewave:player-mode', mode), [mode]);
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!item) { a.pause(); a.removeAttribute('src'); setPlaying(false); return; }
    // the studio and a file never play over each other
    if (engine.playing) engine.pause();
    a.src = item.url;
    a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, [item]);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
    localStorage.setItem('slatewave:player-volume', String(volume));
  }, [volume]);
  const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
  const title = item ? item.title : project.name;
  const hue = useMemo(() => [...(title || 'Velstave')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7), [title]);
  const art = item ? item.artwork || null : project.artwork || null;
  // behind the lyrics the artwork is softened and dimmed (the song's own settings) and held still; the text stays sharp
  const backdrop = art ? { ...art, view: { ...art.view, blur: art.view?.lyricsBlur ?? 12, dim: art.view?.lyricsDim ?? 0.55, motion: 'pause' } } : null;
  // tall enough to read, short enough that the library above keeps its room on small screens
  const expandedH = 'clamp(140px, 30vh, 300px)';
  const isPlaying = item ? playing : song.playing;
  const pos = item ? time : song.time;
  const len = item ? duration : song.duration;
  const toggle = () => {
    if (item) { if (playing) audio.current.pause(); else audio.current.play(); return; }
    if (engine.playing) engine.pause(); else engine.play();
  };
  const seek = (s) => {
    if (item) { audio.current.currentTime = s; setTime(s); } else engine.seek(s / song.spb);
  };
  return (
    <section aria-label="Music player" data-player-source={item ? 'file' : 'song'} className="shrink-0 border-t border-line bg-panel-2 p-3" style={{ background: 'var(--color-player)' }}>
      {/* its own audio element: never routed into the studio mix, recordings or exports */}
      <audio ref={audio} data-sidebar-player="" onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} onEnded={() => setPlaying(false)} />
      <div className="space-y-2">
        {mode !== 'compact' && (
          <div data-player-expanded={mode} className="overflow-hidden rounded-md motion-safe:transition-[height] motion-safe:duration-200" style={{ height: expandedH }}>
            {mode === 'artwork' ? (
              <ArtworkView artwork={art} height="100%" hue={hue}>
                {!item && <button type="button" aria-label="Edit artwork" title="Edit artwork" onClick={() => setEditArt(true)} className="absolute right-1.5 top-1.5 rounded bg-black/50 p-1 text-white hover:bg-black/70"><ImageIcon size={14} /></button>}
              </ArtworkView>
            ) : (
              <ArtworkView artwork={backdrop} height="100%" hue={hue} placeholder={false}>
                {item ? (
                  <div className="absolute inset-0 overflow-auto p-3 text-base leading-relaxed text-white" data-player-lyrics={item.lyrics?.length ? 'lines' : 'empty'}>{item.lyrics?.length ? item.lyrics.map((l, i) => <p key={i}>{l}</p>) : <p className="text-white/80">No lyrics for this file.</p>}</div>
                ) : <SongLyrics project={project} spb={song.spb} onOpenWriter={onOpenWriter} />}
              </ArtworkView>
            )}
          </div>
        )}
        <div className="flex items-center gap-2">
          {mode !== 'artwork' && (
            <button type="button" onClick={() => (item ? toggleMode('artwork') : setEditArt(true))} title={item ? 'Show the artwork' : 'Edit artwork'} aria-label={item ? 'Artwork thumbnail' : 'Edit artwork'} className="shrink-0 overflow-hidden rounded" data-player-thumb="">
              <ArtworkView artwork={mode === 'lyrics' ? null : art} height={44} hue={hue} className="w-11" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-text" data-player-title="">{title}</div>
            <div className="flex items-center gap-1 truncate text-xs text-mute">{item ? (item.creator || 'On this computer') : 'The song open in the studio'}
              {item && <button type="button" onClick={onClearItem} className="rounded px-1 text-xs text-mute underline hover:text-text">back to this song</button>}
            </div>
          </div>
          <div className="flex shrink-0 overflow-hidden rounded border border-line text-xs" role="group" aria-label="Artwork or lyrics">
            <button type="button" aria-label="Artwork" aria-pressed={mode === 'artwork'} onClick={() => toggleMode('artwork')} className={`px-2 py-1.5 ${mode === 'artwork' ? 'bg-teal/15 text-teal' : 'text-mute hover:text-text'}`} title={mode === 'artwork' ? 'Hide the artwork' : 'Show the artwork'}><ImageIcon size={14} /></button>
            <button type="button" aria-label="Lyrics" aria-pressed={mode === 'lyrics'} onClick={() => toggleMode('lyrics')} className={`px-2 py-1.5 ${mode === 'lyrics' ? 'bg-teal/15 text-teal' : 'text-mute hover:text-text'}`} title={mode === 'lyrics' ? 'Hide lyrics' : 'Show lyrics'}><AlignLeft size={14} /></button>
          </div>
        </div>
        <input type="range" aria-label="Song position" min={0} max={len || 0} step={0.1} value={Math.min(pos, len || 0)} onChange={(e) => seek(Number(e.target.value))} className="fader w-full" />
        <div className="flex items-center gap-2 text-xs text-mute">
          <button type="button" aria-label={isPlaying ? 'Pause song' : 'Play song'} onClick={toggle} className="grid h-8 w-8 place-items-center rounded-full bg-teal text-ink">{isPlaying ? <Pause size={15} /> : <Play size={15} />}</button>
          <span className="font-mono" data-player-time="">{fmt(pos)} / {fmt(len)}</span>
          <Volume2 size={13} className="ml-auto" />
          <input type="range" aria-label="Player volume" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="fader w-20" disabled={!item} title={item ? '' : 'The studio song uses the master fader'} />
        </div>
      </div>
      {editArt && <ArtworkEditor project={project} update={update} snapshot={snapshot} notify={notify} onClose={() => setEditArt(false)} />}
    </section>
  );
}

const pickAudioFile = () => new Promise((resolve) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a';
  input.onchange = () => resolve(input.files?.[0] || null);
  input.click();
});

// ---------------------------------------------------------------- tabs
function Discover({ onPlay }) {
  return (
    <div className="space-y-4 p-3">
      <div className="rounded-lg border border-line bg-panel-2 p-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-text"><WifiOff size={15} /> Community isn't connected</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-mute">Sharing, discovering and remixing other people's songs needs a Velstave community server, which doesn't exist yet. Everything in the studio works without it. No account is ever needed to make music.</p>
      </div>
      <div className="rounded-lg border border-line p-3">
        <h3 className="text-sm font-semibold text-text">Listen while you work</h3>
        <p className="mt-1 text-xs text-mute">Play a song from your computer in the player below. It plays on its own and never ends up in your recordings or exports.</p>
        <button type="button" onClick={async () => { const f = await pickAudioFile(); if (f) onPlay({ url: URL.createObjectURL(f), title: f.name.replace(/\.[^.]+$/, '') }); }} className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-teal"><Upload size={13} /> Play a song from this computer…</button>
      </div>
    </div>
  );
}

const CATEGORIES = {
  'Vocal Tuning': 'Pitch', 'Chorus / Doubler': 'Modulation', '8D Spatial Orbit': 'Stereo', 'Walkie-Talkie': 'Creative', Underwater: 'Creative',
  'Stereo Widening': 'Stereo', 'Bass Enhancement': 'EQ', 'Phone Voice': 'Vocal', 'Empty Big Room': 'Reverb', 'Party Bathroom': 'Creative',
  'Slowed + Reverb': 'Reverb', 'Vinyl / Lo-Fi Cassette': 'Saturation',
};
const DESCRIPTIONS = {
  'Vocal Tuning': 'Pulls a single voice toward the notes of a key. Speed sets natural or robotic.',
  'Chorus / Doubler': 'Detuned, delayed copies that thicken a voice or instrument.',
  '8D Spatial Orbit': 'Moves the sound around your head. Best on headphones.',
  'Walkie-Talkie': 'Band-limited, gritty radio voice with squelch.',
  Underwater: 'Deep low-pass muffle with slow wobble.',
  'Stereo Widening': 'Wider stereo image with a mono-safe low end.',
  'Bass Enhancement': 'Adds weight and harmonics below a chosen frequency.',
  'Phone Voice': 'Small-speaker telephone sound with line grit.',
  'Empty Big Room': 'A large, bare room reverb.',
  'Party Bathroom': 'Your song heard through a tiled bathroom wall.',
  'Slowed + Reverb': 'Slower, lower and washed in reverb.',
  'Vinyl / Lo-Fi Cassette': 'Warm tape saturation, wow and flutter, crackle while music plays.',
};
function Plugins({ track, onAdd, onCreate, request }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [open, setOpen] = useState(null); // name of the card showing its details
  const [mine, setMine] = useState([]);
  const [flash, setFlash] = useState(false);
  const search = useRef(null);
  const [favorites, setFavorites] = useState(() => new Set(JSON.parse(localStorage.getItem('slatewave:plugin-favorites') || '[]')));
  useEffect(() => { storage.listPlugins().then(setMine).catch(() => setMine([])); }, [request?.n]);
  // "Add plugin" in the effects rack lands here: search ready, the track it adds to lit up
  useEffect(() => {
    if (!request?.n) return undefined;
    search.current?.focus();
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1600);
    return () => clearTimeout(t);
  }, [request?.n]);
  const toggleFav = (name) => setFavorites((f) => {
    const n = new Set(f);
    n.has(name) ? n.delete(name) : n.add(name);
    localStorage.setItem('slatewave:plugin-favorites', JSON.stringify([...n]));
    return n;
  });
  for (const [, d] of Object.entries(NATIVE_EFFECTS)) { CATEGORIES[d.name] = d.category; DESCRIPTIONS[d.name] = d.description; }
  const yours = mine.map((r) => ({ name: r.name, own: r, params: r.def?.params || [], presets: r.def?.presets }));
  for (const y of yours) { CATEGORIES[y.name] ||= 'Your plugins'; DESCRIPTIONS[y.name] ||= y.own.kind === 'external' ? 'A web plugin you loaded.' : 'A plugin you made in the plugin creator.'; }
  const cats = ['All', 'Favorites', ...new Set(Object.values(CATEGORIES)), ...(yours.length ? ['Your plugins'] : [])].filter((c, i, a) => a.indexOf(c) === i);
  const natives = Object.entries(NATIVE_EFFECTS).map(([type, d]) => ({ name: d.name, params: d.params, nativeType: type, presets: d.presets }));
  const all = [...natives, ...TEMPLATES.filter((t) => t.type === 'effect'), ...yours];
  const list = all
    .filter((t) => category === 'All' || (category === 'Favorites' ? favorites.has(t.name) : (t.own ? 'Your plugins' : CATEGORIES[t.name]) === category))
    .filter((t) => !query || `${t.name} ${CATEGORIES[t.name]} ${DESCRIPTIONS[t.name]} ${t.nativeType ? 'built-in' : ''}`.toLowerCase().includes(query.toLowerCase()));
  const presetNames = (t) => Object.keys(t.presets || {});
  return (
    <div className="space-y-3 p-3" data-plugin-library="">
      <label className="flex items-center gap-2 rounded-md border border-line bg-ink px-2 py-1.5 text-xs text-mute">
        <Search size={13} /><input ref={search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search plugins" aria-label="Search plugins" className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none" />
      </label>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Plugin category">
        {cats.map((c) => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`rounded-full border px-2 py-0.5 text-xs ${category === c ? 'border-teal bg-teal/10 text-teal' : 'border-line text-mute hover:text-text'}`}>{c}</button>)}
      </div>
      <p data-plugin-target={track?.name || ''} className={`rounded-md px-2 py-1.5 text-xs transition-colors ${flash ? 'bg-teal/20 text-text ring-1 ring-teal' : 'bg-panel-2 text-mute'}`}>
        {track ? <>Adding to <span className="font-semibold text-text">{track.name}</span>. Effects appear in its chain at the bottom.</> : 'Select a track to add plugins to it.'}
      </p>
      <ul className="space-y-1.5" aria-label="Plugin library">
        {list.map((t) => {
          const presets = presetNames(t);
          const expanded = open === t.name;
          return (
            <li key={`${t.own ? 'own:' : ''}${t.name}`} className="rounded-lg border border-line bg-panel-2 px-2.5 py-2" data-library-plugin={t.name}>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setOpen(expanded ? null : t.name)} aria-expanded={expanded} className="min-w-0 flex-1 text-left" title="Show details">
                  <div className="truncate text-sm font-semibold text-text">{t.name}</div>
                  <div className="truncate text-xs text-mute">{CATEGORIES[t.name] || 'Creative'}{presets.length ? ` · ${presets.length} presets` : ''}</div>
                </button>
                <button type="button" aria-label={`${favorites.has(t.name) ? 'Remove' : 'Add'} ${t.name} ${favorites.has(t.name) ? 'from' : 'to'} favorites`} aria-pressed={favorites.has(t.name)} onClick={() => toggleFav(t.name)} className={favorites.has(t.name) ? 'text-amber' : 'text-dim hover:text-text'}><Star size={14} fill={favorites.has(t.name) ? 'currentColor' : 'none'} /></button>
                <button type="button" data-add-plugin="" disabled={!track} onClick={() => onAdd(t)} title={track ? `Add to ${track.name}` : 'Select a track first'} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-teal px-2 py-1 text-xs font-semibold text-ink hover:bg-teal-strong disabled:opacity-40"><Plus size={12} /> Add</button>
              </div>
              <p className={`mt-1 text-xs text-mute ${expanded ? '' : 'line-clamp-2'}`}>{DESCRIPTIONS[t.name]}</p>
              {expanded && presets.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1" aria-label={`${t.name} presets`}>
                  <span className="text-xs text-dim">Start from:</span>
                  {presets.map((name) => <button key={name} type="button" disabled={!track} onClick={() => onAdd(t, name)} className="rounded border border-line px-1.5 py-0.5 text-xs text-text hover:border-teal disabled:opacity-40">{name}</button>)}
                </div>
              )}
            </li>
          );
        })}
        {!list.length && <li className="text-xs text-mute">No plugins match.</li>}
      </ul>
      <section aria-label="Creator tools" className="space-y-1.5 border-t border-line pt-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-dim">Creator tools</div>
        <button type="button" disabled={!track} onClick={() => onCreate('create')} className="flex w-full items-center gap-2 rounded-md border border-line px-2.5 py-2 text-left text-sm font-semibold text-text hover:border-teal disabled:opacity-40"><Code2 size={14} className="text-teal" /> Create New Plugin<span className="ml-auto text-xs font-normal text-dim">write its sound in code</span></button>
        <div className="flex gap-1.5">
          <button type="button" disabled={!track} onClick={() => onCreate('load')} className="flex-1 rounded-md border border-line px-2 py-1.5 text-xs text-text hover:border-teal disabled:opacity-40">Load a plugin file…</button>
          <button type="button" disabled={!track} onClick={() => onCreate('bridge')} className="flex-1 rounded-md border border-line px-2 py-1.5 text-xs text-text hover:border-teal disabled:opacity-40">DAW &amp; hardware bridge…</button>
        </div>
        <p className="text-xs text-dim">For people who build their own effects. Code you write or load runs only in Velstave's audio sandbox, after you press Test or Add.</p>
      </section>
    </div>
  );
}

function Projects({ project, getProject, onRestore, onBranch, onOpenFile, onOpenSong, onNew, notify }) {
  const [versions, setVersions] = useState(null);
  const [songs, setSongs] = useState([]);
  const [recents, setRecents] = useState([]);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(null);
  const refresh = () => {
    storage.listVersions(project.id).then(setVersions).catch(() => setVersions([]));
    storage.listProjects().then(setSongs).catch(() => setSongs([]));
    window.slatewaveDesktop?.files?.recents().then(setRecents).catch(() => {});
  };
  useEffect(refresh, [project.id]);
  const checkpoint = async () => {
    await storage.putVersion(getProject(), note.trim() || 'Checkpoint');
    setNote('');
    refresh();
    notify('Version saved.');
  };
  const when = (t) => new Date(t).toLocaleString();
  return (
    <div className="space-y-4 p-3">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-dim">This song</h3>
        <div className="flex gap-1.5">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed? (optional)" aria-label="Version note" className="min-w-0 flex-1 rounded-md border border-line bg-ink px-2 py-1 text-xs text-text outline-none focus:border-teal" />
          <button type="button" onClick={checkpoint} className="inline-flex items-center gap-1 rounded-md bg-teal px-2.5 py-1 text-xs font-semibold text-ink"><History size={12} /> Save version</button>
        </div>
        <p className="text-[11px] text-dim">Each Save also keeps a version. Versions share the song's sounds, so they take little space.</p>
        <ol aria-label="Version history" className="space-y-1">
          {versions?.map((v) => (
            <li key={v.id} className="rounded-md border border-line px-2 py-1.5 text-xs">
              <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-semibold text-text">{v.note || 'Version'}</span><span className="shrink-0 text-[10px] text-dim">{v.tracks} tracks</span></div>
              <div className="text-[10px] text-dim">{when(v.at)}</div>
              {confirm === v.id ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-mute">Replace the open song with this version? Its current state is kept as a version first.</span>
                  <button type="button" onClick={async () => { setConfirm(null); await onRestore(v.id); refresh(); }} className="rounded bg-teal px-2 py-0.5 font-semibold text-ink">Restore</button>
                  <button type="button" onClick={() => setConfirm(null)} className="rounded border border-line px-2 py-0.5 text-text">Cancel</button>
                </div>
              ) : (
                <div className="mt-1 flex gap-1.5">
                  <button type="button" onClick={() => setConfirm(v.id)} className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[11px] text-text hover:border-teal"><RotateCcw size={11} /> Restore</button>
                  <button type="button" onClick={() => onBranch(v.id)} className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[11px] text-text hover:border-teal"><GitBranch size={11} /> Branch as new song</button>
                </div>
              )}
            </li>
          ))}
          {versions && !versions.length && <li className="text-xs text-mute">No versions yet.</li>}
        </ol>
      </section>
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-dim">Open</h3>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => onNew()} className="rounded-md border border-line px-2.5 py-1 text-xs font-semibold text-text hover:border-teal">New project</button>
          <button type="button" onClick={() => onOpenFile()} className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs font-semibold text-text hover:border-teal"><FileUp size={12} /> Open file…</button>
        </div>
        {recents.length > 0 && (
          <ul aria-label="Recent project files" className="space-y-0.5">
            {recents.map((r) => <li key={r.path}><button type="button" disabled={!r.exists} title={r.path} onClick={() => onOpenFile(r.path)} className="w-full truncate rounded px-1.5 py-1 text-left text-xs text-text hover:bg-raised disabled:text-dim">{projectFileName(r)}{!r.exists && ' (missing)'}</button></li>)}
          </ul>
        )}
        <h4 className="pt-1 text-[11px] text-dim">Songs kept in Velstave</h4>
        <ul aria-label="Songs kept in Velstave" className="space-y-0.5">
          {songs.map((s) => <li key={s.id}><button type="button" onClick={() => onOpenSong(s.id)} className={`w-full truncate rounded px-1.5 py-1 text-left text-xs hover:bg-raised ${s.id === project.id ? 'text-teal' : 'text-text'}`}>{s.name || 'Untitled song'} <span className="text-dim">· {new Date(s.updatedAt).toLocaleDateString()}</span></button></li>)}
        </ul>
      </section>
    </div>
  );
}

const MASTER_PRESETS = {
  'Gentle polish': { on: true, low: 1, mid: -0.5, high: 1.5, comp: { on: true, threshold: -16, ratio: 1.8, attack: 0.03, release: 0.25, makeup: 1.5 }, drive: 0.05, width: 1.05, output: 0 },
  'Warm lo-fi': { on: true, low: 2, mid: -1.5, high: -3, comp: { on: true, threshold: -20, ratio: 2.5, attack: 0.02, release: 0.3, makeup: 2 }, drive: 0.25, width: 0.95, output: 0 },
  'Loud & clear': { on: true, low: 1.5, mid: 0.5, high: 2, comp: { on: true, threshold: -22, ratio: 3, attack: 0.01, release: 0.15, makeup: 4 }, drive: 0.1, width: 1.1, output: 1 },
};
function Slider({ label, value, min, max, step, unit = '', onChange, onStart }) {
  return (
    <label className="grid grid-cols-[84px_1fr_68px] items-center gap-2 text-xs text-mute">
      {label}
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onPointerDown={onStart} onChange={(e) => onChange(Number(e.target.value))} className="fader w-full" />
      <span className="text-right font-mono text-text">{Number(value).toFixed(step < 0.1 ? 2 : 1)}{unit}</span>
    </label>
  );
}
function Master({ project, update, snapshot, onExport }) {
  const m = { ...DEFAULT_MASTER, ...(project.master || {}), comp: { ...DEFAULT_MASTER.comp, ...(project.master?.comp || {}) } };
  const set = (patch) => update((p) => { const cur = { ...DEFAULT_MASTER, ...(p.master || {}) }; p.master = { ...cur, ...patch, comp: { ...cur.comp, ...(patch.comp || {}) } }; }, { record: false });
  const canvas = useRef(null);
  const meter = useRef(null);
  useEffect(() => {
    let raf;
    let bins;
    let wave;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const an = engine.master?.analyser;
      const cv = canvas.current;
      if (!an || !cv) return;
      bins = bins || new Uint8Array(an.frequencyBinCount);
      wave = wave || new Float32Array(an.fftSize);
      an.getByteFrequencyData(bins);
      an.getFloatTimeDomainData(wave);
      const g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.fillStyle = getComputedStyle(cv).color;
      const nyq = (engine.ctx?.sampleRate || 44100) / 2;
      for (let x = 0; x < cv.width; x++) {
        const f = 20 * (nyq / 20) ** (x / cv.width); // log frequency axis
        const v = bins[Math.min(bins.length - 1, Math.round((f / nyq) * bins.length))] / 255;
        g.fillRect(x, cv.height * (1 - v), 1, cv.height * v);
      }
      let peak = 0, sum = 0;
      for (const v of wave) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
      if (meter.current) meter.current.textContent = `Peak ${peak > 0 ? (20 * Math.log10(peak)).toFixed(1) : '-∞'} dB · RMS ${sum > 0 ? (10 * Math.log10(sum / wave.length)).toFixed(1) : '-∞'} dB`;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center gap-2">
        <button type="button" aria-pressed={m.on} onClick={() => { snapshot(); set({ on: !m.on }); }} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${m.on ? 'bg-teal text-ink' : 'border border-line text-text'}`}>{m.on ? 'Mastering on' : 'Mastering off (bypassed)'}</button>
        <select aria-label="Mastering preset" value="" onChange={(e) => { if (!e.target.value) return; snapshot(); set(clone(MASTER_PRESETS[e.target.value])); }} className="rounded-md border border-line bg-ink px-2 py-1 text-xs text-text">
          <option value="">Preset…</option>
          {Object.keys(MASTER_PRESETS).map((n) => <option key={n}>{n}</option>)}
        </select>
      </div>
      <p className="text-[11px] text-dim">Applies to playback and to exports. Switch it off and on to compare.</p>
      <div className="rounded-md border border-line bg-ink p-2 text-teal">
        <canvas ref={canvas} width={300} height={70} className="h-[70px] w-full" aria-label="Master spectrum" />
        <div ref={meter} className="mt-1 font-mono text-[11px] text-mute">Press play to see the master output.</div>
      </div>
      <fieldset className="space-y-1.5"><legend className="text-xs font-semibold uppercase tracking-wider text-dim">EQ</legend>
        <Slider label="Low 120 Hz" value={m.low} min={-12} max={12} step={0.5} unit=" dB" onStart={snapshot} onChange={(v) => set({ low: v })} />
        <Slider label="Mid 2.5 kHz" value={m.mid} min={-12} max={12} step={0.5} unit=" dB" onStart={snapshot} onChange={(v) => set({ mid: v })} />
        <Slider label="High 10 kHz" value={m.high} min={-12} max={12} step={0.5} unit=" dB" onStart={snapshot} onChange={(v) => set({ high: v })} />
      </fieldset>
      <fieldset className="space-y-1.5"><legend className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-dim">Glue compressor <input type="checkbox" aria-label="Glue compressor on" className="accent-teal" checked={m.comp.on} onChange={(e) => { snapshot(); set({ comp: { on: e.target.checked } }); }} /></legend>
        <Slider label="Threshold" value={m.comp.threshold} min={-40} max={0} step={0.5} unit=" dB" onStart={snapshot} onChange={(v) => set({ comp: { threshold: v } })} />
        <Slider label="Ratio" value={m.comp.ratio} min={1} max={8} step={0.1} unit=":1" onStart={snapshot} onChange={(v) => set({ comp: { ratio: v } })} />
        <Slider label="Attack" value={m.comp.attack * 1000} min={1} max={100} step={1} unit=" ms" onStart={snapshot} onChange={(v) => set({ comp: { attack: v / 1000 } })} />
        <Slider label="Release" value={m.comp.release * 1000} min={30} max={1000} step={10} unit=" ms" onStart={snapshot} onChange={(v) => set({ comp: { release: v / 1000 } })} />
        <Slider label="Makeup" value={m.comp.makeup} min={0} max={12} step={0.5} unit=" dB" onStart={snapshot} onChange={(v) => set({ comp: { makeup: v } })} />
      </fieldset>
      <fieldset className="space-y-1.5"><legend className="text-xs font-semibold uppercase tracking-wider text-dim">Color and width</legend>
        <Slider label="Saturation" value={m.drive} min={0} max={1} step={0.01} onStart={snapshot} onChange={(v) => set({ drive: v })} />
        <Slider label="Width" value={m.width} min={0} max={2} step={0.01} onStart={snapshot} onChange={(v) => set({ width: v })} />
        <Slider label="Output" value={m.output} min={-12} max={6} step={0.5} unit=" dB" onStart={snapshot} onChange={(v) => set({ output: v })} />
      </fieldset>
      <p className="text-[11px] text-dim">A safety limiter always holds peaks below −0.2 dBFS after these controls.</p>
      <button type="button" onClick={onExport} className="rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-teal">Export (WAV or MP3)…</button>
    </div>
  );
}

function Analyze({ project, update, onImport, onPlay, notify }) {
  const [state, setState] = useState(null);
  const run = async () => {
    const file = await pickAudioFile();
    if (!file) return;
    setState({ busy: true, name: file.name });
    try {
      const ctx = new OfflineAudioContext(2, 1, 44100);
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c));
      await new Promise((r) => setTimeout(r, 20));
      const result = analyzeAudio(channels, buf.sampleRate);
      // onsets and, for a single voice or instrument, its pitch and notes (first minute)
      const part = channels.map((c) => c.subarray(0, Math.min(c.length, buf.sampleRate * 60)));
      const hits = detectOnsets(part, buf.sampleRate);
      result.onsets = { count: hits.length, perSecond: +(hits.length / (part[0].length / buf.sampleRate)).toFixed(2) };
      const frames = pitchFrames(part, buf.sampleRate);
      const voiced = frames.filter((f) => f.midi != null);
      result.voicedShare = frames.length ? +(voiced.length / frames.length).toFixed(2) : 0;
      if (voiced.length > 20) {
        const mids = voiced.map((f) => f.midi).sort((a, b) => a - b);
        result.pitch = { medianHz: +(440 * 2 ** ((mids[Math.floor(mids.length / 2)] - 69) / 12)).toFixed(1), low: mids[Math.floor(mids.length * 0.05)], high: mids[Math.floor(mids.length * 0.95)] };
        result.notes = findNotes(frames).map((n) => n.midi);
      }
      setState({ name: file.name, file, result });
    } catch (error) {
      setState({ name: file.name, error: `Could not read this file as audio (${error.message || 'unsupported format'}).` });
    }
  };
  const r = state?.result;
  const sure = (c) => (c >= 0.5 ? 'fairly sure' : c >= 0.2 ? 'unsure' : 'a guess');
  return (
    <div className="space-y-3 p-3">
      <button type="button" onClick={run} className="inline-flex items-center gap-1.5 rounded-md bg-teal px-3 py-1.5 text-xs font-semibold text-ink"><FileUp size={13} /> Analyze an audio file…</button>
      <p className="text-[11px] text-dim">Runs on this computer. Tempo and key are estimates with a confidence; a full mix may not have one clear key.</p>
      {state?.busy && <p className="text-xs text-mute">Listening to {state.name}…</p>}
      {state?.error && <p className="text-xs text-rec">{state.error}</p>}
      {r && (
        <div className="space-y-2" aria-label="Analysis result">
          <h3 className="truncate text-sm font-semibold text-text">{state.name}</h3>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <dt className="text-mute">Tempo</dt><dd className="text-text" data-result="tempo">{r.tempo.bpm ? `${r.tempo.bpm} BPM (${sure(r.tempo.confidence)})` : 'no steady beat'}</dd>
            <dt className="text-mute">Key</dt><dd className="text-text" data-result="key">{r.key.key ? `${r.key.key} (${sure(r.key.confidence)})` : 'not found'}</dd>
            <dt className="text-mute">Loudness</dt><dd className="text-text" data-result="lufs">{Number.isFinite(r.lufs) ? `${r.lufs} LUFS` : 'silent'}</dd>
            <dt className="text-mute">Peak</dt><dd className="text-text">{r.peakDb} dBFS</dd>
            <dt className="text-mute">Length</dt><dd className="text-text">{r.seconds} s</dd>
            <dt className="text-mute">Stereo</dt><dd className="text-text">{r.stereo === 'mono' ? 'mono' : `correlation ${r.stereo.correlation}`}</dd>
            <dt className="text-mute">Low end</dt><dd className="text-text">{Math.round(r.balance.low * 100)} % of energy below 150 Hz</dd>
            {r.spectrum && <><dt className="text-mute">Brightness</dt><dd className="text-text" data-result="centroid">{r.spectrum.centroidHz} Hz centre of energy</dd></>}
            <dt className="text-mute">Onsets</dt><dd className="text-text" data-result="onsets">{r.onsets.count} ({r.onsets.perSecond}/s)</dd>
            {r.pitch && <><dt className="text-mute">Pitch</dt><dd className="text-text" data-result="pitch">{r.pitch.medianHz} Hz typical, {noteLabel(r.pitch.low)}–{noteLabel(r.pitch.high)}</dd></>}
            {r.notes?.length > 0 && r.voicedShare > 0.3 && <><dt className="text-mute">Notes</dt><dd className="text-text" data-result="notes" title="Read reliably only from one voice or instrument at a time">{r.notes.slice(0, 16).map(noteLabel).join(' ')}{r.notes.length > 16 ? ' …' : ''}</dd></>}
          </dl>
          {r.spectrum && (
            <div className="space-y-0.5" aria-label="Spectrum bands">
              {r.spectrum.bands.map((bd) => (
                <div key={bd.name} className="flex items-center gap-2 text-[10px] text-mute"><span className="w-16">{bd.name}</span><div className="h-1.5 flex-1 rounded bg-ink"><div className="h-full rounded bg-teal" style={{ width: `${Math.min(100, bd.share * 100)}%` }} /></div><span className="w-8 text-right">{Math.round(bd.share * 100)}%</span></div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-dim">{r.voicedShare > 0.3 ? `Pitch and notes are reliable for a single voice or instrument; ${Math.round(r.voicedShare * 100)}% of this file has a clear single pitch.` : 'No clear single pitch most of the time (a full mix or chords): notes are not listed.'}</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {r.tempo.bpm && <button type="button" onClick={() => { update((p) => (p.bpm = Math.round(r.tempo.bpm))); notify(`Project tempo set to ${Math.round(r.tempo.bpm)} BPM.`); }} className="rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal">Use {Math.round(r.tempo.bpm)} BPM</button>}
            {r.key.key && <button type="button" onClick={() => { update((p) => (p.keyboard = { ...p.keyboard, root: r.key.root, scale: r.key.mode === 'minor' ? 'minor' : 'major' })); notify(`Keyboard scale set to ${r.key.key}.`); }} className="rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal">Use {r.key.key}</button>}
            <button type="button" onClick={() => onImport([state.file])} className="rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal">Import to a new track</button>
            <button type="button" onClick={() => onPlay({ url: URL.createObjectURL(state.file), title: state.name.replace(/\.[^.]+$/, '') })} className="rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal">Play in player</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- frame
export default function StudioSidebar(props) {
  const { project, selectedTrack, update, snapshot, getProject, notify } = props;
  const [prefs, setPrefs] = useState(readPrefs);
  const [nowPlaying, setNowPlaying] = useState(null);
  useEffect(() => localStorage.setItem(PREFS, JSON.stringify(prefs)), [prefs]);
  const maxWidth = () => Math.max(300, Math.min(560, Math.round(window.innerWidth * 0.4)));
  const onEdgeDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = prefs.width;
    const move = (ev) => setPrefs((p) => ({ ...p, width: Math.max(280, Math.min(maxWidth(), w0 + (x0 - ev.clientX))) }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const addPlugin = (tpl, presetName = null) => {
    const tr = selectedTrack;
    if (!tr) return;
    let inst;
    if (tpl.nativeType) inst = nativeInstance(tpl.nativeType);
    else if (tpl.own?.kind === 'external') inst = externalInstance(tpl.own);
    else inst = customInstance(tpl.own ? { ...tpl.own.def, name: tpl.own.name } : tpl);
    const preset = presetName && tpl.presets?.[presetName];
    if (preset) inst.params = { ...inst.params, ...preset };
    update((p) => { const t = p.tracks.find((x) => x.id === tr.id); t.plugins = [...(t.plugins || []), inst]; });
    props.onPluginAdded?.(tr.id, inst.id);
    notify(`Added “${tpl.name}”${preset ? ` (${presetName})` : ''} to “${tr.name}”.`);
  };
  // "Add plugin" from the effects rack: this tab, open, ready to search
  useEffect(() => {
    if (props.libraryRequest?.n) setPrefs((p) => ({ ...p, tab: 'plugins', collapsed: false }));
  }, [props.libraryRequest?.n]);
  if (prefs.collapsed) {
    return (
      <aside aria-label="Sidebar" data-sidebar="collapsed" className="flex w-10 shrink-0 flex-col items-center gap-1 border-l border-line bg-panel py-2">
        <button type="button" aria-label="Open sidebar" title="Open sidebar" onClick={() => setPrefs((p) => ({ ...p, collapsed: false }))} className="rounded p-1.5 text-mute hover:bg-raised hover:text-text"><ChevronsLeft size={16} /></button>
        {TABS.map(([id, label, Icon]) => <button key={id} type="button" aria-label={label} title={label} onClick={() => setPrefs((p) => ({ ...p, collapsed: false, tab: id }))} className="rounded p-1.5 text-mute hover:bg-raised hover:text-text"><Icon size={15} /></button>)}
      </aside>
    );
  }
  const width = Math.min(prefs.width, maxWidth());
  return (
    <aside aria-label="Sidebar" data-sidebar="open" className="relative flex shrink-0 flex-col border-l border-line bg-panel" style={{ width, background: 'var(--color-sidebar)' }}>
      <div role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onPointerDown={onEdgeDown} className="absolute -left-1 top-0 bottom-0 z-30 w-2 cursor-col-resize hover:bg-teal/30" />
      <div role="tablist" aria-label="Sidebar sections" className="flex shrink-0 items-stretch border-b border-line">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} role="tab" type="button" aria-selected={prefs.tab === id} onClick={() => setPrefs((p) => ({ ...p, tab: id }))} className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-1.5 text-[10px] font-semibold ${prefs.tab === id ? 'border-b-2 border-teal text-teal' : 'border-b-2 border-transparent text-mute hover:text-text'}`}>
            <Icon size={14} /><span className="truncate">{label}</span>
          </button>
        ))}
        <button type="button" aria-label="Collapse sidebar" title="Collapse sidebar" onClick={() => setPrefs((p) => ({ ...p, collapsed: true }))} className="px-1.5 text-mute hover:text-text"><ChevronsRight size={15} /></button>
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t[0] === prefs.tab)?.[1]} className="studio-scroll min-h-0 flex-1 overflow-auto">
        {prefs.tab === 'discover' && <Discover onPlay={setNowPlaying} />}
        {prefs.tab === 'plugins' && <Plugins track={selectedTrack} onAdd={addPlugin} onCreate={(tab) => props.onCreatePlugin?.(selectedTrack?.id, tab)} request={props.libraryRequest} />}
        {prefs.tab === 'projects' && <Projects project={project} getProject={getProject} onRestore={props.onRestoreVersion} onBranch={props.onBranchVersion} onOpenFile={props.onOpenFile} onOpenSong={props.onOpenSong} onNew={props.onNew} notify={notify} />}
        {prefs.tab === 'master' && <Master project={project} update={update} snapshot={snapshot} onExport={props.onExport} />}
        {prefs.tab === 'analyze' && <Analyze project={project} update={update} onImport={props.onImport} onPlay={setNowPlaying} notify={notify} />}
      </div>
      <Player item={nowPlaying} onClearItem={() => setNowPlaying(null)} project={project} update={update} snapshot={snapshot} notify={notify} onOpenWriter={props.onOpenWriter} />
    </aside>
  );
}
