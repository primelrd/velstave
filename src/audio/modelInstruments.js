// Velstave's modelled instruments. Each note is synthesised once (per pitch
// and velocity layer) from a small physical or spectral model, cached, and
// played as a buffer with a release envelope, so the sound is rich but cheap
// to play and identical live and in export. Original models:
// - pianos: groups of slightly detuned strings with stiff-string inharmonicity,
//   per-partial decay (high partials die first), a hammer/felt thump, and
//   brightness that rises with velocity;
// - electric pianos: two-operator FM tines whose brightness falls as they ring;
// - organ: drawbar additive tones with key click and a rotating-speaker wobble;
// - guitars: Karplus-Strong plucked strings with pick position and body tone;
// - mallets: the inharmonic modes of a bar, with a motor tremolo for vibes.

export const MODEL_PATCHES = ['grand', 'felt', 'rhodes', 'lofi-keys', 'organ-warm', 'guitar-clean', 'guitar-mellow', 'marimba', 'vibes'];

const cache = new Map();
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

/** A tiny deterministic noise source, so every render of a note is the same. */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
}

function onePoleLow(x, hz, sr) {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / sr);
  let y = 0;
  for (let i = 0; i < x.length; i++) { y += k * (x[i] - y); x[i] = y; }
}

/** Render one note (mono Float32Array) of a model at `sr`. velocity 0..1 */
export function renderModelNote(patch, midi, velocity, sr) {
  const f0 = mtof(midi);
  const nyq = sr * 0.45;
  const v = Math.max(0.05, Math.min(1, velocity));
  const rand = rng(midi * 131 + Math.round(v * 7) * 17 + patch.length * 7919);
  if (patch === 'grand' || patch === 'felt') {
    const felt = patch === 'felt';
    // low notes ring for longer; felt damps more and is darker
    const T1 = (felt ? 3.2 : 5) * Math.pow(2, -(midi - 48) / 24);
    const dur = Math.min(felt ? 5 : 7, T1 * 1.4 + 0.3);
    const n = Math.round(dur * sr);
    const out = new Float32Array(n);
    const B = 0.0001 * Math.pow(2, (midi - 48) / 12); // stiffness grows up the keyboard
    const bright = felt ? 0.25 + 0.35 * v : 0.45 + 0.55 * v;
    const strings = midi < 34 ? [0] : [-0.9, 0.6, 0.15].slice(0, midi < 46 ? 2 : 3); // cents
    for (const detune of strings) {
      const f = f0 * 2 ** (detune / 1200);
      for (let k = 1; k <= 24; k++) {
        const fk = k * f * Math.sqrt(1 + B * k * k);
        if (fk >= nyq) break;
        // the hammer excites low partials most; velocity brings the upper ones in
        const amp = (1 / k ** (felt ? 1.6 : 1.15)) * Math.exp(-(k - 1) * (1 - bright) * (felt ? 0.6 : 0.35)) / strings.length;
        const tk = T1 / (1 + 0.12 * (k - 1) ** 1.35 * (felt ? 1.6 : 1));
        const w = (2 * Math.PI * fk) / sr;
        const ph = rand() * 6.28;
        const decay = Math.exp(-1 / (tk * sr));
        // a decaying sine by recurrence (two multiplies a sample instead of a sine): y[i] = 2r cos(w) y[i-1] - r^2 y[i-2]
        const c2 = 2 * decay * Math.cos(w), r2 = decay * decay;
        let y1 = amp * Math.sin(ph - w) / decay, y0 = amp * Math.sin(ph);
        const end = Math.min(n, Math.ceil(Math.log(1e-6 / amp) / Math.log(decay)) + 1);
        out[0] += y0;
        for (let i = 1; i < end; i++) { const y = c2 * y0 - r2 * y1; out[i] += y; y1 = y0; y0 = y; }
      }
    }
    // hammer / felt thump: a short filtered noise burst
    const thumpLen = Math.round((felt ? 0.035 : 0.012) * sr);
    const thump = new Float32Array(thumpLen);
    for (let i = 0; i < thumpLen; i++) thump[i] = rand() * Math.exp(-i / (thumpLen / 4));
    onePoleLow(thump, felt ? 900 : 2500 + 3000 * v, sr);
    for (let i = 0; i < thumpLen; i++) out[i] += thump[i] * (felt ? 1.2 : 0.6) * v;
    // a soft onset (a felt hammer is slower)
    const att = Math.round((felt ? 0.006 : 0.0015) * sr);
    for (let i = 0; i < att; i++) out[i] *= i / att;
    if (felt) onePoleLow(out, 2200 + 1800 * v, sr);
    return normalise(out, 0.5 * (0.2 + 0.8 * v));
  }
  if (patch === 'rhodes' || patch === 'lofi-keys') {
    const lofi = patch === 'lofi-keys';
    const dur = Math.min(5, 3.5 * Math.pow(2, -(midi - 60) / 30));
    const n = Math.round(dur * sr);
    const out = new Float32Array(n);
    const w = (2 * Math.PI * f0) / sr;
    // FM: index (brightness) starts high with velocity, falls as the tine rings
    const idx0 = (lofi ? 0.8 : 1.4) + 2.2 * v * (lofi ? 0.6 : 1);
    const decayA = Math.exp(-1 / ((lofi ? 1.6 : 2.2) * sr));
    const decayI = Math.exp(-1 / (0.35 * sr));
    const bell = Math.exp(-1 / (0.12 * sr));
    let a = 1, idx = idx0, b = 0.25 * v;
    let wobble = 0;
    for (let i = 0; i < n; i++) {
      // lo-fi: slow tape wow
      const wow = lofi ? 1 + 0.0035 * Math.sin((2 * Math.PI * 0.45 * i) / sr + midi) : 1;
      wobble += w * wow;
      const mod = idx * Math.sin(wobble);
      out[i] = a * Math.sin(wobble + mod) + b * Math.sin(wobble * 7.1);
      a *= decayA; idx *= decayI; b *= bell;
    }
    const att = Math.round(0.002 * sr);
    for (let i = 0; i < att; i++) out[i] *= i / att;
    if (lofi) {
      for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * 1.6) / 1.2;
      onePoleLow(out, 3200, sr);
    }
    return normalise(out, 0.45 * (0.2 + 0.8 * v));
  }
  if (patch === 'organ-warm') {
    const dur = 3;
    const n = Math.round(dur * sr);
    const out = new Float32Array(n);
    const bars = [[0.5, 0.5], [1, 0.8], [1.5, 0.35], [2, 0.55], [3, 0.25], [4, 0.2], [6, 0.08]];
    for (const [r, g] of bars) {
      const f = f0 * r;
      if (f >= nyq) continue;
      const w = (2 * Math.PI * f) / sr;
      for (let i = 0; i < n; i++) {
        // rotating speaker: a gentle pitch and level wobble at ~6 Hz
        const t = i / sr;
        out[i] += g * Math.sin(w * i + 0.0025 * f * Math.sin(2 * Math.PI * 5.8 * t)) * (1 + 0.12 * Math.sin(2 * Math.PI * 5.8 * t + r));
      }
    }
    // key click
    for (let i = 0; i < Math.round(0.004 * sr); i++) out[i] += rand() * 0.6 * v * (1 - i / (0.004 * sr));
    const att = Math.round(0.006 * sr);
    for (let i = 0; i < att; i++) out[i] *= i / att;
    onePoleLow(out, 5000, sr);
    return normalise(out, 0.32 * (0.5 + 0.5 * v), true);
  }
  if (patch === 'guitar-clean' || patch === 'guitar-mellow') {
    const mellow = patch === 'guitar-mellow';
    const dur = Math.min(4, 3 * Math.pow(2, -(midi - 52) / 24) + 0.5);
    const n = Math.round(dur * sr);
    const out = new Float32Array(n);
    // Karplus-Strong: a noise burst circulating in a delay of one period, softened each pass
    const P = sr / f0;
    const bright = mellow ? 0.35 : 0.5;
    // loop delay = line length - the averaging filter's (1 - bright) (it mixes in the next,
    // newer sample) + an all-pass fraction, which keeps the tuning exact
    const L = Math.max(2, Math.floor(P + (1 - bright) - 0.2));
    const frac = P + (1 - bright) - L;
    const line = new Float32Array(L + 1);
    for (let i = 0; i < line.length; i++) line[i] = rand() * 2;
    // pick position: comb out the harmonics that have a node at the pick point
    const pick = Math.max(1, Math.round(L * (mellow ? 0.28 : 0.13)));
    for (let i = line.length - 1; i >= pick; i--) line[i] -= line[i - pick] * 0.9;
    onePoleLow(line, (mellow ? 1500 : 4000) + 4000 * v, sr);
    const loss = mellow ? 0.993 : 0.997;
    let idx = 0, prev = 0;
    const len = L;
    // fractional-delay all-pass keeps the tuning exact
    const c = (1 - frac) / (1 + frac);
    let apx = 0, apy = 0;
    for (let i = 0; i < n; i++) {
      const cur = line[idx];
      const nxt = line[(idx + 1) % len];
      const lp = (bright * cur + (1 - bright) * nxt) * loss;
      const ap = c * lp + apx - c * apy;
      apx = lp; apy = ap;
      line[idx] = ap;
      out[i] = cur;
      prev = cur;
      idx = (idx + 1) % len;
    }
    void prev;
    // body: a warm resonance around 110 / 220 Hz and a soft top
    onePoleLow(out, mellow ? 2500 : 6000, sr);
    return normalise(out, 0.5 * (0.2 + 0.8 * v));
  }
  if (patch === 'marimba' || patch === 'vibes') {
    const vibes = patch === 'vibes';
    const dur = vibes ? 4 : 1.6;
    const n = Math.round(dur * sr);
    const out = new Float32Array(n);
    const modes = vibes ? [[1, 1, 3.5], [3.99, 0.3, 1.2], [10.6, 0.12, 0.4]] : [[1, 1, 0.9 * Math.pow(2, -(midi - 60) / 24)], [3.93, 0.4, 0.25], [9.2, 0.18, 0.07]];
    for (const [r, g, T] of modes) {
      const f = f0 * r;
      if (f >= nyq) continue;
      const w = (2 * Math.PI * f) / sr;
      const d = Math.exp(-1 / (T * sr));
      let a = g * (r === 1 ? 1 : 0.5 + v);
      for (let i = 0; i < n; i++) { out[i] += a * Math.sin(w * i); a *= d; if (a < 1e-6) break; }
    }
    // mallet: a soft click
    for (let i = 0; i < Math.round(0.003 * sr); i++) out[i] += rand() * 0.4 * v;
    if (vibes) for (let i = 0; i < n; i++) out[i] *= 1 - 0.35 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 5.2 * i) / sr));
    const att = Math.round(0.001 * sr);
    for (let i = 0; i < att; i++) out[i] *= i / att;
    return normalise(out, 0.5 * (0.2 + 0.8 * v));
  }
  return new Float32Array(1);
}

function normalise(x, peak, sustained = false) {
  let m = 0;
  const look = sustained ? x.length : Math.min(x.length, 4096 * 4);
  for (let i = 0; i < look; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  // end at exactly zero so the buffer's end is silent
  const tail = Math.min(x.length, 256);
  for (let i = 0; i < tail; i++) x[x.length - 1 - i] *= i / tail;
  return x;
}

const layerOf = (velocity) => (velocity < 0.45 ? 0 : velocity < 0.8 ? 1 : 2);
function entryFor(patch, midi, layer, sr) {
  const key = `${patch}:${midi}:${layer}:${sr}`;
  let entry = cache.get(key);
  if (!entry) {
    const data = renderModelNote(patch, midi, [0.35, 0.65, 0.95][layer], sr);
    entry = { data, buffers: new WeakMap() };
    cache.set(key, entry);
  }
  return entry;
}

/**
 * Render ahead, a note at a time between other work, the notes a song will
 * play ([patch, midi, velocity] triples), so pressing Play never waits for a
 * note to be synthesised. Returns a function that stops the warm-up.
 */
export function warmModelNotes(notes, sr) {
  const todo = [...new Map(notes.filter(([patch]) => MODEL_PATCHES.includes(patch)).map(([patch, midi, vel]) => {
    const layer = layerOf(vel);
    return [`${patch}:${midi}:${layer}:${sr}`, [patch, midi, layer]];
  })).entries()].filter(([key]) => !cache.has(key)).map(([, v]) => v);
  let stopped = false, timer = null;
  const step = () => {
    if (stopped || !todo.length) return;
    const [patch, midi, layer] = todo.shift();
    entryFor(patch, midi, layer, sr);
    timer = setTimeout(step, 4);
  };
  timer = setTimeout(step, 50);
  return () => { stopped = true; clearTimeout(timer); };
}

/** The cached buffer for a note (3 velocity layers). */
export function modelBuffer(ctx, patch, midi, velocity) {
  const layer = layerOf(velocity);
  const entry = entryFor(patch, midi, layer, ctx.sampleRate);
  let buf = entry.buffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, entry.data.length, ctx.sampleRate);
    buf.copyToChannel(entry.data, 0);
    entry.buffers.set(ctx, buf);
  }
  return { buffer: buf, layerVelocity: [0.35, 0.65, 0.95][layer] };
}

/** Play a modelled note; the same { release, stopNow } shape as synthVoice. */
export function modelVoice(ctx, dest, p, pitch, when, velocity = 0.8, duration = null) {
  const t = Math.max(when, ctx.currentTime);
  const { buffer, layerVelocity } = modelBuffer(ctx, p.patch, pitch, velocity);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const amp = ctx.createGain();
  // within a layer, velocity still sets the level smoothly
  amp.gain.value = (p.gain ?? 0.5) * 2 * (velocity / layerVelocity) * 0.5;
  const env = ctx.createGain();
  env.gain.value = 1;
  src.connect(env).connect(amp).connect(dest);
  src.start(t);
  let released = false;
  const rel = Math.max(0.03, p.release ?? 0.3);
  const release = (at) => {
    if (released) return;
    released = true;
    const r = Math.max(at, ctx.currentTime);
    env.gain.setValueAtTime(1, r);
    env.gain.setTargetAtTime(0, r, rel / 4);
    try { src.stop(r + rel * 1.6 + 0.05); } catch { /* already stopped */ }
  };
  src.onended = () => amp.disconnect();
  if (duration != null) release(t + duration);
  return { release, stopNow: () => { try { src.stop(); } catch { /* already */ } } };
}
