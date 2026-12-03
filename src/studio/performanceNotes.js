// Shared musical input rules for typing keys, MIDI and the visual keyboard.
// A key owns its original pitches until release, even if settings change.
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
};
export const CHORDS = { off: [0], major: [0, 4, 7], minor: [0, 3, 7], fifth: [0, 7] };

// Typing, MIDI and the visual keys have independent input lifetimes, but they
// address the same engine voices. A note must survive until every input lets go.
const engineOwners = new WeakMap();

export function performancePitches(pitch, settings = {}) {
  const scale = SCALES[settings.scale];
  const root = Number(settings.root) || 0;
  const inScale = (n) => !scale || scale.includes(((n - root) % 12 + 12) % 12);
  const lock = (n) => {
    n = Math.max(0, Math.min(127, Math.round(n)));
    if (inScale(n)) return n;
    for (let d = 1; d < 12; d++) {
      if (n + d <= 127 && inScale(n + d)) return n + d;
      if (n - d >= 0 && inScale(n - d)) return n - d;
    }
    return n;
  };
  const base = lock(pitch);
  return [...new Set((CHORDS[settings.chord] || CHORDS.off).map((n) => lock(base + n)))];
}

export class PerformanceNotes {
  constructor(engine, getSettings = () => ({})) {
    this.engine = engine;
    this.getSettings = getSettings;
    this.notes = new Map();
    this.deferred = new Map();
    this.sustainSources = new Set();
    this.counts = new Map();
    if (!engineOwners.has(engine)) engineOwners.set(engine, new Map());
    this.owners = engineOwners.get(engine);
  }

  press(key, track, pitch, velocity) {
    if (this.notes.has(key)) return;
    // Repeated strikes under the pedal retrigger rather than accumulate voices.
    const previous = this.deferred.get(key);
    if (previous) { this.stop(previous); this.deferred.delete(key); }
    const settings = this.getSettings() || {};
    const pitches = performancePitches(pitch, settings);
    const note = { track, pitch, pitches };
    const level = Math.max(0.01, Math.min(1, velocity ?? settings.velocity ?? 0.85));
    this.notes.set(key, note);
    for (const p of pitches) {
      const id = `${track.id}:${p}`;
      const count = this.counts.get(id) || 0;
      this.counts.set(id, count + 1);
      const owners = this.owners.get(id) || 0;
      this.owners.set(id, owners + 1);
      if (!owners) this.engine.noteOn(track, p, level);
    }
  }

  stop(note) {
    for (const pitch of note.pitches) {
      const id = `${note.track.id}:${pitch}`;
      const count = (this.counts.get(id) || 1) - 1;
      if (count > 0) this.counts.set(id, count);
      else this.counts.delete(id);
      const owners = (this.owners.get(id) || 1) - 1;
      if (owners > 0) this.owners.set(id, owners);
      else { this.owners.delete(id); this.engine.noteOff(note.track, pitch); }
    }
  }

  release(key) {
    const note = this.notes.get(key);
    if (!note) return;
    this.notes.delete(key);
    if (this.sustainSources.size) this.deferred.set(key, note);
    else this.stop(note);
  }

  setSustain(on, source = 'default') {
    if (on) this.sustainSources.add(source);
    else this.sustainSources.delete(source);
    if (!this.sustainSources.size) {
      for (const note of this.deferred.values()) this.stop(note);
      this.deferred.clear();
    }
  }

  releaseAll() {
    for (const note of this.notes.values()) this.stop(note);
    for (const note of this.deferred.values()) this.stop(note);
    this.notes.clear();
    this.deferred.clear();
    this.sustainSources.clear();
  }
}
