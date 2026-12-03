// The audio watchdog. A responsive window does not prove the sound is still
// running, so this checks the audio itself twice a second:
//  - the audio clock: if the AudioContext says "running" but its clock stopped
//    moving while real time went on, the audio thread is stuck (a plugin caught
//    in a loop, a driver hang);
//  - the signal: a NaN or Infinity anywhere on a track or the master bus
//    poisons every filter after it, and that part of the mix stays silent for good;
//  - worklet processor errors: an effect whose audio code threw is silent from then on.
// Any of these restarts the audio on a fresh AudioContext (the playhead and the
// song are kept, every effect is rebuilt) and is recorded as an incident with
// what was found, so Diagnostics can show it and the person is told.
export const WATCH_MS = 500;
export const STALL_SECONDS = 1.2;

/** Does this block of samples hold a value that is not a finite number? */
export function hasNonFinite(data) {
  for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) return true;
  return false;
}

/**
 * Has the audio clock stalled? `moved` is the last reading at which the audio clock had
 * moved on; a running clock that has not moved for STALL_SECONDS of real time is stuck.
 */
export function clockStalled(moved, now, state) {
  if (!moved || state !== 'running') return false;
  return now.audio - moved.audio < 0.01 && (now.wall - moved.wall) / 1000 >= STALL_SECONDS;
}

const errorListeners = new Set();
/** Every AudioWorkletNode reports a processor error here (installed once). */
export function watchWorkletErrors() {
  if (typeof window === 'undefined' || !window.AudioWorkletNode || window.AudioWorkletNode.__slatewaveWatched) return;
  const Native = window.AudioWorkletNode;
  class WatchedWorkletNode extends Native {
    constructor(ctx, name, options) {
      super(ctx, name, options);
      // this Chromium delivers it as an 'error' event (newer ones as 'processorerror'): listen to both, report once
      let told = false;
      const report = (e) => { if (told) return; told = true; for (const fn of errorListeners) fn({ processor: name, message: e?.message || 'the effect stopped with an error', context: ctx }); };
      this.addEventListener('processorerror', report);
      this.addEventListener('error', report);
    }
  }
  WatchedWorkletNode.__slatewaveWatched = true;
  window.AudioWorkletNode = WatchedWorkletNode;
}
export function onWorkletError(fn) {
  errorListeners.add(fn);
  return () => errorListeners.delete(fn);
}

// ---------- faults for the Diagnostics self-test ----------
const FAULTS = `
class VelstaveFaultHang extends AudioWorkletProcessor {
  constructor(o) { super(); this.ms = o.processorOptions?.ms || 2500; this.done = false; }
  process(inputs, outputs) {
    if (!this.done) { this.done = true; const end = Date.now() + this.ms; while (Date.now() < end) { /* a stuck effect */ } }
    return true;
  }
}
registerProcessor('slatewave-fault-hang', VelstaveFaultHang);
class VelstaveFaultThrow extends AudioWorkletProcessor {
  process() { throw new Error('test fault: an effect threw'); }
}
registerProcessor('slatewave-fault-throw', VelstaveFaultThrow);
`;

/**
 * Inject a fault into a running context (Diagnostics → Test audio recovery):
 * 'nan' plays one non-finite sample into the master bus, 'hang' blocks the audio
 * thread for 2.5 s, 'throw' adds an effect whose code throws.
 */
export async function injectFault(ctx, destination, kind) {
  if (kind === 'nan') {
    const b = ctx.createBuffer(1, 128, ctx.sampleRate);
    b.getChannelData(0)[10] = NaN;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(destination);
    s.start();
    return;
  }
  const url = URL.createObjectURL(new Blob([FAULTS], { type: 'text/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  const node = new AudioWorkletNode(ctx, kind === 'hang' ? 'slatewave-fault-hang' : 'slatewave-fault-throw', { processorOptions: { ms: 2500 } });
  const src = ctx.createConstantSource();
  src.offset.value = 0;
  src.connect(node).connect(destination);
  src.start();
}
