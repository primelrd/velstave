// Analyze tab maths on signals whose answers are known.
import assert from 'node:assert/strict';
import { analyzeAudio, integratedLoudness, estimateTempo, estimateKey } from '../src/audio/analyze.js';

const fs = 44100;
const seconds = (s) => new Float32Array(Math.round(s * fs));

// loudness: a 997 Hz sine at 0.1 peak measures about -23 LUFS per channel pair
{
  const x = seconds(5);
  for (let i = 0; i < x.length; i++) x[i] = 0.1 * Math.sin((2 * Math.PI * 997 * i) / fs);
  const lufs = integratedLoudness([x, x], fs);
  assert.ok(Math.abs(lufs - -20) < 0.3, `stereo 997 Hz sine at 0.1 peak should be about -20.0 LUFS, got ${lufs}`);
  const mono = integratedLoudness([x], fs);
  assert.ok(Math.abs(mono - -23) < 0.3, `one channel should be about -23.0 LUFS, got ${mono}`);
  assert.equal(integratedLoudness([seconds(2)], fs), -Infinity, 'silence has no loudness');
}

// tempo: kick-like clicks at 96 and 128 BPM
for (const bpm of [96, 128]) {
  const x = seconds(16);
  const every = (60 / bpm) * fs;
  for (let b = 0; b * every < x.length; b++) {
    const s = Math.round(b * every);
    for (let i = 0; i < 2000 && s + i < x.length; i++) x[s + i] += 0.8 * Math.exp(-i / 300) * Math.sin((2 * Math.PI * 70 * i) / fs);
  }
  const t = estimateTempo([x], fs);
  const ok = [bpm, bpm * 2, bpm / 2].some((v) => Math.abs(t.bpm - v) <= 1);
  assert.ok(ok, `${bpm} BPM clicks estimated at ${t.bpm}`);
  assert.ok(Math.abs(t.bpm - bpm) <= 1, `${bpm} BPM within 60-180 is reported as itself, got ${t.bpm}`);
}

// tempo over a sustained chord (its beating must not read as a pulse)
{
  const x = seconds(12);
  const beat = (60 / 100) * fs;
  for (let i = 0; i < x.length; i++) {
    const t = i / fs, k = i % beat;
    for (const m of [57, 60, 64, 45]) x[i] += 0.06 * Math.sin(2 * Math.PI * 440 * 2 ** ((m - 69) / 12) * t);
    x[i] += 0.6 * Math.exp(-k / 400) * Math.sin(2 * Math.PI * 60 * (k / fs));
  }
  const t = estimateTempo([x], fs);
  assert.ok(Math.abs(t.bpm - 100) <= 1, `100 BPM kicks over an A minor chord estimated at ${t.bpm}`);
}

// key: A minor (Am - F - C - G triads) and C major (C - F - G - C)
const chordSong = (chords) => {
  const x = seconds(chords.length * 2);
  chords.forEach((notes, k) => {
    for (let i = 0; i < 2 * fs; i++) for (const m of notes) x[k * 2 * fs + i] += 0.08 * Math.sin((2 * Math.PI * 440 * 2 ** ((m - 69) / 12) * i) / fs);
  });
  return x;
};
{
  const am = estimateKey([chordSong([[57, 60, 64, 45], [53, 57, 60, 41], [57, 60, 64, 45], [52, 55, 59, 64, 40], [57, 60, 64, 45]])], fs);
  assert.equal(am.key, 'A minor', `A minor progression estimated as ${am.key}`);
  const c = estimateKey([chordSong([[60, 64, 67, 48], [53, 57, 60, 41], [55, 59, 62, 43], [60, 64, 67, 48]])], fs);
  assert.equal(c.key, 'C major', `C major progression estimated as ${c.key}`);
  assert.equal(estimateKey([seconds(1)], fs).key, null, 'silence has no key');
}

// whole report on a stereo signal
{
  const l = seconds(4), r = seconds(4);
  for (let i = 0; i < l.length; i++) { l[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / fs); r[i] = l[i]; }
  const a = analyzeAudio([l, r], fs);
  assert.ok(a.stereo.correlation > 0.99 && a.stereo.sideToMidDb < -60, 'identical channels are mono-compatible');
  assert.ok(Math.abs(a.peakDb - -14) < 0.2, `peak ${a.peakDb}`);
  assert.equal(a.seconds, 4);
}
console.log('Analyze checks passed: BS.1770 loudness (-23.0 / -20.0 LUFS references), tempo 96/128 BPM, keys A minor / C major, stereo and peak.');

// spectrum: a 1 kHz tone has its centre of energy at 1 kHz and sits in the "mids" band
{
  const { spectralProfile } = await import('../src/audio/analyze.js');
  const fs = 44100, x = Float32Array.from({ length: fs * 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / fs));
  const sp = spectralProfile([x], fs);
  if (Math.abs(sp.centroidHz - 1000) > 40) throw new Error(`centroid of 1 kHz read as ${sp.centroidHz}`);
  if (sp.bands.find((b) => b.name === 'mids').share < 0.95) throw new Error(`1 kHz not in mids: ${JSON.stringify(sp.bands)}`);
  console.log(`Spectrum check passed: centroid ${sp.centroidHz} Hz.`);
}
