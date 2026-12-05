// Browser side of scripts/mix-report.cjs: renders a .velstave project with the
// studio's own offline renderer, the whole mix and each track solo, 12 dB down so
// the master limiter stays out of the measurement, and reports levels.
import { unpackProject } from '../src/studio/projectFile.js';
import { renderProject } from '../src/audio/render.js';

const PAD_DB = 12;
const db = (v) => (v > 1e-9 ? 20 * Math.log10(v) : -120);

function stats(buffer, from = 0, to = buffer.duration) {
  const a = Math.floor(from * buffer.sampleRate);
  const b = Math.min(buffer.length, Math.floor(to * buffer.sampleRate));
  let peak = 0;
  let sum = 0;
  let side = 0;
  let mid = 0;
  const L = buffer.getChannelData(0);
  const R = buffer.getChannelData(1);
  for (let i = a; i < b; i++) {
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    sum += (L[i] * L[i] + R[i] * R[i]) / 2;
    mid += ((L[i] + R[i]) / 2) ** 2;
    side += ((L[i] - R[i]) / 2) ** 2;
  }
  const n = Math.max(1, b - a);
  return { peakDb: +(db(peak) + PAD_DB).toFixed(1), rmsDb: +(db(Math.sqrt(sum / n)) + PAD_DB).toFixed(1), sideMidDb: +(10 * Math.log10((side + 1e-12) / (mid + 1e-12))).toFixed(1) };
}

/** Energy below 150 Hz as a share of the total, from a crude one-pole split. */
function lowShare(buffer) {
  const L = buffer.getChannelData(0);
  const k = 1 - Math.exp((-2 * Math.PI * 150) / buffer.sampleRate);
  let lp = 0;
  let low = 0;
  let all = 0;
  for (let i = 0; i < L.length; i++) {
    lp += k * (L[i] - lp);
    low += lp * lp;
    all += L[i] * L[i];
  }
  return +(low / Math.max(1e-12, all)).toFixed(2);
}

/** Diagnose one track: per-second DC (mean) and RMS, with each drum row alone. */
export async function probe(url, trackName, seconds = 12) {
  const file = unpackProject(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  const decoder = new OfflineAudioContext(2, 1, 44100);
  const buffers = new Map();
  for (const f of file.files) if (f.kind === 'audio') buffers.set(f.id, await decoder.decodeAudioData(await f.blob.arrayBuffer()));
  const out = {};
  const base = file.project;
  const track = base.tracks.find((t) => t.name === trackName);
  const variants = { all: null, ...(track.type === 'drums' ? Object.fromEntries(Object.keys(track.kit.rows || { kick: 1, snare: 1, hat: 1, openhat: 1, clap: 1, perc: 1 }).map((r) => [r, r])) : {}), noFx: 'nofx' };
  for (const [name, row] of Object.entries(variants)) {
    const p = structuredClone(base);
    p.tracks.forEach((x) => (x.solo = x.name === trackName));
    const t = p.tracks.find((x) => x.name === trackName);
    if (row === 'nofx') for (const k of Object.keys(t.fx)) t.fx[k].on = false;
    else if (row) for (const r of Object.keys(t.kit.rows)) t.kit.rows[r].solo = r === row;
    const buf = await renderProject(p, buffers, { sampleRate: 16000, tailSeconds: 0, masterVolume: 10 ** (-PAD_DB / 20), range: { start: 0, end: seconds / (60 / p.bpm) } });
    const L = buf.getChannelData(0);
    const per = [];
    for (let s = 0; s < seconds; s++) {
      let sum = 0;
      let sq = 0;
      const a = s * buf.sampleRate;
      const b = Math.min(L.length, a + buf.sampleRate);
      for (let i = a; i < b; i++) { sum += L[i]; sq += L[i] * L[i]; }
      per.push(`${(db(Math.abs(sum / (b - a))) + PAD_DB).toFixed(0)}/${(db(Math.sqrt(sq / (b - a))) + PAD_DB).toFixed(0)}`);
    }
    out[name] = per.join(' ');
  }
  return out;
}

export async function analyse(url, sections) {
  console.log('fetching', url);
  const file = unpackProject(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  const { project } = file;
  const decoder = new OfflineAudioContext(2, 1, 44100);
  const buffers = new Map();
  for (const f of file.files) if (f.kind === 'audio') buffers.set(f.id, await decoder.decodeAudioData(await f.blob.arrayBuffer()));
  const scale = 10 ** (-PAD_DB / 20);
  // solo tracks render at a lower rate: enough for relative levels, much faster
  const render = (p, sampleRate = 44100) => renderProject(p, buffers, { sampleRate, tailSeconds: 5, masterVolume: (project.masterVolume ?? 0.9) * scale });
  console.log('decoded', buffers.size, 'sounds; rendering the mix');
  const mix = await render(project);
  console.log('mix rendered', mix.duration.toFixed(1), 's');
  const report = { title: project.name, seconds: +mix.duration.toFixed(1), masterVolume: project.masterVolume, mixBeforeLimiter: { ...stats(mix), lowShare: lowShare(mix) }, sections: {}, tracks: {} };
  for (const [name, [a, b]] of Object.entries(sections)) report.sections[name] = stats(mix, a, b);
  for (const t of project.tracks) {
    const solo = structuredClone(project);
    solo.tracks.forEach((x) => (x.solo = x.id === t.id));
    const t0 = performance.now();
    const buf = await render(solo, 16000);
    console.log('rendered', t.name, Math.round(performance.now() - t0), 'ms');
    const s = stats(buf);
    report.tracks[t.name] = { ...s, lowShare: lowShare(buf), volume: t.volume, sections: Object.fromEntries(Object.entries(sections).map(([n, [a, b]]) => [n, stats(buf, a, b).rmsDb])) };
  }
  return report;
}

/** Phantom-sound check: every track and effect running, no notes or clips. */
export async function idle(url, seconds = 20) {
  const file = unpackProject(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  const p = structuredClone(file.project);
  const plugins = p.tracks.flatMap((t) => (t.plugins || []).map((x) => `${t.name}: ${x.name}`));
  p.tracks.forEach((t) => (t.regions = []));
  const buf = await renderProject(p, new Map(), { sampleRate: 44100, tailSeconds: 0, masterVolume: 1, range: { start: 0, end: seconds / (60 / p.bpm) } });
  let peak = 0;
  let finite = true;
  for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) { if (!Number.isFinite(v)) finite = false; peak = Math.max(peak, Math.abs(v)); }
  return { seconds: buf.duration, tracks: p.tracks.length, plugins, peak, peakDb: peak > 0 ? +db(peak).toFixed(1) : -Infinity, finite };
}
