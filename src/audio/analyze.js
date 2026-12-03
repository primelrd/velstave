// Local audio analysis for the Analyze tab: loudness (ITU-R BS.1770 gated
// integrated loudness), peak, stereo width, tempo and key estimates with a
// confidence figure. Pure functions over Float32Array channels, so they run
// in the app and in plain Node tests. Estimates are estimates: a full mix may
// have no single key or steady tempo, and the confidence says how sure.

const db = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);

function biquad(x, b0, b1, b2, a1, a2) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** K-weighting filters of BS.1770 for any sample rate. */
function kWeight(x, fs) {
  let K = Math.tan((Math.PI * 1681.974450955533) / fs);
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  let Q = 0.7071752369554196;
  let a0 = 1 + K / Q + K * K;
  const pre = biquad(x, (Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  K = Math.tan((Math.PI * 38.13547087602444) / fs);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  return biquad(pre, 1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
}

/** Gated integrated loudness in LUFS (400 ms blocks, 75 % overlap, -70 / -10 LU gates). */
export function integratedLoudness(channels, fs) {
  const weighted = channels.map((c) => kWeight(c, fs));
  const block = Math.round(0.4 * fs);
  const hop = Math.round(0.1 * fs);
  const powers = [];
  for (let s = 0; s + block <= weighted[0].length; s += hop) {
    let sum = 0;
    for (const c of weighted) for (let i = s; i < s + block; i++) sum += c[i] * c[i];
    powers.push(sum / block);
  }
  const loud = (ps) => -0.691 + db(ps.reduce((a, b) => a + b, 0) / ps.length);
  const abs = powers.filter((p) => -0.691 + db(p) > -70);
  if (!abs.length) return -Infinity;
  const rel = loud(abs) - 10;
  const gated = abs.filter((p) => -0.691 + db(p) > rel);
  return gated.length ? loud(gated) : -Infinity;
}

function downsample(channels, fs, target = 11025) {
  const factor = Math.max(1, Math.floor(fs / target));
  const n = Math.floor(channels[0].length / factor);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const c of channels) for (let k = 0; k < factor; k++) s += c[i * factor + k];
    out[i] = s / (factor * channels.length);
  }
  return { data: out, fs: fs / factor };
}

/** Tempo from the autocorrelation of an onset-strength envelope, 60-180 BPM. */
export function estimateTempo(channels, fs) {
  const { data, fs: rate } = downsample(channels, fs);
  const hop = 128;
  // energy over a ~93 ms window (wider than the hop, so steady chords' beating
  // can't alias into a false pulse), from a running sum of squares
  const win = 1024;
  const cum = new Float64Array(data.length + 1);
  for (let i = 0; i < data.length; i++) cum[i + 1] = cum[i] + data[i] * data[i];
  const env = [];
  let prev = 0;
  for (let s = 0; s + hop <= data.length; s += hop) {
    const a = Math.max(0, s + hop - win);
    const e = Math.log1p(((cum[s + hop] - cum[a]) / (s + hop - a)) * 1000);
    env.push(Math.max(0, e - prev));
    prev = e;
  }
  const frameRate = rate / hop;
  const mean = env.reduce((a, b) => a + b, 0) / Math.max(1, env.length);
  const onset = env.map((v) => v - mean);
  let best = null;
  const scores = [];
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * frameRate;
    let sum = 0;
    let n = 0;
    for (let i = 0; i + 2 * lag < onset.length; i++) {
      const a = Math.floor(i + lag), f = i + lag - a;
      const b = Math.floor(i + 2 * lag), g = i + 2 * lag - b;
      sum += onset[i] * ((1 - f) * onset[a] + f * (onset[a + 1] ?? 0)) + 0.5 * onset[i] * ((1 - g) * onset[b] + g * (onset[b + 1] ?? 0));
      n++;
    }
    // half and double tempo line up with the same beats; a gentle prior around
    // 115 BPM picks the reading musicians usually mean
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2);
    const score = n ? (sum / n) * prior : 0;
    scores.push(score);
    if (!best || score > best.score) best = { bpm, score };
  }
  if (!best || best.score <= 0) return { bpm: null, confidence: 0 };
  const sorted = [...scores].sort((a, b) => b - a);
  const median = sorted[Math.floor(sorted.length / 2)];
  const confidence = Math.max(0, Math.min(1, (best.score - median) / (Math.abs(best.score) + 1e-12)));
  return { bpm: best.bpm, confidence: +confidence.toFixed(2) };
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// Krumhansl-Kessler key profiles
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function goertzel(x, start, len, freq, fs) {
  const w = (2 * Math.PI * freq) / fs;
  const c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = start; i < start + len; i++) {
    const s = x[i] + c * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}

function correlate(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0, da = 0, dbb = 0;
  for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; dbb += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * dbb || 1);
}

/** Key from a pitch-class profile (MIDI notes 36-95) matched to major/minor profiles. */
export function estimateKey(channels, fs) {
  const { data, fs: rate } = downsample(channels, fs);
  const win = 2048;
  const chroma = new Array(12).fill(0);
  for (let s = 0; s + win <= data.length; s += win * 2) {
    for (let m = 36; m < 96; m++) chroma[m % 12] += Math.sqrt(goertzel(data, s, win, 440 * 2 ** ((m - 69) / 12), rate));
  }
  if (chroma.every((v) => v === 0)) return { key: null, confidence: 0, chroma };
  const candidates = [];
  for (let root = 0; root < 12; root++) {
    const rot = (p) => p.map((_, i) => p[(i - root + 12) % 12]);
    candidates.push({ root, mode: 'major', r: correlate(chroma, rot(MAJOR)) });
    candidates.push({ root, mode: 'minor', r: correlate(chroma, rot(MINOR)) });
  }
  candidates.sort((a, b) => b.r - a.r);
  const [best, second] = candidates;
  return { key: `${NAMES[best.root]} ${best.mode}`, root: best.root, mode: best.mode, confidence: +Math.max(0, Math.min(1, (best.r - second.r) * 5)).toFixed(2), correlation: +best.r.toFixed(2) };
}

function fftMag(x) {
  const n = x.length, re = Float64Array.from(x), im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  return Array.from({ length: n / 2 }, (_, k) => Math.hypot(re[k], im[k]));
}

/** Average spectrum shape: centroid (brightness) and energy per octave band. */
export function spectralProfile(channels, fs) {
  const N = 2048, L = channels[0];
  const frames = Math.min(48, Math.floor(L.length / N));
  if (!frames) return null;
  const sum = new Float64Array(N / 2);
  const step = Math.floor((L.length - N) / Math.max(1, frames - 1)) || N;
  for (let f = 0; f < frames; f++) {
    const at = f * step;
    const seg = new Float64Array(N);
    for (let i = 0; i < N; i++) seg[i] = channels.reduce((s, c) => s + c[at + i], 0) / channels.length * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fftMag(seg).forEach((m, k) => (sum[k] += m * m));
  }
  let num = 0, den = 0;
  for (let k = 1; k < N / 2; k++) { num += sum[k] * ((k * fs) / N); den += sum[k]; }
  const edges = [20, 60, 250, 500, 2000, 4000, 8000, 20000];
  const names = ['sub', 'bass', 'low mids', 'mids', 'upper mids', 'presence', 'air'];
  const bands = names.map((name, i) => {
    let e = 0;
    for (let k = 1; k < N / 2; k++) { const f = (k * fs) / N; if (f >= edges[i] && f < edges[i + 1]) e += sum[k]; }
    return { name, share: den ? +(e / den).toFixed(3) : 0 };
  });
  return { centroidHz: den ? Math.round(num / den) : 0, bands };
}

/** Everything the Analyze tab shows, from decoded channels. */
export function analyzeAudio(channels, fs) {
  let peak = 0;
  let sum = 0, mid = 0, side = 0, cross = 0, l2 = 0, r2 = 0;
  const L = channels[0];
  const R = channels[1] || channels[0];
  for (let i = 0; i < L.length; i++) {
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    sum += (L[i] * L[i] + R[i] * R[i]) / 2;
    mid += ((L[i] + R[i]) / 2) ** 2;
    side += ((L[i] - R[i]) / 2) ** 2;
    cross += L[i] * R[i]; l2 += L[i] * L[i]; r2 += R[i] * R[i];
  }
  const n = Math.max(1, L.length);
  // energy below 150 Hz and above 4 kHz, from one-pole splits
  const k1 = 1 - Math.exp((-2 * Math.PI * 150) / fs), k2 = 1 - Math.exp((-2 * Math.PI * 4000) / fs);
  let lp = 0, lp2 = 0, lo = 0, hi = 0, all = 0;
  for (let i = 0; i < L.length; i++) {
    lp += k1 * (L[i] - lp); lp2 += k2 * (L[i] - lp2);
    lo += lp * lp; hi += (L[i] - lp2) ** 2; all += L[i] * L[i];
  }
  return {
    seconds: +(L.length / fs).toFixed(2),
    sampleRate: fs,
    channels: channels.length,
    peakDb: +(20 * Math.log10(peak || 1e-12)).toFixed(1),
    rmsDb: +db(sum / n).toFixed(1),
    lufs: +integratedLoudness(channels.length > 1 ? channels.slice(0, 2) : [L], fs).toFixed(1),
    stereo: channels.length < 2 ? 'mono' : { sideToMidDb: +db(side / (mid || 1e-12)).toFixed(1), correlation: +(cross / Math.sqrt(l2 * r2 || 1)).toFixed(2) },
    balance: { low: +(lo / (all || 1)).toFixed(2), high: +(hi / (all || 1)).toFixed(2) },
    tempo: estimateTempo(channels, fs),
    key: estimateKey(channels, fs),
    spectrum: spectralProfile(channels, fs),
  };
}
