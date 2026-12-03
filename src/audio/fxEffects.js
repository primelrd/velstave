// Velstave's effect collection: reverbs, echoes, modulation, saturation,
// stereo, dynamics helpers, noise tools and the limiter / loudness meter.
// The DSP is in fxWorklets.js; here are the controls, defaults and presets.
import { fxNode } from './fxWorklets.js';

const set = (ctx, param, v) => {
  if (!param || !Number.isFinite(v)) return;
  if (ctx instanceof OfflineAudioContext) param.value = v;
  else param.setTargetAtTime(v, ctx.currentTime, 0.015);
};
const P = (id, name, min, max, def, step = 0.01, extra = {}) => ({ id, name, min, max, default: def, step, ...extra });

/** A native effect built on one worklet processor; `map` turns controls into processor parameters. */
function worklet(processor, options, def, map, extra = {}) {
  return {
    ...def,
    ...extra,
    async build(ctx, inst) {
      // settings the processor needs before its first sample (a learned noise profile)
      const fx = await fxNode(ctx, processor, { ...options, ...(extra.startOptions?.(inst) || {}) });
      const input = ctx.createGain();
      input.connect(fx.node);
      return {
        input,
        output: fx.node,
        probes: { live: fx.live, port: fx.node.port },
        update(p, inst) {
          for (const [k, v] of Object.entries(map(p))) set(ctx, fx.param(k), v);
          extra.onUpdate?.(fx, p, inst);
        },
      };
    },
  };
}

const reverb = (kind, name, description, d, presets) => worklet('slatewave-reverb', { kind }, {
  name, category: 'Reverb', description, presets,
  params: [
    P('size', 'Size', 0, 1, d.size), P('decay', 'Decay s', 0.2, kind === 1 ? 12 : 6, d.decay, 0.05), P('damping', 'Damping', 0, 0.95, d.damping),
    P('predelay', 'Pre-delay ms', 0, 200, d.predelay, 1), P('diffusion', 'Diffusion', 0, 1, d.diffusion), P('early', 'Early reflections', 0, 2, d.early),
    P('srcX', 'Source left/right', 0, 1, 0.5), P('srcY', 'Source distance', 0, 1, 0.3), P('width', 'Width', 0, 1, 1), P('mix', 'Mix', 0, 1, d.mix),
  ],
}, (p) => p);

const mod = (mode, name, description, params, presets) => worklet('slatewave-mod', { mode }, { name, category: 'Modulation', description, params, presets }, (p) => ({
  rate: p.rate ?? 1, depth: p.depth ?? 0.5, feedback: p.feedback ?? 0, delay: p.delay ?? 12, spread: p.spread ?? 0.5, shape: p.shape ?? 0, mix: p.mix ?? 0.5,
}));

const echo = (kind, name, description, params, presets) => worklet('slatewave-echo', { kind }, { name, category: 'Delay', description, params, presets }, (p) => ({
  timeL: p.timeL, timeR: p.timeR, feedback: p.feedback, pingpong: p.pingpong ?? 0, lowcut: p.lowcut, highcut: p.highcut, wow: p.wow ?? 0, flutter: p.flutter ?? 0, drive: p.drive ?? 0, mix: p.mix,
}));

export const FX_EFFECTS = {
  'room-reverb': reverb(0, 'Room Reverb', 'A small-to-medium room. Drag the sound source around the room: the early reflections come from its walls.', { size: 0.4, decay: 0.8, damping: 0.45, predelay: 8, diffusion: 0.6, early: 1, mix: 0.25 },
    { 'Vocal Booth': { size: 0.15, decay: 0.35, damping: 0.6, mix: 0.18 }, 'Live Room': { size: 0.55, decay: 1.1, damping: 0.35, mix: 0.28 }, 'Bedroom Lo-Fi': { size: 0.3, decay: 0.6, damping: 0.75, mix: 0.3 } }),
  'hall-reverb': reverb(1, 'Hall Reverb', 'A large hall with long, smooth tails. Pre-delay keeps the voice clear in front of it.', { size: 0.6, decay: 2.8, damping: 0.4, predelay: 25, diffusion: 0.8, early: 0.6, mix: 0.25 },
    { 'Concert Hall': { size: 0.7, decay: 3.2, predelay: 30, mix: 0.25 }, 'Dreamy Wash': { size: 1, decay: 7, damping: 0.55, predelay: 60, mix: 0.45 }, 'Ballad Vocal': { size: 0.5, decay: 2.2, predelay: 40, mix: 0.2 } }),
  'plate-reverb': reverb(2, 'Plate Reverb', 'A bright, dense metal-plate style reverb: no walls, instant density. Classic on vocals and snares.', { size: 0.5, decay: 1.8, damping: 0.25, predelay: 10, diffusion: 0.9, early: 0, mix: 0.22 },
    { 'Vocal Plate': { decay: 1.6, damping: 0.3, predelay: 20, mix: 0.2 }, 'Snare Shine': { decay: 1.2, damping: 0.15, mix: 0.3 } }),
  'stereo-delay': echo('stereo', 'Stereo Delay', 'Two echoes, left and right, or ping-pong between them. Sync buttons set the times to the song tempo.', [
    P('timeL', 'Left ms', 1, 2500, 375, 1), P('timeR', 'Right ms', 1, 2500, 500, 1), P('feedback', 'Feedback', 0, 0.95, 0.35), P('pingpong', 'Ping-pong', 0, 1, 0, 1),
    P('lowcut', 'Low cut Hz', 20, 1000, 150, 1), P('highcut', 'High cut Hz', 1000, 20000, 7000, 10), P('mix', 'Mix', 0, 1, 0.3),
  ], { 'Slap Back': { timeL: 95, timeR: 110, feedback: 0.1, mix: 0.25 }, 'Ping-Pong Eighths': { timeL: 375, timeR: 375, pingpong: 1, feedback: 0.45, mix: 0.3 } }),
  'tape-delay': echo('tape', 'Tape Echo', 'A tape-style echo: repeats get darker and grittier, and wow and flutter make them waver.', [
    P('timeL', 'Time ms', 20, 2000, 330, 1), P('timeR', 'Right offset ms', 20, 2000, 345, 1), P('feedback', 'Feedback', 0, 0.95, 0.45), P('wow', 'Wow', 0, 1, 0.3), P('flutter', 'Flutter', 0, 1, 0.25),
    P('drive', 'Tape drive', 0, 1, 0.35), P('lowcut', 'Low cut Hz', 20, 1000, 120, 1), P('highcut', 'High cut Hz', 1000, 12000, 3500, 10), P('mix', 'Mix', 0, 1, 0.3),
  ], { 'Dub Echo': { timeL: 430, timeR: 440, feedback: 0.7, drive: 0.5, highcut: 2500, mix: 0.35 }, 'Warm Slap': { timeL: 120, timeR: 128, feedback: 0.15, wow: 0.15, mix: 0.25 } }),
  chorus: mod('chorus', 'Chorus', 'Two gently swaying copies around the sound, spread left and right.', [P('rate', 'Rate Hz', 0.05, 5, 0.8), P('depth', 'Depth', 0, 1, 0.5), P('delay', 'Delay ms', 5, 30, 14, 0.5), P('spread', 'Stereo spread', 0, 1, 0.5), P('mix', 'Mix', 0, 1, 0.45)], { 'Lush Keys': { rate: 0.5, depth: 0.7, mix: 0.5 }, 'Subtle Guitar': { rate: 1.1, depth: 0.3, mix: 0.3 } }),
  'vocal-doubler': mod('doubler', 'Vocal Doubler', 'Makes one take sound like two: a copy that drifts slightly in time and pitch, like a second performance.', [P('depth', 'Looseness', 0, 1, 0.5), P('delay', 'Delay ms', 10, 45, 22, 0.5), P('rate', 'Drift speed', 0.1, 5, 1), P('mix', 'Mix', 0, 1, 0.5)], { 'Tight Double': { depth: 0.3, delay: 15, mix: 0.45 }, 'Wide Double': { depth: 0.7, delay: 30, mix: 0.55 } }),
  flanger: mod('flanger', 'Flanger', 'A very short swept delay that sweeps a comb of notches through the sound.', [P('rate', 'Rate Hz', 0.02, 5, 0.25), P('depth', 'Depth', 0, 1, 0.7), P('feedback', 'Feedback', -0.95, 0.95, 0.5), P('spread', 'Stereo spread', 0, 1, 0.25), P('mix', 'Mix', 0, 1, 0.6)], { 'Jet Sweep': { rate: 0.12, depth: 0.9, feedback: 0.8 } }),
  phaser: mod('phaser', 'Phaser', 'Six all-pass stages swept by an LFO: moving notches that swirl.', [P('rate', 'Rate Hz', 0.02, 5, 0.4), P('depth', 'Depth', 0, 1, 0.7), P('feedback', 'Feedback', -0.9, 0.9, 0.4), P('spread', 'Stereo spread', 0, 1, 0.3), P('mix', 'Mix', 0, 1, 0.6)], { 'Slow Swirl': { rate: 0.15, depth: 0.8, feedback: 0.6 } }),
  tremolo: mod('tremolo', 'Tremolo', 'The level rises and falls with the LFO.', [P('rate', 'Rate Hz', 0.1, 15, 4), P('depth', 'Depth', 0, 1, 0.6), P('shape', 'Shape (sine to triangle)', 0, 1, 0), P('spread', 'Stereo spread', 0, 1, 0), P('mix', 'Mix', 0, 1, 1)], { 'Surf Guitar': { rate: 6, depth: 0.7 }, 'Slow Pulse': { rate: 1.5, depth: 0.5 } }),
  'auto-pan': mod('autopan', 'Auto-Pan', 'The sound travels left and right with the LFO.', [P('rate', 'Rate Hz', 0.05, 10, 0.5), P('depth', 'Width', 0, 1, 0.8), P('shape', 'Shape (sine to triangle)', 0, 1, 0), P('mix', 'Mix', 0, 1, 1)], { 'Slow Drift': { rate: 0.15, depth: 0.6 } }),
  'tape-saturation': worklet('slatewave-shape', { mode: 'tape' }, {
    name: 'Tape Saturation', category: 'Saturation', description: 'Warm, rounded saturation with a touch of tape asymmetry and a softened top end.',
    params: [P('drive', 'Drive', 0, 1, 0.4), P('bias', 'Bias (asymmetry)', 0, 1, 0.3), P('tone', 'Tone Hz', 2000, 20000, 14000, 10), P('output', 'Output dB', -18, 6, 0, 0.1), P('mix', 'Mix', 0, 1, 1)],
    presets: { 'Gentle Glue': { drive: 0.25, bias: 0.2, tone: 16000 }, 'Lo-Fi Cassette': { drive: 0.7, bias: 0.5, tone: 6000, output: -2 } },
  }, (p) => ({ drive: p.drive, a: p.bias, b: 0, tone: p.tone, output: p.output, mix: p.mix, bits: 16, down: 1 })),
  'soft-clipper': worklet('slatewave-shape', { mode: 'clip' }, {
    name: 'Soft Clipper', category: 'Saturation', description: 'Rounds off peaks above a ceiling instead of letting them hit hard: louder drums and bass without harsh clipping.',
    params: [P('drive', 'Drive', 0, 1, 0.2), P('ceiling', 'Ceiling dB', -24, 0, -3, 0.1), P('softness', 'Softness', 0, 1, 0.4), P('output', 'Output dB', -18, 6, 0, 0.1), P('mix', 'Mix', 0, 1, 1)],
  }, (p) => ({ drive: p.drive, a: 10 ** (p.ceiling / 20), b: p.softness, tone: 20000, output: p.output, mix: p.mix, bits: 16, down: 1 })),
  bitcrusher: worklet('slatewave-shape', { mode: 'crush' }, {
    name: 'Bitcrusher', category: 'Saturation', description: 'Fewer bits and a lower sample rate: from subtle grit to 8-bit game sounds.',
    params: [P('bits', 'Bits', 1, 16, 8, 1), P('down', 'Rate divide', 1, 40, 4, 1), P('drive', 'Drive', 0, 1, 0), P('output', 'Output dB', -18, 6, 0, 0.1), P('mix', 'Mix', 0, 1, 1)],
    presets: { 'Retro Console': { bits: 6, down: 8 }, 'Subtle Grit': { bits: 12, down: 2, mix: 0.5 } },
  }, (p) => ({ bits: p.bits, down: p.down, drive: p.drive, output: p.output, mix: p.mix, a: 0, b: 0, tone: 20000 })),
  'transient-shaper': worklet('slatewave-transient', {}, {
    name: 'Transient Shaper', category: 'Dynamics', description: 'More or less punch on each hit (attack), and more or less ring after it (sustain), whatever the level.',
    params: [P('attack', 'Attack %', -100, 100, 30, 1), P('sustain', 'Sustain %', -100, 100, 0, 1), P('output', 'Output dB', -12, 12, 0, 0.1)],
    presets: { 'Punchy Drums': { attack: 60, sustain: -20 }, 'Tighten Room': { attack: 10, sustain: -60 } },
  }, (p) => p),
  'noise-gate': worklet('slatewave-gate', {}, {
    name: 'Noise Gate', category: 'Dynamics', description: 'Closes when the sound falls below the threshold, so hum and room noise between phrases go quiet.',
    params: [P('threshold', 'Threshold dB', -80, 0, -45, 0.5), P('range', 'Range dB', 0, 80, 40, 1), P('attack', 'Attack ms', 0.1, 50, 1, 0.1), P('hold', 'Hold ms', 0, 500, 40, 1), P('release', 'Release ms', 5, 1000, 120, 1), P('hpf', 'Sidechain HPF Hz', 0, 500, 0, 5)],
  }, (p) => p),
  'noise-reduction': worklet('slatewave-denoise', {}, {
    name: 'Noise Reduction', category: 'Repair', description: 'Learns what the background noise sounds like (play a few seconds of noise alone with Learn on), then turns it down in every frequency band where it covers the sound.',
    params: [P('reduction', 'Reduction dB', 0, 40, 18, 0.5), P('sensitivity', 'Sensitivity dB', -10, 10, 0, 0.5), P('learn', 'Learn', 0, 1, 0, 1)],
  }, (p) => p, {
    latency: (sr) => 1023 / sr,
    startOptions: (inst) => (inst?.noiseProfile ? { noise: inst.noiseProfile } : {}),
    onUpdate(fx, p, inst) {
      // a learned profile saved with the song goes back to the processor
      if (fx.sentProfile === undefined) fx.sentProfile = inst?.noiseProfile;
      if (inst?.noiseProfile && fx.sentProfile !== inst.noiseProfile) { fx.node.port.postMessage({ noise: inst.noiseProfile }); fx.sentProfile = inst.noiseProfile; }
    },
  }),
  'master-limiter': worklet('slatewave-limiter', {}, {
    name: 'Limiter', category: 'Mastering', description: 'Look-ahead peak limiter: nothing gets past the ceiling, and the gain comes down just before each peak instead of after it.',
    params: [P('input', 'Input gain dB', 0, 24, 0, 0.1), P('ceiling', 'Ceiling dB', -12, 0, -1, 0.1), P('release', 'Release ms', 5, 1000, 80, 1)],
    presets: { 'Transparent': { input: 2, ceiling: -1, release: 120 }, 'Loud Master': { input: 8, ceiling: -0.8, release: 60 } },
  }, (p) => p, { latency: (sr) => Math.round(sr * 0.005) / sr }),
  'loudness-meter': worklet('slatewave-loudness', {}, {
    name: 'Loudness Meter', category: 'Mastering', description: 'Measures loudness as streaming services do (LUFS, BS.1770): momentary, short-term and integrated. It does not change the sound.',
    params: [P('target', 'Target LUFS', -24, -6, -14, 0.5)],
  }, () => ({})),
  'stereo-widener': {
    name: 'Stereo Widener', category: 'Stereo', description: 'Widens (or narrows) the stereo image by turning the side signal up or down, keeping the bass in mono so it stays solid.',
    params: [P('width', 'Width', 0, 2, 1.4), P('bassMono', 'Mono below Hz', 0, 400, 120, 1), P('output', 'Output dB', -12, 6, 0, 0.1)],
    presets: { 'Wide Chorus': { width: 1.7, bassMono: 150 }, 'Mono Check': { width: 0, bassMono: 0 } },
    build(ctx) {
      const input = ctx.createGain();
      input.channelCount = 2; input.channelCountMode = 'explicit';
      const split = ctx.createChannelSplitter(2);
      const merge = ctx.createChannelMerger(2);
      // mid = (L+R)/2, side = (L-R)/2; side is high-passed (bass in mono) and scaled by the width
      const mid = ctx.createGain(); mid.gain.value = 0.5;
      const sideL = ctx.createGain(); sideL.gain.value = 0.5;
      const sideR = ctx.createGain(); sideR.gain.value = -0.5;
      const side = ctx.createGain();
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.Q.value = 20 * Math.log10(Math.SQRT1_2);
      const widthG = ctx.createGain();
      const neg = ctx.createGain(); neg.gain.value = -1;
      const out = ctx.createGain();
      input.connect(split);
      split.connect(mid, 0); split.connect(mid, 1);
      split.connect(sideL, 0); split.connect(sideR, 1);
      sideL.connect(side); sideR.connect(side);
      side.connect(hp).connect(widthG);
      mid.connect(merge, 0, 0); mid.connect(merge, 0, 1);
      widthG.connect(merge, 0, 0);
      widthG.connect(neg).connect(merge, 0, 1);
      merge.connect(out);
      const outSplit = ctx.createChannelSplitter(2);
      const anL = ctx.createAnalyser(); const anR = ctx.createAnalyser();
      anL.fftSize = anR.fftSize = 1024;
      out.connect(outSplit); outSplit.connect(anL, 0); outSplit.connect(anR, 1);
      return {
        input,
        output: out,
        probes: { anL, anR },
        update(p) {
          set(ctx, widthG.gain, p.width);
          set(ctx, hp.frequency, Math.max(1, p.bassMono));
          set(ctx, out.gain, 10 ** (p.output / 20));
        },
      };
    },
  },
};
