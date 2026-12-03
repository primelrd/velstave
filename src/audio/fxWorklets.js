// Audio-thread code for Velstave's effect collection. Every processor is
// independently written from standard techniques (feedback delay networks,
// modulated delay lines, all-pass phasers, wave shapers, envelope followers,
// STFT spectral gating, look-ahead limiting, BS.1770 metering). Silence in
// gives silence out; each reports what it is doing for its editor.

/**
 * First-order early reflections of a rectangular room, seen from a listener near
 * the back wall: [{ delay (s), gain, pan (-1..1), wall }]. Shared by the reverb
 * and the editor that draws the rays, so the picture is the sound.
 */
export function earlyReflections(srcX, srcY, size, kind) {
  const w = kind === 1 ? 18 + size * 30 : kind === 2 ? 2 + size * 3 : 4 + size * 14; // metres
  const d = w * (kind === 2 ? 0.5 : 0.75);
  const lx = 0.5 * w, ly = 0.8 * d;
  const sx = Math.max(0.05, Math.min(0.95, srcX)) * w, sy = Math.max(0.05, Math.min(0.95, srcY)) * d;
  const images = [
    ['left', -sx, sy], ['right', 2 * w - sx, sy], ['front', sx, -sy], ['back', sx, 2 * d - sy],
  ];
  const direct = Math.hypot(sx - lx, sy - ly);
  const out = [];
  for (const [wall, ix, iy] of images) {
    const dist = Math.hypot(ix - lx, iy - ly);
    out.push({ wall, delay: (dist - direct) / 343, gain: Math.min(1, 1.6 / Math.max(1, dist)) * 0.85, pan: Math.max(-1, Math.min(1, (ix - lx) / Math.max(1, dist))), ix: ix / w, iy: iy / d });
  }
  // floor and ceiling (3 m high), heard almost straight on
  const h = kind === 2 ? 1 : 3;
  for (const z of [1.2, 2 * h - 1.2]) {
    const dist = Math.hypot(direct, z + 1.2 - (z > h ? 0 : 0));
    out.push({ wall: z > h ? 'ceiling' : 'floor', delay: Math.max(0.0005, (dist - direct) / 343), gain: Math.min(1, 1.6 / Math.max(1, dist)) * 0.6, pan: (sx - lx) / Math.max(1, dist) * 0.5 });
  }
  return out;
}

/** Wave shapers (x -> y) for saturation and clipping, shared with the editor's curve. */
export function shapeSample(x, mode, drive, a, b) {
  if (mode === 0) {
    // tape: asymmetric tanh with a little bias (a), normalised to unity slope at 0
    const k = 1 + drive * 6, bias = a * 0.3;
    const off = Math.tanh(k * bias);
    return (Math.tanh(k * (x + bias)) - off) / (k * (1 - off * off));
  }
  if (mode === 1) {
    // soft clipper: straight up to the knee, then a smooth bend to the ceiling (a = ceiling, b = softness)
    const c = a, knee = c * (1 - Math.max(0.01, b));
    const ax = Math.abs(x * (1 + drive * 4));
    let y;
    if (ax <= knee) y = ax;
    else { const r = c - knee; y = knee + r * Math.tanh((ax - knee) / Math.max(1e-6, r)); }
    return Math.sign(x) * y;
  }
  return x;
}

const PROCESSORS = `
const earlyReflections = ${String(earlyReflections)};
const shapeSample = ${String(shapeSample)};
const p0 = (p, n) => p[n][0];
function clean(v) { return Math.abs(v) < 1e-20 ? 0 : v; }

// ---------------- reverb: early reflections + diffusers + 8-line FDN ----------------
class VelstaveReverb extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return ['size', 'decay', 'damping', 'predelay', 'diffusion', 'width', 'mix', 'srcX', 'srcY', 'early'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  }
  constructor(o) {
    super();
    this.kind = o.processorOptions?.kind || 0;
    const sr = sampleRate;
    const base = this.kind === 2 ? [449, 563, 677, 787, 883, 997, 1103, 1213] : [1201, 1327, 1451, 1559, 1693, 1801, 1931, 2063];
    this.base = base.map((v) => v * sr / 48000);
    this.lines = this.base.map((v) => new Float32Array(Math.ceil(v * 3.2) + 8));
    this.w = new Int32Array(8);
    this.lp = new Float64Array(8);
    this.pre = [new Float32Array(Math.ceil(sr * 0.5)), new Float32Array(Math.ceil(sr * 0.5))];
    this.pw = 0;
    const ap = this.kind === 2 ? [142, 107, 379, 277, 211, 173] : [142, 107, 379, 277];
    this.ap = ap.map((v) => ({ buf: new Float32Array(Math.ceil(v * sr / 48000)), i: 0 }));
    this.out = 0; this.n = 0; this.size = -1;
  }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    const L = inp[0] || null, R = inp[1] || inp[0] || null;
    const size = p0(p, 'size'), decay = Math.max(0.1, p0(p, 'decay')), damp = Math.max(0, Math.min(0.95, p0(p, 'damping')));
    const scale = this.kind === 1 ? 1.4 + size * 1.8 : this.kind === 2 ? 0.8 + size * 0.8 : 0.4 + size * 1.2;
    const lens = this.base.map((v, i) => Math.min(this.lines[i].length - 2, Math.round(v * scale)));
    const g = lens.map((l) => Math.pow(10, (-3 * l) / (decay * sr)));
    if (size !== this.size || this.srcKey !== p0(p, 'srcX') + ':' + p0(p, 'srcY')) {
      this.size = size; this.srcKey = p0(p, 'srcX') + ':' + p0(p, 'srcY');
      this.er = earlyReflections(p0(p, 'srcX'), p0(p, 'srcY'), size, this.kind).map((r) => ({ ...r, samples: Math.round(r.delay * sr) }));
    }
    // a farther source reaches the room a little later (up to 20 ms on top of the pre-delay)
    const srcY = Math.max(0, Math.min(1, p0(p, 'srcY'))), srcX = Math.max(0, Math.min(1, p0(p, 'srcX')));
    const pre = Math.min(this.pre[0].length - 2, Math.round((p0(p, 'predelay') / 1000 + srcY * 0.02) * sr));
    // and the tail leans toward the side the source is on (equal-power, centre = unchanged)
    const injL = Math.cos(srcX * Math.PI / 2) * Math.SQRT2, injR = Math.sin(srcX * Math.PI / 2) * Math.SQRT2;
    const diff = 0.45 + 0.3 * Math.max(0, Math.min(1, p0(p, 'diffusion')));
    const width = Math.max(0, Math.min(1, p0(p, 'width'))), mix = Math.max(0, Math.min(1, p0(p, 'mix'))), early = Math.max(0, p0(p, 'early'));
    const pl = this.pre[0].length;
    let energy = 0;
    for (let i = 0; i < len; i++) {
      const xl = L ? L[i] : 0, xr = R ? R[i] : 0;
      this.pre[0][this.pw] = xl; this.pre[1][this.pw] = xr;
      const rd = (this.pw - pre + pl) % pl;
      const m = (this.pre[0][rd] + this.pre[1][rd]) * 0.5;
      // early reflections, panned by where each wall is
      let el = 0, er = 0;
      for (const r of this.er) {
        const at = (rd - r.samples + pl * 4) % pl;
        const v = (this.pre[0][at] + this.pre[1][at]) * 0.5 * r.gain;
        el += v * (1 - r.pan) * 0.5; er += v * (1 + r.pan) * 0.5;
      }
      // diffusion: all-passes smear the input into a dense cloud
      let d = m;
      for (const a of this.ap) {
        const z = a.buf[a.i];
        const y = -diff * d + z;
        a.buf[a.i] = d + diff * y;
        a.i = (a.i + 1) % a.buf.length;
        d = y;
      }
      // FDN: read, damp, mix with a Householder matrix, write back with the input
      const outs = [0, 0, 0, 0, 0, 0, 0, 0];
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const line = this.lines[k];
        const v = line[(this.w[k] - lens[k] + line.length) % line.length];
        this.lp[k] = clean(v * (1 - damp) + this.lp[k] * damp);
        outs[k] = this.lp[k] * g[k];
        sum += outs[k];
      }
      const h = (2 / 8) * sum;
      let wl = 0, wr = 0;
      for (let k = 0; k < 8; k++) {
        const line = this.lines[k];
        line[this.w[k]] = clean(outs[k] - h + d * 0.35 * (k & 1 ? injR : injL));
        this.w[k] = (this.w[k] + 1) % line.length;
        if (k & 1) wr += outs[k]; else wl += outs[k];
      }
      wl = wl * 0.5 + el * early; wr = wr * 0.5 + er * early;
      const mid = (wl + wr) * 0.5, side = (wl - wr) * 0.5 * width;
      const yl = mid + side, yr = mid - side;
      out[0][i] = xl * (1 - mix) + yl * mix;
      if (out[1]) out[1][i] = xr * (1 - mix) + yr * mix;
      energy += yl * yl;
      this.pw = (this.pw + 1) % pl;
    }
    if (++this.n >= 8) { this.port.postMessage({ wet: Math.sqrt(energy / len) }); this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-reverb', VelstaveReverb);

// ---------------- echo: stereo / ping-pong / tape ----------------
class VelstaveEcho extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return ['timeL', 'timeR', 'feedback', 'pingpong', 'lowcut', 'highcut', 'wow', 'flutter', 'drive', 'mix'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  }
  constructor(o) {
    super();
    this.tape = o.processorOptions?.kind === 'tape';
    this.buf = [new Float32Array(sampleRate * 2.6), new Float32Array(sampleRate * 2.6)];
    this.w = 0; this.hp = [0, 0]; this.lp = [0, 0]; this.ph = 0; this.ph2 = 0; this.td = [-1, -1];
  }
  read(b, at) {
    const n = b.length; at = ((at % n) + n) % n;
    const i = Math.floor(at), f = at - i;
    return b[i] * (1 - f) + b[(i + 1) % n] * f;
  }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    const L = inp[0] || null, R = inp[1] || inp[0] || null;
    const fb = Math.max(0, Math.min(0.95, p0(p, 'feedback'))), ping = p0(p, 'pingpong') > 0.5, mix = Math.max(0, Math.min(1, p0(p, 'mix')));
    const kh = 1 - Math.exp(-2 * Math.PI * Math.max(20, p0(p, 'highcut')) / sr), kl = 1 - Math.exp(-2 * Math.PI * Math.max(10, p0(p, 'lowcut')) / sr);
    const wow = p0(p, 'wow'), flutter = p0(p, 'flutter'), drive = p0(p, 'drive');
    const target = [p0(p, 'timeL'), p0(p, 'timeR')].map((ms) => Math.max(1, Math.min(2500, ms)) * sr / 1000);
    for (let c = 0; c < 2; c++) if (this.td[c] < 0) this.td[c] = target[c];
    for (let i = 0; i < len; i++) {
      // the delay time glides to a new setting (as tape does) instead of jumping
      for (let c = 0; c < 2; c++) this.td[c] += (target[c] - this.td[c]) * 0.0005;
      let mod = 0;
      if (this.tape) {
        this.ph += 2 * Math.PI * 0.55 / sr; this.ph2 += 2 * Math.PI * 6.3 / sr;
        mod = (Math.sin(this.ph) * wow * 0.004 + Math.sin(this.ph2) * flutter * 0.0004) * sr;
      }
      const x = [L ? L[i] : 0, R ? R[i] : 0];
      const e = [this.read(this.buf[0], this.w - this.td[0] - mod), this.read(this.buf[1], this.w - this.td[1] - mod)];
      for (let c = 0; c < 2; c++) {
        // tone in the loop: each repeat gets darker and thinner
        this.lp[c] += kh * (e[c] - this.lp[c]);
        this.hp[c] += kl * (this.lp[c] - this.hp[c]);
        let v = this.lp[c] - this.hp[c];
        if (this.tape && drive > 0) v = Math.tanh(v * (1 + drive * 3)) / (1 + drive * 3) * (1 + drive);
        e[c] = clean(v);
      }
      const inMono = (x[0] + x[1]) * 0.5;
      if (ping) {
        this.buf[0][this.w] = inMono + e[1] * fb;
        this.buf[1][this.w] = e[0] * fb;
      } else {
        this.buf[0][this.w] = x[0] + e[0] * fb;
        this.buf[1][this.w] = x[1] + e[1] * fb;
      }
      out[0][i] = x[0] * (1 - mix) + e[0] * mix;
      if (out[1]) out[1][i] = x[1] * (1 - mix) + e[1] * mix;
      this.w = (this.w + 1) % this.buf[0].length;
    }
    return true;
  }
}
registerProcessor('slatewave-echo', VelstaveEcho);

// ---------------- modulation: chorus, doubler, flanger, phaser, tremolo, auto-pan ----------------
const MODES = ['chorus', 'doubler', 'flanger', 'phaser', 'tremolo', 'autopan'];
class VelstaveMod extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return ['rate', 'depth', 'feedback', 'delay', 'spread', 'shape', 'mix'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  }
  constructor(o) {
    super();
    this.mode = MODES.indexOf(o.processorOptions?.mode || 'chorus');
    this.buf = [new Float32Array(sampleRate * 0.1), new Float32Array(sampleRate * 0.1)];
    this.w = 0; this.ph = 0; this.ap = [new Float64Array(6), new Float64Array(6)]; this.apx = [new Float64Array(6), new Float64Array(6)];
    this.fbs = [0, 0]; this.walk = [0, 0, 0, 0]; this.seed = 1; this.n = 0;
  }
  rnd() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x7fffffff - 0.5; }
  read(b, at) { const n = b.length; at = ((at % n) + n) % n; const i = Math.floor(at), f = at - i; return b[i] * (1 - f) + b[(i + 1) % n] * f; }
  lfo(ph, shape) { const s = Math.sin(ph); return s * (1 - shape) + (2 / Math.PI) * Math.asin(s) * shape; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    const L = inp[0] || null, R = inp[1] || inp[0] || null;
    const rate = Math.max(0.01, p0(p, 'rate')), depth = Math.max(0, Math.min(1, p0(p, 'depth'))), fb = Math.max(-0.95, Math.min(0.95, p0(p, 'feedback')));
    const base = Math.max(0.1, p0(p, 'delay')), spread = Math.max(0, Math.min(1, p0(p, 'spread'))) * Math.PI, shape = Math.max(0, Math.min(1, p0(p, 'shape'))), mix = Math.max(0, Math.min(1, p0(p, 'mix')));
    const m = this.mode;
    for (let i = 0; i < len; i++) {
      const x = [L ? L[i] : 0, R ? R[i] : 0];
      const y = [x[0], x[1]];
      for (let c = 0; c < 2; c++) {
        const l = this.lfo(this.ph + c * spread, shape);
        if (m === 0) { // chorus: two voices swaying around the base delay
          this.buf[c][this.w] = x[c];
          const d1 = (base + depth * 6 * (0.5 + 0.5 * l)) * sr / 1000;
          const d2 = (base * 1.37 + depth * 6 * (0.5 - 0.5 * l)) * sr / 1000;
          y[c] = x[c] * (1 - mix * 0.5) + (this.read(this.buf[c], this.w - d1) + this.read(this.buf[c], this.w - d2)) * 0.5 * mix;
        } else if (m === 1) { // doubler: slow random drift of delay (and so pitch), like a second take
          this.buf[c][this.w] = x[c];
          this.walk[c] = Math.max(-1, Math.min(1, this.walk[c] + this.rnd() * 0.002 * rate)) * 0.9999;
          const d = (base + (c ? 9 : 0) + depth * 4 * this.walk[c]) * sr / 1000;
          y[c] = x[c] * (1 - mix * 0.5) + this.read(this.buf[c], this.w - d) * mix * 0.7;
        } else if (m === 2) { // flanger: a very short swept delay with feedback
          const d = (0.3 + base * 0.1 + depth * 5 * (0.5 + 0.5 * l)) * sr / 1000;
          const v = this.read(this.buf[c], this.w - d);
          this.buf[c][this.w] = clean(x[c] + v * fb);
          y[c] = x[c] * (1 - mix * 0.5) + v * mix * 0.5;
          y[c] = x[c] * (1 - mix) + (x[c] + v) * 0.5 * mix * 2 * 0.5 + x[c] * mix * 0.5 - x[c] * mix * 0.5;
        } else if (m === 3) { // phaser: six all-pass stages swept between 200 Hz and 4 kHz
          const f = 200 * Math.pow(20, depth * (0.5 + 0.5 * l)) ;
          const t = Math.tan(Math.PI * Math.min(f, sr * 0.45) / sr), a = (t - 1) / (t + 1);
          let v = x[c] + this.fbs[c] * fb;
          for (let k = 0; k < 6; k++) { const yk = a * v + this.apx[c][k] - a * this.ap[c][k]; this.apx[c][k] = v; this.ap[c][k] = clean(yk); v = yk; }
          this.fbs[c] = v;
          y[c] = x[c] * (1 - mix * 0.5) + v * mix * 0.5;
        } else if (m === 4) { // tremolo
          y[c] = x[c] * (1 - depth * (0.5 + 0.5 * l) * mix);
        }
      }
      if (m === 5) { // auto-pan: equal-power position from the LFO
        const pos = this.lfo(this.ph, shape) * depth;
        const mono = (x[0] + x[1]) * 0.5;
        const a = (pos + 1) * Math.PI / 4;
        y[0] = x[0] * (1 - mix) + mono * Math.cos(a) * Math.SQRT2 * mix;
        y[1] = x[1] * (1 - mix) + mono * Math.sin(a) * Math.SQRT2 * mix;
      }
      out[0][i] = y[0];
      if (out[1]) out[1][i] = y[1];
      this.w = (this.w + 1) % this.buf[0].length;
      this.ph = (this.ph + 2 * Math.PI * rate / sr) % (2 * Math.PI);
    }
    if (++this.n >= 6) { this.port.postMessage({ phase: this.ph }); this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-mod', VelstaveMod);

// ---------------- shapers: tape saturation, soft clipper, bitcrusher ----------------
class VelstaveShape extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return ['drive', 'a', 'b', 'tone', 'bits', 'down', 'output', 'mix'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  }
  constructor(o) { super(); this.mode = { tape: 0, clip: 1, crush: 2 }[o.processorOptions?.mode] ?? 0; this.lp = [0, 0]; this.hold = [0, 0]; this.cnt = 0; this.peak = 0; this.n = 0; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    const drive = Math.max(0, p0(p, 'drive')), a = p0(p, 'a'), b = p0(p, 'b'), outG = Math.pow(10, p0(p, 'output') / 20), mix = Math.max(0, Math.min(1, p0(p, 'mix')));
    const tone = Math.max(500, p0(p, 'tone') || 20000), kt = 1 - Math.exp(-2 * Math.PI * Math.min(tone, sr * 0.45) / sr);
    const bits = Math.max(1, Math.min(16, Math.round(p0(p, 'bits') || 16))), q = Math.pow(2, bits - 1), down = Math.max(1, Math.round(p0(p, 'down') || 1));
    const preGain = this.mode === 0 ? 1 : this.mode === 2 ? Math.pow(10, drive * 12 / 20) : 1;
    const hold = this.cnt % down === 0;
    for (let i = 0; i < len; i++) {
      const take = this.cnt++ % down === 0;
      for (let c = 0; c < out.length; c++) {
        const x = inp[c] ? inp[c][i] : inp[0] ? inp[0][i] : 0;
        let y;
        if (this.mode === 2) {
          if (take) this.hold[c] = Math.round(Math.max(-1, Math.min(1, x * preGain)) * q) / q;
          y = this.hold[c] / preGain;
        } else y = shapeSample(x, this.mode, drive, a, b);
        if (this.mode === 0) { this.lp[c] += kt * (y - this.lp[c]); y = this.lp[c]; }
        out[c][i] = (x * (1 - mix) + y * mix) * outG;
        this.peak = Math.max(this.peak, Math.abs(out[c][i]));
      }
    }
    void hold;
    if (++this.n >= 8) { this.port.postMessage({ peak: this.peak }); this.peak = 0; this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-shape', VelstaveShape);

// ---------------- transient shaper ----------------
class VelstaveTransient extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ['attack', 'sustain', 'output'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' })); }
  constructor() { super(); this.fast = 0; this.slow = 0; this.min = 0; this.max = 0; this.n = 0; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    const af = Math.exp(-1 / (0.0008 * sr)), rf = Math.exp(-1 / (0.03 * sr)), as = Math.exp(-1 / (0.03 * sr)), rs = Math.exp(-1 / (0.3 * sr));
    const att = p0(p, 'attack') / 100, sus = p0(p, 'sustain') / 100, og = Math.pow(10, p0(p, 'output') / 20);
    for (let i = 0; i < len; i++) {
      let x = 0;
      for (let c = 0; c < inp.length; c++) x = Math.max(x, Math.abs(inp[c][i]));
      this.fast = x > this.fast ? af * this.fast + (1 - af) * x : rf * this.fast + (1 - rf) * x;
      this.slow = x > this.slow ? as * this.slow + (1 - as) * x : rs * this.slow + (1 - rs) * x;
      // how far the fast envelope is ahead of (attack) or behind (sustain) the slow one, in dB
      const diff = this.fast > 1e-6 && this.slow > 1e-6 ? 20 * Math.log10(this.fast / this.slow) : 0;
      const gDb = diff > 0 ? Math.min(18, diff * att * 1.5) : Math.max(-18, Math.min(18, -diff * sus * 1.5));
      const g = Math.pow(10, gDb / 20) * og;
      for (let c = 0; c < out.length; c++) out[c][i] = (inp[c] ? inp[c][i] : inp[0] ? inp[0][i] : 0) * g;
      this.min = Math.min(this.min, gDb); this.max = Math.max(this.max, gDb);
    }
    if (++this.n >= 6) { this.port.postMessage({ min: this.min, max: this.max }); this.min = 0; this.max = 0; this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-transient', VelstaveTransient);

// ---------------- noise gate ----------------
class VelstaveGate extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ['threshold', 'range', 'attack', 'hold', 'release', 'hpf'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' })); }
  constructor() { super(); this.env = 0; this.g = 0; this.held = 0; this.hp = [0, 0]; this.hx = [0, 0]; this.level = -100; this.open = 0; this.n = 0; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate;
    const th = p0(p, 'threshold'), floor = Math.pow(10, -Math.max(0, p0(p, 'range')) / 20);
    const ga = 1 / Math.max(1, p0(p, 'attack') / 1000 * sr), gr = Math.exp(-1 / Math.max(1, p0(p, 'release') / 1000 * sr)), hold = p0(p, 'hold') / 1000 * sr;
    const hpf = p0(p, 'hpf'), k = hpf > 0 ? Math.exp(-2 * Math.PI * hpf / sr) : 0;
    const ae = Math.exp(-1 / (0.002 * sr));
    let peak = 0, opened = 0;
    for (let i = 0; i < len; i++) {
      let x = 0;
      for (let c = 0; c < inp.length; c++) {
        let v = inp[c][i];
        if (hpf > 0) { const y = k * (this.hp[c] + v - this.hx[c]); this.hx[c] = v; this.hp[c] = y; v = y; }
        x = Math.max(x, Math.abs(v));
      }
      this.env = Math.max(x, ae * this.env);
      const above = 20 * Math.log10(this.env + 1e-12) > th;
      if (above) this.held = hold;
      else if (this.held > 0) this.held--;
      const want = above || this.held > 0 ? 1 : 0;
      this.g = want > this.g ? Math.min(1, this.g + ga) : want + (this.g - want) * gr;
      const gain = floor + (1 - floor) * this.g;
      for (let c = 0; c < out.length; c++) out[c][i] = (inp[c] ? inp[c][i] : inp[0] ? inp[0][i] : 0) * gain;
      peak = Math.max(peak, x); opened = Math.max(opened, this.g);
    }
    if (++this.n >= 6) { this.port.postMessage({ level: 20 * Math.log10(peak + 1e-9), open: opened }); this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-gate', VelstaveGate);

// ---------------- noise reduction: learn the noise, then gate it out of each frequency ----------------
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * (inv ? 1 : -1), wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, ai = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j + len / 2] = re[i + j] - ar; im[i + j + len / 2] = im[i + j] - ai; re[i + j] += ar; im[i + j] += ai;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
class VelstaveDenoise extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ['reduction', 'sensitivity', 'learn'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' })); }
  constructor(o) {
    super();
    this.N = 1024; this.H = 256;
    this.win = new Float32Array(this.N).map((_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.N)));
    this.inb = [new Float32Array(this.N), new Float32Array(this.N)];
    this.outb = [new Float32Array(this.N * 2), new Float32Array(this.N * 2)];
    this.noise = new Float32Array(this.N / 2 + 1); this.frames = 0; this.gains = new Float32Array(this.N / 2 + 1).fill(1);
    this.re = new Float64Array(this.N); this.im = new Float64Array(this.N);
    this.fill = 0; this.read = 0; this.n = 0; this.learned = false;
    if (o?.processorOptions?.noise?.length === this.N / 2 + 1) { this.noise.set(o.processorOptions.noise); this.frames = 1; this.learned = true; }
    this.port.onmessage = ({ data }) => { if (data === 'forget') { this.noise.fill(0); this.frames = 0; this.learned = false; } else if (data?.noise) { this.noise.set(data.noise); this.frames = 1; this.learned = true; } };
  }
  frame(p) {
    const N = this.N, half = N / 2;
    const learn = p0(p, 'learn') > 0.5, red = Math.pow(10, -Math.max(0, p0(p, 'reduction')) / 20), sens = Math.pow(10, p0(p, 'sensitivity') / 20);
    // one gain curve for both channels, from the louder spectrum
    const mags = new Float64Array(half + 1);
    const spectra = [];
    for (let c = 0; c < 2; c++) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = this.inb[c][i] * this.win[i];
      fft(re, im, false);
      spectra.push([re, im]);
      for (let k = 0; k <= half; k++) mags[k] = Math.max(mags[k], Math.hypot(re[k], im[k]));
    }
    if (learn) {
      for (let k = 0; k <= half; k++) this.noise[k] = (this.noise[k] * this.frames + mags[k]) / (this.frames + 1);
      this.frames++; this.learned = true;
    }
    // compare a steadier picture (smoothed over time and neighbouring bins) with the noise,
    // so random noise peaks don't flicker the gate open
    const sm = this.smooth || (this.smooth = new Float64Array(half + 1));
    for (let k = 0; k <= half; k++) sm[k] = 0.55 * sm[k] + 0.45 * mags[k];
    for (let k = 0; k <= half; k++) {
      const local = (sm[Math.max(0, k - 1)] + sm[k] + sm[Math.min(half, k + 1)]) / 3;
      const floor = this.noise[k] * 1.5 * sens;
      const want = !this.learned || local > floor ? 1 : red;
      // gains move smoothly so the remaining sound doesn't chirp
      this.gains[k] += (want - this.gains[k]) * (want > this.gains[k] ? 0.6 : 0.35);
    }
    for (let c = 0; c < 2; c++) {
      const [re, im] = spectra[c];
      for (let k = 0; k <= half; k++) { re[k] *= this.gains[k]; im[k] *= this.gains[k]; if (k && k < half) { re[N - k] *= this.gains[k]; im[N - k] *= this.gains[k]; } }
      fft(re, im, true);
      const ob = this.outb[c];
      for (let i = 0; i < N; i++) ob[(this.read + i) % ob.length] += (re[i] / N) * this.win[i] * (2 * this.H / N);
    }
  }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < 2; c++) {
        const b = this.inb[c];
        b.copyWithin(0, 1);
        b[this.N - 1] = inp[c] ? inp[c][i] : inp[0] ? inp[0][i] : 0;
      }
      if (++this.fill >= this.H) { this.fill = 0; this.frame(p); }
      for (let c = 0; c < out.length; c++) {
        const ob = this.outb[Math.min(c, 1)];
        out[c][i] = ob[this.read];
        ob[this.read] = 0;
      }
      this.read = (this.read + 1) % this.outb[0].length;
    }
    if (++this.n >= 20) {
      this.n = 0;
      const msg = { learned: this.learned, frames: this.frames, gains: Array.from(this.gains.filter((_, k) => k % 8 === 0)) };
      if (p0(p, 'learn') > 0.5) msg.noise = Array.from(this.noise);
      this.port.postMessage(msg);
    }
    return true;
  }
}
registerProcessor('slatewave-denoise', VelstaveDenoise);

// ---------------- look-ahead limiter ----------------
class VelstaveLimiter extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ['input', 'ceiling', 'release'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' })); }
  constructor() {
    super();
    this.D = Math.round(sampleRate * 0.005);
    this.buf = [new Float32Array(this.D + 1), new Float32Array(this.D + 1)];
    this.req = new Float32Array(this.D + 1).fill(1);
    this.w = 0; this.g = 1; this.minG = 1; this.peakIn = 0; this.peakOut = 0; this.n = 0;
  }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0], len = out[0].length, sr = sampleRate, D = this.D;
    const ing = Math.pow(10, p0(p, 'input') / 20), ceil = Math.pow(10, Math.min(0, p0(p, 'ceiling')) / 20);
    const rel = Math.exp(-1 / Math.max(1, p0(p, 'release') / 1000 * sr));
    for (let i = 0; i < len; i++) {
      let x = 0;
      for (let c = 0; c < 2; c++) {
        const v = (inp[c] ? inp[c][i] : inp[0] ? inp[0][i] : 0) * ing;
        this.buf[c][this.w] = v;
        x = Math.max(x, Math.abs(v));
      }
      this.req[this.w] = x > ceil ? ceil / x : 1;
      // the lowest gain needed anywhere in the look-ahead window
      let need = 1;
      for (let k = 0; k <= D; k++) need = Math.min(need, this.req[k]);
      // fall towards it fast enough to arrive before the peak does; recover with the release
      this.g = need < this.g ? this.g + (need - this.g) * Math.min(1, 4 / D) : need + (this.g - need) * rel;
      const g = Math.min(this.g, need < this.g ? this.g : 1);
      const rd = (this.w + 1) % (D + 1);
      for (let c = 0; c < out.length; c++) {
        let y = this.buf[Math.min(c, 1)][rd] * g;
        if (y > ceil) y = ceil; else if (y < -ceil) y = -ceil; // the ceiling is never crossed
        out[c][i] = y;
        this.peakOut = Math.max(this.peakOut, Math.abs(y));
      }
      this.peakIn = Math.max(this.peakIn, x);
      this.minG = Math.min(this.minG, g);
      this.w = rd;
    }
    if (++this.n >= 6) { this.port.postMessage({ inDb: 20 * Math.log10(this.peakIn + 1e-9), outDb: 20 * Math.log10(this.peakOut + 1e-9), grDb: 20 * Math.log10(this.minG) }); this.peakIn = 0; this.peakOut = 0; this.minG = 1; this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-limiter', VelstaveLimiter);

// ---------------- loudness meter (BS.1770 K-weighting; passes audio through untouched) ----------------
class VelstaveLoudness extends AudioWorkletProcessor {
  constructor() {
    super();
    const sr = sampleRate;
    // K-weighting: high shelf (+4 dB above ~1.5 kHz) and a high-pass at ~38 Hz (bilinear designs from the standard's analogue prototype)
    const shelf = (() => { const f0 = 1681.97, G = 3.99984, Q = 0.7072, K = Math.tan(Math.PI * f0 / sr), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416), a0 = 1 + K / Q + K * K; return { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] }; })();
    const hp = (() => { const f0 = 38.1355, Q = 0.5003, K = Math.tan(Math.PI * f0 / sr), a0 = 1 + K / Q + K * K; return { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] }; })();
    this.filters = [shelf, hp];
    this.z = [[[0, 0], [0, 0]], [[0, 0], [0, 0]]];
    this.block = Math.round(sr * 0.1); this.acc = 0; this.count = 0; this.blocks = []; this.all = []; this.peak = 0;
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0], len = out[0].length;
    for (let c = 0; c < out.length; c++) out[c].set(inp[c] || inp[0] || new Float32Array(len));
    for (let i = 0; i < len; i++) {
      let s = 0;
      for (let c = 0; c < Math.min(2, inp.length); c++) {
        let v = inp[c][i];
        this.peak = Math.max(this.peak, Math.abs(v));
        for (let f = 0; f < 2; f++) {
          const F = this.filters[f], z = this.z[c][f];
          const y = F.b[0] * v + z[0];
          z[0] = F.b[1] * v - F.a[0] * y + z[1];
          z[1] = F.b[2] * v - F.a[1] * y;
          v = y;
        }
        s += v * v;
      }
      this.acc += s;
      if (++this.count >= this.block) {
        this.blocks.push(this.acc / this.count); this.acc = 0; this.count = 0;
        if (this.blocks.length > 30) this.blocks.shift();
        const lufs = (ms) => -0.691 + 10 * Math.log10(ms + 1e-12);
        const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
        const momentary = lufs(mean(this.blocks.slice(-4)));
        const short = lufs(mean(this.blocks.slice(-30)));
        if (momentary > -70) this.all.push(mean(this.blocks.slice(-4)));
        // integrated: absolute gate -70, then relative gate 10 LU below
        const absMean = mean(this.all);
        const rel = this.all.filter((m) => lufs(m) > lufs(absMean) - 10);
        const integrated = this.all.length ? lufs(mean(rel)) : -Infinity;
        this.port.postMessage({ momentary, short, integrated, peakDb: 20 * Math.log10(this.peak + 1e-12) });
        this.peak = 0;
      }
    }
    return true;
  }
}
registerProcessor('slatewave-loudness', VelstaveLoudness);
`;

export const FX_SOURCE = PROCESSORS;

const ready = new WeakMap();
/** An effect worklet node; `live` holds the processor's latest report. */
export async function fxNode(ctx, processor, processorOptions = {}) {
  if (!ready.has(ctx)) {
    const url = URL.createObjectURL(new Blob([FX_SOURCE], { type: 'text/javascript' }));
    ready.set(ctx, ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)));
  }
  await ready.get(ctx);
  const node = new AudioWorkletNode(ctx, processor, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions });
  const live = { history: [] };
  node.port.onmessage = ({ data }) => {
    Object.assign(live, data);
    live.at = ctx.currentTime;
    live.history.push({ t: ctx.currentTime, ...data });
    if (live.history.length > 300) live.history.shift();
  };
  return { node, live, param: (n) => node.parameters.get(n) };
}
