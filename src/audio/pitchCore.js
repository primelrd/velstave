// Velstave's own pitch engine: YIN pitch detection and pitch-synchronous
// overlap-add resynthesis (TD-PSOLA). One copy of this code runs everywhere:
// the Pitch Glide / Voice Motion / Pitch Shifter / Formant Shifter worklets are
// built from these functions' source text, Note Sculpt renders offline with the
// same class, and the Node tests import it directly.
//
// How it works (textbook techniques, independently written):
// - The voice is followed with YIN (de Cheveigné & Kawahara, 2002) on a 4x
//   decimated copy, then refined at full rate with a parabolic fit.
// - Analysis marks are placed one pitch period apart on the waveform peaks.
// - Each output grain is two periods of the input around the nearest analysis
//   mark, Hann-windowed, and laid down at the NEW period spacing. Moving grains
//   changes the pitch but keeps each grain's spectral envelope, so the voice's
//   formants (its character) stay put. Reading a grain faster or slower moves
//   the formants on purpose (the formant control).
// - Unvoiced sound (breaths, "s", silence) is copied through unchanged.
// - A running window sum normalises the overlap, so the level stays the same.
// Monophonic material only: chords have no single period to follow.

// (the class below repeats these numbers as literals: its source text is sent to
// the audio thread on its own, where these module constants don't exist)
export const MIN_HZ = 75;
export const MAX_HZ = 1000;
/** Fixed processing delay in seconds (reported to the mixer for compensation). */
export const PSOLA_LATENCY = 0.06;

export class Psola {
  constructor(sr, channels = 2, options = {}) {
    this.sr = sr;
    this.ch = channels;
    this.dec = sr >= 32000 ? 4 : 2;
    this.minLag = Math.max(2, Math.floor(sr / this.dec / 1000)); // MAX_HZ
    this.maxLag = Math.ceil(sr / this.dec / 75); // MIN_HZ
    this.W = Math.max(160, this.maxLag);
    this.hop = 256;
    this.U = Math.round(sr * 0.005); // grain spacing for unvoiced sound
    this.D = options.latency ?? Math.ceil(0.06 * sr); // PSOLA_LATENCY
    const need = this.D + 4 * Math.ceil(sr / 75) + 4096 + (options.extra || 0);
    let size = 1;
    // a bad size request (not a finite number) gets the default buffer, never an endless doubling
    const want = Number.isFinite(need) ? Math.min(need, 1 << 24) : 1 << 16;
    while (size < want) size *= 2;
    this.N = size;
    this.mask = size - 1;
    this.inp = Array.from({ length: channels }, () => new Float32Array(size));
    this.mono = new Float32Array(size);
    this.acc = Array.from({ length: channels }, () => new Float32Array(size));
    this.wsum = new Float32Array(size);
    this.dmask = 4095;
    this.dh = new Float32Array(4096);
    this.dn = 0;
    this.dsum = 0;
    this.yd = new Float32Array(this.maxLag + 2);
    this.rv = new Float64Array(2 * this.dec + 3);
    this.n = 0; // input samples written
    this.o = 0; // output samples emitted
    // pitch detections: centre time, period (0 = unvoiced), level
    this.detT = new Float64Array(256);
    this.detP = new Float32Array(256);
    this.detR = new Float32Array(256);
    this.detC = new Float32Array(256);
    this.detN = 0;
    // analysis marks
    this.mT = new Float64Array(4096);
    this.mP = new Float32Array(4096);
    this.mN = 0;
    this.mi = 0;
    this.nextA = 0;
    this.nextS = 0;
    this.grain = null;
    this.control = null; // (markTime, period, synthTime) => { ratio, formant }
    this.srcTime = null; // (synthTime) => input time (Note Sculpt's timing map)
  }

  /** Push one block of input (arrays per channel, missing channels copy the first). */
  write(block, len) {
    const dec = this.dec;
    for (let i = 0; i < len; i++) {
      const at = this.n & this.mask;
      let m = 0;
      for (let c = 0; c < this.ch; c++) {
        const src = block[c] || block[0];
        const v = src ? src[i] : 0;
        this.inp[c][at] = v;
        m += v;
      }
      m /= this.ch;
      this.mono[at] = m;
      this.dsum += m;
      this.n++;
      if (this.n % dec === 0) {
        this.dh[this.dn & this.dmask] = this.dsum / dec;
        this.dn++;
        this.dsum = 0;
      }
      if (this.n % this.hop === 0) this.detect();
    }
  }

  /** YIN on the decimated signal, refined at full rate. */
  detect() {
    const W = this.W;
    const maxLag = this.maxLag;
    const dec = this.dec;
    const span = W + maxLag;
    if (this.dn < span) return;
    const start = this.dn - span;
    const dh = this.dh;
    const dm = this.dmask;
    let energy = 0;
    for (let j = 0; j < W; j++) energy += dh[(start + j) & dm] ** 2;
    const rms = Math.sqrt(energy / W);
    let period = 0;
    let clarity = 0;
    if (rms > 0.002) {
      const d = this.yd;
      let running = 0;
      let best = -1;
      let bestVal = 1;
      for (let tau = 1; tau <= maxLag + 1; tau++) {
        let s = 0;
        for (let j = 0; j < W; j++) {
          const v = dh[(start + j) & dm] - dh[(start + j + tau) & dm];
          s += v * v;
        }
        running += s;
        d[tau] = running > 0 ? (s * tau) / running : 1;
      }
      for (let tau = this.minLag; tau <= maxLag; tau++) {
        if (d[tau] < 0.15) {
          while (tau + 1 <= maxLag && d[tau + 1] < d[tau]) tau++;
          best = tau;
          bestVal = d[tau];
          break;
        }
        if (d[tau] < bestVal) {
          bestVal = d[tau];
          best = tau;
        }
      }
      if (best > 0 && bestVal < 0.3) {
        // full-rate refinement around the coarse lag
        const coarse = best * dec;
        const end = this.n;
        const Wf = Math.min(1400, Math.max(256, coarse * 2));
        let fBest = coarse;
        let fVal = Infinity;
        const lo = coarse - dec - 1;
        const rv = this.rv;
        for (let L = lo; L <= coarse + dec + 1; L++) {
          let s = Infinity;
          if (L >= 2) {
            s = 0;
            for (let j = 0; j < Wf; j++) {
              const t = end - Wf - L + j;
              const v = this.mono[t & this.mask] - this.mono[(t + L) & this.mask];
              s += v * v;
            }
          }
          rv[L - lo] = s;
          if (s < fVal) {
            fVal = s;
            fBest = L;
          }
        }
        const a = fBest - 1 >= lo ? rv[fBest - 1 - lo] : Infinity;
        const c = fBest + 1 <= coarse + dec + 1 ? rv[fBest + 1 - lo] : Infinity;
        let delta = 0;
        if (Number.isFinite(a) && Number.isFinite(c)) {
          const den = a - 2 * fVal + c;
          if (den > 0) delta = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
        }
        period = fBest + delta;
        clarity = 1 - bestVal;
      }
    }
    const k = this.detN & 255;
    this.detT[k] = this.n - (span * dec) / 2;
    this.detP[k] = period;
    this.detR[k] = rms;
    this.detC[k] = clarity;
    this.detN++;
    this.onDetect?.(this.detT[k], period, rms, clarity);
  }

  /** The detection nearest to input time t: { period, rms }. */
  pitchAt(t) {
    const count = Math.min(this.detN, 256);
    if (!count) return { period: 0, rms: 0 };
    // detections are evenly spaced; step back from the newest
    let k = this.detN - 1;
    for (let i = 0; i < count - 1; i++) {
      const prev = (k - 1) & 255;
      if (Math.abs(this.detT[prev] - t) < Math.abs(this.detT[k & 255] - t)) k--;
      else break;
    }
    return { period: this.detP[k & 255], rms: this.detR[k & 255] };
  }

  /** Lay analysis marks up to what the input allows. */
  analyse() {
    const mask = this.mask;
    // marks follow the pitch track, which runs a little behind the newest input
    const known = this.detN ? this.detT[(this.detN - 1) & 255] + this.hop : 0;
    for (;;) {
      if (this.nextA > known) break;
      const { period } = this.pitchAt(this.nextA);
      const P = period > 0 ? period : this.U;
      if (this.nextA + P * 0.5 + 2 >= this.n) break;
      let a = this.nextA;
      if (period > 0) {
        // snap to the waveform peak within a quarter period: grains line up period after period
        const r = Math.floor(P / 4);
        let best = a;
        let bv = -Infinity;
        for (let t = Math.round(a) - r; t <= Math.round(a) + r; t++) {
          const v = this.mono[t & mask];
          if (v > bv) {
            bv = v;
            best = t;
          }
        }
        a = best;
      }
      // marks must always move forward: when the detected period jumps (noise, a new note),
      // snapping could land before the previous mark, and a backward mark gives grains a
      // negative step, which would make the synthesis loop below run for ever
      if (this.mN > 0) a = Math.max(a, this.mT[(this.mN - 1) & 4095] + 1);
      const k = this.mN & 4095;
      this.mT[k] = a;
      this.mP[k] = period;
      this.mN++;
      this.nextA = Math.max(this.nextA + 1, a + P);
    }
  }

  /** Overlap-add grains so that output up to `oEnd` is complete. */
  synthesise(oEnd) {
    // a hard stop on top of the forward-moving guarantees: one call never makes more grains
    // than a block could need (a stuck loop here would freeze the whole audio thread)
    for (let guard = 0; guard < 4096; guard++) {
      if (!this.grain) {
        let s = this.nextS;
        const src = this.srcTime ? this.srcTime(s) : s;
        // nearest analysis mark to the source time (marks are in time order)
        if (this.mN === 0) return;
        while (this.mi + 1 < this.mN && this.mT[(this.mi + 1) & 4095] <= src) this.mi++;
        while (this.mi > Math.max(0, this.mN - 4000) && this.mT[this.mi & 4095] > src) this.mi--;
        let m = this.mi;
        if (m + 1 < this.mN && Math.abs(this.mT[(m + 1) & 4095] - src) < Math.abs(this.mT[m & 4095] - src)) m++;
        const P = this.mP[m & 4095];
        const lastMark = this.mT[(this.mN - 1) & 4095];
        if (lastMark < src + (P || this.U)) return; // wait for more input
        if (P > 0) {
          const a = this.mT[m & 4095];
          // entering a voiced stretch: start on the mark, so an unshifted voice comes out unchanged
          if (!this.wasVoiced) s += a - src;
          const ctl = this.control ? this.control(a, P, s) : null;
          // anything not a usable number falls back to "unchanged" (never a stuck loop)
          const ratio = ctl && ctl.ratio > 0 ? Math.max(0.5, Math.min(2, ctl.ratio)) : 1;
          const formant = ctl && ctl.formant > 0 ? Math.max(0.7, Math.min(1.42, ctl.formant)) : 1;
          // the analysis marks' own spacing, squeezed or stretched by the ratio
          const raw = m + 1 < this.mN && this.mP[(m + 1) & 4095] > 0 ? this.mT[(m + 1) & 4095] - a : P;
          const spacing = raw > 0 ? raw : P;
          const step = Math.max(1, spacing / ratio);
          this.grain = { s, a, H: Math.round(Math.max(P, 0.75 * step)), phi: formant, step };
          this.wasVoiced = true;
        } else {
          // unvoiced: copy the input around the source time itself
          this.grain = { s, a: src, H: this.U, phi: 1, step: Math.max(1, this.U) };
          this.wasVoiced = false;
        }
      }
      const g = this.grain;
      if (Math.round(g.s) - g.H > oEnd) return;
      const S = Math.round(g.s);
      const H = g.H;
      const newest = this.n - 1;
      for (let j = -H; j < H; j++) {
        const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / H);
        const x = Math.min(newest, g.a + j * g.phi);
        const xi = Math.floor(x);
        const f = x - xi;
        const at = (S + j) & this.mask;
        for (let c = 0; c < this.ch; c++) {
          const line = this.inp[c];
          const v = line[xi & this.mask] * (1 - f) + line[(xi + 1) & this.mask] * f;
          this.acc[c][at] += w * v;
        }
        this.wsum[at] += w;
      }
      this.nextS = g.s + g.step;
      this.grain = null;
    }
  }

  /** Emit `len` output samples into `out` (arrays per channel). */
  read(out, len) {
    this.analyse();
    this.synthesise(this.o + len - 1);
    for (let i = 0; i < len; i++) {
      const t = this.o;
      const at = t & this.mask;
      const w = this.wsum[at];
      for (let c = 0; c < out.length; c++) {
        const cc = Math.min(c, this.ch - 1);
        out[c][i] = t < 0 || w < 1e-6 ? 0 : this.acc[cc][at] / w;
      }
      for (let c = 0; c < this.ch; c++) this.acc[c][at] = 0;
      this.wsum[at] = 0;
      this.o++;
    }
  }

  /** The dry input, delayed to line up with the output (for wet/dry mixing). */
  dry(c, i, len) {
    const t = this.o - len + i;
    return t < 0 ? 0 : this.inp[Math.min(c, this.ch - 1)][t & this.mask];
  }
}

/** Starts the output `D` samples late; this aligns it (o counts from -D). */
export function primeLatency(p) {
  p.o = -p.D;
}

// ---------- musical helpers ----------
export const SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
};
export const SCALE_NAMES = Object.keys(SCALES);
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Nearest note of the scale (root 0..11, scale index into SCALE_NAMES) to a MIDI pitch. */
export function nearestScaleNote(midi, root, scaleIndex) {
  const steps = SCALES[SCALE_NAMES[scaleIndex]] || SCALES.chromatic;
  let best = Math.round(midi);
  let dist = Infinity;
  for (let n = Math.floor(midi) - 3; n <= Math.ceil(midi) + 3; n++) {
    const pc = (((n - root) % 12) + 12) % 12;
    if (steps.includes(pc) && Math.abs(n - midi) < dist) {
      dist = Math.abs(n - midi);
      best = n;
    }
  }
  return best;
}

export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);

// ---------- offline helpers (Note Sculpt, tests) ----------
/** Pitch track of a whole buffer: frames { t (s), hz (0 = unvoiced), rms, clarity }. */
export function analysePitch(channels, sr) {
  const p = new Psola(sr, 1, { latency: 0 });
  const frames = [];
  p.onDetect = (t, period, rms, clarity) => frames.push({ t: t / sr, hz: period > 0 ? sr / period : 0, rms, clarity });
  const mono = channels.length > 1 ? channels[0].map((v, i) => (v + channels[1][i]) / 2) : channels[0];
  for (let i = 0; i < mono.length; i += 128) p.write([mono.subarray(i, Math.min(mono.length, i + 128))], Math.min(128, mono.length - i));
  return frames;
}

/**
 * Re-synthesise a whole buffer. `control(t, f0)` gets the input time (seconds)
 * and detected frequency of each pitch grain and returns { ratio, formant };
 * `srcTime(t)` (optional) maps output time to input time for timing edits, as
 * long as it stays within `maxShift` seconds.
 */
export function renderPsola(channels, sr, { control, srcTime, maxShift = 0 } = {}) {
  const extra = Math.ceil(maxShift * sr);
  const p = new Psola(sr, channels.length, { latency: Math.ceil(PSOLA_LATENCY * sr) + extra, extra: extra * 2 });
  primeLatency(p);
  if (control) p.control = (t, P, s) => control(t / sr, sr / P, s / sr);
  if (srcTime) p.srcTime = (s) => srcTime(s / sr) * sr;
  const len = channels[0].length;
  const out = channels.map(() => new Float32Array(len));
  const block = 128;
  const tmp = channels.map(() => new Float32Array(block));
  const zero = channels.map(() => new Float32Array(block));
  const pad = channels.map(() => new Float32Array(block));
  for (let i = 0; i < len + p.D; i += block) {
    const n = Math.min(block, len + p.D - i);
    if (i + n <= len) p.write(channels.map((c) => c.subarray(i, i + n)), n);
    else if (i < len) {
      channels.forEach((c, k) => { pad[k].fill(0); pad[k].set(c.subarray(i, len)); });
      p.write(pad, n);
    } else p.write(zero, n);
    p.read(tmp, n);
    const at = i - p.D;
    for (let k = 0; k < n; k++) {
      const t = at + k;
      if (t >= 0 && t < len) for (let c = 0; c < out.length; c++) out[c][t] = tmp[c][k];
    }
  }
  return out;
}
