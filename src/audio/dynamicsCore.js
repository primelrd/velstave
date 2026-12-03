// Velstave's own compressor worklets (shared by the native effects and the master bus).
// Velstave's own compressor on the audio thread. Web Audio's built-in
// DynamicsCompressorNode adds hidden automatic makeup gain, so a "threshold"
// would not mean what it says; this one does exactly what its controls say:
// peak detector (optionally high-passed: a sidechain filter), soft-knee gain
// computer, attack/release smoothing of the gain, stereo-linked, makeup only
// when asked. It reports the current gain reduction for the displays.
const DYNAMICS = `
class VelstaveDynamics extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -18, automationRate: 'k-rate' },
      { name: 'ratio', defaultValue: 4, minValue: 1, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: 0.001, minValue: 0.00005, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.1, minValue: 0.005, automationRate: 'k-rate' },
      { name: 'knee', defaultValue: 3, minValue: 0, automationRate: 'k-rate' },
      { name: 'makeup', defaultValue: 0, automationRate: 'k-rate' },
      { name: 'detectHp', defaultValue: 0, minValue: 0, automationRate: 'k-rate' },
      // 0 = peak detector (fast catching), 1 = RMS (a bus compressor's smoother ear)
      { name: 'rms', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      // 1 = program-dependent release: quick after short peaks, slow after long squeezes
      { name: 'autoRelease', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor() { super(); this.env = 0; this.slow = 0; this.ms = 0; this.hp = [0, 0]; this.hx = [0, 0]; this.min = 0; this.n = 0; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0];
    const len = out[0].length;
    if (!inp.length) { for (const c of out) c.fill(0); return true; }
    const th = p.threshold[0], ratio = Math.max(1, p.ratio[0]), knee = Math.max(0, p.knee[0]), makeup = p.makeup[0];
    const auto = p.autoRelease[0] > 0.5, rms = p.rms[0] > 0.5;
    const aA = Math.exp(-1 / (p.attack[0] * sampleRate));
    const aR = Math.exp(-1 / ((auto ? 0.1 : p.release[0]) * sampleRate));
    const aSa = Math.exp(-1 / (0.4 * sampleRate)), aSr = Math.exp(-1 / (Math.max(0.3, p.release[0]) * sampleRate));
    const aMs = Math.exp(-1 / (0.01 * sampleRate));
    const hpf = p.detectHp[0];
    const k = hpf > 0 ? Math.exp((-2 * Math.PI * hpf) / sampleRate) : 0;
    const slope = 1 / ratio - 1;
    for (let i = 0; i < len; i++) {
      let x = 0, sq = 0;
      for (let c = 0; c < inp.length; c++) {
        let v = inp[c][i];
        if (hpf > 0) { const y = k * (this.hp[c] + v - this.hx[c]); this.hx[c] = v; this.hp[c] = y; v = y; }
        x = Math.max(x, Math.abs(v));
        sq = Math.max(sq, v * v);
      }
      if (rms) {
        // RMS over ~10 ms, scaled so a steady sine reads its peak level
        this.ms = aMs * this.ms + (1 - aMs) * sq;
        x = Math.sqrt(2 * this.ms);
      }
      const over = 20 * Math.log10(x + 1e-12) - th;
      let g = 0;
      if (2 * over >= knee) g = slope * over;
      else if (knee > 0 && 2 * Math.abs(over) < knee) g = (slope * (over + knee / 2) ** 2) / (2 * knee);
      this.env = g < this.env ? aA * this.env + (1 - aA) * g : aR * this.env + (1 - aR) * g;
      let gain = this.env;
      if (auto) {
        this.slow = this.env < this.slow ? aSa * this.slow + (1 - aSa) * this.env : aSr * this.slow + (1 - aSr) * this.env;
        gain = Math.min(this.env, this.slow);
      }
      const lin = Math.pow(10, (gain + makeup) / 20);
      for (let c = 0; c < out.length; c++) out[c][i] = (inp[c] ? inp[c][i] : inp[0][i]) * lin;
      if (gain < this.min) this.min = gain;
    }
    if (++this.n >= 8) { this.port.postMessage(this.min); this.min = 0; this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-dynamics', VelstaveDynamics);

// Velvet Level: a leveller whose ratio rises with level (gentle near the threshold,
// firmer the harder it is pushed), with a slow, two-stage release and a warm,
// asymmetric drive stage that adds even harmonics. A different animal from the
// fixed-ratio compressor above, on purpose.
class VelstaveVelvet extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -20, automationRate: 'k-rate' },
      { name: 'curve', defaultValue: 6, minValue: 1, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: 0.03, minValue: 0.001, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 1.5, minValue: 0.1, automationRate: 'k-rate' },
      { name: 'drive', defaultValue: 0, minValue: 0, automationRate: 'k-rate' },
      { name: 'output', defaultValue: 0, automationRate: 'k-rate' },
    ];
  }
  constructor() { super(); this.ms = 0; this.fast = 0; this.slow = 0; this.min = 0; this.n = 0; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0];
    const len = out[0].length;
    if (!inp.length) { for (const c of out) c.fill(0); return true; }
    const th = p.threshold[0], w = Math.max(1, p.curve[0]);
    const aA = Math.exp(-1 / (p.attack[0] * sampleRate));
    const aR = Math.exp(-1 / (0.25 * sampleRate));
    const aSa = Math.exp(-1 / (0.8 * sampleRate)), aSr = Math.exp(-1 / (p.release[0] * sampleRate));
    const aMs = Math.exp(-1 / (0.02 * sampleRate));
    const drive = Math.max(0, p.drive[0]);
    const kd = 1 + drive * 4, bias = 0.25 * drive, off = Math.tanh(kd * bias), norm = 1 / (kd * (1 - off * off) || 1);
    const outGain = Math.pow(10, p.output[0] / 20);
    for (let i = 0; i < len; i++) {
      let sq = 0;
      for (let c = 0; c < inp.length; c++) sq = Math.max(sq, inp[c][i] * inp[c][i]);
      this.ms = aMs * this.ms + (1 - aMs) * sq;
      const over = Math.max(0, 20 * Math.log10(Math.sqrt(2 * this.ms) + 1e-12) - th);
      // ratio 1 + over / w: reduction = over^2 / (w + over)
      const red = -(over * over) / (w + over);
      this.fast = red < this.fast ? aA * this.fast + (1 - aA) * red : aR * this.fast + (1 - aR) * red;
      this.slow = this.fast < this.slow ? aSa * this.slow + (1 - aSa) * this.fast : aSr * this.slow + (1 - aSr) * this.fast;
      const gain = Math.min(this.fast, this.slow);
      const lin = Math.pow(10, gain / 20);
      for (let c = 0; c < out.length; c++) {
        let y = (inp[c] ? inp[c][i] : inp[0][i]) * lin;
        // tube-like stage: unity for small signals, even harmonics as it's driven; 0 stays 0
        if (drive > 0) y = (Math.tanh(kd * (y + bias)) - off) * norm;
        out[c][i] = y * outGain;
      }
      if (gain < this.min) this.min = gain;
    }
    if (++this.n >= 8) { this.port.postMessage(this.min); this.min = 0; this.n = 0; }
    return true;
  }
}
registerProcessor('slatewave-velvet', VelstaveVelvet);
`;
export const DYNAMICS_SOURCE = DYNAMICS; // for tests
const dynamicsReady = new WeakMap();
export async function dynamicsNode(ctx, processor = 'slatewave-dynamics') {
  if (!dynamicsReady.has(ctx)) {
    const url = URL.createObjectURL(new Blob([DYNAMICS], { type: 'text/javascript' }));
    dynamicsReady.set(ctx, ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)));
  }
  await dynamicsReady.get(ctx);
  const node = new AudioWorkletNode(ctx, processor, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  const meter = { reductionDb: 0 };
  node.port.onmessage = ({ data }) => (meter.reductionDb = data);
  return { node, meter, param: (name) => node.parameters.get(name) };
}

