// Small DSP helpers shared by realtime playback and offline rendering.
// Everything is generated in code: no samples are loaded.

const noiseCache = new WeakMap();

/** Two seconds of white noise, cached per audio context. */
export function getNoiseBuffer(ctx) {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    const len = Math.floor(ctx.sampleRate * 2);
    buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // deterministic pseudo-random noise so renders are repeatable
    let seed = 22222;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
    noiseCache.set(ctx, buf);
  }
  return buf;
}

const impulseCache = new WeakMap();

/** A stereo exponentially decaying noise impulse for the convolution reverb. */
export function getImpulse(ctx, decaySeconds) {
  const key = Math.round(decaySeconds * 10) / 10;
  let perCtx = impulseCache.get(ctx);
  if (!perCtx) {
    perCtx = new Map();
    impulseCache.set(ctx, perCtx);
  }
  if (perCtx.has(key)) return perCtx.get(key);
  const len = Math.max(1, Math.floor(ctx.sampleRate * key));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let seed = ch === 0 ? 12345 : 67890;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      const n = (seed / 2147483647) * 2 - 1;
      data[i] = n * Math.pow(1 - i / len, 3);
    }
  }
  perCtx.set(key, buf);
  return buf;
}

const curveCache = new Map();

/** Soft-clipping waveshaper curve; amount 0..1. */
export function distortionCurve(amount) {
  const key = Math.round(amount * 100);
  if (curveCache.has(key)) return curveCache.get(key);
  const k = key * 4 + 1;
  // odd length with Web Audio's own index mapping: silence stays exactly 0 (no DC)
  const n = 2049;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  curveCache.set(key, curve);
  return curve;
}

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

export const dbFromGain = (g) => (g <= 0.00001 ? -Infinity : 20 * Math.log10(g));
