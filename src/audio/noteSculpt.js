// Note Sculpt's analysis and rendering: a single voice is followed with the
// pitch engine, cut into notes, and re-synthesised (formants kept) with each
// note's edits: pitch, timing, drift, vibrato, and how notes glide into each
// other. The original recording is never changed; the result is a new take.
import { analysePitch, renderPsola, hzToMidi } from './pitchCore.js';

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** Pitch frames with a slow "centre" line (drift) beside the raw pitch (which also holds vibrato). */
export function pitchFrames(channels, sampleRate) {
  const frames = analysePitch(channels, sampleRate).map((f) => ({ t: f.t, midi: f.hz > 0 ? hzToMidi(f.hz) : null, rms: f.rms }));
  // centre line: ~150 ms moving average within each voiced stretch
  const half = 13;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].midi == null) continue;
    let s = 0, n = 0;
    for (let k = Math.max(0, i - half); k <= Math.min(frames.length - 1, i + half); k++) {
      if (frames[k].midi == null || Math.abs(frames[k].midi - frames[i].midi) > 1.5) continue;
      s += frames[k].midi;
      n++;
    }
    frames[i].centre = s / n;
  }
  return frames;
}

/** Cut the pitch track into notes: voiced stretches, split where the sung note changes. */
export function findNotes(frames, { minSeconds = 0.06 } = {}) {
  const notes = [];
  let cur = null;
  const close = () => {
    if (cur && cur.t1 - cur.t0 >= minSeconds) {
      const mids = cur.frames.map((f) => f.midi);
      const m = median(mids);
      const centres = cur.frames.map((f) => f.centre ?? f.midi);
      notes.push({
        id: `sn_${notes.length}_${Math.round(cur.t0 * 1000)}`,
        t0: cur.t0,
        t1: cur.t1,
        midi: m,
        driftCents: Math.round((Math.max(...centres) - Math.min(...centres)) * 100),
      });
    }
    cur = null;
  };
  let run = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.midi == null) { close(); run = 0; continue; }
    if (!cur) { cur = { t0: f.t, t1: f.t, frames: [f], ref: f.centre ?? f.midi }; continue; }
    const c = f.centre ?? f.midi;
    // a new note when the centre stays more than ~0.7 semitone away for 4 frames
    if (Math.abs(c - cur.ref) > 0.7) run++;
    else run = 0;
    if (run >= 4) {
      const moved = cur.frames.splice(cur.frames.length - 3, 3);
      cur.t1 = cur.frames[cur.frames.length - 1]?.t ?? cur.t0;
      close();
      cur = { t0: moved[0].t, t1: f.t, frames: [...moved, f], ref: c };
      run = 0;
      continue;
    }
    cur.frames.push(f);
    cur.t1 = f.t;
    cur.ref += (c - cur.ref) * 0.05;
  }
  close();
  return notes;
}

/** Output time -> source time for notes moved in time (anchors keep every note's length). */
export function timeMap(notes, duration) {
  const anchors = [[0, 0]];
  for (const n of [...notes].sort((a, b) => a.t0 - b.t0)) {
    const d = n.timeShift || 0;
    if (!d) continue;
    anchors.push([n.t0 + d, n.t0], [n.t1 + d, n.t1]);
  }
  anchors.push([duration, duration]);
  anchors.sort((a, b) => a[0] - b[0]);
  return (s) => {
    let i = 1;
    while (i < anchors.length - 1 && anchors[i][0] < s) i++;
    const [o0, s0] = anchors[i - 1];
    const [o1, s1] = anchors[i];
    if (o1 <= o0) return s1;
    return s0 + ((s - o0) * (s1 - s0)) / (o1 - o0);
  };
}

/**
 * Re-synthesise a take with note edits. Each note may carry:
 * shift (semitones), drift (0 = flatten slow drift, 1 = keep), vibrato (0 = remove,
 * 1 = keep, 2 = double) and timeShift (seconds). `transition` (seconds) is how
 * long pitch changes take at note joins.
 */
export function renderSculpt(channels, sampleRate, frames, notes, { transition = 0.06 } = {}) {
  const sorted = [...notes].sort((a, b) => a.t0 - b.t0);
  const frameAt = (t) => frames[Math.max(0, Math.min(frames.length - 1, Math.round((t - frames[0].t) / ((frames[1]?.t ?? frames[0].t + 0.005) - frames[0].t))))];
  const noteAt = (t) => sorted.find((n) => t >= n.t0 - 0.02 && t <= n.t1 + 0.02);
  // a note's wanted pitch at time t (semitones), gliding over `transition` from the previous note
  const shiftAt = (n, t) => {
    const i = sorted.indexOf(n);
    const prev = sorted[i - 1];
    const s = n.shift || 0;
    if (prev && n.t0 - prev.t1 < 0.08 && t < n.t0 + transition) {
      const x = Math.max(0, Math.min(1, (t - n.t0) / Math.max(0.001, transition)));
      return (prev.shift || 0) + (s - (prev.shift || 0)) * (x * x * (3 - 2 * x));
    }
    return s;
  };
  const control = (t, f0) => {
    const n = noteAt(t);
    if (!n) return { ratio: 1, formant: 1 };
    const midi = hzToMidi(f0);
    const fr = frameAt(t);
    const centre = fr?.centre ?? midi;
    const drift = centre - n.midi;
    const vib = midi - centre;
    const want = n.midi + shiftAt(n, t) + drift * (n.drift ?? 1) + vib * (n.vibrato ?? 1);
    return { ratio: 2 ** ((want - midi) / 12), formant: 1 };
  };
  const moved = sorted.some((n) => n.timeShift);
  const maxShift = Math.max(0, ...sorted.map((n) => Math.abs(n.timeShift || 0)));
  const duration = channels[0].length / sampleRate;
  return renderPsola(channels, sampleRate, { control, srcTime: moved ? timeMap(sorted, duration) : undefined, maxShift: maxShift + 0.05 });
}

/** The median pitch and drift of the frames between t0 and t1 (null when none are voiced). */
function measure(frames, t0, t1) {
  const fs = (frames || []).filter((f) => f.t >= t0 && f.t <= t1 && f.midi != null);
  if (!fs.length) return null;
  const centres = fs.map((f) => f.centre ?? f.midi);
  return { midi: median(fs.map((f) => f.midi)), driftCents: Math.round((Math.max(...centres) - Math.min(...centres)) * 100) };
}

/**
 * Cut one note in two at time `at` (seconds in the original take). Both halves
 * keep the note's edits; each gets its own measured pitch. Returns the new list,
 * or null when `at` is too close to an end (each half needs 30 ms).
 */
export function splitNote(notes, id, at, frames, makeId = (k) => `${id}_${k}`) {
  const n = notes.find((q) => q.id === id);
  if (!n || at < n.t0 + 0.03 || at > n.t1 - 0.03) return null;
  const half = (t0, t1, k) => ({ ...n, id: makeId(k), t0, t1, ...(measure(frames, t0, t1) || { midi: n.midi, driftCents: n.driftCents }) });
  const out = [];
  for (const q of notes) if (q.id === id) out.push(half(n.t0, at, 'a'), half(at, n.t1, 'b')); else out.push(q);
  return out;
}

/**
 * Join a note with the one right after it in time. The joined note spans both,
 * keeps the first note's edits and is measured again. Returns the new list, or
 * null when there is no next note.
 */
export function mergeWithNext(notes, id, frames) {
  const sorted = [...notes].sort((a, b) => a.t0 - b.t0);
  const i = sorted.findIndex((q) => q.id === id);
  const a = sorted[i];
  const b = sorted[i + 1];
  if (!a || !b) return null;
  const joined = { ...a, t1: b.t1, ...(measure(frames, a.t0, b.t1) || { midi: (a.midi * (a.t1 - a.t0) + b.midi * (b.t1 - b.t0)) / (b.t1 - a.t0 - (b.t0 - a.t1)), driftCents: Math.max(a.driftCents || 0, b.driftCents || 0) }) };
  return notes.filter((q) => q.id !== b.id).map((q) => (q.id === a.id ? joined : q));
}
