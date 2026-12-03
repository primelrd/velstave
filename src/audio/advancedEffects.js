// Self-contained AudioWorklet definitions. The existing plugin host stores
// their source and settings in projects, so these work and bounce offline.
const param = (id, name, min, max, value, step = 0.01) => ({ id, name, min, max, default: value, step });
const delayHelpers = `
function read(line, at) {
  at = ((at % line.length) + line.length) % line.length;
  const a = Math.floor(at), f = at - a;
  return line[a] * (1 - f) + line[(a + 1) % line.length] * f;
}`;

export const ADVANCED_TEMPLATES = [
  {
    name: 'Vocal Tuning', type: 'effect',
    params: [param('amount', 'Correction', 0, 1, 0.9), param('root', 'Root (C = 0)', 0, 11, 0, 1), param('scale', 'Scale: chromatic / major / minor', 0, 2, 0, 1), param('speed', 'Response', 0.01, 1, 0.5), param('mix', 'Mix', 0, 1, 1)],
    code: `${delayHelpers}
// Monophonic autocorrelation tracker plus two overlapping pitch-shift grains.
// Best on a single dry voice (80-1100 Hz); this is not polyphonic correction.
if (!state.ready) {
  state.ready = true; state.line = [new Float32Array(16384), new Float32Array(16384)];
  state.hist = new Float32Array(512); state.hw = 0; state.count = 0;
  state.w = 0; state.phase = 0.2; state.ratio = 1; state.target = 1; state.f0 = 0;
}
const win = Math.floor(sampleRate * 0.04), ds = 4, dsRate = sampleRate / ds;
for (let i = 0; i < output[0].length; i++) {
  const mono = (input[0][i] + input[1][i]) * 0.5;
  if (++state.count % ds === 0) {
    state.hist[state.hw] = mono; state.hw = (state.hw + 1) % 512;
    if (state.count >= 2048 && state.count % 512 === 0) {
      const lo = Math.max(2, Math.floor(dsRate / 1100)), hi = Math.min(190, Math.ceil(dsRate / 80));
      const cor = new Float32Array(hi + 2); let energy = 0;
      for (let j = 0; j < 256; j++) energy += state.hist[(state.hw + 511 - j) % 512] ** 2;
      for (let lag = lo; lag <= hi + 1; lag++) {
        let xy = 0, xx = 0, yy = 0;
        for (let j = 0; j < 256; j++) {
          const a = state.hist[(state.hw + 511 - j) % 512], b = state.hist[(state.hw + 1023 - j - lag) % 512];
          xy += a * b; xx += a * a; yy += b * b;
        }
        cor[lag] = xy / Math.sqrt(Math.max(1e-12, xx * yy));
      }
      let lag = 0;
      for (let k = lo + 1; k < hi; k++) if (cor[k] > 0.82 && cor[k] >= cor[k - 1] && cor[k] > cor[k + 1]) { lag = k; break; }
      if (lag && energy / 256 > 0.00002) {
        const c = cor[lag], delta = 0.5 * (cor[lag - 1] - cor[lag + 1]) / (cor[lag - 1] - 2 * c + cor[lag + 1] || 1);
        const hz = dsRate / (lag + Math.max(-0.5, Math.min(0.5, delta)));
        state.f0 = hz;
        const midi = 69 + 12 * Math.log2(hz / 440);
        const allowed = params.scale < 0.5 ? null : params.scale < 1.5 ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
        let note = Math.round(midi), distance = Infinity;
        for (let n = Math.floor(midi) - 2; n <= Math.ceil(midi) + 2; n++) {
          if ((!allowed || allowed.includes(((n - Math.round(params.root)) % 12 + 12) % 12)) && Math.abs(n - midi) < distance) { note = n; distance = Math.abs(n - midi); }
        }
        state.target = Math.pow(2, (note - midi) * params.amount / 12);
      } else { state.target = 1; state.f0 = 0; }
    }
  }
  state.ratio += (state.target - state.ratio) * (0.00003 + params.speed * 0.001);
  state.phase = (state.phase + (1 - state.ratio) / win + 1) % 1;
  for (let ch = 0; ch < 2; ch++) {
    const line = state.line[ch]; line[state.w] = input[ch][i]; let y = 0;
    for (let h = 0; h < 2; h++) {
      const p = (state.phase + h * 0.5) % 1, gain = Math.sin(Math.PI * p) ** 2;
      y += read(line, state.w - 4 - p * win) * gain;
    }
    output[ch][i] = input[ch][i] * (1 - params.mix) + y * params.mix;
  }
  state.w = (state.w + 1) % state.line[0].length;
}`,
  },
  {
    name: 'Chorus / Doubler', type: 'effect',
    params: [param('rate', 'Rate Hz', 0.05, 5, 0.7), param('depth', 'Depth ms', 0, 12, 3), param('delay', 'Double delay ms', 8, 45, 22), param('mix', 'Mix', 0, 1, 0.45)],
    code: `${delayHelpers}
if (!state.line) { state.line = [new Float32Array(Math.ceil(sampleRate * 0.1)), new Float32Array(Math.ceil(sampleRate * 0.1))]; state.w = 0; state.phase = 0; }
for (let i = 0; i < output[0].length; i++) {
  for (let ch = 0; ch < 2; ch++) {
    const line = state.line[ch]; line[state.w] = input[ch][i];
    const d = (params.delay + Math.sin(state.phase + ch * 1.9) * params.depth) * sampleRate / 1000;
    const other = read(line, state.w - Math.max(2, d));
    output[ch][i] = input[ch][i] * (1 - params.mix * 0.5) + other * params.mix * 0.5;
  }
  state.phase = (state.phase + 2 * Math.PI * params.rate / sampleRate) % (Math.PI * 2);
  state.w = (state.w + 1) % state.line[0].length;
}`,
  },
  {
    name: '8D Spatial Orbit', type: 'effect',
    params: [param('rate', 'Orbits per second', 0.02, 2, 0.12), param('depth', 'Orbit depth', 0, 1, 1), param('mix', 'Mix', 0, 1, 1)],
    code: `${delayHelpers}
// Equal-power orbit with interaural delay and distance. Listen on headphones.
if (!state.line) { state.line = new Float32Array(256); state.w = 0; state.phase = 0; }
for (let i = 0; i < output[0].length; i++) {
  const x = (input[0][i] + input[1][i]) * 0.5; state.line[state.w] = x;
  const pan = Math.sin(state.phase) * params.depth;
  const distance = 1 - (Math.cos(state.phase) + 1) * 0.12 * params.depth;
  const delay = Math.abs(pan) * sampleRate * 0.0006;
  const left = read(state.line, state.w - (pan > 0 ? delay : 0)) * Math.cos((pan + 1) * Math.PI / 4) * distance;
  const right = read(state.line, state.w - (pan < 0 ? delay : 0)) * Math.sin((pan + 1) * Math.PI / 4) * distance;
  output[0][i] = input[0][i] * (1 - params.mix) + left * params.mix;
  output[1][i] = input[1][i] * (1 - params.mix) + right * params.mix;
  state.w = (state.w + 1) % 256; state.phase = (state.phase + 2 * Math.PI * params.rate / sampleRate) % (Math.PI * 2);
}`,
  },
  {
    name: 'Walkie-Talkie', type: 'effect',
    params: [param('grit', 'Radio grit', 0, 1, 0.55), param('squelch', 'Squelch', 0, 0.1, 0.005, 0.001), param('mix', 'Mix', 0, 1, 1)],
    code: `
if (!state.lp) { state.lp = [0, 0]; state.hp = [0, 0]; state.env = 0; state.held = [0, 0]; state.n = 0; }
const low = 1 - Math.exp(-2 * Math.PI * 2700 / sampleRate), high = 1 - Math.exp(-2 * Math.PI * 460 / sampleRate);
for (let i = 0; i < output[0].length; i++) {
  state.env = Math.max(Math.abs(input[0][i]), state.env * 0.999);
  for (let ch = 0; ch < 2; ch++) {
    const x = input[ch][i]; state.hp[ch] += high * (x - state.hp[ch]);
    let y = Math.tanh((x - state.hp[ch]) * (1 + params.grit * 10));
    if (state.n % (1 + Math.floor(params.grit * 5)) === 0) state.held[ch] = Math.round(y * 96) / 96;
    state.lp[ch] += low * (state.held[ch] - state.lp[ch]);
    y = state.env > params.squelch ? state.lp[ch] * 0.65 : 0;
    output[ch][i] = x * (1 - params.mix) + y * params.mix;
  }
  state.n++;
}`,
  },
  {
    name: 'Underwater', type: 'effect',
    params: [param('depth', 'Depth', 0, 1, 0.75), param('motion', 'Water motion', 0, 1, 0.3), param('mix', 'Mix', 0, 1, 1)],
    code: `
if (!state.lp) { state.lp = [[0, 0], [0, 0]]; state.phase = 0; }
for (let i = 0; i < output[0].length; i++) {
  const cutoff = (350 + 4200 * (1 - params.depth) ** 2) * (1 + Math.sin(state.phase) * params.motion * 0.35);
  const k = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const x = input[ch][i]; state.lp[ch][0] += k * (x - state.lp[ch][0]); state.lp[ch][1] += k * (state.lp[ch][0] - state.lp[ch][1]);
    const wet = state.lp[ch][1] * (1 + Math.sin(state.phase * 2.7 + ch * 0.5) * params.motion * 0.12);
    output[ch][i] = x * (1 - params.mix) + wet * params.mix;
  }
  state.phase = (state.phase + 2 * Math.PI * 0.42 / sampleRate) % (Math.PI * 20);
}`,
  },
  {
    name: 'Stereo Widening', type: 'effect',
    params: [param('width', 'Width', 0, 2, 1.5), param('mono', 'Mono spread', 0, 1, 0.2), param('mix', 'Mix', 0, 1, 1)],
    code: `
if (!state.line) { state.line = new Float32Array(Math.ceil(sampleRate * 0.016)); state.w = 0; }
for (let i = 0; i < output[0].length; i++) {
  const l = input[0][i], r = input[1][i], mid = (l + r) * 0.5;
  const delayed = state.line[state.w]; state.line[state.w] = mid; state.w = (state.w + 1) % state.line.length;
  // Added mono decorrelation cancels exactly on mono fold-down.
  const side = ((l - r) * 0.5 + (mid - delayed) * params.mono * 0.5) * params.width;
  output[0][i] = l * (1 - params.mix) + (mid + side) * params.mix;
  output[1][i] = r * (1 - params.mix) + (mid - side) * params.mix;
}`,
  },
  {
    name: 'Bass Enhancement', type: 'effect',
    params: [param('amount', 'Bass amount', 0, 1, 0.45), param('frequency', 'Bass cutoff Hz', 50, 250, 125, 1), param('harmonics', 'Bass harmonics', 0, 1, 0.25), param('mix', 'Mix', 0, 1, 1)],
    code: `
if (!state.low) state.low = [[0, 0], [0, 0]];
const k = 1 - Math.exp(-2 * Math.PI * params.frequency / sampleRate);
for (let i = 0; i < output[0].length; i++) for (let ch = 0; ch < 2; ch++) {
  const x = input[ch][i]; state.low[ch][0] += k * (x - state.low[ch][0]); state.low[ch][1] += k * (state.low[ch][0] - state.low[ch][1]);
  const low = state.low[ch][1], harmonic = Math.tanh(low * 3) / 3 - low;
  const y = x + low * params.amount * 1.8 + harmonic * params.harmonics;
  output[ch][i] = x * (1 - params.mix) + y * params.mix;
}`,
  },
];
