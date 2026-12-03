// The project document: plain JSON (no audio data), so it can be cloned for
// undo, stored in IndexedDB, and handed to the engine and the bounce.
import { DEFAULT_FX } from '../audio/chain.js';
import { DEFAULT_SYNTH, DEFAULT_KIT, DRUM_ROWS, DEFAULT_SAMPLE, SYNTH_PRESETS, KIT_PRESETS } from '../audio/instruments.js';

export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;

export const TRACK_COLORS = ['#2dd4bf', '#38bdf8', '#a78bfa', '#f59e0b', '#fb7185', '#84cc16', '#22d3ee', '#f472b6'];

export const clone = (o) => structuredClone(o);

export function emptyPattern(steps = 16) {
  const rows = {};
  for (const r of DRUM_ROWS) rows[r.id] = new Array(steps).fill(0);
  return { steps, rows };
}

export function createTrack(type, index = 0, { sampler = false } = {}) {
  const names = { audio: 'Audio', midi: sampler ? 'Sampler' : 'Synth', drums: 'Drums' };
  return {
    id: uid('trk'),
    type,
    name: `${names[type]} ${index + 1}`,
    color: TRACK_COLORS[index % TRACK_COLORS.length],
    volume: 0.8,
    pan: 0,
    mute: false,
    solo: false,
    armed: false,
    monitor: false,
    fx: clone(DEFAULT_FX),
    synth: type === 'midi' ? { ...DEFAULT_SYNTH } : undefined,
    kit: type === 'drums' ? { ...DEFAULT_KIT, samples: {} } : undefined,
    // a melodic sampler: { bufferId, name, root, pitch, start, end, reverse, loop, ADSR, gain }
    sampler: type === 'midi' && sampler ? { ...DEFAULT_SAMPLE, bufferId: null, name: '' } : null,
    automation: { volume: [], pan: [] },
    autoLane: null,
    plugins: [], // effect plugins after the built-in effects
    instrument: null, // an instrument plugin replacing the built-in synth
    regions: [],
  };
}

export function midiRegion(start, bars = 1, barLen = 4) {
  return { id: uid('rgn'), name: 'Pattern', start, length: bars * barLen, offset: 0, contentLen: bars * barLen, notes: [] };
}

export function drumRegion(start, barLen = 4) {
  // one bar of 1/16 steps: 16 in 4/4, 12 in 3/4 and 6/8, 20 in 5/4, 14 in 7/8
  return { id: uid('rgn'), name: 'Beat', start, length: barLen, offset: 0, pattern: emptyPattern(Math.max(1, Math.round(barLen / 0.25))) };
}

export function createProject(name = 'Untitled song') {
  return {
    id: uid('prj'),
    name,
    bpm: 110,
    timeSig: [4, 4],
    snap: true,
    grid: 16,
    zoom: 40, // pixels per beat
    loop: { enabled: false, start: 0, end: 16 },
    metronome: false,
    countIn: true,
    masterVolume: 0.9,
    keyboard: { velocity: 0.85, sustain: false, scale: 'off', root: 0, chord: 'off' },
    tracks: [],
    createdAt: Date.now(),
  };
}

/** Effect-chain starting points for the built-in rack (every knob stays editable). */
export const FX_PRESETS = {
  'Clean Vocal': {
    eq: { on: true, low: -4, mid: 1.5, high: 3 },
    comp: { on: true, threshold: -22, ratio: 3, attack: 0.008, release: 0.18 },
    dist: { on: false, amount: 0.2 },
    delay: { on: false, time: 0.375, feedback: 0.3, mix: 0.15 },
    reverb: { on: true, decay: 1.8, mix: 0.18 },
  },
  'Warm Bass': {
    eq: { on: true, low: 3, mid: -2, high: -3 },
    comp: { on: true, threshold: -20, ratio: 4, attack: 0.01, release: 0.15 },
    dist: { on: true, amount: 0.12 },
    delay: { on: false, time: 0.375, feedback: 0.3, mix: 0.2 },
    reverb: { on: false, decay: 1.5, mix: 0.15 },
  },
  'Drum Punch': {
    eq: { on: true, low: 2.5, mid: -1.5, high: 2 },
    comp: { on: true, threshold: -18, ratio: 4, attack: 0.02, release: 0.12 },
    dist: { on: false, amount: 0.15 },
    delay: { on: false, time: 0.25, feedback: 0.2, mix: 0.1 },
    reverb: { on: true, decay: 0.9, mix: 0.1 },
  },
  'Lush Space': {
    eq: { on: true, low: -2, mid: 0, high: 1.5 },
    comp: { on: false, threshold: -18, ratio: 3, attack: 0.01, release: 0.2 },
    dist: { on: false, amount: 0.1 },
    delay: { on: true, time: 0.375, feedback: 0.3, mix: 0.18 },
    reverb: { on: true, decay: 3.2, mix: 0.32 },
  },
};

/** The refined starter song: a tight beat, warm sub bass, lush keys and a pluck hook. */
export function starterProject() {
  // automated tests only (desktop test mode); never offered or loaded for a person
  const p = createProject('Test fixture');
  p.bpm = 96;
  const drums = createTrack('drums', 0);
  drums.name = 'Beat';
  drums.kit = { ...DEFAULT_KIT, samples: {}, ...KIT_PRESETS.Punchy };
  drums.fx = clone(FX_PRESETS['Drum Punch']);
  const beat = drumRegion(0, 4);
  beat.length = 16;
  const r = beat.pattern.rows;
  [0, 7, 10].forEach((i) => (r.kick[i] = i === 0 ? 2 : 1));
  [4, 12].forEach((i) => (r.snare[i] = 2));
  r.clap[12] = 1;
  for (let i = 0; i < 16; i++) r.hat[i] = i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
  [3, 11].forEach((i) => (r.hat[i] = 1));
  r.openhat[14] = 1;
  [6, 15].forEach((i) => (r.perc[i] = 1));
  drums.regions.push(beat);

  const roots = [45, 41, 48, 43]; // A minor, F, C, G
  const bass = createTrack('midi', 1);
  bass.name = 'Sub Bass';
  bass.synth = { ...SYNTH_PRESETS['Warm Sub Bass'] };
  bass.fx = clone(FX_PRESETS['Warm Bass']);
  bass.volume = 0.72;
  const bl = midiRegion(0, 4);
  roots.forEach((root, bar) => {
    [
      [0, 1.5],
      [1.75, 0.5],
      [2.5, 1.25],
    ].forEach(([b, len]) => bl.notes.push({ id: uid('n'), pitch: root, start: bar * 4 + b, length: len, velocity: b === 0 ? 0.95 : 0.8 }));
  });
  bass.regions.push(bl);

  const keys = createTrack('midi', 2);
  keys.name = 'Keys';
  keys.synth = { ...SYNTH_PRESETS['Lush Keys'] };
  keys.fx = clone(FX_PRESETS['Lush Space']);
  keys.volume = 0.5;
  const ch = midiRegion(0, 4);
  const chords = [
    [57, 60, 64, 67],
    [53, 57, 60, 64],
    [55, 60, 64, 67],
    [55, 59, 62, 67],
  ];
  chords.forEach((c, bar) =>
    c.forEach((pitch) => {
      ch.notes.push({ id: uid('n'), pitch, start: bar * 4, length: 2.5, velocity: 0.62 });
      ch.notes.push({ id: uid('n'), pitch, start: bar * 4 + 2.75, length: 1, velocity: 0.5 });
    }),
  );
  keys.regions.push(ch);

  const lead = createTrack('midi', 3);
  lead.name = 'Pluck';
  lead.synth = { ...SYNTH_PRESETS['Clean Pluck'] };
  lead.fx = clone(FX_PRESETS['Lush Space']);
  lead.volume = 0.42;
  const ld = midiRegion(0, 2);
  [
    [76, 0],
    [72, 0.75],
    [69, 1.5],
    [72, 2.5],
    [74, 3],
    [72, 4],
    [69, 4.75],
    [67, 5.5],
    [64, 6.5],
  ].forEach(([pitch, start]) => ld.notes.push({ id: uid('n'), pitch, start, length: 0.5, velocity: 0.75 }));
  ld.start = 8;
  ld.length = 8;
  lead.regions.push(ld);

  const vocal = createTrack('audio', 4);
  vocal.name = 'Vocals';
  vocal.fx = clone(FX_PRESETS['Clean Vocal']);
  p.tracks = [drums, bass, keys, lead, vocal];
  p.loop = { enabled: false, start: 0, end: 16 };
  return p;
}

/** A clean empty studio: one track of each kind, nothing on them. */
export function emptyProject() {
  const p = createProject();
  p.tracks = [createTrack('drums', 0), createTrack('midi', 1), createTrack('audio', 2)];
  p.tracks[2].fx = clone(FX_PRESETS['Clean Vocal']);
  return p;
}
export function findRegion(project, regionId) {
  for (const t of project.tracks) {
    const r = t.regions.find((x) => x.id === regionId);
    if (r) return { track: t, region: r };
  }
  return null;
}

export const snapValue = (project) => 4 / project.grid;

export function snapBeat(project, beat, force = false) {
  if (!project.snap && !force) return beat;
  const s = snapValue(project);
  return Math.round(beat / s) * s;
}

export function formatPosition(project, beat) {
  const bar = (project.timeSig[0] * 4) / project.timeSig[1];
  const unit = 4 / project.timeSig[1];
  const b = Math.max(0, beat);
  const barNo = Math.floor(b / bar) + 1;
  const inBar = b - (barNo - 1) * bar;
  const beatNo = Math.floor(inBar / unit) + 1;
  const tick = Math.floor(((inBar % unit) / unit) * 100);
  return `${barNo}.${beatNo}.${String(tick).padStart(2, '0')}`;
}

export function formatTime(seconds) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec.toFixed(2).padStart(5, '0')}`;
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (m) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

// ---------- plugin instances ----------
export function customInstance(def) {
  return {
    id: uid('plg'),
    kind: 'custom',
    name: def.name,
    enabled: true,
    mix: 1,
    params: Object.fromEntries(def.params.map((p) => [p.id, Number(p.default)])),
    def: clone({ name: def.name, type: def.type, params: def.params, code: def.code }),
  };
}

export function externalInstance(entry) {
  return {
    id: uid('plg'),
    kind: 'external',
    name: entry.name,
    source: entry.source,
    url: entry.url || null,
    assetId: entry.assetId || null,
    format: entry.format,
    instrument: !!entry.instrument,
    info: entry.info || [],
    enabled: true,
    mix: 1,
    params: Object.fromEntries((entry.info || []).map((p) => [p.id, p.default])),
  };
}

export function bridgeInstance() {
  return {
    id: uid('plg'),
    kind: 'bridge',
    name: 'Send/Return & MIDI Bridge',
    enabled: true,
    params: { dry: 1, send: 1, ret: 1 },
    bridge: { outputDeviceId: '', inputDeviceId: '', midiOutputId: '', midiChannel: 1, clock: false },
  };
}

export const isInstrumentPlugin = (inst) => (inst.kind === 'custom' ? inst.def.type === 'instrument' : inst.kind === 'external' ? !!inst.instrument : false);
