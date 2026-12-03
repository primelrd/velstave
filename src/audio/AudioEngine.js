// The live audio engine: one AudioContext, one chain per track, a look-ahead
// scheduler for the transport, the metronome, live instrument input, microphone
// recording with monitoring, and level meters. It lives outside React; the UI
// gives it the latest project with setProject() and reads positions/levels.
import { WATCH_MS, clockStalled, hasNonFinite, watchWorkletErrors, onWorkletError, injectFault } from './audioWatchdog.js';
import { createTrackChain, createMaster, audibleSet } from './chain.js';
import { scheduleWindow } from './schedule.js';
import { synthVoice, drumHit, click, playSample, DEFAULT_SYNTH, DEFAULT_KIT, samplerNote } from './instruments.js';
import { warmModelNotes } from './modelInstruments.js';
import { syncTrackPlugins, trackLatency } from './pluginHost.js';
import { storage } from './storage.js';
import { clampMicOffset, recordingAlignment, calibrationProbe, findProbeDelay } from './micTiming.js';

// General MIDI drum notes, for sending drum tracks to other apps
const GM_DRUMS = { kick: 36, snare: 38, hat: 42, openhat: 46, clap: 39, perc: 45 };

const LOOKAHEAD = 0.12; // seconds scheduled ahead
// When the window is minimized or covered, schedule further ahead: if the OS
// or Chromium delays our timer anyway, the audio already queued keeps playing.
const HIDDEN_LOOKAHEAD = 0.5;
// The scheduler's clock runs in a Worker: page timers in a minimized window can
// be slowed to one tick a second (measured: scripts/probe-background-timers.cjs),
// Worker timers are not.
function schedulerClock(ms, fn) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    return { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, ms);
    return { stop: () => clearInterval(id) };
  }
}
// Whether the window is minimized or hidden. The desktop app reports it (the page's own
// visibility stays "visible" there so nothing gets throttled); a browser uses the page's.
let desktopWindowState = null;
const windowListeners = new Set();
if (typeof window !== 'undefined') {
  window.slatewaveDesktop?.onWindowState?.((s) => { desktopWindowState = s; windowListeners.forEach((fn) => fn()); });
  document.addEventListener?.('visibilitychange', () => windowListeners.forEach((fn) => fn()));
}
export function windowHidden() {
  if (desktopWindowState) return desktopWindowState === 'hidden';
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}
/** Call `fn` whenever the window is hidden or shown again; returns an unsubscribe. */
export function onWindowHiddenChange(fn) {
  windowListeners.add(fn);
  return () => windowListeners.delete(fn);
}
const LATENCY_KEY = 'slatewave:audio-latency';
/** 'interactive' (smallest buffer, for live playing), 'balanced' (default) or 'playback' (safest). */
export function audioLatencySetting() {
  try { return ['interactive', 'balanced', 'playback'].includes(localStorage.getItem(LATENCY_KEY)) ? localStorage.getItem(LATENCY_KEY) : 'balanced'; } catch { return 'balanced'; }
}
export function setAudioLatencySetting(v) {
  try { localStorage.setItem(LATENCY_KEY, v); } catch { /* not remembered */ }
}
// live waveform resolution: one min/max pair per this many samples (~11.6 ms at 44.1 kHz)
const PEAK_BUCKET = 512;
const TICK_MS = 25;

export function barLength(project) {
  const [num, den] = project.timeSig;
  return (num * 4) / den;
}

class Engine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.chains = new Map();
    this.buffers = new Map();
    this.project = null;
    this.playing = false;
    this.recording = null; // { kind: 'audio'|'midi', trackId, startBeat, ... }
    this.position = 0;
    this.segments = [];
    this.sources = [];
    this.voices = [];
    this.timer = null;
    this.listeners = new Set();
    this.held = new Map();
    this.mic = null;
    this.monitorTrack = null;
    this.monitorGain = null;
    this.monitorRoutes = new Map();
    this.micTimingOffsetMs = 0;
    this.micRequest = null;
    this.monitorFailure = false;
    this.micEpoch = 0;
    this.masterVolume = 1;
    this.pluginStatus = new Map(); // instance id -> { state, message, info }
    this.midiAccess = null;
    this.outputDeviceId = '';
    this.inputDeviceId = '';
    // phantom-sound detector: sound on a track while nothing should play
    this.liveTake = null; // what is being recorded right now, for the timeline
    this.phantomLog = [];
    this.lastActivity = 0;
    this.idleWatch = null;
    // the audio watchdog (see audioWatchdog.js): stalls, non-finite audio, effect errors
    this.incidents = [];
    this.watch = null;
    this.restarts = [];
    watchWorkletErrors();
    onWorkletError((e) => { if (e.context === this.ctx) this.recoverAudio('effect-error', `An effect's audio code stopped with an error (${e.processor}: ${e.message}).`, { processor: e.processor }); });
  }

  /** Twice a second: is the audio clock moving, and is the audio made of real numbers? */
  startWatch() {
    this.watch?.stop();
    let prev = null;
    const buf = new Float32Array(2048);
    this.watch = schedulerClock(WATCH_MS, () => {
      const ctx = this.ctx;
      if (!ctx || this.restarting) return;
      const now = { wall: performance.now(), audio: ctx.currentTime };
      // `prev` is the last moment the audio clock was seen moving (or a reset after a state change)
      if (!prev || ctx.state !== 'running' || now.audio - prev.audio >= 0.01) prev = now;
      else if (clockStalled(prev, now, ctx.state)) {
        const secs = (now.wall - prev.wall) / 1000;
        prev = null;
        this.recoverAudio('clock-stalled', `The audio stopped moving for ${secs.toFixed(1)} s while the window kept running (a stuck effect or sound driver).`);
        return;
      }
      const bad = [];
      for (const t of this.project?.tracks || []) {
        const an = this.chains.get(t.id)?.analyser;
        if (!an) continue;
        const d = buf.length >= an.fftSize ? buf.subarray(0, an.fftSize) : new Float32Array(an.fftSize);
        an.getFloatTimeDomainData(d);
        if (hasNonFinite(d)) bad.push(t.name);
      }
      if (this.master?.analyser) {
        const d = buf.subarray(0, this.master.analyser.fftSize);
        this.master.analyser.getFloatTimeDomainData(d);
        if (hasNonFinite(d) && !bad.length) bad.push('master');
      }
      if (bad.length) this.recoverAudio('non-finite', `Broken audio values (not-a-number) came out of ${bad.join(', ')}; left alone they silence the mix.`, { tracks: bad });
    });
  }

  /**
   * Restart the audio on a fresh AudioContext: everything tied to the old one (track
   * chains, effects, master bus) is rebuilt from the song, the playhead is kept and
   * playback carries on. Not while recording (the take comes first): then it is only
   * reported. Three restarts within 30 s stop the automatic retries.
   */
  recoverAudio(kind, message, extra = {}) {
    const at = Date.now();
    const incident = { kind, message, at: new Date(at).toISOString(), ...extra };
    this.restarts = this.restarts.filter((t) => at - t < 30000);
    if (this.recording) incident.action = 'reported only (recording in progress)';
    else if (this.restarts.length >= 3) incident.action = 'not restarted again (three restarts in 30 s): stop the effect that causes it';
    else incident.action = 'audio restarted';
    this.incidents = [...this.incidents.slice(-19), incident];
    if (incident.action === 'audio restarted') {
      this.restarts.push(at);
      this.restarting = true;
      const wasPlaying = this.playing;
      const beat = wasPlaying ? Math.max(0, this.getBeat()) : this.position;
      try { if (wasPlaying) this.haltSound(); } catch { /* the old context may be stuck */ }
      const old = this.ctx;
      for (const chain of this.chains.values()) {
        for (const e of chain.plugins.values()) { try { e.runtime?.dispose(); } catch { /* gone with the context */ } }
        for (const e of chain._instMap?.values() || []) { try { e.runtime?.dispose(); } catch { /* gone */ } }
        try { chain.disconnect(); } catch { /* gone */ }
      }
      this.chains.clear();
      this.pluginStatus.clear();
      this.master = null;
      this.ctx = null;
      // the microphone's nodes belong to the old context: it is opened again when next armed
      try { if (this.mic) this.releaseMic(); } catch { /* already closed */ }
      try { old?.close(); } catch { /* already closed */ }
      this.ensure();
      this.position = beat;
      if (wasPlaying) this.play(beat);
      this.restarting = false;
    }
    this.emit();
    for (const fn of this.incidentListeners || []) fn(incident);
  }

  /** Be told about audio incidents (stalls, broken values, effect errors) as they happen. */
  onIncident(fn) {
    (this.incidentListeners ||= new Set()).add(fn);
    return () => this.incidentListeners.delete(fn);
  }

  /** Diagnostics → Test audio recovery: break the audio on purpose and let the watchdog fix it. */
  async testRecovery(kind) {
    const ctx = this.ensure();
    await injectFault(ctx, this.master.input, kind);
  }

  /** Something deliberately made sound (or may still be ringing out). */
  touch() {
    this.lastActivity = performance.now();
  }

  /**
   * While stopped, with no held notes, no recording and no monitoring, and
   * 6 s after the last deliberate sound (reverb tails), any track meter above
   * -60 dBFS is logged with the track and its effects. Shown in Settings ->
   * Hardware tests, so an unexpected noise can be traced to its source.
   */
  watchIdle() {
    if (this.idleWatch) return;
    this.idleWatch = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.playing || this.recording || this.held.size || this.monitorRoutes.size) return;
      if (performance.now() - this.lastActivity < 6000) return;
      for (const track of this.project?.tracks || []) {
        const level = this.levelOf(this.chains.get(track.id)?.analyser);
        if (!(level > 0.001) && Number.isFinite(level)) continue;
        const last = this.phantomLog[this.phantomLog.length - 1];
        const entry = { at: new Date().toISOString(), track: track.name, levelDb: Number.isFinite(level) ? Math.round(20 * Math.log10(level)) : 'not a number', effects: (track.plugins || []).filter((x) => x.enabled !== false).map((x) => x.name) };
        if (last && last.track === entry.track && Date.parse(entry.at) - Date.parse(last.at) < 2000) continue;
        this.phantomLog.push(entry);
        if (this.phantomLog.length > 50) this.phantomLog.shift();
        console.warn('Velstave: unexpected sound while stopped', entry);
      }
    }, 250);
  }

  /** Read-only state for the Hardware tests screen and automated checks. */
  diagnostics() {
    const tracks = (this.project?.tracks || []).map((t) => ({ name: t.name, wiredOrder: (() => { const ch = this.chains.get(t.id); if (!ch?._wired) return []; const byRt = new Map([...ch.plugins].map(([id, e]) => [e.runtime, (t.plugins || []).find((p) => p.id === id)?.name])); return ch._wired.map((rt) => byRt.get(rt) || '?'); })(), effects: (t.plugins || []).map((p) => `${p.name}${p.enabled === false ? ' (off)' : ''}: ${this.pluginStatus.get(p.id)?.state || 'not loaded'}`), levelDb: (() => { const l = this.levelOf(this.chains.get(t.id)?.analyser); return l > 0 ? Math.round(20 * Math.log10(l) * 10) / 10 : -Infinity; })() }));
    const master = this.masterLevel();
    const c = this.ctx;
    const audio = c ? { state: c.state, sampleRate: c.sampleRate, latencySetting: this.latencySetting, baseLatencyMs: Math.round((c.baseLatency || 0) * 1000), outputLatencyMs: Math.round((c.outputLatency || 0) * 1000), heardBehindMs: { timestamp: (() => { const ts = c.getOutputTimestamp?.(); return ts && ts.contextTime > 0 ? Math.round((c.currentTime - ts.contextTime - (performance.now() - ts.performanceTime) / 1000) * 1000) : null; })(), latencies: Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000), used: Math.round((c.currentTime - this.heardTime()) * 1000) }, outputDevice: this.outputDeviceId || 'default', playout: c.playoutStats ? { fallbackFramesEvents: c.playoutStats.fallbackFramesEvents, fallbackDurationMs: Math.round(c.playoutStats.fallbackDuration || 0), averageLatencyMs: Math.round(c.playoutStats.averageLatency || 0) } : 'not reported by this Chromium' } : null;
    const scheduler = { ...(this.health || {}), visibility: windowHidden() ? 'hidden' : 'visible', watchdog: this.watch ? 'on' : 'off', incidents: this.incidents };
    return { audio, scheduler, position: Math.round((this.position || 0) * 1000) / 1000, playing: this.playing, beat: this.playing ? Math.round(this.getBeat() * 100) / 100 : null, heardBeat: this.playing ? this.heardBeat() : null, pdcMs: Math.round((this.pdcSeconds || 0) * 1000), recording: !!this.recording, recordedNotes: this.recording?.notes?.length ?? null, heldNotes: this.held.size, monitoring: this.monitorRoutes.size, contextState: this.ctx?.state || 'not started', masterDb: master > 0 ? Math.round(20 * Math.log10(master) * 10) / 10 : -Infinity, tracks, phantomLog: [...this.phantomLog] };
  }

  // ---------- setup ----------
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      // a little more buffer than the minimum: the sound card is far less likely to run dry
      // when another program (a browser) is busy. 'interactive' is one setting away.
      this.latencySetting = audioLatencySetting();
      this.ctx = new AC({ latencyHint: this.latencySetting });
      this.master = createMaster(this.ctx);
      this.master.setVolume(this.masterVolume);
      this.master.update(this.project?.master);
      if (this.outputDeviceId) this.setOutputDevice(this.outputDeviceId);
      if (this.project) { this.syncChains(); this.warmSig = null; this.warmNotes(); }
      this.watchIdle();
      this.startWatch();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  setMasterVolume(v) {
    this.masterVolume = v;
    if (this.master) this.master.setVolume(v);
  }

  setProject(project) {
    const prev = this.project;
    // Read the position with the old tempo before replacing the project.
    const pos = this.playing && prev && prev.bpm !== project.bpm ? this.getBeat() : null;
    this.project = project;
    if (!this.ctx) return;
    if (project.master !== prev?.master) this.master.update(project.master);
    this.syncChains();
    this.warmNotes();
    if (this.playing && prev && prev.bpm !== project.bpm) {
      // tempo change while playing: restart cleanly from the same spot
      this.haltSound();
      this.startTransport(pos);
    }
  }

  /** Synthesise ahead the modelled-instrument notes the song uses (pianos, keys, guitars...), in the background. */
  warmNotes() {
    const sig = this.project.tracks.filter((t) => t.type === 'midi').map((t) => `${t.id}:${t.synth?.patch}:${t.regions.length}:${t.regions.reduce((n, r) => n + (r.notes?.length || 0), 0)}`).join('|');
    if (sig === this.warmSig) return;
    this.warmSig = sig;
    this.stopWarm?.();
    const notes = [];
    for (const t of this.project.tracks) {
      if (t.type !== 'midi' || t.sampler?.bufferId) continue;
      const patch = { ...DEFAULT_SYNTH, ...(t.synth || {}) }.patch;
      for (const r of t.regions) for (const n of r.notes || []) notes.push([patch, n.pitch, n.velocity ?? 0.8]);
    }
    this.stopWarm = warmModelNotes(notes, this.ctx.sampleRate);
  }

  syncChains() {
    const ids = new Set(this.project.tracks.map((t) => t.id));
    for (const [id, chain] of this.chains) {
      if (!ids.has(id)) {
        for (const e of chain.plugins.values()) e.runtime?.dispose();
        chain.instrument?.runtime?.dispose();
        chain.disconnect();
        this.chains.delete(id);
      }
    }
    const audible = audibleSet(this.project.tracks);
    for (const t of this.project.tracks) {
      let chain = this.chains.get(t.id);
      if (!chain) {
        chain = createTrackChain(this.ctx, this.master.input);
        this.chains.set(t.id, chain);
      }
      const panAuto = (t.automation?.pan?.length || 0) > 0;
      chain.update(t, audible.has(t.id), panAuto);
      if (!this.playing) this.resetAutomation(t, chain);
      if (t.plugins?.length || t.instrument || chain.plugins.size || chain._instMap?.size) this.syncPlugins(t, chain);
    }
    this.alignLatency();
    this.refreshMonitor();
  }

  /** Plugin delay compensation: every track waits for the slowest one. */
  alignLatency() {
    const sr = this.ctx.sampleRate;
    const own = new Map(this.project.tracks.map((t) => [t.id, trackLatency(t, sr)]));
    const max = Math.max(0, ...own.values());
    for (const [id, chain] of this.chains) chain.setCompensation(max - (own.get(id) || 0));
    this.pdcSeconds = max;
  }

  // ---------- plugins ----------
  syncPlugins(track, chain) {
    return syncTrackPlugins(this.ctx, track, chain, {
      getAsset: (id) => storage.getPlugin(id),
      status: (id, state, message, runtime) => {
        if (!state) this.pluginStatus.delete(id);
        else this.pluginStatus.set(id, { state, message: message || null, info: runtime?.info || this.pluginStatus.get(id)?.info || null, runtime: runtime || this.pluginStatus.get(id)?.runtime || null });
        this.emit();
      },
    });
  }

  /** The live bridge runtime for a plugin instance (for its return input). */
  pluginRuntime(instanceId) {
    return this.pluginStatus.get(instanceId)?.runtime || null;
  }

  async ensureMidiAccess() {
    if (this.midiAccess) return this.midiAccess;
    if (!navigator.requestMIDIAccess) throw new Error('This browser has no Web MIDI support (try Chrome or Edge).');
    this.midiAccess = await navigator.requestMIDIAccess();
    this.midiAccess.onstatechange = () => this.emit();
    return this.midiAccess;
  }

  /** MIDI outputs that tracks send to through a bridge plugin. */
  midiTargets(track) {
    if (!this.midiAccess) return [];
    const out = [];
    for (const p of track.plugins || []) {
      if (p.kind !== 'bridge' || p.enabled === false || !p.bridge?.midiOutputId) continue;
      const port = this.midiAccess.outputs.get(p.bridge.midiOutputId);
      if (port) out.push({ port, channel: Math.max(0, Math.min(15, (p.bridge.midiChannel || 1) - 1)), clock: !!p.bridge.clock });
    }
    return out;
  }

  perfTime(ctxTime) {
    return performance.now() + Math.max(0, ctxTime - this.ctx.currentTime) * 1000;
  }

  sendNote(track, pitch, velocity, start, end) {
    if (this.project && !audibleSet(this.project.tracks).has(track.id)) return;
    for (const { port, channel } of this.midiTargets(track)) {
      port.send([0x90 | channel, pitch, Math.max(1, Math.round(velocity * 127))], this.perfTime(start));
      if (end != null) port.send([0x80 | channel, pitch, 0], this.perfTime(end));
    }
  }

  midiAll(fn) {
    if (!this.project || !this.midiAccess) return;
    const seen = new Set();
    for (const t of this.project.tracks) for (const target of this.midiTargets(t)) {
      const key = target.port.id + ':' + target.channel;
      if (seen.has(key)) continue;
      seen.add(key);
      fn(target);
    }
  }

  resetAutomation(track, chain) {
    const now = this.ctx.currentTime;
    const vol = track.automation?.volume;
    chain.autoGain.gain.cancelScheduledValues(now);
    chain.autoGain.gain.setValueAtTime(vol && vol.length ? this.autoAt(vol, this.position) : 1, now);
    const pan = track.automation?.pan;
    chain.panner.pan.cancelScheduledValues(now);
    chain.panner.pan.setValueAtTime(pan && pan.length ? this.autoAt(pan, this.position) * 2 - 1 : track.pan, now);
  }

  autoAt(points, beat) {
    const sorted = [...points].sort((a, b) => a.beat - b.beat);
    if (beat <= sorted[0].beat) return sorted[0].value;
    for (let i = 1; i < sorted.length; i++) {
      if (beat <= sorted[i].beat) {
        const a = sorted[i - 1];
        const b = sorted[i];
        return a.value + ((b.value - a.value) * (beat - a.beat)) / (b.beat - a.beat || 1);
      }
    }
    return sorted[sorted.length - 1].value;
  }

  // ---------- audio files ----------
  async decode(arrayBuffer) {
    this.ensure();
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  addBuffer(id, buffer) {
    this.buffers.set(id, buffer);
  }

  // ---------- transport ----------
  spb() {
    return 60 / this.project.bpm;
  }

  getBeat() {
    if (!this.playing || !this.ctx) return this.position;
    return this.beatAt(this.ctx.currentTime);
  }

  /** A short, soft chord through the chosen output (the setup wizard's "Play a test sound"). */
  testSound() {
    const ctx = this.ensure();
    const t0 = ctx.currentTime + 0.05;
    [60, 64, 67, 72].forEach((n, i) => synthVoice(ctx, this.master.input, { ...DEFAULT_SYNTH, patch: 'felt', gain: 0.4, release: 0.6 }, n, t0 + i * 0.09, 0.6, 1.2));
    return true;
  }

  /** The song position (beats) of the audio clock time `time`, through loop passes (before the start: negative pre-roll, or the start with `clamp`). */
  beatAt(time, clamp = false) {
    let seg = this.segments[0];
    for (const s of this.segments) if (s.time0 <= time) seg = s;
    const b = seg.beat0 + (time - seg.time0) / this.spb();
    return clamp && seg === this.segments[0] ? Math.max(seg.beat0, b) : b;
  }

  /**
   * The audio clock time whose sound is reaching the speakers now. currentTime is
   * where the engine is rendering, which is ahead of what you hear by the output
   * latency (about 50 ms on wired output here, often 150-300 ms on Bluetooth).
   * Chromium's output timestamp says which context time is being played at which
   * moment; without it, the reported latencies are taken off.
   */
  heardTime() {
    const c = this.ctx;
    if (!c) return 0;
    const ts = c.getOutputTimestamp?.();
    if (ts && ts.contextTime > 0 && ts.performanceTime > 0) {
      const t = ts.contextTime + Math.max(0, performance.now() - ts.performanceTime) / 1000;
      if (t <= c.currentTime + 0.005 && t > c.currentTime - 1) return t;
    }
    return c.currentTime - (c.baseLatency || 0) - (c.outputLatency || 0);
  }

  /**
   * The song position you are hearing now (beats). Lyrics, and anything you time by
   * ear (tapping a lyric while the song plays), follow this instead of getBeat().
   */
  heardBeat() {
    if (!this.playing || !this.ctx) return this.position;
    return this.beatAt(this.heardTime(), true);
  }

  seek(beat) {
    // counted, so the timeline can tell a deliberate jump (follow it) from a loop wrap (don't)
    this.seekCount = (this.seekCount || 0) + 1;
    const b = Math.max(0, beat);
    if (this.playing) {
      this.haltSound();
      this.startTransport(b);
    } else {
      this.position = b;
      if (this.ctx) for (const t of this.project.tracks) {
        const c = this.chains.get(t.id);
        if (c) this.resetAutomation(t, c);
      }
    }
    this.emit();
  }

  play(fromBeat = this.position) {
    this.ensure();
    this.touch();
    if (this.playing) return;
    this.startTransport(fromBeat);
    this.emit();
  }

  startTransport(fromBeat, extra = {}) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.06;
    this.segments = [{ beat0: fromBeat, time0: t0 }];
    this.nextBeat = fromBeat;
    this.firstWindow = true;
    this.playing = true;
    this.forceClickUntil = extra.forceClickUntil ?? null;
    this.midiAll((t) => t.clock && t.port.send([0xfa], this.perfTime(t0)));
    this.tick();
    this.timer?.stop();
    this.health = { ...this.health, startedAt: performance.now(), lastTick: performance.now(), worstGapMs: 0, lateWindows: 0, ticks: 0 };
    this.timer = schedulerClock(TICK_MS, () => this.tick());
  }

  beatToTime(beat) {
    const seg = this.segments[this.segments.length - 1];
    return seg.time0 + (beat - seg.beat0) * this.spb();
  }

  tick() {
    if (!this.playing) return;
    const p = this.project;
    const ctx = this.ctx;
    // health: how regularly the scheduler runs, and whether it ever fell behind the audio
    const now = performance.now();
    const h = this.health || (this.health = {});
    if (h.lastTick) h.worstGapMs = Math.max(h.worstGapMs || 0, now - h.lastTick);
    h.lastTick = now;
    h.ticks = (h.ticks || 0) + 1;
    if (this.segments.length && this.beatToTime(this.nextBeat) < ctx.currentTime - 0.005) h.lateWindows = (h.lateWindows || 0) + 1;
    const hidden = windowHidden();
    const horizon = ctx.currentTime + (hidden ? HIDDEN_LOOKAHEAD : LOOKAHEAD);
    let guard = 0;
    while (guard++ < 8) {
      const seg = this.segments[this.segments.length - 1];
      const horizonBeat = seg.beat0 + (horizon - seg.time0) / this.spb();
      if (this.nextBeat >= horizonBeat) break;
      const loop = p.loop;
      const cycling = loop.enabled && loop.end > loop.start && this.nextBeat < loop.end && !this.recording;
      let windowEnd = horizonBeat;
      if (cycling && windowEnd >= loop.end) windowEnd = loop.end;
      const from = this.nextBeat;
      scheduleWindow({
        ctx,
        project: p,
        chains: this.chains,
        buffers: this.buffers,
        from: Math.max(0, from),
        to: Math.max(0, windowEnd),
        beatToTime: (b) => this.beatToTime(b),
        first: this.firstWindow,
        cycleEnd: cycling ? loop.end : null,
        sources: this.sources,
        voices: this.voices,
        onNote: this.midiAccess ? (track, pitch, vel, t0, t1) => this.sendNote(track, pitch, vel, t0, t1) : null,
        onDrum: this.midiAccess ? (track, row, vel, t) => this.sendNote(track, GM_DRUMS[row] ?? 37, vel, t, t + 0.1) : null,
      });
      this.sendClock(from, windowEnd);
      this.firstWindow = from < 0; // keep picking up regions until we reach beat 0
      this.scheduleClicks(from, windowEnd);
      this.nextBeat = windowEnd;
      if (cycling && windowEnd >= loop.end - 1e-9) {
        const time0 = this.beatToTime(loop.end);
        this.segments.push({ beat0: loop.start, time0 });
        if (this.segments.length > 4) this.segments.shift();
        this.nextBeat = loop.start;
        this.firstWindow = true;
      }
    }
    // free finished sources
    if (this.sources.length > 256) this.sources = this.sources.slice(-128);
    if (this.voices.length > 512) this.voices = this.voices.slice(-256);
  }

  sendClock(from, to) {
    if (!this.midiAccess) return;
    const clocks = [];
    this.midiAll((t) => t.clock && clocks.push(t.port));
    if (!clocks.length) return;
    const step = 1 / 24; // 24 clocks per quarter note
    for (let n = Math.ceil(Math.max(0, from) / step - 1e-9); n * step < to - 1e-9; n++) {
      const at = this.perfTime(this.beatToTime(n * step));
      for (const port of new Set(clocks)) port.send([0xf8], at);
    }
  }

  scheduleClicks(from, to) {
    const p = this.project;
    const forced = this.forceClickUntil != null && from < this.forceClickUntil;
    if (!p.metronome && !forced) return;
    const [, den] = p.timeSig;
    const unit = 4 / den;
    const bar = barLength(p);
    for (let n = Math.ceil(from / unit - 1e-9); n * unit < to - 1e-9; n++) {
      const beat = n * unit;
      if (!p.metronome && !(this.forceClickUntil != null && beat < this.forceClickUntil)) continue;
      const inBar = ((beat % bar) + bar) % bar;
      this.voices.push(click(this.ctx, this.master.input, this.beatToTime(beat) + (this.pdcSeconds || 0), inBar < 1e-6));
    }
  }

  haltSound() {
    this.timer?.stop();
    this.timer = null;
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* not started or already stopped */
      }
    }
    for (const v of this.voices) v.stopNow();
    for (const h of this.held.values()) h.voice.stopNow();
    this.held.clear();
    for (const chain of this.chains.values()) chain.instrument?.runtime?.allOff?.();
    if (this.playing) this.midiAll((t) => {
      // Remove look-ahead note-ons as well as stopping notes already sounding.
      t.port.clear?.();
      t.port.send([0xb0 | t.channel, 123, 0]);
      if (t.clock) t.port.send([0xfc]);
    });
    this.sources = [];
    this.voices = [];
    this.playing = false;
  }

  pause() {
    if (!this.playing) return;
    this.touch();
    const pos = Math.max(0, this.getBeat());
    if (this.recording) this.stopRecording();
    this.haltSound();
    this.position = pos;
    this.syncChains();
    this.emit();
  }

  stop() {
    this.touch();
    const wasPlaying = this.playing;
    if (this.recording) this.stopRecording();
    this.haltSound();
    // first press returns to where playback started; a second press goes to the top
    this.position = wasPlaying ? Math.max(0, this.segments[0]?.beat0 ?? 0) : 0;
    if (this.ctx) this.syncChains();
    this.emit();
  }

  // ---------- live instrument input ----------
  noteOn(track, pitch, velocity = 0.85) {
    this.ensure();
    this.touch();
    const chain = this.chains.get(track.id);
    if (!chain) return;
    const key = `${track.id}:${pitch}`;
    if (this.held.has(key)) this.held.get(key).voice.release(this.ctx.currentTime);
    const plug = chain.instrument?.runtime;
    let voice;
    if (plug) {
      plug.noteOn(pitch, velocity);
      voice = { release: () => plug.noteOff(pitch), stopNow: () => plug.noteOff(pitch) };
    } else if (track.sampler?.bufferId && this.buffers.get(track.sampler.bufferId)) {
      const note = samplerNote(track.sampler, pitch);
      voice = note
        ? playSample(this.ctx, chain.input, this.buffers.get(track.sampler.bufferId), note.settings, this.ctx.currentTime, { rate: note.rate, velocity, adsr: true })
        : { release() {}, stopNow() {} };
    } else voice = synthVoice(this.ctx, chain.input, { ...DEFAULT_SYNTH, ...track.synth }, pitch, this.ctx.currentTime, velocity);
    this.sendNote(track, pitch, velocity, this.ctx.currentTime, null);
    this.held.set(key, { voice, beat: this.playing ? this.getBeat() : null, velocity });
  }

  noteOff(track, pitch) {
    this.touch();
    const key = `${track.id}:${pitch}`;
    const h = this.held.get(key);
    if (!h) return;
    h.voice.release(this.ctx.currentTime);
    this.held.delete(key);
    for (const { port, channel } of this.midiTargets(track)) port.send([0x80 | channel, pitch, 0]);
    const rec = this.recording;
    if (rec && rec.kind === 'midi' && rec.trackId === track.id && h.beat != null) {
      const end = this.getBeat();
      if (end > rec.startBeat) {
        const start = Math.max(rec.startBeat, h.beat);
        rec.notes.push({ pitch, start: start - rec.startBeat, length: Math.max(0.05, end - start), velocity: h.velocity });
      }
    }
  }

  previewDrum(track, row) {
    this.ensure();
    this.touch();
    const chain = this.chains.get(track.id);
    if (chain) this.voices.push(drumHit(this.ctx, chain.input, row, this.ctx.currentTime, { ...DEFAULT_KIT, ...track.kit }, 1, this.buffers));
  }

  // ---------- microphone ----------
  async ensureMic() {
    this.ensure();
    if (this.mic) return this.mic;
    if (this.micRequest) return this.micRequest;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record from a microphone.');
    const epoch = this.micEpoch;
    const request = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(this.inputDeviceId ? { deviceId: { exact: this.inputDeviceId } } : {}),
      },
    }).then((stream) => {
      if (epoch !== this.micEpoch) {
        stream.getTracks().forEach(t => t.stop());
        throw new DOMException('Microphone request was cancelled.', 'AbortError');
      }
      const source = this.ctx.createMediaStreamSource(stream);
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      this.mic = { stream, source, analyser };
      this.monitorFailure = false;
      return this.mic;
    }).finally(() => { if (this.micRequest === request) this.micRequest = null; });
    this.micRequest = request;
    return request;
  }

  releaseMic() {
    this.micEpoch++;
    this.micRequest = null;
    this.monitorTrack = null;
    this.monitorFailure = true;
    for (const route of this.monitorRoutes.values()) route.gain.disconnect();
    this.monitorRoutes.clear();
    if (this.mic) {
      this.mic.source.disconnect();
      this.mic.analyser.disconnect();
      this.mic.stream.getTracks().forEach(t => t.stop());
      this.mic = null;
    }
  }

  setMicTimingOffset(value) { this.micTimingOffsetMs = clampMicOffset(value); }

  reportedLatency() { return (this.ctx?.baseLatency || 0) + (this.ctx?.outputLatency || 0); }

  // Called directly from the arm button so permission/resume has a user gesture.
  async prepareMic() {
    this.monitorFailure = false;
    try { await this.ensureMic(); this.refreshMonitor(); }
    catch (error) {
      if (error.name === 'AbortError') return;
      this.monitorFailure = true;
      this.monitorError = error.message || String(error);
      this.emit();
    }
  }

  /** Play through a chosen audio output ('' = system default), where supported. */
  async setOutputDevice(id) {
    const nextId = id || '';
    if (!this.ctx) {
      this.outputDeviceId = nextId;
      return true;
    }
    if (typeof this.ctx.setSinkId === 'function') {
      try {
        await this.ctx.setSinkId(nextId);
        this.outputDeviceId = nextId;
        return true;
      } catch (e) {
        console.warn('Could not switch audio output', e);
        return false;
      }
    }
    return nextId === '';
  }

  /** Record and monitor from a chosen input ('' = system default). */
  setInputDevice(id) {
    if ((id || '') === this.inputDeviceId) return;
    if (this.recording?.kind === 'audio') throw new Error('Stop recording before changing the audio input.');
    this.inputDeviceId = id || '';
    this.micEpoch++;
    this.micRequest = null;
    this.monitorFailure = false;
    if (this.mic) {
      this.mic.stream.getTracks().forEach((t) => t.stop());
      this.mic.source.disconnect();
      this.mic = null;
      for (const route of this.monitorRoutes.values()) route.gain.disconnect();
      this.monitorRoutes.clear();
      this.monitorFailure = false;
      this.refreshMonitor();
    }
    else this.refreshMonitor();
  }

  async setMonitor(trackId) {
    if (trackId) { this.monitorFailure = false; await this.ensureMic(); }
    this.monitorTrack = trackId;
    this.refreshMonitor();
  }

  refreshMonitor() {
    if (!this.ctx) return;
    const wanted = new Set((this.project?.tracks || []).filter(t => t.type === 'audio' && (t.armed || t.monitor || t.id === this.monitorTrack)).map(t => t.id));
    for (const [id, route] of this.monitorRoutes) if (!wanted.has(id) || route.chain !== this.chains.get(id) || this.calibratingMic) {
      try { this.mic?.source.disconnect(route.gain); route.gain.disconnect(); } catch { /* detached */ }
      this.monitorRoutes.delete(id);
    }
    if (this.calibratingMic) return;
    if (!this.mic) {
      if (wanted.size && !this.monitorFailure) this.prepareMic();
      return;
    }
    for (const id of wanted) {
      const chain = this.chains.get(id);
      if (!chain || this.monitorRoutes.has(id)) continue;
      const gain = this.ctx.createGain();
      this.mic.source.connect(gain).connect(chain.input);
      this.monitorRoutes.set(id, { gain, chain });
    }
  }

  /** Measure the real speaker-to-mic round trip. No recording is retained. */
  async calibrateMicDelay() {
    if (this.playing || this.recording) throw new Error('Stop playback and recording before calibrating.');
    const ctx = this.ensure();
    await ctx.resume();
    const mic = await this.ensureMic();
    if (!ctx.audioWorklet) throw new Error('This browser does not support microphone calibration.');
    if (this.calibratingMic) throw new Error('Microphone calibration is already running.');
    this.calibratingMic = true;
    this.refreshMonitor();
    const url = URL.createObjectURL(new Blob([`class VelstaveMicProbe extends AudioWorkletProcessor {
      process(inputs) {
        const data = inputs[0]?.[0];
        if (data) this.port.postMessage({ frame: currentFrame, data: data.slice() });
        return true;
      }
    } registerProcessor('slatewave-mic-probe', VelstaveMicProbe);`], { type: 'text/javascript' }));
    let tap, silent, source;
    try {
      if (!this._probeReady) { await ctx.audioWorklet.addModule(url); this._probeReady = true; }
      tap = new AudioWorkletNode(ctx, 'slatewave-mic-probe', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1 });
      silent = ctx.createGain(); silent.gain.value = 0;
      mic.source.connect(tap).connect(silent).connect(ctx.destination);
      const chunks = [];
      tap.port.onmessage = ({ data }) => chunks.push(data);
      const probe = calibrationProbe(ctx.sampleRate);
      const buffer = ctx.createBuffer(1, probe.length, ctx.sampleRate);
      buffer.copyToChannel(probe, 0);
      source = ctx.createBufferSource(); source.buffer = buffer;
      // Direct to the selected output: effects must not color the reference.
      source.connect(ctx.destination);
      const at = ctx.currentTime + 0.15;
      source.start(at);
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!chunks.length) throw new Error('The microphone returned no calibration audio.');
      const first = chunks[0].frame;
      const end = chunks[chunks.length - 1].frame + chunks[chunks.length - 1].data.length;
      const recorded = new Float32Array(end - first);
      for (const chunk of chunks) recorded.set(chunk.data, chunk.frame - first);
      const roundTrip = findProbeDelay(recorded, probe, ctx.sampleRate, at * ctx.sampleRate - first);
      const offsetMs = clampMicOffset(Math.round((this.reportedLatency() - roundTrip) * 1000));
      return { roundTripMs: Math.round(roundTrip * 1000), offsetMs };
    } finally {
      URL.revokeObjectURL(url);
      if (tap) { try { mic.source.disconnect(tap); tap.disconnect(); tap.port.close(); } catch { /* detached */ } }
      silent?.disconnect(); source?.disconnect();
      this.calibratingMic = false;
      this.refreshMonitor();
    }
  }

  /** Start recording onto a track. Resolves once recording has begun. */
  async startRecording(track, { countIn, stream: fromStream = null, label = null }) {
    this.ensure();
    const startBeat = this.playing ? Math.max(0, this.getBeat()) : this.position;
    if (this.playing) this.haltSound();
    const bar = barLength(this.project);
    const playFrom = countIn ? startBeat - bar : startBeat;
    if (track.type === 'audio') {
      const stream = fromStream || (await this.ensureMic()).stream;
      const chunks = [];
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'].find(
        (m) => window.MediaRecorder && MediaRecorder.isTypeSupported?.(m),
      );
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
      });
      recorder.start();
      const recStartTime = this.ctx.currentTime;
      // Mark the take before starting the scheduler, so cycle playback cannot
      // wrap the first recording window back to the start of the loop.
      this.recording = { kind: 'audio', trackId: track.id, startBeat, recorder, done, recStartTime, label };
      this.startTransport(playFrom, { forceClickUntil: countIn ? startBeat : null });
      this.recording.startAt = this.beatToTime(startBeat);
      // The waveform drawn while recording comes from a separate peak tap; the
      // MediaRecorder above is the take. Display problems never touch capture.
      this.liveTake = { kind: 'audio', trackId: track.id, startBeat, startAt: this.recording.startAt, peaks: { bucket: PEAK_BUCKET, rate: this.ctx.sampleRate, startFrame: null, min: [], max: [] } };
      this.startPeakTap(this.recording, this.liveTake, stream).catch((error) => console.warn('Live waveform unavailable', error));
    } else if (track.type === 'midi') {
      this.recording = { kind: 'midi', trackId: track.id, startBeat, notes: [] };
      this.liveTake = { kind: 'midi', trackId: track.id, startBeat, notes: this.recording.notes };
      this.startTransport(playFrom, { forceClickUntil: countIn ? startBeat : null });
    }
    this.emit();
  }

  /** Min/max peaks of the incoming audio, every PEAK_BUCKET samples, for the live waveform. */
  async startPeakTap(rec, live, stream) {
    const ctx = this.ctx;
    if (!ctx.audioWorklet) return;
    if (!this._peakTapReady) {
      const url = URL.createObjectURL(new Blob([`class VelstavePeakTap extends AudioWorkletProcessor {
        constructor() { super(); this.n = 0; this.lo = 0; this.hi = 0; this.mins = []; this.maxs = []; this.first = -1; }
        process(inputs) {
          const chans = inputs[0] || [];
          const len = chans[0] ? chans[0].length : 128;
          for (let i = 0; i < len; i++) {
            let v = 0;
            for (const c of chans) { const x = c[i]; if (Math.abs(x) > Math.abs(v)) v = x; }
            if (this.n === 0 && this.first < 0) this.first = currentFrame + i;
            if (v < this.lo) this.lo = v;
            if (v > this.hi) this.hi = v;
            if (++this.n === ${PEAK_BUCKET}) { this.mins.push(this.lo); this.maxs.push(this.hi); this.n = 0; this.lo = 0; this.hi = 0; }
          }
          if (this.mins.length >= 2) { this.port.postMessage({ frame: this.first, min: this.mins, max: this.maxs }); this.mins = []; this.maxs = []; this.first = -1; }
          return true;
        }
      } registerProcessor('slatewave-peak-tap', VelstavePeakTap);`], { type: 'text/javascript' }));
      try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      this._peakTapReady = true;
    }
    if (this.recording !== rec) return; // stopped while the tap was loading
    const ownSource = !(this.mic && stream === this.mic.stream);
    const source = ownSource ? ctx.createMediaStreamSource(stream) : this.mic.source;
    const node = new AudioWorkletNode(ctx, 'slatewave-peak-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(node).connect(sink).connect(ctx.destination);
    node.port.onmessage = ({ data }) => {
      const peaks = live.peaks;
      if (peaks.startFrame == null) peaks.startFrame = data.frame;
      for (let i = 0; i < data.min.length; i++) { peaks.min.push(data.min[i]); peaks.max.push(data.max[i]); }
    };
    rec.peakTap = { node, sink, source, ownSource };
  }

  stopPeakTap(rec) {
    const tap = rec?.peakTap;
    if (!tap) return;
    tap.node.port.onmessage = null;
    try { tap.source.disconnect(tap.node); } catch { /* already */ }
    if (tap.ownSource) try { tap.source.disconnect(); } catch { /* already */ }
    tap.node.disconnect();
    tap.sink.disconnect();
    rec.peakTap = null;
  }

  /** Remove the live take once the finished clip is on the timeline (or failed). */
  clearLiveTake() {
    this.liveTake = null;
    this.emit();
  }

  /** Stop recording; resolves to what was captured (or null). */
  stopRecording() {
    const rec = this.recording;
    if (!rec) return null;
    this.recording = null;
    const endBeat = this.playing ? this.getBeat() : rec.startBeat;
    if (rec.kind === 'audio') {
      this.stopPeakTap(rec);
      if (this.liveTake) this.liveTake.endBeat = endBeat;
      rec.recorder.stop();
      // what the singer heard was also held back by plugin delay compensation
      const latency = this.reportedLatency() + (this.pdcSeconds || 0);
      const result = rec.done.then(async (blob) => {
        // Cancelling a count-in should not create a silent or undecodable take.
        if (endBeat <= rec.startBeat) return null;
        const buffer = await this.ctx.decodeAudioData(await blob.arrayBuffer());
        const alignment = recordingAlignment({ startBeat: rec.startBeat, secondsPerBeat: this.spb(), preRoll: rec.startAt - rec.recStartTime, reportedLatency: latency, offsetMs: this.micTimingOffsetMs });
        return { kind: 'audio', trackId: rec.trackId, ...alignment, blob, buffer, label: rec.label };
      });
      this.pendingRecording = result;
      this.emit();
      return result;
    }
    // flush notes still held
    for (const [key, h] of this.held) {
      if (!key.startsWith(rec.trackId + ':') || h.beat == null) continue;
      const pitch = Number(key.split(':')[1]);
      const start = Math.max(rec.startBeat, h.beat);
      if (endBeat > start) rec.notes.push({ pitch, start: start - rec.startBeat, length: endBeat - start, velocity: h.velocity });
    }
    const result = Promise.resolve({ kind: 'midi', trackId: rec.trackId, startBeat: rec.startBeat, endBeat, notes: rec.notes });
    if (this.liveTake) this.liveTake.endBeat = endBeat;
    this.pendingRecording = result;
    this.emit();
    return result;
  }

  // ---------- meters ----------
  levelOf(analyser) {
    if (!analyser) return 0;
    const data = this._meterBuf || (this._meterBuf = new Float32Array(analyser.fftSize));
    analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
    return peak;
  }

  trackLevel(id) {
    return Math.max(this.levelOf(this.chains.get(id)?.analyser), this.monitorRoutes.has(id) ? this.levelOf(this.mic?.analyser) : 0);
  }

  masterLevel() {
    return this.levelOf(this.master?.analyser);
  }
}

export const engine = new Engine();
export { PEAK_BUCKET };
// read-only, for the Hardware tests screen and automated checks
if (typeof window !== 'undefined') window.slatewaveDiagnostics = () => engine.diagnostics();
