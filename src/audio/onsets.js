// Where new sounds start (drum hits, plucked or sung notes): the rise of
// high-frequency-weighted energy between short frames, peak-picked against a
// moving average. Used by the sample chopper and the Analyze tab.

/** Onset times in seconds. sensitivity 0..1 (higher finds softer hits). */
export function detectOnsets(channels, sampleRate, { sensitivity = 0.5, minGap = 0.06 } = {}) {
  const hop = 256;
  const n = channels[0].length;
  const frames = Math.floor(n / hop);
  const flux = new Float32Array(frames);
  let prevE = 0;
  let prevX = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      let x = 0;
      for (const c of channels) x += c[i];
      x /= channels.length;
      // first difference: a cheap high-frequency emphasis, so clicks and attacks stand out
      const d = x - prevX;
      prevX = x;
      e += d * d + 0.1 * x * x;
    }
    e = Math.sqrt(e / hop);
    flux[f] = Math.max(0, e - prevE);
    prevE = e;
  }
  const out = [];
  const k = 1.5 + (1 - sensitivity) * 3;
  const gap = Math.round((minGap * sampleRate) / hop);
  let last = -1e9;
  let peak = 0;
  for (const v of flux) peak = Math.max(peak, v);
  for (let f = 1; f < frames - 1; f++) {
    let avg = 0, cnt = 0;
    for (let j = Math.max(0, f - 12); j <= Math.min(frames - 1, f + 4); j++) { avg += flux[j]; cnt++; }
    avg /= cnt;
    const v = flux[f];
    if (v > flux[f - 1] && v >= flux[f + 1] && v > avg * k && v > peak * 0.04 * (1.2 - sensitivity) && f - last >= gap) {
      out.push(Math.max(0, (f - 1) * hop) / sampleRate);
      last = f;
    }
  }
  return out;
}
