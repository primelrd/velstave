// Reference recordings for lyric-timing tests: speech with known word times
// (Windows' speech synthesiser), optionally over a music bed, and the measure of
// how far recognised or displayed times are from them.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Speak `textFile` with `voice` into dir/name.wav; returns { wav, words: [{ w, t }] }. */
export function speechReference(dir, name, { voice = '', rate = 0, textFile }) {
  const wav = path.join(dir, `${name}.wav`), json = path.join(dir, `${name}.json`);
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'speech-reference.ps1'), '-Out', wav, '-Json', json, '-Voice', voice, '-Rate', String(rate), '-TextFile', textFile], { stdio: 'ignore' });
  const words = JSON.parse(readFileSync(json, 'utf8').replace(/^﻿/, ''));
  return { wav, words };
}

function readWav16(file) {
  const b = readFileSync(file);
  let off = 12;
  while (b.toString('ascii', off, off + 4) !== 'data') off += 8 + b.readUInt32LE(off + 4);
  const n = b.readUInt32LE(off + 4) / 2;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = b.readInt16LE(off + 8 + i * 2) / 32768;
  return x;
}
function writeWav16(file, x, sr = 16000) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  writeFileSync(file, b);
}

/**
 * The same speech over a song-like bed (sustained chords, kick, hat) `bedDb` below the
 * speech's level, so there is no true silence anywhere, as in a full mix.
 */
export function withMusicBed(wav, out, bedDb = -6) {
  const sr = 16000;
  const v = readWav16(wav);
  let e = 0, m = 0;
  for (const s of v) if (Math.abs(s) > 0.01) { e += s * s; m++; }
  const vRms = Math.sqrt(e / Math.max(1, m));
  const chords = [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 311.1]];
  const bed = new Float32Array(v.length);
  const beat = 60 / 84;
  for (let i = 0; i < v.length; i++) {
    const t = i / sr;
    const c = chords[Math.floor(t / (beat * 4)) % 4];
    let s = c.reduce((a, f) => a + Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t), 0) / 4;
    const kb = t % beat, hb = (t + beat / 2) % beat;
    s += 1.6 * Math.exp(-kb * 18) * Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-kb * 30)) * kb);
    s += 0.25 * Math.exp(-hb * 60) * (Math.sin(i * 12.9898) * 43758.5453 % 1);
    bed[i] = s;
  }
  let be = 0; for (const s of bed) be += s * s;
  const g = (vRms * 10 ** (bedDb / 20)) / Math.sqrt(be / bed.length);
  writeWav16(out, v.map((s, i) => 0.8 * (s + g * bed[i])));
  return out;
}

const norm = (s) => s.toLowerCase().replace(/[^a-z']/g, '');
const stats = (a) => {
  if (!a.length) return { n: 0 };
  const abs = a.map(Math.abs).sort((x, y) => x - y);
  const sorted = [...a].sort((x, y) => x - y);
  return { n: a.length, median: +sorted[a.length >> 1].toFixed(3), medianAbs: +abs[a.length >> 1].toFixed(3), p90Abs: +abs[Math.floor(a.length * 0.9)].toFixed(3), maxAbs: +abs.at(-1).toFixed(3) };
};

/**
 * Compare recognised words (song seconds, `origin` = song time of the recording's start)
 * with the reference: errors overall, in the first/middle/last third, line starts,
 * and the drift (error growth per minute).
 */
export function timingErrors(refWords, lines, origin) {
  const R = refWords.map((r) => ({ w: norm(r.w), t: r.t })).filter((r) => r.w);
  const got = lines.flatMap((l) => (l.words || []).map((w, k) => ({ w: norm(w.w), t: w.t - origin, first: k === 0 })));
  let j = 0;
  const pairs = [];
  for (const g of got) for (let k = j; k < Math.min(R.length, j + 6); k++) if (R[k].w === g.w) { pairs.push({ ref: R[k].t, err: g.t - R[k].t, first: g.first }); j = k + 1; break; }
  const err = pairs.map((p) => p.err);
  const third = Math.floor(err.length / 3);
  const n = pairs.length, mx = pairs.reduce((a, p) => a + p.ref, 0) / n, my = err.reduce((a, b) => a + b, 0) / n;
  const slope = pairs.reduce((a, p) => a + (p.ref - mx) * (p.err - my), 0) / (pairs.reduce((a, p) => a + (p.ref - mx) ** 2, 0) || 1);
  return {
    refWords: R.length, matched: n,
    words: stats(err), lineStarts: stats(pairs.filter((p) => p.first).map((p) => p.err)),
    begin: stats(err.slice(0, third)), middle: stats(err.slice(third, 2 * third)), end: stats(err.slice(2 * third)),
    driftSecondsPerMinute: +(slope * 60).toFixed(4),
  };
}
