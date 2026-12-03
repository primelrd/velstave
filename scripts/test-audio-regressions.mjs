// Focused scheduling regressions. No microphone or real audio device required.
import assert from 'node:assert/strict';
import { scheduleWindow } from '../src/audio/schedule.js';
import { synthVoice, playSample, drumHit, click } from '../src/audio/instruments.js';
import { createTrackChain, DEFAULT_FX } from '../src/audio/chain.js';
import { distortionCurve } from '../src/audio/dsp.js';
import { clampMicOffset, recordingAlignment, calibrationProbe, findProbeDelay } from '../src/audio/micTiming.js';

class Param {
  constructor() { this.value = 1; this.events = []; }
  setValueAtTime(v, t) { this.events.push(['set', v, t]); }
  linearRampToValueAtTime(v, t) { this.events.push(['linear', v, t]); }
  exponentialRampToValueAtTime(v, t) { this.events.push(['exponential', v, t]); }
  setTargetAtTime(v, t, tc) { this.events.push(['target', v, t, tc]); }
  setValueCurveAtTime(values, t, d) { this.events.push(['curve', values, t, d]); }
  cancelScheduledValues(t) { this.events = this.events.filter((e) => e[2] < t); }
}
class Context {
  constructor() { this.currentTime = 0; this.sampleRate = 44100; this.nodes = []; }
  node(kind) {
    const n = { kind, connections: [], stops: [], connect(other) { this.connections.push(other); return other; }, disconnect() { this.disconnected = true; }, start(...args) { this.started = args; }, stop(...args) { this.stops.push(args); } };
    for (const p of ['gain', 'frequency', 'detune', 'Q', 'playbackRate', 'pan', 'threshold', 'ratio', 'attack', 'release', 'knee', 'delayTime']) n[p] = new Param();
    this.nodes.push(n);
    return n;
  }
  createGain() { return this.node('gain'); }
  createBiquadFilter() { return this.node('filter'); }
  createIIRFilter() { return this.node('iir'); }
  createOscillator() { return this.node('oscillator'); }
  createBufferSource() { return this.node('source'); }
  createWaveShaper() { return this.node('shaper'); }
  createDynamicsCompressor() { return this.node('compressor'); }
  createDelay() { return this.node('delay'); }
  createConvolver() { return this.node('convolver'); }
  createStereoPanner() { return this.node('panner'); }
  createAnalyser() { return this.node('analyser'); }
  createChannelSplitter() { return this.node('splitter'); }
  createChannelMerger() { return this.node('merger'); }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { duration: length / sampleRate, length, sampleRate, numberOfChannels: channels, getChannelData: (c) => data[c] };
  }
}
globalThis.OfflineAudioContext = class extends Context {};
globalThis.AudioWorkletNode = class {};

// A cycle export or seek through a held chord must include its remaining notes.
const calls = [];
const midi = { id: 'synth', type: 'midi', regions: [{ start: 0, length: 8, contentLen: 8, notes: [{ pitch: 60, start: 0, length: 4, velocity: 0.8 }] }] };
const chain = { input: {}, autoGain: { gain: new Param() }, panner: { pan: new Param() }, instrument: { runtime: { playNote: (...args) => calls.push(args) } } };
const run = (from, to, first = true) => scheduleWindow({ ctx: new Context(), project: { bpm: 120, tracks: [midi] }, chains: new Map([['synth', chain]]), buffers: new Map(), from, to, first, cycleEnd: to, beatToTime: (b) => (b - from) * 0.5, sources: [], voices: [] });
run(2, 3);
assert.deepEqual(calls[0], [60, 0.8, 0, 0.5], 'held note resumes for the remaining export range');
calls.length = 0;
run(2, 3, false);
assert.equal(calls.length, 0, 'ordinary look-ahead windows do not retrigger held notes');
midi.regions[0].offset = 2;
run(0, 1);
assert.deepEqual(calls[0], [60, 0.8, 0, 0.5], 'trimming into a held note preserves its remainder');

// Mute and solo must silence the MIDI bridge as well as the local audio bus.
const externalNotes = [];
const runMidi = (tracks) => scheduleWindow({ ctx: new Context(), project: { bpm: 120, tracks }, chains: new Map(tracks.map((t) => [t.id, chain])), buffers: new Map(), from: 0, to: 1, first: true, beatToTime: (b) => b * 0.5, sources: [], voices: [], onNote: (t) => externalNotes.push(t.id), onDrum: (t, row) => externalNotes.push(`${t.id}:${row}`) });
runMidi([{ ...midi, mute: true }]);
assert.deepEqual(externalNotes, [], 'muted MIDI tracks do not send scheduled notes to hardware');
runMidi([{ ...midi, id: 'quiet' }, { ...midi, id: 'solo', solo: true }]);
assert.deepEqual(externalNotes, ['solo'], 'track solo is respected by MIDI outputs');
externalNotes.length = 0;
runMidi([{ id: 'kit', type: 'drums', kit: { rows: { kick: { mute: true }, hat: { solo: true } } }, regions: [{ start: 0, length: 4, pattern: { steps: 16, rows: { kick: [1], snare: [1], hat: [1] } } }] }]);
assert.deepEqual(externalNotes, ['kit:hat'], 'drum row mute and solo also control MIDI output');
const drumTimes = [];
const rollTrack = { id: 'rolls', type: 'drums', regions: [{ start: 0, length: 4, pattern: { steps: 16, swing: 0.5, rolls: { kick: [1, 4] }, rows: { kick: [0, 1, 1] } } }] };
scheduleWindow({ ctx: new Context(), project: { bpm: 120, tracks: [rollTrack] }, chains: new Map([['rolls', chain]]), buffers: new Map(), from: 0, to: 1, first: true, beatToTime: (b) => b * 0.5, sources: [], voices: [], onDrum: (t, row, vel, time) => drumTimes.push(time) });
assert.deepEqual(drumTimes, [0.1875, 0.203125, 0.21875, 0.234375, 0.25], 'swung rolls subdivide the shortened offbeat before the next step');

// Offline chains begin with settled bypass/mix values rather than a wet burst.
const offline = new OfflineAudioContext();
const fx = createTrackChain(offline, {});
fx.update({ fx: structuredClone(DEFAULT_FX), pan: 0, volume: 0.8 }, false, false);
assert.equal(offline.nodes.flatMap((n) => n.gain.events).length, 0, 'offline effect gains are set immediately');

// Short notes stay audible even when note-off occurs before the attack ends.
const synthCtx = new Context();
synthVoice(synthCtx, {}, { attack: 1, sub: 0, detune: 0 }, 60, 0, 1, 0.25);
assert.ok(synthCtx.nodes.some((n) => n.gain.events.some((e) => e[0] === 'linear' && e[1] === 0.25 && e[2] === 0.25)), 'synth preserves a partial attack ramp');
const sampleCtx = new Context();
playSample(sampleCtx, {}, { duration: 2 }, { attack: 1 }, 0, { adsr: true, duration: 0.25 });
assert.ok(sampleCtx.nodes.some((n) => n.gain.events.some((e) => e[0] === 'linear' && e[1] === 0.25 && e[2] === 0.25)), 'sampler preserves a partial attack ramp');

// Stop cancels every synthesized drum component and the look-ahead click.
for (const row of ['kick', 'snare', 'hat', 'openhat', 'clap', 'perc']) {
  const ctx = new Context();
  const voice = drumHit(ctx, {}, row, 1);
  voice.stopNow();
  assert.ok(ctx.nodes.filter((n) => n.started).every((n) => n.stops.some((s) => s.length === 0)), `${row}: every sound source is cancelled`);
}
const clickCtx = new Context();
click(clickCtx, {}, 1, true).stopNow();
assert.ok(clickCtx.nodes.find((n) => n.started).stops.some((s) => s.length === 0));

// Tempo edits preserve musical position, and recording starts at the live cursor.
const { engine } = await import('../src/audio/AudioEngine.js');
const haltSound = engine.haltSound.bind(engine);
engine.ctx = { currentTime: 5 };
engine.project = { bpm: 120, timeSig: [4, 4], tracks: [] };
engine.playing = true;
engine.segments = [{ beat0: 0, time0: 0 }];
engine.syncChains = () => {};
engine.haltSound = () => { engine.playing = false; };
let restartedAt;
let recordingAtRestart;
engine.startTransport = (b) => { restartedAt = b; recordingAtRestart = !!engine.recording; };
engine.setProject({ ...engine.project, bpm: 60 });
assert.equal(restartedAt, 10, 'tempo edit stays at beat 10 rather than jumping to beat 5');
engine.ensure = () => engine.ctx;
engine.playing = true;
engine.segments = [{ beat0: 0, time0: 0 }];
engine.position = 1;
await engine.startRecording({ id: 'synth', type: 'midi' }, { countIn: false });
assert.equal(engine.recording.startBeat, 5, 'recording starts at live beat 5 rather than stale stopped position');
assert.equal(restartedAt, 5);
assert.equal(recordingAtRestart, true, 'the take is marked before the first scheduler tick');
let stopped = 0;
let clearedMidi = 0;
engine.held.set('synth:60', { voice: { stopNow: () => stopped++ } });
engine.voices.push({ stopNow: () => stopped++ });
engine.sources.push({ stop: () => stopped++ });
engine.playing = true;
engine.midiAll = (fn) => fn({ port: { clear: () => clearedMidi++, send: () => {} }, channel: 0 });
haltSound();
assert.equal(stopped, 3, 'stop silences held notes, synthesized hits and audio sources');
assert.equal(engine.held.size, 0);
assert.equal(clearedMidi, 1, 'stop clears queued hardware MIDI messages');

// Failed device routing must not silently replace the last working choice.
engine.outputDeviceId = 'working';
engine.ctx.setSinkId = async (id) => { if (id === 'missing') throw new Error('Device is disconnected'); };
const warn = console.warn;
console.warn = () => {};
try {
  assert.equal(await engine.setOutputDevice('missing'), false);
  assert.equal(engine.outputDeviceId, 'working');
  assert.equal(await engine.setOutputDevice('new-output'), true);
  assert.equal(engine.outputDeviceId, 'new-output');
} finally { console.warn = warn; }
engine.recording = { kind: 'audio' };
engine.inputDeviceId = 'recording-input';
assert.throws(() => engine.setInputDevice('other-input'), /Stop recording/);
assert.equal(engine.inputDeviceId, 'recording-input');
assert.doesNotThrow(() => engine.setInputDevice('recording-input'), 'reselecting the active input is harmless');

// Take alignment compensates capture latency once and supports both manual
// offset directions without creating negative source positions.
assert.equal(clampMicOffset(999), 250);
assert.equal(clampMicOffset(-999), -250);
const aligned = (offsetMs) => recordingAlignment({ startBeat: 8, secondsPerBeat: 0.5, preRoll: 0.1, reportedLatency: 0.04, offsetMs });
assert.ok(Math.abs(aligned(20).offset - 0.12) < 1e-10);
assert.equal(aligned(20).startBeat, 8);
assert.ok(Math.abs(aligned(-250).offset - 0.39) < 1e-10, 'Negative offsets move captured sound earlier');
assert.equal(aligned(250).offset, 0);
assert.ok(Math.abs(aligned(250).startBeat - 8.22) < 1e-10, 'Positive offsets beyond the pre-roll move the clip later');
const probeRate = 8000, probe = calibrationProbe(probeRate), expectedFrame = 800, delayFrames = 296;
assert.deepEqual(calibrationProbe(probeRate), probe, 'Calibration signal is repeatable');
const capturedProbe = new Float32Array(8000);
for (let i = 0; i < capturedProbe.length; i++) capturedProbe[i] = Math.sin(i * 0.17) * 0.0005;
for (let i = 0; i < probe.length; i++) capturedProbe[expectedFrame + delayFrames + i] += probe[i] * 0.6;
assert.equal(findProbeDelay(capturedProbe, probe, probeRate, expectedFrame), delayFrames / probeRate, 'Calibration recovers the injected acoustic/loopback delay through background noise');
assert.throws(() => findProbeDelay(new Float32Array(8000), probe, probeRate, expectedFrame), /No clear calibration sound/, 'Silence is not treated as a calibration result');

// Waveshaper curves must map silence to silence: Web Audio reads input x at
// index (n - 1)(x + 1) / 2, and any offset there is DC on every kick / driven track.
{
  const at = (curve, x) => { const v = ((curve.length - 1) * (x + 1)) / 2; const k = Math.floor(v); const f = v - k; return (1 - f) * curve[k] + f * (curve[Math.min(curve.length - 1, k + 1)]); };
  const ctx = new Context();
  drumHit(ctx, ctx.createGain(), 'kick', 0);
  const shapers = ctx.nodes.filter((n) => n.kind === 'shaper' && n.curve);
  assert.ok(shapers.length > 0, 'kick uses a saturation curve');
  for (const s of shapers) assert.ok(Math.abs(at(s.curve, 0)) < 1e-6, `kick saturation adds no DC (got ${at(s.curve, 0)})`);
  for (const amount of [0.05, 0.08, 0.3, 1]) assert.ok(Math.abs(at(distortionCurve(amount), 0)) < 1e-6, `drive ${amount} adds no DC`);
  assert.ok(at(distortionCurve(0.3), 0.5) > 0.5 && Math.abs(at(distortionCurve(0.3), -0.5) + at(distortionCurve(0.3), 0.5)) < 1e-6, 'drive stays symmetric');
}

// High notes on bright patches must not ask for oscillators above the
// representable range (they were clamped to the Nyquist edge before).
{
  const ctx = new Context();
  for (const patch of ['bell', 'organ', 'piano', 'electric', 'strings']) synthVoice(ctx, ctx.createGain(), { patch }, 100, 0, 0.8, 0.5);
  const tooHigh = ctx.nodes.filter((n) => n.kind === 'oscillator' && n.frequency.value >= ctx.sampleRate * 0.45);
  assert.deepEqual(tooHigh.map((n) => n.frequency.value), [], 'no oscillator above 45 % of the sample rate');
  const bellLow = new Context();
  synthVoice(bellLow, bellLow.createGain(), { patch: 'bell', sub: 0 }, 60, 0, 0.8, 0.5);
  assert.equal(bellLow.nodes.filter((n) => n.kind === 'oscillator').length, 4, 'mid-range bell keeps all four partials');
}

console.log('Audio regressions passed: held notes, trim pickup, MIDI mute/solo, offline mixes, short envelopes, stop cancellation, tempo, recording position, device failures, microphone timing/calibration and partials above Nyquist.');
