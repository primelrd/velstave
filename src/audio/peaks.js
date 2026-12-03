// Waveform overview: min/max per bucket, computed once per audio buffer.
export const PEAKS_PER_SECOND = 200;

const cache = new WeakMap();

export function getPeaks(buffer) {
  let p = cache.get(buffer);
  if (p) return p;
  const buckets = Math.max(1, Math.ceil(buffer.duration * PEAKS_PER_SECOND));
  const size = buffer.length / buckets;
  const min = new Float32Array(buckets);
  const max = new Float32Array(buckets);
  const chans = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c));
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * size);
    const e = Math.min(buffer.length, Math.floor((b + 1) * size));
    let lo = 0;
    let hi = 0;
    for (const d of chans) {
      for (let i = s; i < e; i++) {
        const v = d[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    min[b] = lo;
    max[b] = hi;
  }
  p = { min, max, buckets };
  cache.set(buffer, p);
  return p;
}

/**
 * Draw the part of a buffer from `startSec` lasting `durSec` across `width`
 * pixels; when `loop` is on, the buffer repeats.
 */
export function drawWaveform(canvasCtx, buffer, { startSec, durSec, width, height, color, loop }) {
  const peaks = getPeaks(buffer);
  const mid = height / 2;
  canvasCtx.fillStyle = color;
  const secPerPx = durSec / Math.max(1, width);
  for (let x = 0; x < width; x++) {
    let t0 = startSec + x * secPerPx;
    let t1 = t0 + secPerPx;
    if (loop) {
      t0 %= buffer.duration;
      t1 = t0 + secPerPx;
    } else if (t0 >= buffer.duration) break;
    const b0 = Math.floor(t0 * PEAKS_PER_SECOND);
    const b1 = Math.max(b0 + 1, Math.ceil(t1 * PEAKS_PER_SECOND));
    let lo = 0;
    let hi = 0;
    for (let b = b0; b < b1 && b < peaks.buckets; b++) {
      if (peaks.min[b] < lo) lo = peaks.min[b];
      if (peaks.max[b] > hi) hi = peaks.max[b];
    }
    const y0 = mid - hi * mid * 0.95;
    const y1 = mid - lo * mid * 0.95;
    canvasCtx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
}
