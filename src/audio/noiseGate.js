// A native-node envelope gate: no main-thread processing or extra audio buffer.
// The same graph is usable in live and offline contexts.
export function createNoiseGate(ctx) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const gated = ctx.createGain();
  const dry = ctx.createGain();
  const abs = ctx.createWaveShaper();
  const rectifier = new Float32Array(65537);
  for (let i = 0; i < rectifier.length; i++) rectifier[i] = Math.abs(i * 2 / (rectifier.length - 1) - 1);
  abs.curve = rectifier;
  const a = Math.exp(-1 / (0.004 * ctx.sampleRate));
  const envelope = ctx.createIIRFilter([1 - a], [1, -a]);
  const threshold = ctx.createWaveShaper();
  const smooth = ctx.createIIRFilter([1 - a], [1, -a]);
  gated.gain.value = 0;
  dry.gain.value = 1;
  input.connect(dry).connect(output);
  input.connect(gated).connect(output);
  input.connect(abs).connect(envelope).connect(threshold).connect(smooth).connect(gated.gain);
  let previous;
  return {
    input, output,
    update(db = -80) {
      db = Math.max(-80, Math.min(-15, Number(db) || -80));
      if (db === previous) return;
      previous = db;
      const curve = new Float32Array(65537);
      const level = Math.pow(10, db / 20);
      for (let i = 0; i < curve.length; i++) {
        const x = i * 2 / (curve.length - 1) - 1;
        // A soft knee avoids chatter as a voice crosses the threshold.
        const t = Math.max(0, Math.min(1, (x - level * 0.55) / (level * 0.6)));
        curve[i] = db <= -80 ? 0 : t * t * (3 - 2 * t);
      }
      threshold.curve = curve;
      if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) dry.gain.value = db <= -80 ? 1 : 0;
      else dry.gain.setTargetAtTime(db <= -80 ? 1 : 0, ctx.currentTime, 0.004);
    },
    disconnect() {
      for (const node of [input, output, gated, dry, abs, envelope, threshold, smooth]) node.disconnect();
    },
  };
}
