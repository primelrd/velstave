// Keep the original destination for each pressed key even when the selection,
// octave or React render changes before its note-off arrives.
export class HeldNotes {
  constructor(engine) {
    this.engine = engine;
    this.notes = new Map();
  }

  press(key, track, pitch, velocity = 0.85) {
    if (this.notes.has(key)) return;
    this.notes.set(key, { track, pitch });
    this.engine.noteOn(track, pitch, velocity);
  }

  release(key) {
    const note = this.notes.get(key);
    if (!note) return;
    this.notes.delete(key);
    this.engine.noteOff(note.track, note.pitch);
  }

  releaseAll() {
    for (const key of [...this.notes.keys()]) this.release(key);
  }
}
