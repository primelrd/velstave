// A tiny shared audio context for sound previews on the marketing pages.
import { drumHit, synthVoice, DEFAULT_KIT, SYNTH_PRESETS } from '../audio/instruments.js';

let ctx = null;
function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function previewDrums(rows) {
  const c = getCtx();
  const t = c.currentTime + 0.05;
  rows.forEach(([row, step]) => drumHit(c, c.destination, row, t + step * 0.13, DEFAULT_KIT));
}

export function previewSynth(name, notes) {
  const c = getCtx();
  const t = c.currentTime + 0.05;
  const preset = SYNTH_PRESETS[name];
  notes.forEach(([pitch, at, len]) => synthVoice(c, c.destination, preset, pitch, t + at, 0.8, len));
}
