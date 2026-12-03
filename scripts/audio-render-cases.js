import { synthVoice, SYNTH_PRESETS, REQUESTED_SYNTH_PRESETS, playSample, drumHit } from '../src/audio/instruments.js';
import { createMaster, createTrackChain } from '../src/audio/chain.js';
import { scheduleWindow } from '../src/audio/schedule.js';
import { compileCustom } from '../src/audio/pluginHost.js';
import { ADVANCED_TEMPLATES } from '../src/audio/advancedEffects.js';
import { TEMPLATES } from '../src/audio/pluginTemplates.js';
import { renderProject } from '../src/audio/render.js';
import { encodeWav } from '../src/audio/wav.js';
import { storage } from '../src/audio/storage.js';
import { splitAudioClip } from '../src/studio/audioClipEditing.js';
import { createNoiseGate } from '../src/audio/noiseGate.js';

const SR = 44100;
const context = (seconds = 1.5) => new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
const assert = (value, message) => { if (!value) throw new Error(message); };
const rms = (data) => Math.sqrt(data.reduce((s, n) => s + n * n, 0) / data.length);
const peak = (data) => data.reduce((s, n) => Math.max(s, Math.abs(n)), 0);
function tone(ctx, frequency, seconds, amplitude = 0.3) {
  const b = ctx.createBuffer(1, Math.ceil(seconds * SR), SR), a = b.getChannelData(0);
  for (let i = 0; i < a.length; i++) a[i] = Math.sin(i * 2 * Math.PI * frequency / SR) * amplitude;
  return b;
}
function frequency(data, start = 0.4, end = 0.9) {
  let crossings = 0, first = 0, last = 0;
  for (let i = Math.ceil(start * SR); i < Math.min(end * SR, data.length - 1); i++) if (data[i] <= 0 && data[i + 1] > 0) { if (!crossings) first = i; last = i; crossings++; }
  return (crossings - 1) * SR / (last - first);
}

async function renderEffect(effectName, hz, parameters = {}, seconds = 1) {
  const def = TEMPLATES.find((d) => d.name === effectName), ctx = context(seconds);
  const name = await compileCustom(ctx, def), src = ctx.createBufferSource();
  src.buffer = tone(ctx, hz, seconds);
  const node = new AudioWorkletNode(ctx, name, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], parameterData: parameters });
  let error;
  node.onprocessorerror = () => { error = 'AudioWorklet processor error'; };
  node.port.onmessage = ({ data }) => { if (data?.error) error = data.error; };
  src.connect(node).connect(ctx.destination); src.start();
  const buffer = await ctx.startRendering();
  assert(!error, `${effectName}: ${error}`);
  return buffer;
}

export async function runAudioTests(only = null) {
  const checks = [];
  // A render that never finishes hung this suite once (1.3.2, the studio-tools case; not seen
  // again in 17 runs). Every offline render is tracked, and a case that takes longer than
  // CASE_LIMIT fails with what it was waiting for, instead of the suite hanging silently.
  const CASE_LIMIT = 180000;
  const pending = new Set();
  if (!OfflineAudioContext.prototype.startRendering.__tracked) {
    const start = OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering = function tracked() {
      const entry = { ctx: this, length: this.length, sampleRate: this.sampleRate, since: performance.now(), stack: new Error().stack.split('\n').slice(2, 5).join(' | ') };
      pending.add(entry);
      return start.call(this).finally(() => pending.delete(entry));
    };
    OfflineAudioContext.prototype.startRendering.__tracked = true;
  }
  async function test(name, fn) {
    if (only && !name.includes(only)) return;
    console.log(`audio test: ${name}`);
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${CASE_LIMIT / 1000} s; renders still running: ${JSON.stringify([...pending].map((p) => ({ state: p.ctx.state, progress: +(p.ctx.currentTime * p.sampleRate / p.length).toFixed(3), seconds: +((performance.now() - p.since) / 1000).toFixed(1), from: p.stack })))}`)), CASE_LIMIT); });
    try { checks.push({ name, status: 'passed', detail: await Promise.race([fn(), limit]) }); }
    catch (e) { checks.push({ name, status: 'failed', detail: String(e.stack || e) }); console.log(`audio test FAILED: ${name}: ${String(e.message || e).slice(0, 600)}`); }
    finally { clearTimeout(timer); }
  }
  const checkSoundBank = async (presets, count = 9) => {
    const signatures = [];
    for (const [name, preset] of presets) {
      const ctx = context(4); synthVoice(ctx, ctx.destination, preset, 60, 0, 0.8, 0.55);
      const b = await ctx.startRendering(), a = b.getChannelData(0);
      assert(a.every(Number.isFinite) && rms(a.subarray(0, SR / 2)) > 0.015, `${name} silent or nonfinite`);
      assert(rms(a.subarray(SR * 3.8)) < 0.001, `${name} does not stop`);
      signatures.push({ name, peak: peak(a), rms: rms(a), signature: Array.from({ length: 30 }, (_, i) => a[2000 + i * 37]) });
    }
    assert(signatures.length === count, `Expected ${count} patches, got ${signatures.length}`);
    for (let i = 0; i < signatures.length; i++) for (let j = i + 1; j < signatures.length; j++) assert(signatures[i].signature.some((n, k) => Math.abs(n - signatures[j].signature[k]) > 0.001), 'Patches have identical output');
    return signatures.map(({ signature, ...s }) => s);
  };
  await test('Requested nine-patch bank renders distinct finite audio and obeys note-off', () => checkSoundBank(Object.entries(REQUESTED_SYNTH_PRESETS)));
  const { MODEL_PATCHES } = await import('../src/audio/modelInstruments.js');
  await test('Preserved nine modeled patches render distinct finite audio and obey note-off', () => checkSoundBank(Object.entries(SYNTH_PRESETS).filter(([name, preset]) => preset.patch && !MODEL_PATCHES.includes(preset.patch) && !(name in REQUESTED_SYNTH_PRESETS))));
  await test('Modelled instruments (pianos, keys, organ, guitars, mallets) render distinct finite audio and obey note-off', () => checkSoundBank(Object.entries(SYNTH_PRESETS).filter(([, preset]) => MODEL_PATCHES.includes(preset.patch)), 10));
  await test('Sample pitch, trim, reverse and looped ADSR produce expected samples', async () => {
    const ctx = context(1.5), b = tone(ctx, 440, 1);
    playSample(ctx, ctx.destination, b, { pitch: 12, start: 0.2, end: 0.8, loop: true, attack: 0.01, release: 0.05 }, 0, { duration: 0.7, adsr: true });
    const a = (await ctx.startRendering()).getChannelData(0), hz = frequency(a, 0.2, 0.6);
    assert(Math.abs(hz - 880) < 2, `Expected octave-up sample: ${hz}`);
    assert(rms(a.subarray(SR)) < 0.0001, 'Looped sample did not release');
    const rev = context(0.6), ramp = rev.createBuffer(1, SR, SR);
    for (let i = 0; i < SR; i++) ramp.getChannelData(0)[i] = i / SR;
    playSample(rev, rev.destination, ramp, { start: 0.25, end: 0.75, reverse: true }, 0);
    const r = (await rev.startRendering()).getChannelData(0);
    assert(Math.abs(r[100] - (0.75 - 100 / SR)) < 0.002, 'Reversed sample starts at wrong trim');
    return { pitchedHz: hz, reverseFirst: r[100] };
  });
  await test('Clip scheduler applies transposition and reverse to selected source range', async () => {
    const ctx = context(1), b = ctx.createBuffer(1, SR * 2, SR);
    for (let i = 0; i < b.length; i++) b.getChannelData(0)[i] = i / b.length * 0.6;
    const t = { id: 'a', type: 'audio', volume: 1, pan: 0, regions: [{ start: 0, length: 1, offset: 0.25, reverse: true, pitch: 12, gain: 1 }] };
    const chain = createTrackChain(ctx, ctx.destination); chain.update(t, true, false);
    scheduleWindow({ ctx, project: { bpm: 120, tracks: [t] }, chains: new Map([['a', chain]]), buffers: new Map([['b', b]]), from: 0, to: 1, first: true, beatToTime: (n) => n * 0.5, sources: [], voices: [] });
    // Deliberately fill the id after constructing the fixture, then schedule.
    // A second context is necessary because nodes already scheduled cannot rewind.
    const ctx2 = context(1), chain2 = createTrackChain(ctx2, ctx2.destination); t.regions[0].bufferId = 'b'; chain2.update(t, true, false);
    scheduleWindow({ ctx: ctx2, project: { bpm: 120, tracks: [t] }, chains: new Map([['a', chain2]]), buffers: new Map([['b', b]]), from: 0, to: 1, first: true, beatToTime: (n) => n * 0.5, sources: [], voices: [] });
    const a = (await ctx2.startRendering()).getChannelData(0);
    assert(Math.abs(a[100] - (1.25 - 200 / SR) * 0.3) < 0.002, 'Reverse clip starts outside selected range');
    assert(a[SR / 4] < a[100] - 0.1, 'Pitch does not double source progress');
    return { first: a[100], quarterSecond: a[SR / 4] };
  });
  await test('Drum row mute/solo, level, pan and bounded looping work', async () => {
    const ctx = context(1.5), b = tone(ctx, 220, 0.2);
    const kit = { volume: 1, samples: { kick: { bufferId: 'd', loop: true, gate: 0.2, attack: 0.002, release: 0.04 } }, rows: { kick: { volume: 0.5, pan: -1 } } };
    drumHit(ctx, ctx.destination, 'kick', 0, kit, 1, new Map([['d', b]]));
    const out = await ctx.startRendering();
    assert(rms(out.getChannelData(0)) > 0.01 && rms(out.getChannelData(1)) < 0.00001, 'Row pan failed');
    assert(rms(out.getChannelData(0).subarray(SR)) < 0.0001, 'Pad loop is unbounded');
    const muted = context(0.3); drumHit(muted, muted.destination, 'kick', 0, { rows: { kick: { mute: true } } });
    assert(peak((await muted.startRendering()).getChannelData(0)) === 0, 'Muted row sounds');
    return { leftRms: rms(out.getChannelData(0)), rightRms: rms(out.getChannelData(1)) };
  });
  await test('Swung sequencer rolls render at the expected audio times', async () => {
    const ctx = context(0.5), b = ctx.createBuffer(1, 220, SR); b.getChannelData(0).fill(0.6);
    const track = { id: 'drums', type: 'drums', volume: 1, pan: 0,
      kit: { samples: { kick: { bufferId: 'hit', attack: 0.002, sustain: 1 } } },
      regions: [{ start: 0, length: 4, pattern: { steps: 16, swing: 0.5, rolls: { kick: [1, 4] }, rows: { kick: [0, 1, 1] } } }],
    };
    const chain = createTrackChain(ctx, ctx.destination); chain.update(track, true, false);
    scheduleWindow({ ctx, project: { bpm: 120, tracks: [track] }, chains: new Map([['drums', chain]]), buffers: new Map([['hit', b]]), from: 0, to: 1, first: true, beatToTime: (b) => b * 0.5, sources: [], voices: [] });
    const a = (await ctx.startRendering()).getChannelData(0), onsets = [];
    for (let i = 1; i < a.length; i++) if (a[i] > 0.05 && a[i - 1] <= 0.05) onsets.push(i / SR);
    const expected = [0.1875, 0.203125, 0.21875, 0.234375, 0.25];
    assert(onsets.length === expected.length && onsets.every((time, i) => Math.abs(time - expected[i]) < 0.0005), `Incorrect rendered swing/roll onsets: ${onsets}`);
    return { onsetsSeconds: onsets };
  });
  await test('Mastering chain: off is unchanged, EQ / width / output / saturation do what they say', async () => {
    const render = async (settings, freq = 60, stereo = false, silent = false) => {
      const ctx = context(0.6), m = createMaster(ctx);
      await m.ready;
      m.setVolume(0.5); m.update(settings);
      if (!silent) {
        const b = ctx.createBuffer(2, Math.round(SR * 0.6), SR);
        for (let i = 0; i < b.length; i++) { const v = 0.2 * Math.sin(2 * Math.PI * freq * i / SR); b.getChannelData(0)[i] = v; b.getChannelData(1)[i] = stereo ? -v : v; }
        const src = ctx.createBufferSource(); src.buffer = b; src.connect(m.input); src.start();
      }
      const out = await ctx.startRendering();
      return [out.getChannelData(0).slice(SR * 0.2), out.getChannelData(1).slice(SR * 0.2)];
    };
    const [offL] = await render(undefined);
    const [refL] = await render({ on: false, low: 12, drive: 1, width: 0 });
    assert(offL.every((v, i) => v === refL[i]), 'Mastering switched off must not change the sound');
    const [boost] = await render({ on: true, low: 6 });
    const lift = 20 * Math.log10(rms(boost) / rms(offL));
    assert(lift > 4.5 && lift < 7, `Low shelf +6 dB lifted 60 Hz by ${lift}`);
    const [hiFlat] = await render({ on: true, low: 6 }, 5000);
    const [hiRef] = await render(undefined, 5000);
    assert(Math.abs(20 * Math.log10(rms(hiFlat) / rms(hiRef))) < 0.5, 'Low shelf leaves 5 kHz alone');
    const [monoL, monoR] = await render({ on: true, width: 0 }, 440, true);
    assert(rms(monoL) < 1e-4 && rms(monoR) < 1e-4, 'Width 0 sums a fully out-of-phase signal to silence (mono)');
    const [quiet] = await render({ on: true, output: -6 }, 440);
    const [plain] = await render(undefined, 440);
    const out = 20 * Math.log10(rms(quiet) / rms(plain));
    assert(Math.abs(out + 6) < 0.3, `Output -6 dB gave ${out}`);
    const [sil] = await render({ on: true, drive: 1, comp: { on: true, makeup: 6 } }, 440, false, true);
    assert(sil.every((v) => v === 0), 'Saturation and compression make no sound from silence');
    // glue compressor on Velstave's own worklet: no hidden makeup gain
    const [under] = await render({ on: true, comp: { on: true, threshold: -6, ratio: 4, makeup: 0 } }, 440);
    const unity = 20 * Math.log10(rms(under) / rms(plain));
    assert(Math.abs(unity) < 0.1, `Glue below threshold must be unity, gave ${unity} dB`);
    const [glued] = await render({ on: true, comp: { on: true, threshold: -30, ratio: 4, attack: 0.01, release: 0.25, makeup: 0 } }, 440);
    const glue = 20 * Math.log10(rms(glued) / rms(plain));
    assert(glue < -5.5 && glue > -8.5, `Glue 4:1 at 10 dB over should pull ~7.5 dB, gave ${glue}`);
    const [madeUp] = await render({ on: true, comp: { on: true, threshold: -30, ratio: 4, attack: 0.01, release: 0.25, makeup: 6 } }, 440);
    const mk = 20 * Math.log10(rms(madeUp) / rms(glued));
    assert(Math.abs(mk - 6) < 0.2, `Makeup 6 dB gave ${mk}`);
    return { lowShelfLiftDb: lift, outputDb: out, glueUnityDb: unity, glueReductionDb: glue, makeupDb: mk };
  });
  await test('Native plugins (Spectrum EQ, Peak Catcher, Soft S) do what their controls say', async () => {
    const { NATIVE_EFFECTS, nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime } = await import('../src/audio/pluginHost.js');
    const run = async (type, params, freq, amp = 0.5, seconds = 0.8) => {
      const ctx = context(seconds), inst = nativeInstance(type);
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      if (amp > 0) {
        const b = ctx.createBuffer(2, Math.round(SR * seconds), SR);
        for (let i = 0; i < b.length; i++) { const v = amp * Math.sin(2 * Math.PI * freq * i / SR); b.getChannelData(0)[i] = v; b.getChannelData(1)[i] = v; }
        const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      }
      rt.output.connect(ctx.destination);
      const out = await ctx.startRendering();
      const tail = out.getChannelData(0).slice(Math.round(SR * 0.4));
      assert(out.getChannelData(0).every(Number.isFinite), `${type}: non-finite output`);
      return { level: 20 * Math.log10(rms(tail) / (amp / Math.SQRT2 || 1)), rt, tail };
    };
    const r = {};
    // EQ: band 3 is a bell
    r.eq1k = (await run('spectrum-eq', { b2f: 1000, b2g: 6, b2q: 1 }, 1000)).level;
    r.eq100 = (await run('spectrum-eq', { b2f: 1000, b2g: 6, b2q: 1 }, 100)).level;
    r.lowCut50 = (await run('spectrum-eq', { b0on: 1, b0f: 200 }, 50)).level;
    assert(Math.abs(r.eq1k - 6) < 0.4, `EQ bell +6 dB at 1 kHz gave ${r.eq1k}`);
    assert(Math.abs(r.eq100) < 0.4, `EQ leaves 100 Hz alone: ${r.eq100}`);
    assert(r.lowCut50 < -18, `Low cut at 200 Hz removes 50 Hz: ${r.lowCut50}`);
    // Peak Catcher: -6 dBFS tone, threshold -24, ratio 20
    const pc = await run('peak-catcher', { threshold: -24, ratio: 20, attack: 1, release: 100, knee: 0 }, 440);
    r.peakCatcher = pc.level;
    // -6 dBFS peaks over a -24 threshold at 20:1 come out near -23 dBFS peak: about -17 dB
    assert(pc.level < -14 && pc.level > -20, `Peak Catcher pulled a hot tone down about 17 dB: ${pc.level}`);
    const pcQuiet = await run('peak-catcher', { threshold: -24, ratio: 20 }, 440, 0.02);
    assert(Math.abs(pcQuiet.level) < 0.5, `Peak Catcher leaves quiet audio alone: ${pcQuiet.level}`);
    // Soft S: loud sibilance down, voice body untouched, quiet sibilance flat (crossover sums)
    r.deessLoud7k = (await run('soft-s', { freq: 6500, threshold: -28, amount: 12 }, 7500)).level;
    r.deess500 = (await run('soft-s', { freq: 6500, threshold: -28, amount: 12 }, 500)).level;
    r.deessQuiet7k = (await run('soft-s', { freq: 6500, threshold: -28, amount: 12 }, 7500, 0.005)).level;
    r.bandLoud = (await run('soft-s', { freq: 6500, threshold: -28, amount: 12, listen: 1 }, 7500)).level;
    r.bandQuiet = (await run('soft-s', { freq: 6500, threshold: -28, amount: 12, listen: 1 }, 7500, 0.005)).level;
    r.bandNoComp = (await run('soft-s', { freq: 6500, threshold: 0, amount: 0, listen: 1 }, 7500)).level;
    assert(r.deessLoud7k < -6, `Soft S reduces loud 7.5 kHz: ${JSON.stringify(r)}`);
    assert(Math.abs(r.deess500) < 0.5, `Soft S leaves 500 Hz alone: ${r.deess500}`);
    assert(Math.abs(r.deessQuiet7k) < 0.6, `Soft S is flat below threshold: ${r.deessQuiet7k}`);
    for (const type of Object.keys(NATIVE_EFFECTS)) {
      const sil = await run(type, {}, 0, 0, 0.5);
      assert(sil.tail.every((v) => v === 0), `${type} makes sound from silence`);
    }
    return r;
  });
  await test('Every factory preset of every built-in effect renders, and presets of one effect sound different', async () => {
    const { NATIVE_EFFECTS, nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime } = await import('../src/audio/pluginHost.js');
    const seconds = 0.9, n = Math.round(SR * seconds);
    // chord + noise bursts + a little bass, about -12 dBFS
    const chordSig = Float32Array.from({ length: n }, (_, i) => { const t = i / SR, b = t % 0.25; return 0.12 * Math.exp(-b * 4) * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t)) + 0.15 * Math.exp(-b * 40) * (Math.sin(i * 12.9898) * 43758.5453 % 1) + 0.2 * Math.sin(2 * Math.PI * 60 * t); });
    // the pitch tools follow one voice: a slightly sharp, vibrato-free buzz with formants
    const voice = Float32Array.from({ length: n }, (_, i) => { const t = i / SR; return [1, 0.5, 0.33, 0.25, 0.2].reduce((a, g, h) => a + g * Math.sin(2 * Math.PI * 226 * (h + 1) * t), 0) * 0.15; });
    const gapped = Float32Array.from({ length: n }, (_, i) => ((i / SR) % 0.3 < 0.15 ? 0 : 1) * (0.25 * Math.sin(2 * Math.PI * 220 * i / SR)) + 0.004 * Math.sin(i * 7.31) * Math.cos(i * 3.17));
    const PITCH = new Set(['pitch-glide', 'voice-motion', 'formant-shifter', 'pitch-shifter']);
    const render = async (type, params) => {
      // a gate needs quiet moments between phrases: the chord comes and goes over a faint hiss
      const sig = PITCH.has(type) ? voice : type === 'noise-gate' ? gapped : chordSig;
      const ctx = context(seconds), inst = nativeInstance(type);
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      // stereo tools need a stereo picture: the right channel a few milliseconds behind
      const right = type === 'stereo-widener' ? Float32Array.from(sig, (_, i) => sig[Math.max(0, i - 300)]) : sig;
      const b = ctx.createBuffer(2, n, SR); b.copyToChannel(sig, 0); b.copyToChannel(right, 1);
      const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      rt.output.connect(ctx.destination);
      return (await ctx.startRendering()).getChannelData(0);
    };
    const TOOLS = new Set(['tuner', 'stereo-analyzer', 'loudness-meter', 'noise-reduction']); // display presets / need a learned profile
    const r = {};
    for (const [type, def] of Object.entries(NATIVE_EFFECTS)) {
      const names = Object.keys(def.presets || {});
      if (!names.length) continue;
      const outs = [];
      for (const name of names) {
        const o = await render(type, def.presets[name]);
        assert(o.every(Number.isFinite), `${type} / ${name}: not finite`);
        outs.push(o);
      }
      if (TOOLS.has(type)) { r[type] = 'display presets'; continue; }
      let minDiff = Infinity;
      // a gate's presets differ in the quiet gaps (how far and how fast it closes): compare there
      const inGap = (k) => type !== 'noise-gate' || (k / SR) % 0.3 < 0.15;
      for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) {
        let d = 0, e = 0;
        for (let k = Math.round(SR * 0.3); k < n; k++) if (inGap(k)) { d += (outs[i][k] - outs[j][k]) ** 2; e += outs[i][k] ** 2 + outs[j][k] ** 2; }
        minDiff = Math.min(minDiff, Math.sqrt(d / (e / 2 || 1e-12)));
      }
      r[type] = `${names.length} presets, closest pair ${(minDiff * 100).toFixed(0)}% apart`;
      assert(minDiff > 0.02, `${type}: two presets sound the same (${(minDiff * 100).toFixed(1)}%)`);
    }
    return r;
  });
  await test('Every control of every built-in effect changes the sound (min vs max, from defaults or a preset where it matters)', async () => {
    const { NATIVE_EFFECTS, nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime } = await import('../src/audio/pluginHost.js');
    const seconds = 0.7, n = Math.round(SR * seconds);
    const chord = Float32Array.from({ length: n }, (_, i) => { const t = i / SR, b = t % 0.25; return 0.12 * Math.exp(-b * 4) * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t)) + 0.12 * Math.exp(-b * 40) * (Math.sin(i * 12.9898) * 43758.5453 % 1) + 0.2 * Math.sin(2 * Math.PI * 60 * t) + 0.05 * Math.sin(2 * Math.PI * 7000 * t); });
    // a sung note that drifts slowly and has vibrato (so drift, vibrato and natural/robotic matter)
    let ph = 0;
    const voice = Float32Array.from({ length: n }, (_, i) => { const t = i / SR; const f = 226 * 2 ** ((0.3 * Math.sin(2 * Math.PI * 0.8 * t) + 0.25 * Math.sin(2 * Math.PI * 5.5 * t)) / 12); ph += f / SR; return [1, 0.5, 0.33, 0.25, 0.2].reduce((a, g, h) => a + g * Math.sin(2 * Math.PI * ph * (h + 1)), 0) * 0.15; });
    // a low tone that comes and goes over faint hiss (the gate's sidechain filter can hide it)
    const gapped = Float32Array.from({ length: n }, (_, i) => ((i / SR) % 0.3 < 0.15 ? 0 : 1) * 0.25 * Math.sin(2 * Math.PI * 90 * i / SR) + 0.004 * Math.sin(i * 7.31) * Math.cos(i * 3.17));
    // "s" sounds: loud bursts of high hiss over a voice
    const sibilant = Float32Array.from({ length: n }, (_, i) => { const t = i / SR, b = t % 0.2; return 0.2 * Math.sin(2 * Math.PI * 220 * t) + (b < 0.08 ? 0.5 : 0.02) * Math.sin(2 * Math.PI * 7300 * t + 3 * Math.sin(i * 0.37)); });
    // loud hits that rise above any threshold and fall away (so attack, release and hold matter)
    const hits = Float32Array.from({ length: n }, (_, i) => { const t = i / SR, b = t % 0.18; return 0.7 * Math.exp(-b * 25) * (Math.sin(2 * Math.PI * 110 * t) + 0.5 * Math.sin(2 * Math.PI * 2800 * t)); });
    const PITCH = new Set(['pitch-glide', 'voice-motion', 'formant-shifter', 'pitch-shifter']);
    const DYN = new Set(['mix-glue', 'peak-catcher', 'band-control', 'transient-shaper', 'master-limiter']);
    // Velvet Level's recovery acts over seconds: a long loud passage, then a quieter one
    const LONG = 4, nLong = Math.round(SR * LONG);
    const longSig = Float32Array.from({ length: nLong }, (_, i) => { const t = i / SR; return (t < 2.5 ? 0.6 : 0.12) * Math.sin(2 * Math.PI * 180 * t); });
    // a starting point where band and threshold controls are in play
    const EXTRA = {
      'spectrum-eq': { b0on: 1, b5on: 1, b1g: 6, b2g: 6, b3g: -6, b4g: 6, b0f: 120, b5f: 5000 },
      'dynamic-eq': [
        { d0on: 1, d1on: 1, d2on: 1, d0g: 6, d1g: -6, d2g: 4, d0t: 0, d1t: 0, d2t: 0, d0f: 110, d1f: 2800, d2f: 6000 }, // static bands
        { d0on: 1, d1on: 1, d2on: 1, d0g: 0, d1g: 0, d2g: 0, d0t: -50, d1t: -50, d2t: -50, d0r: 4, d1r: 4, d2r: 4, d0c: 12, d1c: 12, d2c: 12, d0f: 110, d1f: 2800, d2f: 6000 }, // cutting bands
      ],
      'noise-gate': { threshold: -30 },
    };
    const render = async (type, params) => {
      const isLong = type === 'velvet-level';
      const sig = isLong ? longSig : PITCH.has(type) ? voice : type === 'noise-gate' ? gapped : type === 'soft-s' ? sibilant : DYN.has(type) ? hits : chord;
      const right = Float32Array.from(sig, (_, i) => sig[Math.max(0, i - 300)]);
      const ctx = context(isLong ? LONG : seconds), inst = nativeInstance(type);
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      const b = ctx.createBuffer(2, sig.length, SR); b.copyToChannel(sig, 0); b.copyToChannel(right, 1);
      const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      rt.output.connect(ctx.destination);
      const out = await ctx.startRendering();
      return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
    };
    const diff = (a, b, only = () => true) => {
      let d = 0, e = 0;
      for (let c = 0; c < 2; c++) for (let k = Math.round(SR * 0.2); k < a[c].length; k++) if (only(k)) { d += (a[c][k] - b[c][k]) ** 2; e += a[c][k] ** 2 + b[c][k] ** 2; }
      return Math.sqrt(d / (e / 2 || 1e-12));
    };
    // a gate works in the quiet gaps and at their edges: compare there
    const gapDiff = (a, b) => Math.max(diff(a, b), diff(a, b, (k) => { const t = (k / SR) % 0.3; return t > 0.02 && t < 0.14; }));
    // controls that change what is shown or learned, not the sound (checked by their own tests)
    const DISPLAY = { tuner: ['reference'], 'stereo-analyzer': ['hold'], 'loudness-meter': ['target'], 'noise-reduction': ['learn', 'sensitivity', 'reduction'],
      // not offered by the editor: cut filters have no gain, Web Audio shelves have no Q
      'spectrum-eq': ['b0g', 'b5g', 'b1q', 'b4q'] };
    const silent = [];
    const r = {};
    for (const [type, def] of Object.entries(NATIVE_EFFECTS)) {
      const bases = [{}, ...[EXTRA[type] || []].flat(), ...Object.values(def.presets || {})];
      let ok = 0;
      for (const p of def.params) {
        if (DISPLAY[type]?.includes(p.id)) continue;
        let best = 0;
        for (const base of bases) {
          // three points: the ends of a circular control (a direction) are the same place
          const lo = await render(type, { ...base, [p.id]: p.min });
          const mid = await render(type, { ...base, [p.id]: (p.min + p.max) / 2 });
          const hi = await render(type, { ...base, [p.id]: p.max });
          const gate = type === 'noise-gate';
          best = Math.max(best, gate ? gapDiff(lo, hi) : diff(lo, hi), gate ? gapDiff(lo, mid) : diff(lo, mid));
          if (best > 0.02) break;
        }
        if (best > 0.02) ok++;
        else silent.push(`${type}.${p.id} (${(best * 100).toFixed(2)}%)`);
      }
      r[type] = `${ok}/${def.params.length - (DISPLAY[type]?.length || 0)} controls change the sound`;
    }
    r.noEffect = silent;
    assert(!silent.length, `controls with no audible effect: ${silent.join(', ')}`);
    return r;
  });
  await test('MP3 export: LAME encodes a stereo song that decodes back to the same tone and length', async () => {
    const { encodeMp3, id3Tag } = await import('../src/audio/mp3.js');
    const seconds = 3, rate = 44100;
    const buf = new AudioBuffer({ length: seconds * rate, numberOfChannels: 2, sampleRate: rate });
    for (let i = 0; i < buf.length; i++) { buf.getChannelData(0)[i] = 0.5 * Math.sin(2 * Math.PI * 440 * i / rate); buf.getChannelData(1)[i] = 0.25 * Math.sin(2 * Math.PI * 660 * i / rate); }
    const t0 = performance.now();
    const frames = await encodeMp3(buf, { kbps: 192, lameUrl: `${location.origin}/node_modules/lamejs/lame.min.js` });
    const ms = performance.now() - t0;
    const file = new Uint8Array([...id3Tag({ title: 'Test song' }), ...frames]);
    assert(frames[0] === 0xff && (frames[1] & 0xe0) === 0xe0, 'starts with an MPEG frame');
    const ctx = new OfflineAudioContext(2, 1, rate);
    const back = await ctx.decodeAudioData(file.buffer.slice(0));
    // the tone and level survive; each channel keeps its own sound
    const zc = (d) => { let n = 0; for (let i = rate; i < 2 * rate; i++) if (d[i - 1] < 0 && d[i] >= 0) n++; return n; };
    const r = { kbps: 192, bytes: file.length, encodeMs: Math.round(ms), decodedSeconds: +back.duration.toFixed(3), leftHz: zc(back.getChannelData(0)), rightHz: zc(back.getChannelData(1)), leftRms: +rms(back.getChannelData(0).slice(rate, 2 * rate)).toFixed(3), rightRms: +rms(back.getChannelData(1).slice(rate, 2 * rate)).toFixed(3) };
    assert(Math.abs(back.duration - seconds) < 0.12, `length kept: ${back.duration}`);
    assert(Math.abs(r.leftHz - 440) <= 2 && Math.abs(r.rightHz - 660) <= 2, `tones kept: ${r.leftHz} / ${r.rightHz}`);
    assert(Math.abs(r.leftRms - 0.354) < 0.02 && Math.abs(r.rightRms - 0.177) < 0.015, `levels kept: ${r.leftRms} / ${r.rightRms}`);
    assert(Math.abs(file.length - (seconds * 192000) / 8) < 6000, `size matches 192 kbps: ${file.length}`);
    return r;
  });
  await test('Studio tools (Dynamic EQ, Tuner, Stereo Analyzer, Spatial) render as their controls say', async () => {
    const { nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime } = await import('../src/audio/pluginHost.js');
    const run = async (type, params, freq, amp = 0.5, seconds = 0.8) => {
      const ctx = context(seconds), inst = nativeInstance(type);
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      const b = ctx.createBuffer(2, Math.round(SR * seconds), SR);
      for (let i = 0; i < b.length; i++) { const v = amp * Math.sin(2 * Math.PI * freq * i / SR); b.getChannelData(0)[i] = v; b.getChannelData(1)[i] = v; }
      const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      rt.output.connect(ctx.destination);
      const out = await ctx.startRendering();
      const from = Math.round(SR * 0.4);
      const ch = (c) => out.getChannelData(c).slice(from);
      assert(out.getChannelData(0).every(Number.isFinite) && out.getChannelData(1).every(Number.isFinite), `${type}: non-finite output`);
      const db = (x) => 20 * Math.log10(rms(x) / (amp / Math.SQRT2));
      return { L: db(ch(0)), R: db(ch(1)) };
    };
    const r = {};
    // Dynamic EQ band 2 at 1 kHz: threshold -30, 4:1, at most 6 dB of cut
    const band = { d0on: 0, d1on: 1, d1f: 1000, d1q: 1.5, d1t: -30, d1r: 4, d1c: 6, d2on: 0 };
    r.dynLoud1k = (await run('dynamic-eq', band, 1000, 0.5)).L;
    r.dynQuiet1k = (await run('dynamic-eq', band, 1000, 0.01)).L;
    r.dynLoud100 = (await run('dynamic-eq', band, 100, 0.5)).L;
    r.dynStatic = (await run('dynamic-eq', { ...band, d1g: 4, d1t: 0 }, 1000, 0.01)).L;
    // every band works on its own (band 1 at 110 Hz, band 3 at 6 kHz)
    r.dynBand1Static = (await run('dynamic-eq', { d0on: 1, d1on: 0, d2on: 0, d0f: 110, d0g: 6, d0t: 0 }, 110, 0.01)).L;
    r.dynBand3Static = (await run('dynamic-eq', { d0on: 0, d1on: 0, d2on: 1, d2f: 6000, d2g: 6, d2t: 0 }, 6000, 0.01)).L;
    assert(Math.abs(r.dynBand1Static - 6) < 0.4 && Math.abs(r.dynBand3Static - 6) < 0.4, `each band boosts on its own: ${r.dynBand1Static} / ${r.dynBand3Static}`);
    assert(Math.abs(r.dynLoud1k + 6) < 0.6, `loud 1 kHz is cut by the full 6 dB: ${r.dynLoud1k}`);
    assert(Math.abs(r.dynQuiet1k) < 0.3, `quiet 1 kHz is left alone: ${r.dynQuiet1k}`);
    assert(Math.abs(r.dynLoud100) < 0.5, `loud 100 Hz (outside the band) is left alone: ${r.dynLoud100}`);
    assert(Math.abs(r.dynStatic - 4) < 0.3, `static band gain +4 dB: ${r.dynStatic}`);
    // Tuner and Stereo Analyzer pass the sound untouched; the tuner's Mute silences it
    r.tuner = (await run('tuner', {}, 440)).L;
    r.tunerMuted = (await run('tuner', { mute: 1 }, 440)).L;
    r.analyzer = (await run('stereo-analyzer', {}, 440)).L;
    assert(Math.abs(r.tuner) < 0.01 && Math.abs(r.analyzer) < 0.01, `tools are transparent: ${r.tuner}, ${r.analyzer}`);
    assert(r.tunerMuted < -80, `Mute silences: ${r.tunerMuted}`);
    // Spatial: right of the listener is louder in the right ear, left in the left; far is quieter and duller
    const right = await run('spatial', { azimuth: 90, distance: 1, air: 0 }, 2000);
    const left = await run('spatial', { azimuth: -90, distance: 1, air: 0 }, 2000);
    const far = await run('spatial', { azimuth: 0, distance: 10, air: 0 }, 500);
    const near = await run('spatial', { azimuth: 0, distance: 1, air: 0 }, 500);
    const dull = await run('spatial', { azimuth: 0, distance: 10, air: 1 }, 6000);
    const clear = await run('spatial', { azimuth: 0, distance: 10, air: 0 }, 6000);
    const dryMix = await run('spatial', { azimuth: 90, mix: 0 }, 500);
    Object.assign(r, { spatialRight: [right.L, right.R], spatialLeft: [left.L, left.R], spatialFarDb: far.L - near.L, airLossDb: dull.L - clear.L, spatialDry: [dryMix.L, dryMix.R] });
    assert(right.R - right.L > 6 && left.L - left.R > 6, `HRTF places it to the side: ${JSON.stringify(r.spatialRight)} ${JSON.stringify(r.spatialLeft)}`);
    assert(Math.abs(far.L - near.L + 20) < 1.5, `10 m is about 20 dB quieter than 1 m: ${r.spatialFarDb}`);
    assert(r.airLossDb < -6, `air dulls far highs: ${r.airLossDb}`);
    assert(Math.abs(dryMix.L) < 0.01 && Math.abs(dryMix.R) < 0.01, `mix 0 is the dry sound: ${r.spatialDry}`);
    return r;
  });
  await test('Pitch tools (Pitch Glide, Voice Motion, Pitch Shifter, Formant Shifter) in real AudioWorklets', async () => {
    const { nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime, instanceLatency } = await import('../src/audio/pluginHost.js');
    const { analysePitch } = await import('../src/audio/pitchCore.js');
    const cents = (a, b) => 1200 * Math.log2(a / b);
    // a sung "ah": pulses through three formant resonators
    const vowel = (f0, seconds) => {
      const n = Math.round(seconds * SR), src = new Float32Array(n), out = new Float32Array(n);
      let ph = 0;
      for (let i = Math.round(0.1 * SR); i < n; i++) { ph += f0 / SR; if (ph >= 1) { ph -= 1; src[i] = 1; } }
      for (const [fc, bw, g] of [[700, 110, 1], [1220, 120, 0.5], [2600, 160, 0.25]]) {
        const r = Math.exp(-Math.PI * bw / SR), a1 = -2 * r * Math.cos(2 * Math.PI * fc / SR), a2 = r * r;
        let y1 = 0, y2 = 0;
        for (let i = 0; i < n; i++) { const y = (1 - r) * src[i] * g - a1 * y1 - a2 * y2; out[i] += y; y2 = y1; y1 = y; }
      }
      const pk = peak(out);
      return out.map((v) => v * 0.4 / pk);
    };
    const run = async (type, params, signal, seconds = 1.6) => {
      const ctx = context(seconds), inst = nativeInstance(type);
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      const b = ctx.createBuffer(2, signal.length, SR);
      b.copyToChannel(signal, 0); b.copyToChannel(signal, 1);
      const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      rt.output.connect(ctx.destination);
      const out = (await ctx.startRendering()).getChannelData(0);
      assert(out.every(Number.isFinite), `${type}: non-finite output`);
      return { out, rt, latency: instanceLatency(inst, SR) };
    };
    const pitchOf = (x, from = 0.45, to = 1.4) => {
      const hz = analysePitch([x], SR).filter((f) => f.hz > 0 && f.t > from && f.t < to).map((f) => f.hz).sort((a, b) => a - b);
      return hz[Math.floor(hz.length / 2)];
    };
    const r = {};
    // Pitch Glide: a note 30 cents flat is pulled onto A (A minor), robotic and natural
    const flat = vowel(220 * 2 ** (-30 / 1200), 1.6);
    const robot = await run('pitch-glide', { key: 9, scale: 2, speed: 0, strength: 1, natural: 0, humanize: 0 }, flat);
    r.glideRobotHz = pitchOf(robot.out);
    assert(Math.abs(cents(r.glideRobotHz, 220)) < 8, `Pitch Glide robotic: ${r.glideRobotHz}`);
    const natural = await run('pitch-glide', { key: 9, scale: 2, speed: 40, strength: 1, natural: 1, humanize: 0.3 }, flat);
    r.glideNaturalHz = pitchOf(natural.out, 0.8);
    assert(Math.abs(cents(r.glideNaturalHz, 220)) < 10, `Pitch Glide natural: ${r.glideNaturalHz}`);
    const half = await run('pitch-glide', { key: 9, scale: 2, speed: 0, strength: 0.5, natural: 0 }, flat);
    r.glideHalfCents = cents(pitchOf(half.out), 220);
    assert(r.glideHalfCents < -8 && r.glideHalfCents > -22, `Correction 50% leaves about half the error: ${r.glideHalfCents}`);
    const off = await run('pitch-glide', { key: 9, scale: 2, speed: 0, strength: 1, mix: 0 }, flat);
    r.glideDryCents = cents(pitchOf(off.out), 220);
    assert(Math.abs(r.glideDryCents + 30) < 6, `Dry/wet 0 keeps the original pitch: ${r.glideDryCents}`);
    // key and scale decide the target: 233 Hz (A#3 -? between A3 and A#3) goes to A#3 in F major, to A3 in A minor
    const between = vowel(226.5, 1.6); // ~ +47 cents above A3
    r.glideFMajorHz = pitchOf((await run('pitch-glide', { key: 5, scale: 1, speed: 0, strength: 1, natural: 0 }, between)).out);
    r.glideAMinorHz = pitchOf((await run('pitch-glide', { key: 9, scale: 2, speed: 0, strength: 1, natural: 0 }, between)).out);
    assert(Math.abs(cents(r.glideFMajorHz, 233.08)) < 10 && Math.abs(cents(r.glideAMinorHz, 220)) < 10, `key/scale pick the target: ${r.glideFMajorHz} / ${r.glideAMinorHz}`);
    // retune speed: slow correction leaves more of the error early in the note than instant
    const slow = await run('pitch-glide', { key: 9, scale: 2, speed: 400, strength: 1, natural: 0, humanize: 0 }, flat);
    r.glideSlowEarlyCents = cents(pitchOf(slow.out, 0.12, 0.3), 220);
    r.glideFastEarlyCents = cents(pitchOf(robot.out, 0.12, 0.3), 220);
    assert(Math.abs(r.glideSlowEarlyCents) > Math.abs(r.glideFastEarlyCents) + 5, `slower retune corrects later: ${r.glideSlowEarlyCents} vs ${r.glideFastEarlyCents}`);
    // never slower than real time, whatever comes in (the audio thread must keep up): voice, dense chord, noise, silence, clipped square
    const secs = 6, n = secs * SR;
    const sources = {
      voice: vowel(196, secs),
      chord: Float32Array.from({ length: n }, (_, i) => [220, 277.2, 329.6, 415.3, 554.4].reduce((a, f) => a + Math.sin(2 * Math.PI * f * i / SR), 0) * 0.15),
      noise: Float32Array.from({ length: n }, () => (Math.random() - 0.5) * 0.8),
      silence: new Float32Array(n),
      square: Float32Array.from({ length: n }, (_, i) => (Math.sin(2 * Math.PI * 110 * i / SR) >= 0 ? 1 : -1)),
    };
    r.glideRealtime = {};
    for (const [name, sig] of Object.entries(sources)) {
      const t0 = performance.now();
      const res = await run('pitch-glide', { key: 0, scale: 0, speed: 20, strength: 1, natural: 1 }, sig, secs);
      const x = secs / ((performance.now() - t0) / 1000);
      r.glideRealtime[name] = +x.toFixed(1);
      assert(res.out.every(Number.isFinite), `Pitch Glide finite on ${name}`);
      if (name === 'silence') assert(res.out.every((v) => v === 0), 'silence stays silent');
      assert(x > 1.5, `Pitch Glide runs faster than real time on ${name}: ${x.toFixed(2)}x`);
    }
    // Pitch Shifter: +5 semitones; length and timing kept (output = input delayed by the reported latency)
    const steady = vowel(220, 1.6);
    const up = await run('pitch-shifter', { semis: 5 }, steady);
    r.shiftHz = pitchOf(up.out);
    assert(Math.abs(cents(r.shiftHz, 220 * 2 ** (5 / 12))) < 8, `Pitch Shifter +5: ${r.shiftHz}`);
    const zero = await run('pitch-shifter', { semis: 0 }, steady);
    const lag = Math.round(zero.latency * SR);
    let err = 0, ref = 0;
    for (let i = Math.round(0.3 * SR); i < Math.round(1.3 * SR); i++) { err += (zero.out[i] - steady[i - lag]) ** 2; ref += steady[i - lag] ** 2; }
    r.shiftUnitySnrDb = 10 * Math.log10(ref / err);
    r.latencyMs = zero.latency * 1000;
    assert(r.shiftUnitySnrDb > 20, `0 semitones = the input delayed by exactly the reported latency: SNR ${r.shiftUnitySnrDb}`);
    // Formant Shifter: notes stay
    const fmt = await run('formant-shifter', { formant: 4 }, steady);
    r.formantHz = pitchOf(fmt.out);
    assert(Math.abs(cents(r.formantHz, 220)) < 8, `Formant Shifter keeps the pitch: ${r.formantHz}`);
    // Voice Motion: vibrato of the set depth and rate appears on a steady note
    const vib = await run('voice-motion', { rate: 5, depth: 50, delay: 0, attack: 0, natural: 0, flatten: 0 }, vowel(220, 2.2), 2.2);
    const track = analysePitch([vib.out], SR).filter((f) => f.hz > 0 && f.t > 0.5 && f.t < 2);
    const cs = track.map((f) => cents(f.hz, 220));
    r.vibratoRangeCents = Math.max(...cs) - Math.min(...cs);
    let crossings = 0;
    for (let i = 1; i < cs.length; i++) if (cs[i - 1] < 0 && cs[i] >= 0) crossings++;
    r.vibratoRateHz = crossings / (track[track.length - 1].t - track[0].t);
    assert(r.vibratoRangeCents > 70 && r.vibratoRangeCents < 130, `Voice Motion depth 50 cents swings about 100 cents peak to peak: ${r.vibratoRangeCents}`);
    assert(Math.abs(r.vibratoRateHz - 5) < 0.8, `Voice Motion rate 5 Hz: ${r.vibratoRateHz}`);
    const still = await run('voice-motion', { rate: 5, depth: 0, delay: 0, attack: 0, natural: 0, flatten: 0 }, vowel(220, 2.2), 2.2);
    const cs0 = analysePitch([still.out], SR).filter((f) => f.hz > 0 && f.t > 0.5 && f.t < 2).map((f) => cents(f.hz, 220));
    r.noVibratoRangeCents = Math.max(...cs0) - Math.min(...cs0);
    assert(r.noVibratoRangeCents < 15, `Depth 0 adds no vibrato: ${r.noVibratoRangeCents}`);
    return r;
  });
  await test('Plugin delay compensation keeps a look-ahead track in time with the rest (export)', async () => {
    const { nativeInstance } = await import('../src/audio/nativeEffects.js');
    // the same click on two tracks, one through the Pitch Shifter at 0 semitones
    const ctx = context(0.5), b = ctx.createBuffer(1, Math.round(SR * 0.5), SR), a = b.getChannelData(0);
    for (let i = 0; i < 2000; i++) a[Math.round(0.1 * SR) + i] = Math.sin(2 * Math.PI * 300 * i / SR) * (1 - i / 2000) * 0.3;
    const shifter = nativeInstance('pitch-shifter');
    const track = (id, plugins, pan) => ({ id, name: id, type: 'audio', volume: 1, pan, mute: false, solo: false, plugins, regions: [{ id: `r${id}`, start: 0, length: 1, offset: 0, bufferId: 'click' }] });
    const project = { bpm: 120, tracks: [track('a', [], -1), track('b', [shifter], 1)] };
    const out = await renderProject(project, new Map([['click', b]]), { sampleRate: SR, tailSeconds: 0.2 });
    const first = (x) => x.findIndex((v) => Math.abs(v) > 0.01);
    const L = first(out.getChannelData(0)), R = first(out.getChannelData(1));
    assert(Math.abs(L - R) <= 64, `left (plain) and right (through the look-ahead effect) start together: ${L} vs ${R} samples`);
    // the master limiter's own look-ahead is the same with or without plugins
    const plain = await renderProject({ bpm: 120, tracks: [track('a', [], -1), track('b', [], 1)] }, new Map([['click', b]]), { sampleRate: SR, tailSeconds: 0.2 });
    const L0 = first(plain.getChannelData(0));
    assert(Math.abs(L - L0) <= 2, `the song starts at the same moment as without the effect: ${L} vs ${L0} samples`);
    assert(out.length === plain.length, `export length unchanged by compensation: ${out.length} vs ${plain.length}`);
    return { plainStart: L0 / SR, compensatedStart: L / SR, effectTrackStart: R / SR };
  });
  await test('Band Control, Mix Glue and Velvet Level: each does its own job, with measurably different responses', async () => {
    const { nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime } = await import('../src/audio/pluginHost.js');
    const run = async (type, params, signal) => {
      const ctx = context(signal.length / SR), inst = nativeInstance(type);
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      const b = ctx.createBuffer(2, signal.length, SR);
      b.copyToChannel(signal, 0); b.copyToChannel(signal, 1);
      const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      rt.output.connect(ctx.destination);
      const out = (await ctx.startRendering()).getChannelData(0);
      assert(out.every(Number.isFinite), `${type}: non-finite output`);
      return out;
    };
    const sine = (hz, amp, seconds = 0.8) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / SR));
    const gainDb = (out, inp, a = 0.5, b = 0.75) => 20 * Math.log10(rms(out.slice(a * SR, b * SR)) / rms(inp.slice(a * SR, b * SR)));
    const r = {};
    // Band Control: sums back flat when nothing is compressed
    const flat = { r0: 1, r1: 1, r2: 1 };
    for (const hz of [60, 200, 1000, 3000, 8000]) {
      const s = sine(hz, 0.3);
      r[`bandFlat${hz}`] = gainDb(await run('band-control', flat, s), s);
      assert(Math.abs(r[`bandFlat${hz}`]) < 0.3, `Band Control flat at ${hz} Hz: ${r[`bandFlat${hz}`]}`);
    }
    // only the low band is compressed: the bass comes down, the top doesn't
    const lowOnly = { t0: -40, r0: 6, r1: 1, r2: 1 };
    const s100 = sine(100, 0.5), s5k = sine(5000, 0.5);
    r.bandLow100 = gainDb(await run('band-control', lowOnly, s100), s100);
    r.bandLow5k = gainDb(await run('band-control', lowOnly, s5k), s5k);
    assert(r.bandLow100 < -10, `low band compressed: ${r.bandLow100}`);
    assert(Math.abs(r.bandLow5k) < 0.5, `high band untouched: ${r.bandLow5k}`);
    r.bandSoloHigh100 = gainDb(await run('band-control', { ...flat, s2: 1 }, s100), s100);
    assert(r.bandSoloHigh100 < -30, `soloing the high band silences the bass: ${r.bandSoloHigh100}`);
    // static curves with the same threshold: fixed ratio (Peak Catcher) vs rising ratio (Velvet)
    const curve = async (type, params) => {
      const g = [];
      for (const lvl of [-30, -20, -10]) { const s = sine(440, 10 ** (lvl / 20)); g.push(lvl + gainDb(await run(type, params, s), s)); }
      return [(g[1] - g[0]) / 10, (g[2] - g[1]) / 10];
    };
    r.peakSlopes = await curve('peak-catcher', { threshold: -30, ratio: 4, knee: 0, attack: 1, release: 100, sidechain: 0 });
    r.velvetSlopes = await curve('velvet-level', { threshold: -30, curve: 6, drive: 0, attack: 20, release: 1.5 });
    assert(Math.abs(r.peakSlopes[0] - r.peakSlopes[1]) < 0.06 && Math.abs(r.peakSlopes[1] - 0.25) < 0.06, `Peak Catcher keeps a fixed 4:1: ${r.peakSlopes}`);
    assert(r.velvetSlopes[1] < r.velvetSlopes[0] * 0.5, `Velvet Level holds harder the more it is pushed: ${r.velvetSlopes}`);
    // program-dependent release: after a long loud passage Velvet lets go more slowly than after a short one
    const burst = (seconds) => { const n = Math.round((seconds + 1.2) * SR); return Float32Array.from({ length: n }, (_, i) => (i < seconds * SR ? 0.5 : 0.05) * Math.sin(2 * Math.PI * 440 * i / SR)); };
    const recovery = async (type, params, seconds) => { const s = burst(seconds); const out = await run(type, params, s); return gainDb(out, s, seconds + 0.35, seconds + 0.45); };
    r.velvetAfterShort = await recovery('velvet-level', { threshold: -20, curve: 6, drive: 0, attack: 20, release: 2 }, 0.15);
    r.velvetAfterLong = await recovery('velvet-level', { threshold: -20, curve: 6, drive: 0, attack: 20, release: 2 }, 2);
    assert(r.velvetAfterLong < r.velvetAfterShort - 2, `Velvet recovers slowly after long squeezes: ${r.velvetAfterShort} vs ${r.velvetAfterLong}`);
    r.peakAfterShort = await recovery('peak-catcher', { threshold: -20, ratio: 4, release: 150, sidechain: 0 }, 0.15);
    r.peakAfterLong = await recovery('peak-catcher', { threshold: -20, ratio: 4, release: 150, sidechain: 0 }, 2);
    assert(Math.abs(r.peakAfterLong - r.peakAfterShort) < 0.5, `Peak Catcher's release doesn't depend on the music: ${r.peakAfterShort} vs ${r.peakAfterLong}`);
    r.glueAfterShort = await recovery('mix-glue', { threshold: -20, ratio: 2, release: 4 }, 0.15);
    r.glueAfterLong = await recovery('mix-glue', { threshold: -20, ratio: 2, release: 4 }, 2);
    assert(r.glueAfterLong < r.glueAfterShort - 1, `Mix Glue Auto release follows the music: ${r.glueAfterShort} vs ${r.glueAfterLong}`);
    // Mix Glue 4:1, 10 dB over: about 7.5 dB of gain reduction, makeup adds back exactly
    const hot = sine(440, 10 ** (-10 / 20));
    r.glue4to1 = gainDb(await run('mix-glue', { threshold: -20, ratio: 2, attack: 2, release: 1, makeup: 0, sidechain: 0 }, hot), hot);
    assert(r.glue4to1 < -6 && r.glue4to1 > -9, `Mix Glue 4:1 at 10 dB over: ${r.glue4to1}`);
    r.glueMakeup = gainDb(await run('mix-glue', { threshold: -20, ratio: 2, attack: 2, release: 1, makeup: 6, sidechain: 0 }, hot), hot) - r.glue4to1;
    assert(Math.abs(r.glueMakeup - 6) < 0.2, `Mix Glue makeup: ${r.glueMakeup}`);
    // Velvet drive adds even harmonics (2nd) that weren't there
    const h2 = (x) => { let re = 0, im = 0; for (let i = Math.round(0.3 * SR); i < Math.round(0.7 * SR); i++) { re += x[i] * Math.cos(2 * Math.PI * 440 * i / SR); im += x[i] * Math.sin(2 * Math.PI * 440 * i / SR); } return Math.hypot(re, im); };
    const tone = sine(220, 0.4);
    const clean = await run('velvet-level', { threshold: 0, drive: 0 }, tone);
    const warm = await run('velvet-level', { threshold: 0, drive: 0.8 }, tone);
    r.velvetSecondHarmonicDb = 20 * Math.log10((h2(warm) + 1e-9) / (h2(clean) + 1e-9));
    assert(r.velvetSecondHarmonicDb > 20, `Velvet drive adds warmth (2nd harmonic): +${r.velvetSecondHarmonicDb} dB`);
    return r;
  });
  await test('Effect collection: reverbs, echoes, modulation, saturation, stereo, transient, gate, noise reduction, limiter and loudness do what they say', async () => {
    const { nativeInstance } = await import('../src/audio/nativeEffects.js');
    const { createRuntime, instanceLatency } = await import('../src/audio/pluginHost.js');
    const run = async (type, params, left, right = left, extra = {}) => {
      const ctx = context(left.length / SR), inst = { ...nativeInstance(type), ...extra };
      Object.assign(inst.params, params);
      const rt = await createRuntime(ctx, inst);
      rt.setState(inst);
      const b = ctx.createBuffer(2, left.length, SR);
      b.copyToChannel(left, 0); b.copyToChannel(right, 1);
      const src = ctx.createBufferSource(); src.buffer = b; src.connect(rt.input); src.start();
      rt.output.connect(ctx.destination);
      const out = await ctx.startRendering();
      const L = out.getChannelData(0), R = out.getChannelData(1);
      assert(L.every(Number.isFinite) && R.every(Number.isFinite), `${type}: non-finite output`);
      return { L, R, rt, lat: Math.round(instanceLatency(inst, SR) * SR) };
    };
    const N = (s) => Math.round(s * SR);
    const sine = (hz, amp, s) => Float32Array.from({ length: N(s) }, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / SR));
    const impulse = (s, at = 0.05) => { const x = new Float32Array(N(s)); x[N(at)] = 0.8; return x; };
    const seg = (x, a, b) => x.slice(N(a), N(b));
    const db = (v) => 20 * Math.log10(v + 1e-12);
    const r = {};

    // Reverbs: an impulse produces a tail; longer decay = longer tail; room/hall/plate differ
    const tail = async (type, params) => { const { L } = await run(type, { mix: 1, ...params }, impulse(4)); return { early: rms(seg(L, 0.1, 0.3)), late: rms(seg(L, 1.0, 1.4)) }; };
    const shortHall = await tail('hall-reverb', { decay: 1 });
    const longHall = await tail('hall-reverb', { decay: 5 });
    r.hallLateShortVsLongDb = [db(shortHall.late), db(longHall.late)];
    assert(longHall.late > shortHall.late * 8, `a longer decay leaves more tail at 1 s: ${r.hallLateShortVsLongDb}`);
    const room = await tail('room-reverb', { decay: 0.6 });
    assert(room.early > 0 && room.late < room.early * 0.05, `a small room dies away quickly: ${db(room.early)} -> ${db(room.late)}`);
    r.plateEarlyDb = db((await tail('plate-reverb', { decay: 1.5 })).early);
    // early reflections follow the source: a source near the left wall reaches the left ear first
    const er = await run('room-reverb', { mix: 1, decay: 0.2, early: 2, srcX: 0.1, srcY: 0.5, size: 0.6 }, impulse(1));
    r.erLeftVsRightDb = db(rms(seg(er.L, 0.05, 0.12))) - db(rms(seg(er.R, 0.05, 0.12)));
    assert(r.erLeftVsRightDb > 1, `source near the left wall: reflections louder on the left (${r.erLeftVsRightDb} dB)`);

    // Stereo delay: echoes at the set times; feedback sets the next repeat's level
    const d = await run('stereo-delay', { timeL: 250, timeR: 400, feedback: 0.5, mix: 1, lowcut: 20, highcut: 20000 }, impulse(1.5, 0.05));
    const peakAt = (x, a, b) => { let m = 0, at = 0; for (let i = N(a); i < N(b); i++) if (Math.abs(x[i]) > m) { m = Math.abs(x[i]); at = i; } return { m, t: at / SR }; };
    const e1 = peakAt(d.L, 0.2, 0.4), e2 = peakAt(d.L, 0.45, 0.65), eR = peakAt(d.R, 0.35, 0.55);
    r.delayEchoes = { left: e1.t, right: eR.t, secondRatio: e2.m / e1.m };
    assert(Math.abs(e1.t - 0.3) < 0.003 && Math.abs(eR.t - 0.45) < 0.003, `echoes at 250 / 400 ms: ${JSON.stringify(r.delayEchoes)}`);
    assert(Math.abs(e2.m / e1.m - 0.5) < 0.08, `feedback 0.5 halves each repeat: ${e2.m / e1.m}`);
    // ping-pong: the second echo comes back on the other side
    const pp = await run('stereo-delay', { timeL: 200, timeR: 200, feedback: 0.6, pingpong: 1, mix: 1, lowcut: 20, highcut: 20000 }, impulse(1, 0.05));
    assert(peakAt(pp.L, 0.2, 0.3).m > 0.1 && peakAt(pp.R, 0.4, 0.5).m > 0.05 && peakAt(pp.R, 0.2, 0.3).m < 0.01, 'ping-pong alternates sides');
    // tape echo: darker repeats
    // tape echo: a bright burst comes back darker (its high cut is in the loop)
    const bright = new Float32Array(N(1));
    for (let i = 0; i < N(0.02); i++) bright[N(0.05) + i] = 0.5 * Math.sin(2 * Math.PI * 6000 * i / SR);
    const te = await run('tape-delay', { timeL: 200, timeR: 200, feedback: 0.6, highcut: 2000, drive: 0.3, wow: 0, flutter: 0, mix: 1 }, bright);
    r.tapeEchoVsBurstDb = db(rms(seg(te.L, 0.25, 0.27))) - db(rms(seg(bright, 0.05, 0.07)));
    assert(r.tapeEchoVsBurstDb < -6, `the tape echo of a 6 kHz burst is darker: ${r.tapeEchoVsBurstDb} dB`);
    // Modulation
    const tone = sine(440, 0.4, 2);
    const trem = await run('tremolo', { rate: 4, depth: 1, mix: 1 }, tone);
    const env = []; for (let k = 0; k < 40; k++) env.push(rms(seg(trem.L, 0.5 + k * 0.025, 0.5 + (k + 1) * 0.025)));
    r.tremoloRangeDb = db(Math.max(...env)) - db(Math.min(...env));
    assert(r.tremoloRangeDb > 12, `tremolo depth 1 swings the level: ${r.tremoloRangeDb} dB`);
    const pan = await run('auto-pan', { rate: 1, depth: 1, mix: 1 }, tone);
    const lr = []; for (let k = 0; k < 20; k++) lr.push(db(rms(seg(pan.L, 0.2 + k * 0.08, 0.28 + k * 0.08))) - db(rms(seg(pan.R, 0.2 + k * 0.08, 0.28 + k * 0.08))));
    r.autopanSwingDb = Math.max(...lr) - Math.min(...lr);
    assert(r.autopanSwingDb > 20, `auto-pan moves the sound between the sides: ${r.autopanSwingDb} dB`);
    const noise = Float32Array.from({ length: N(2) }, () => (Math.random() - 0.5) * 0.4);
    const ph = await run('phaser', { rate: 0.5, depth: 0.8, feedback: 0.3, mix: 1 }, noise);
    const fl = await run('flanger', { rate: 0.5, depth: 0.8, feedback: 0.5, mix: 1 }, noise);
    const ch = await run('chorus', { rate: 1, depth: 0.6, mix: 0.5 }, tone);
    const dbl = await run('vocal-doubler', { depth: 0.5, delay: 22, mix: 0.5 }, tone);
    const differs = (a, b) => { let e = 0, s = 0; for (let i = N(0.5); i < N(1.5); i++) { e += (a[i] - b[i]) ** 2; s += b[i] ** 2; } return 10 * Math.log10(s / e); };
    r.modulationSnrDb = { phaser: differs(ph.L, noise), flanger: differs(fl.L, noise), chorus: differs(ch.L, tone), doubler: differs(dbl.L, tone) };
    for (const [k, v] of Object.entries(r.modulationSnrDb)) assert(v < 15, `${k} audibly changes the sound (difference ${v} dB below)`);
    r.chorusStereo = differs(ch.L, ch.R);
    assert(r.chorusStereo < 30, `chorus makes left and right differ: ${r.chorusStereo}`);

    // Saturation: harmonics appear; clipper stays under its ceiling; crusher removes resolution
    const hot = sine(220, 0.9, 1);
    const harmonic = (x, f) => { let re = 0, im = 0; for (let i = N(0.3); i < N(0.7); i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / SR); im += x[i] * Math.sin(2 * Math.PI * f * i / SR); } return Math.hypot(re, im); };
    const sat = await run('tape-saturation', { drive: 0.8, bias: 0.5, tone: 20000, mix: 1 }, hot);
    r.tapeH2H3Db = [db(harmonic(sat.L, 440) / harmonic(sat.L, 220)), db(harmonic(sat.L, 660) / harmonic(sat.L, 220))];
    assert(r.tapeH2H3Db[0] > -40 && r.tapeH2H3Db[1] > -40, `tape saturation adds 2nd and 3rd harmonics: ${r.tapeH2H3Db}`);
    const clip = await run('soft-clipper', { drive: 0, ceiling: -6, softness: 0.3, mix: 1 }, hot);
    r.clipperPeakDb = db(peak(seg(clip.L, 0.2, 0.9)));
    assert(r.clipperPeakDb <= -5.9, `soft clipper keeps peaks under -6 dB: ${r.clipperPeakDb}`);
    const quiet = await run('soft-clipper', { drive: 0, ceiling: -6, softness: 0.3, mix: 1 }, sine(220, 0.1, 1));
    assert(Math.abs(db(rms(seg(quiet.L, 0.2, 0.9))) - db(rms(sine(220, 0.1, 0.7)))) < 0.1, 'soft clipper leaves quiet sound alone');
    const crush = await run('bitcrusher', { bits: 4, down: 1, mix: 1 }, sine(220, 0.5, 1));
    const levels = new Set(Array.from(seg(crush.L, 0.2, 0.8)).map((v) => Math.round(v * 1e4)));
    r.crusherLevels = levels.size;
    assert(levels.size <= 17, `4 bits leaves at most 16 levels: ${levels.size}`);

    // Stereo widener: width 0 = mono, width 2 = more side; bass stays mono
    const left = sine(1000, 0.3, 1), right = sine(1000, 0.3, 1).map((v, i) => 0.3 * Math.sin(2 * Math.PI * 1000 * i / SR + 1));
    const side = (o) => rms(seg(o.L, 0.3, 0.8).map((v, i) => v - o.R[N(0.3) + i]));
    const w0 = await run('stereo-widener', { width: 0, bassMono: 0 }, left, right);
    const w1 = await run('stereo-widener', { width: 1, bassMono: 0 }, left, right);
    const w2 = await run('stereo-widener', { width: 2, bassMono: 0 }, left, right);
    r.widenerSide = [side(w0), side(w1), side(w2)];
    assert(side(w0) < 1e-4 && Math.abs(side(w2) / side(w1) - 2) < 0.1, `width 0 = mono, 2 = double side: ${r.widenerSide}`);
    const lowL = sine(60, 0.3, 1), lowR = sine(60, 0.3, 1).map((v) => -v);
    const bass = await run('stereo-widener', { width: 1.5, bassMono: 200 }, lowL, lowR);
    r.bassMonoSideDb = db(side(bass)) - db(rms(seg(lowL, 0.3, 0.8)) * 2);
    assert(r.bassMonoSideDb < -12, `bass below the mono point loses its side: ${r.bassMonoSideDb}`);

    // Transient shaper: more attack lifts the start of each hit, not its tail
    const hits = new Float32Array(N(1.2));
    for (const t0 of [0.1, 0.5, 0.9]) for (let i = 0; i < N(0.25); i++) hits[N(t0) + i] = 0.4 * Math.sin(2 * Math.PI * 150 * i / SR) * (i < 40 ? i / 40 : Math.exp(-(i - 40) / (SR * 0.1)));
    const ts = await run('transient-shaper', { attack: 80, sustain: 0 }, hits);
    r.transientAttackDb = db(rms(seg(ts.L, 0.5, 0.51))) - db(rms(seg(hits, 0.5, 0.51)));
    r.transientTailDb = db(rms(seg(ts.L, 0.65, 0.7))) - db(rms(seg(hits, 0.65, 0.7)));
    assert(r.transientAttackDb > 2 && Math.abs(r.transientTailDb) < r.transientAttackDb / 2, `attack +80% lifts the hit start (${r.transientAttackDb} dB) more than the tail (${r.transientTailDb} dB)`);

    // Gate: quiet noise between phrases goes down by the range, the phrase passes
    const phrase = new Float32Array(N(1.5));
    for (let i = 0; i < phrase.length; i++) phrase[i] = (Math.random() - 0.5) * 0.004 + (i > N(0.5) && i < N(1) ? 0.3 * Math.sin(2 * Math.PI * 300 * i / SR) : 0);
    const gate = await run('noise-gate', { threshold: -30, range: 40, attack: 1, hold: 20, release: 50 }, phrase);
    r.gateClosedDb = db(rms(seg(gate.L, 0.15, 0.45))) - db(rms(seg(phrase, 0.15, 0.45)));
    r.gateOpenDb = db(rms(seg(gate.L, 0.6, 0.9))) - db(rms(seg(phrase, 0.6, 0.9)));
    assert(r.gateClosedDb < -35 && Math.abs(r.gateOpenDb) < 0.5, `gate: noise ${r.gateClosedDb} dB, phrase ${r.gateOpenDb} dB`);

    // Noise reduction: learn on noise, then the noise is quieter and the tone survives
    const hiss = Float32Array.from({ length: N(3) }, () => (Math.random() - 0.5) * 0.05);
    const toneOnHiss = hiss.map((v, i) => v + (i > N(1.5) ? 0.3 * Math.sin(2 * Math.PI * 500 * i / SR) : 0));
    const learnCtx = context(1.4), learnInst = nativeInstance('noise-reduction');
    learnInst.params.learn = 1;
    const lrt = await createRuntime(learnCtx, learnInst); lrt.setState(learnInst);
    const lb = learnCtx.createBuffer(2, N(1.4), SR); lb.copyToChannel(hiss.slice(0, N(1.4)), 0); lb.copyToChannel(hiss.slice(0, N(1.4)), 1);
    const ls = learnCtx.createBufferSource(); ls.buffer = lb; ls.connect(lrt.input); ls.start(); lrt.output.connect(learnCtx.destination);
    await learnCtx.startRendering();
    await new Promise((res) => setTimeout(res, 50));
    const profile = lrt.probes.live.noise;
    assert(Array.isArray(profile) && profile.length === 513, 'the noise profile was learned');
    const nr = await run('noise-reduction', { reduction: 24, learn: 0 }, toneOnHiss, toneOnHiss, { noiseProfile: profile });
    const lag = nr.lat;
    r.noiseReductionLatency = lag;
    r.nrNoiseDb = db(rms(seg(nr.L, 0.6 + lag / SR, 1.3 + lag / SR))) - db(rms(seg(toneOnHiss, 0.6, 1.3)));
    r.nrToneDb = db(rms(seg(nr.L, 1.8 + lag / SR, 2.6 + lag / SR))) - db(rms(seg(toneOnHiss, 1.8, 2.6)));
    assert(r.nrNoiseDb < -12, `noise alone is turned down: ${r.nrNoiseDb} dB`);
    assert(Math.abs(r.nrToneDb) < 1.5, `the tone survives: ${r.nrToneDb} dB`);

    // Limiter: nothing above the ceiling, quiet audio untouched (after its look-ahead)
    const burst = sine(200, 0.3, 1).map((v, i) => (i > N(0.4) && i < N(0.45) ? v * 4 : v));
    const lim = await run('master-limiter', { input: 6, ceiling: -1, release: 80 }, burst);
    r.limiterPeakDb = db(peak(lim.L));
    assert(r.limiterPeakDb <= -0.99, `limiter ceiling -1 dB holds: ${r.limiterPeakDb}`);
    const limQ = await run('master-limiter', { input: 0, ceiling: -1, release: 80 }, sine(200, 0.2, 1));
    r.limiterQuietDb = db(rms(seg(limQ.L, 0.3, 0.8))) - db(rms(seg(sine(200, 0.2, 1), 0.3, 0.8)));
    assert(Math.abs(r.limiterQuietDb) < 0.05, `limiter leaves quiet audio alone: ${r.limiterQuietDb}`);

    // Loudness meter: a 1 kHz sine at -20 dBFS on both channels reads -20 LUFS (+3 for two channels -3.01 = about -20)
    const ref = sine(1000, 10 ** (-20 / 20), 4);
    const lm = await run('loudness-meter', {}, ref);
    await new Promise((res) => setTimeout(res, 50));
    r.loudness = { integrated: lm.rt.probes.live.integrated, short: lm.rt.probes.live.short };
    assert(Math.abs(lm.rt.probes.live.integrated - (-20)) < 0.6, `loudness meter reads ${lm.rt.probes.live.integrated} LUFS for the reference`);
    assert(Array.from(seg(lm.L, 0.5, 1)).every((v, i) => v === ref[N(0.5) + i]), 'the meter passes the audio through untouched');
    return r;
  });
  await test('Master peak ceiling catches sudden overloaded transients', async () => {
    const ctx = context(0.3), master = createMaster(ctx), b = tone(ctx, 880, 0.3, 15), src = ctx.createBufferSource();
    src.buffer = b; src.connect(master.input); src.start(); const a = (await ctx.startRendering()).getChannelData(0);
    assert(peak(a) <= 0.981 && peak(a) > 0.5, `Master ceiling failed: ${peak(a)}`);
    return { peak: peak(a), ceilingDb: 20 * Math.log10(peak(a)) };
  });
  await test('Noise gate suppresses quiet input, preserves loud audio and closes after a burst', async () => {
    const render = async (threshold) => {
      const ctx = context(1), source = ctx.createBufferSource(), b = tone(ctx, 440, 1, 0.2);
      const original = b.getChannelData(0);
      for (let i = 0; i < original.length; i++) if (i < SR * 0.2 || i >= SR * 0.55) original[i] *= 0.01;
      const gate = createNoiseGate(ctx); gate.update(threshold);
      source.buffer = b; source.connect(gate.input); gate.output.connect(ctx.destination); source.start();
      const rendered = (await ctx.startRendering()).getChannelData(0);
      return { original, rendered };
    };
    const bypass = await render(-80);
    assert(bypass.rendered.every((v, i) => Math.abs(v - bypass.original[i]) < 1e-7), 'Off gate changes the signal or adds delay');
    const { rendered } = await render(-35);
    const quietBefore = rms(rendered.subarray(0, SR * 0.18)), loud = rms(rendered.subarray(SR * 0.25, SR * 0.5)), quietAfter = rms(rendered.subarray(SR * 0.7));
    assert(rendered.every(Number.isFinite), 'Noise gate produces nonfinite audio');
    assert(quietBefore < 0.00002 && quietAfter < 0.00002, `Noise remains before/after audio: ${quietBefore}, ${quietAfter}`);
    assert(loud > 0.13 && loud < 0.15, `Gate damages the loud passage: ${loud}`);
    return { quietBefore, loud, quietAfter, bypassMatchesInput: true };
  });
  await test('Clip fades and source looping change the rendered waveform', async () => {
    const ctx = context(1.2), b = ctx.createBuffer(1, Math.round(SR * 0.1), SR);
    b.getChannelData(0).fill(0.4);
    const track = { id: 'loop', type: 'audio', volume: 1, pan: 0, regions: [{ start: 0, length: 2, bufferId: 'b', loop: true, fadeIn: 0.5, fadeOut: 0.5 }] };
    const chain = createTrackChain(ctx, ctx.destination); chain.update(track, true, false);
    scheduleWindow({ ctx, project: { bpm: 120, tracks: [track] }, chains: new Map([['loop', chain]]), buffers: new Map([['b', b]]), from: 0, to: 2, first: true, beatToTime: (b) => b * 0.5, sources: [], voices: [] });
    const a = (await ctx.startRendering()).getChannelData(0);
    assert(Math.abs(a[Math.round(SR * 0.125)] - 0.2) < 0.002, 'Fade-in does not reach half level at midpoint');
    assert(Math.abs(a[Math.round(SR * 0.5)] - 0.4) < 0.002, 'Short source failed to loop through clip');
    assert(Math.abs(a[Math.round(SR * 0.875)] - 0.2) < 0.002, 'Fade-out does not reach half level at midpoint');
    assert(peak(a.subarray(Math.ceil(SR * 1.01))) === 0, 'Loop continues past clip end');
    return { fadeInHalf: a[Math.round(SR * 0.125)], middle: a[Math.round(SR * 0.5)], fadeOutHalf: a[Math.round(SR * 0.875)] };
  });
  await test('Equal-power clip fades follow a sine curve, also when the fades touch', async () => {
    const ctx = context(1.2), b = ctx.createBuffer(1, Math.round(SR * 0.1), SR);
    b.getChannelData(0).fill(0.4);
    const track = { id: 'eq', type: 'audio', volume: 1, pan: 0, regions: [{ start: 0, length: 2, bufferId: 'b', loop: true, fadeIn: 1, fadeOut: 1, fadeCurve: 'equal' }] };
    const chain = createTrackChain(ctx, ctx.destination); chain.update(track, true, false);
    scheduleWindow({ ctx, project: { bpm: 120, tracks: [track] }, chains: new Map([['eq', chain]]), buffers: new Map([['b', b]]), from: 0, to: 2, first: true, beatToTime: (b) => b * 0.5, sources: [], voices: [] });
    const a = (await ctx.startRendering()).getChannelData(0);
    const inHalf = a[Math.round(SR * 0.25)], peakMid = a[Math.round(SR * 0.5)], outHalf = a[Math.round(SR * 0.75)];
    assert(Math.abs(inHalf - 0.4 * Math.SQRT1_2) < 0.01, `Equal-power fade-in midpoint should be 0.707 of full: ${inHalf}`);
    assert(Math.abs(outHalf - 0.4 * Math.SQRT1_2) < 0.01, `Equal-power fade-out midpoint should be 0.707 of full: ${outHalf}`);
    assert(peakMid > 0.39, `Touching fades reach full level in the middle: ${peakMid}`);
    assert(a.every(Number.isFinite), 'finite');
    return { fadeInHalf: inHalf, middle: peakMid, fadeOutHalf: outHalf };
  });
  await test('Splitting pitched and reversed loops preserves the audible source phase', async () => {
    const differences = [];
    for (const reverse of [false, true]) for (const pitch of [-5, 12]) {
      const render = async (split) => {
        const ctx = context(1.1), b = tone(ctx, 317, 0.3);
        const r = { start: 0, length: 2, offset: 0.07, reverse, pitch, bufferId: 'b', loop: true };
        const halves = splitAudioClip(r, 0.7, 0.5, b.duration);
        const track = { id: 't', type: 'audio', volume: 1, pan: 0, regions: split ? [{ ...r, ...halves.left }, { ...r, ...halves.right }] : [r] };
        const chain = createTrackChain(ctx, ctx.destination); chain.update(track, true, false);
        scheduleWindow({ ctx, project: { bpm: 120, tracks: [track] }, chains: new Map([['t', chain]]), buffers: new Map([['b', b]]), from: 0, to: 2, first: true, beatToTime: (b) => b * 0.5, sources: [], voices: [] });
        return (await ctx.startRendering()).getChannelData(0);
      };
      const whole = await render(false), split = await render(true);
      const maxDifference = whole.reduce((n, v, i) => Math.max(n, Math.abs(v - split[i])), 0);
      assert(maxDifference < 0.001, `Split changes reverse=${reverse}, pitch=${pitch} by ${maxDifference}`);
      differences.push({ reverse, pitch, maxDifference });
    }
    return differences;
  });
  await test('Seven advanced effects compile and process inside actual AudioWorklets', async () => {
    const results = [];
    for (const def of ADVANCED_TEMPLATES) {
      const ctx = context(2), name = await compileCustom(ctx, def), source = ctx.createBufferSource();
      source.buffer = tone(ctx, 430, 2); const node = new AudioWorkletNode(ctx, name, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      let processorError = null; node.port.onmessage = (e) => { processorError = e.data?.error; }; node.onprocessorerror = () => { processorError = 'processorerror'; };
      source.connect(node).connect(ctx.destination); source.start(); const out = await ctx.startRendering(), a = out.getChannelData(0);
      assert(!processorError && a.every(Number.isFinite) && rms(a) > 0.01 && peak(a) < 2, `${def.name}: worklet failed/silent`);
      const detail = { name: def.name, rms: rms(a), peak: peak(a) };
      if (def.name === 'Vocal Tuning') { detail.correctedHz = frequency(a, 1, 1.8); assert(Math.abs(detail.correctedHz - 440) < 4, `Vocal correction failed: ${detail.correctedHz}`); }
      if (def.name === 'Chorus / Doubler' || def.name === '8D Spatial Orbit' || def.name === 'Stereo Widening') assert(a.some((v, i) => Math.abs(v - out.getChannelData(1)[i]) > 0.01), `${def.name} has no stereo difference`);
      results.push(detail);
    }
    return results;
  });
  await test('Requested effects obey dry mix and their frequency/mono behavior', async () => {
    const results = {};
    for (const def of ADVANCED_TEMPLATES) {
      const dry = await renderEffect(def.name, 440, { mix: 0 });
      const expected = tone(context(), 440, 1).getChannelData(0);
      assert(dry.getChannelData(0).every((v, i) => Math.abs(v - expected[i]) < 1e-6), `${def.name}: dry mix changes signal`);
    }
    const level = async (name, hz, parameters) => rms((await renderEffect(name, hz, parameters)).getChannelData(0).subarray(SR / 2));
    const underLow = await level('Underwater', 150), underHigh = await level('Underwater', 7000);
    assert(underHigh < underLow * 0.08, 'Underwater does not attenuate high frequencies');
    results.underwaterHighToLow = underHigh / underLow;
    const radioLow = await level('Walkie-Talkie', 60, { grit: 0, squelch: 0 }), radioMid = await level('Walkie-Talkie', 1000, { grit: 0, squelch: 0 }), radioHigh = await level('Walkie-Talkie', 10000, { grit: 0, squelch: 0 });
    assert(radioLow < radioMid * 0.3 && radioHigh < radioMid * 0.45, 'Radio does not band-limit the voice');
    results.radio = { low: radioLow, mid: radioMid, high: radioHigh };
    const bassLow = await level('Bass Enhancement', 60), bassHigh = await level('Bass Enhancement', 5000);
    assert(bassLow > bassHigh * 1.35, 'Bass enhancement does not preferentially lift bass');
    results.bassLowToHigh = bassLow / bassHigh;
    const wide = await renderEffect('Stereo Widening', 440), left = wide.getChannelData(0), right = wide.getChannelData(1), mono = tone(context(), 440, 1).getChannelData(0);
    assert(left.every((v, i) => Math.abs((v + right[i]) * 0.5 - mono[i]) < 1e-6), 'Stereo spread damages mono fold-down');
    return results;
  });
  await test('Preserved custom effects compile and render in real AudioWorklets', async () => {
    const results = [];
    for (const def of TEMPLATES.filter((d) => !ADVANCED_TEMPLATES.includes(d))) {
      const b = await renderEffect(def.name, 430, {}, 1.5), a = b.getChannelData(0);
      assert(a.every(Number.isFinite) && rms(a) > 0.01 && peak(a) <= 4, `${def.name}: silence or invalid output`);
      results.push({ name: def.name, rms: rms(a), peak: peak(a) });
    }
    return results;
  });
  await test('Project bounce exports finite stereo WAV with audio and limiter', async () => {
    const project = { bpm: 120, tracks: [{ id: 't', type: 'midi', volume: 0.8, pan: 0, synth: SYNTH_PRESETS['Electric Piano'], regions: [{ start: 0, length: 2, contentLen: 2, notes: [{ start: 0, length: 1, pitch: 60, velocity: 0.8 }] }] }] };
    const out = await renderProject(project, new Map(), { tailSeconds: 0.5 });
    assert(out.numberOfChannels === 2 && out.length === SR * 1.5 && rms(out.getChannelData(0)) > 0.01, 'Project bounce silent or wrong duration');
    const wav = encodeWav(out), data = wav instanceof Blob ? new Uint8Array(await wav.arrayBuffer()) : new Uint8Array(wav);
    assert(new TextDecoder().decode(data.subarray(0, 4)) === 'RIFF' && data.length > 1000, 'WAV header missing');
    return { seconds: out.duration, peak: peak(out.getChannelData(0)), wavBytes: data.length };
  });
  await test('Saved sample instrument and effect reopen and bounce through the real project pipeline', async () => {
    const id = `audio-test-${crypto.randomUUID()}`, audioId = `${id}-sample`;
    const ctx = context(), sampleWav = encodeWav(tone(ctx, 440, 1));
    const def = ADVANCED_TEMPLATES.find((d) => d.name === 'Bass Enhancement');
    const project = { id, name: 'Temporary sample persistence regression', bpm: 120, tracks: [{
      id: 'sample-track', type: 'midi', volume: 0.8, pan: 0,
      sampler: { bufferId: audioId, root: 60, pitch: 12, start: 0.2, end: 0.8, loop: true, attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.05, color: '#12abcd' },
      plugins: [{ id: 'bass-effect', kind: 'custom', enabled: true, mix: 1, def, params: { amount: 0.6 } }],
      regions: [{ start: 0, length: 2, contentLen: 2, notes: [{ start: 0, length: 1.5, pitch: 60, velocity: 0.8 }] }],
    }] };
    try {
      await storage.putAudio(audioId, sampleWav instanceof Blob ? sampleWav : new Blob([sampleWav], { type: 'audio/wav' }), 'sample.wav');
      await storage.saveProject(project);
      const reopened = await storage.loadProject(id), savedSample = await storage.getAudio(audioId);
      assert(JSON.stringify(reopened) === JSON.stringify(project), 'Project settings or embedded effect did not round-trip');
      const buffer = await ctx.decodeAudioData(await savedSample.blob.arrayBuffer());
      let pluginErrors = null;
      const out = await renderProject(reopened, new Map([[audioId, buffer]]), { tailSeconds: 0.3, onPluginErrors: (e) => { pluginErrors = e; } });
      const a = out.getChannelData(0), hz = frequency(a, 0.2, 0.6);
      assert(pluginErrors?.length === 0, `Reopened plugin failed: ${pluginErrors}`);
      assert(Math.abs(hz - 880) < 2 && rms(a) > 0.03 && a.every(Number.isFinite), 'Reopened sample/effect bounce is incorrect');
      assert(rms(a.subarray(SR)) < 0.0001, 'Reopened sampler release did not stop its loop');
      return { sampleHz: hz, projectId: id, samples: out.length, pluginErrors };
    } finally {
      await storage.deleteProject(id);
      await storage.deleteAudio(audioId);
    }
  });
  await test('Export rejects missing audible samples and permits intentionally muted tracks', async () => {
    const fixtures = [
      { id: 'audio', name: 'Missing recording', type: 'audio', regions: [{ start: 0, length: 1, bufferId: 'missing' }] },
      { id: 'sampler', name: 'Missing keyboard sample', type: 'midi', sampler: { bufferId: 'missing' }, regions: [{ start: 0, length: 1, contentLen: 1, notes: [{ start: 0, length: 0.5, pitch: 60 }] }] },
      { id: 'drums', name: 'Missing drum pad', type: 'drums', kit: { samples: { kick: { bufferId: 'missing' } } }, regions: [{ start: 0, length: 1, pattern: { steps: 16, rows: { kick: [1] } } }] },
    ];
    for (const track of fixtures) {
      let rejected = false;
      try { await renderProject({ bpm: 120, tracks: [{ volume: 1, pan: 0, ...track }] }, new Map(), { tailSeconds: 0 }); }
      catch (error) { rejected = /Missing audio sample/.test(error.message); }
      assert(rejected, `${track.type} export silently replaces or omits missing audio`);
    }
    const muted = await renderProject({ bpm: 120, tracks: [{ volume: 1, pan: 0, ...fixtures[0], mute: true }] }, new Map(), { tailSeconds: 0 });
    assert(peak(muted.getChannelData(0)) === 0, 'Muted missing audio should not block the bounce');
    return { missingAudioRejected: true, missingSamplerRejected: true, missingDrumPadRejected: true, mutedMissingAudioAllowed: true };
  });
  return { environment: navigator.userAgent, testedAt: new Date().toISOString(), checks, failed: checks.filter((c) => c.status === 'failed').length };
}
