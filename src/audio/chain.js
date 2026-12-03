// Per-track signal chain: input → EQ → compressor → drive → delay → reverb →
// automation gain → pan → fader → mute → meter → destination.
// Built the same way on an AudioContext (live) and an OfflineAudioContext (bounce).
import { distortionCurve, getImpulse } from './dsp.js';
import { dynamicsNode } from './dynamicsCore.js';
import { createNoiseGate } from './noiseGate.js';

export const DEFAULT_FX = {
  eq: { on: false, low: 0, mid: 0, high: 0 },
  comp: { on: false, threshold: -18, ratio: 4, attack: 0.01, release: 0.2 },
  dist: { on: false, amount: 0.3 },
  delay: { on: false, time: 0.375, feedback: 0.35, mix: 0.3 },
  reverb: { on: false, decay: 2.2, mix: 0.25 },
};

/** A block with a dry path and an effect path, mixed by two gains. */
function slot(ctx, effectIn, effectOut) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  input.connect(dry).connect(output);
  input.connect(effectIn);
  effectOut.connect(wet).connect(output);
  return { input, output, dry, wet };
}

function setMix(ctx, s, dry, wet) {
  if (ctx instanceof OfflineAudioContext) {
    s.dry.gain.value = dry;
    s.wet.gain.value = wet;
    return;
  }
  const t = ctx.currentTime;
  s.dry.gain.setTargetAtTime(dry, t, 0.01);
  s.wet.gain.setTargetAtTime(wet, t, 0.01);
}

function setNow(ctx, param, value) {
  if (ctx instanceof OfflineAudioContext) param.value = value;
  else param.setTargetAtTime(value, ctx.currentTime, 0.015);
}

export function createTrackChain(ctx, dest) {
  const input = ctx.createGain();
  const gate = createNoiseGate(ctx);
  gate.update(-80);

  // 3-band EQ
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 220;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1100;
  mid.Q.value = 0.9;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 4200;
  low.connect(mid).connect(high);
  const eq = slot(ctx, low, high);

  const comp = ctx.createDynamicsCompressor();
  const makeup = ctx.createGain();
  comp.connect(makeup);
  const compSlot = slot(ctx, comp, makeup);

  const shaper = ctx.createWaveShaper();
  shaper.oversample = '4x';
  const driveOut = ctx.createGain();
  shaper.connect(driveOut);
  const distSlot = slot(ctx, shaper, driveOut);

  const delay = ctx.createDelay(4);
  const feedback = ctx.createGain();
  delay.connect(feedback).connect(delay);
  const delaySlot = slot(ctx, delay, delay);

  const convolver = ctx.createConvolver();
  const revSlot = slot(ctx, convolver, convolver);

  const autoGain = ctx.createGain();
  const panner = ctx.createStereoPanner();
  const fader = ctx.createGain();
  const muteGain = ctx.createGain();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  // delay compensation: tracks without look-ahead plugins wait for those with them
  const pdc = ctx.createDelay(2);

  // insert point for user plugins, after the built-in effects
  const pluginIn = ctx.createGain();
  const pluginOut = ctx.createGain();

  input.connect(gate.input);
  gate.output.connect(eq.input);
  eq.output.connect(compSlot.input);
  compSlot.output.connect(distSlot.input);
  distSlot.output.connect(delaySlot.input);
  delaySlot.output.connect(revSlot.input);
  revSlot.output.connect(pluginIn);
  pluginIn.connect(pluginOut);
  pluginOut.connect(autoGain);
  autoGain.connect(panner).connect(fader).connect(muteGain);
  muteGain.connect(analyser);
  muteGain.connect(pdc).connect(dest);

  let reverbDecay = null;

  let instrumentOut = null;

  const chain = {
    input,
    autoGain,
    panner,
    analyser,
    plugins: new Map(), // instance id -> { key, runtime }
    /** Hold this track back by `seconds` so it lines up with tracks whose plugins look ahead. */
    setCompensation(seconds) {
      const v = Math.max(0, Math.min(2, seconds || 0));
      if (Math.abs(pdc.delayTime.value - v) > 1e-9) pdc.delayTime.value = v;
    },
    instrument: null, // { key, runtime } for an instrument plugin
    /** Re-wire the plugin insert chain in this order of runtimes. */
    setPluginOrder(runtimes) {
      pluginIn.disconnect();
      for (const r of this._wired || []) {
        try {
          r.output.disconnect(pluginOut);
        } catch {
          /* wired elsewhere */
        }
        try {
          r.output.disconnect();
        } catch {
          /* nothing connected */
        }
      }
      let node = pluginIn;
      for (const r of runtimes) {
        node.connect(r.input);
        node = r.output;
      }
      node.connect(pluginOut);
      this._wired = runtimes;
    },
    /** Use an instrument plugin's output as this track's sound source. */
    setInstrumentOutput(node) {
      if (instrumentOut) {
        try {
          instrumentOut.disconnect(input);
        } catch {
          /* already gone */
        }
      }
      instrumentOut = node;
      if (node) node.connect(input);
    },
    /** Apply a track's settings. `audible` folds in mute/solo. */
    update(track, audible, panAutomated) {
      gate.update(track.type === 'audio' ? track.noiseGateDb ?? -80 : -80);
      const fx = { ...DEFAULT_FX, ...(track.fx || {}) };
      setNow(ctx, low.gain, fx.eq.low);
      setNow(ctx, mid.gain, fx.eq.mid);
      setNow(ctx, high.gain, fx.eq.high);
      setMix(ctx, eq, fx.eq.on ? 0 : 1, fx.eq.on ? 1 : 0);

      comp.threshold.value = fx.comp.threshold;
      comp.ratio.value = fx.comp.ratio;
      comp.attack.value = fx.comp.attack;
      comp.release.value = fx.comp.release;
      comp.knee.value = 6;
      // gentle automatic make-up so engaging the compressor doesn't drop the level
      makeup.gain.value = Math.pow(10, (-fx.comp.threshold * (1 - 1 / fx.comp.ratio)) / 40);
      setMix(ctx, compSlot, fx.comp.on ? 0 : 1, fx.comp.on ? 1 : 0);

      shaper.curve = distortionCurve(fx.dist.amount);
      driveOut.gain.value = 1 / (1 + fx.dist.amount * 1.5);
      setMix(ctx, distSlot, fx.dist.on ? 0 : 1, fx.dist.on ? 1 : 0);

      setNow(ctx, delay.delayTime, fx.delay.time);
      setNow(ctx, feedback.gain, Math.min(0.92, fx.delay.feedback));
      setMix(ctx, delaySlot, 1, fx.delay.on ? fx.delay.mix : 0);

      if (fx.reverb.on && reverbDecay !== fx.reverb.decay) {
        reverbDecay = fx.reverb.decay;
        convolver.buffer = getImpulse(ctx, fx.reverb.decay);
      }
      setMix(ctx, revSlot, 1, fx.reverb.on ? fx.reverb.mix : 0);

      if (!panAutomated) setNow(ctx, panner.pan, track.pan);
      setNow(ctx, fader.gain, track.volume);
      setNow(ctx, muteGain.gain, audible ? 1 : 0);
    },
    disconnect() {
      try {
        input.disconnect();
        gate.disconnect();
        muteGain.disconnect();
        pdc.disconnect();
      } catch {
        /* already disconnected */
      }
    },
  };
  return chain;
}

/** Master bus: fader → analyser → destination. */
/** Mastering settings; off by default, so older songs sound exactly as before. */
export const DEFAULT_MASTER = {
  on: false,
  low: 0, // dB, shelf at 120 Hz
  mid: 0, // dB, bell at 2.5 kHz
  high: 0, // dB, shelf at 10 kHz
  comp: { on: false, threshold: -18, ratio: 2, attack: 0.03, release: 0.25, makeup: 0 },
  drive: 0, // 0..1 tape-style saturation
  width: 1, // 0 mono .. 2 extra wide
  output: 0, // dB before the limiter
};

/** Gentle odd-symmetric saturation (silence stays silence). */
function saturationCurve(drive) {
  const n = 2049;
  const k = 1 + drive * 5;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    c[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return c;
}

export function createMaster(ctx) {
  const input = ctx.createGain();
  // mastering section: EQ -> glue compressor -> saturation -> stereo width -> output gain
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 120;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 2500;
  mid.Q.value = 0.8;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 10000;
  // glue compressor: Velstave's own compressor worklet (Web Audio's built-in one adds
  // hidden makeup gain). Until the worklet has loaded (a few ms) the signal passes straight.
  const compIn = ctx.createGain();
  const wire = ctx.createGain();
  let glue = null;
  const makeup = ctx.createGain();
  const sat = ctx.createWaveShaper();
  sat.oversample = '4x';
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  const ll = ctx.createGain();
  const lr = ctx.createGain();
  const rl = ctx.createGain();
  const rr = ctx.createGain();
  const out = ctx.createGain();
  input.connect(low).connect(mid).connect(high).connect(compIn);
  compIn.connect(wire).connect(makeup);
  makeup.connect(sat).connect(split);
  split.connect(ll, 0).connect(merge, 0, 0);
  split.connect(rl, 1).connect(merge, 0, 0);
  split.connect(rr, 1).connect(merge, 0, 1);
  split.connect(lr, 0).connect(merge, 0, 1);
  merge.connect(out);
  // bypass: the dry path and the mastered path, one of them at 0
  const wet = ctx.createGain();
  const dry = ctx.createGain();
  const sum = ctx.createGain();
  out.connect(wet).connect(sum);
  input.connect(dry).connect(sum);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;
  // DynamicsCompressor has an attack and cannot enforce a sample peak ceiling
  // on sudden transients. The final guard catches those overshoots in both
  // live playback and export; normal levels remain linear.
  const ceiling = ctx.createWaveShaper();
  const curve = new Float32Array(65537);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.max(-0.98, Math.min(0.98, i * 2 / (curve.length - 1) - 1));
  ceiling.curve = curve;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  sum.connect(limiter).connect(ceiling).connect(analyser).connect(ctx.destination);
  let lastDrive = null;
  let current = DEFAULT_MASTER;
  const update = (m = DEFAULT_MASTER) => {
    current = m || DEFAULT_MASTER;
    const s = { ...DEFAULT_MASTER, ...m, comp: { ...DEFAULT_MASTER.comp, ...(m?.comp || {}) } };
    setNow(ctx, wet.gain, s.on ? 1 : 0);
    setNow(ctx, dry.gain, s.on ? 0 : 1);
    setNow(ctx, low.gain, s.low);
    setNow(ctx, mid.gain, s.mid);
    setNow(ctx, high.gain, s.high);
    const c = s.comp;
    if (glue) {
      // off = ratio 1: exactly unity, so turning the glue off changes nothing
      setNow(ctx, glue.param('threshold'), c.threshold);
      setNow(ctx, glue.param('ratio'), c.on ? c.ratio : 1);
      setNow(ctx, glue.param('attack'), Math.max(0.0001, c.attack));
      setNow(ctx, glue.param('release'), Math.max(0.01, c.release));
      setNow(ctx, glue.param('knee'), 6);
      setNow(ctx, glue.param('detectHp'), 60); // the low end doesn't pump the whole mix
    }
    setNow(ctx, makeup.gain, c.on ? 10 ** (c.makeup / 20) : 1);
    if (s.drive !== lastDrive) {
      sat.curve = s.drive > 0.001 ? saturationCurve(s.drive) : null;
      lastDrive = s.drive;
    }
    const w = Math.max(0, Math.min(2, s.width));
    setNow(ctx, ll.gain, (1 + w) / 2);
    setNow(ctx, rr.gain, (1 + w) / 2);
    setNow(ctx, lr.gain, (1 - w) / 2);
    setNow(ctx, rl.gain, (1 - w) / 2);
    setNow(ctx, out.gain, 10 ** (s.output / 20));
  };
  update(DEFAULT_MASTER);
  const ready = dynamicsNode(ctx).then((d) => {
    glue = d;
    compIn.connect(d.node).connect(makeup);
    compIn.disconnect(wire);
    update(current);
  }, () => { /* no AudioWorklet: the glue stays a straight wire */ });
  return {
    input,
    analyser,
    ready,
    glueMeter: () => glue?.meter.reductionDb ?? 0,
    update,
    setVolume(v) {
      setNow(ctx, input.gain, v);
    },
  };
}

/** Which tracks can be heard, given mute and solo. */
export function audibleSet(tracks) {
  const anySolo = tracks.some((t) => t.solo);
  const set = new Set();
  for (const t of tracks) if (!t.mute && (!anySolo || t.solo)) set.add(t.id);
  return set;
}
