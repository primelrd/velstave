// Plugin host: turns a plugin instance stored on a track into live audio nodes
// on any audio context (live or offline bounce).
//
// Kinds of plugin instance (track.plugins[] for effects, track.instrument for a
// sound source on an instrument track):
//   custom   — user code from the plugin builder, compiled into an AudioWorklet
//   external — a Web Audio Module (WAM 2), a JavaScript plugin module, or a
//              .wasm file, loaded from a URL or a file stored in IndexedDB
//   bridge   — send/return to audio devices and MIDI out to other music apps
//              (live playback only; the offline bounce passes the dry sound)
//
// Every runtime exposes: input, output, setState(instance), dispose(), info
// (parameter list), and instruments also playNote / noteOn / noteOff.
import { NATIVE_EFFECTS } from './nativeEffects.js';
import { initializeWamHost } from '@webaudiomodules/sdk';
import { midiToFreq } from './dsp.js';

export const INSTRUMENT_VOICES = 8;
const VOICE_PARAMS = [
  { id: 'freq', name: 'Frequency', min: 0, max: 24000, default: 440 },
  { id: 'gate', name: 'Gate', min: 0, max: 1, default: 0 },
  { id: 'velocity', name: 'Velocity', min: 0, max: 1, default: 0.8 },
];

// ---------- helpers ----------
export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function defKey(def) {
  return hashString(JSON.stringify([def.type, def.code, def.params.map((p) => [p.id, p.min, p.max, p.default])]));
}

export const isIdent = (s) => /^[A-Za-z_$][\w$]*$/.test(s);

/** Check a definition before compiling it; returns a list of problems. */
export function validateDef(def) {
  const errors = [];
  if (!def.name?.trim()) errors.push('Give the plugin a name.');
  const seen = new Set();
  for (const p of def.params) {
    if (!isIdent(p.id)) errors.push(`Parameter id “${p.id}” must be one word (letters, digits, _).`);
    if (seen.has(p.id)) errors.push(`Parameter id “${p.id}” is used twice.`);
    if (def.type === 'instrument' && VOICE_PARAMS.some((v) => v.id === p.id)) errors.push(`“${p.id}” is reserved for instruments.`);
    seen.add(p.id);
    if (!(Number(p.max) > Number(p.min))) errors.push(`“${p.name || p.id}”: max must be above min.`);
    if (Number(p.default) < Number(p.min) || Number(p.default) > Number(p.max)) errors.push(`“${p.name || p.id}”: default must be between min and max.`);
  }
  try {
    // syntax check only; the code runs later on the audio thread
    // eslint-disable-next-line no-new-func
    new Function(...CODE_ARGS, def.code);
  } catch (e) {
    errors.push(`Code: ${e.message}`);
  }
  return errors;
}

// Names the plugin code can use. Upper-case aliases are the same objects, so
// code written either way runs (e.g. STATE.x or state.x, SAMPLERATE or sampleRate).
export const CODE_ARGS = ['input', 'output', 'params', 'state', 'sampleRate', 'raw', 'INPUT', 'OUTPUT', 'PARAMS', 'STATE', 'SAMPLERATE', 'RAW'];

function workletSource(def, name) {
  const params = def.type === 'instrument' ? [...VOICE_PARAMS, ...def.params] : def.params;
  const descriptors = params.map((p) => ({
    name: p.id,
    defaultValue: Number(p.default),
    minValue: Number(p.min),
    maxValue: Number(p.max),
    automationRate: p.id === 'freq' || p.id === 'gate' ? 'a-rate' : 'k-rate',
  }));
  return `
const __userProcess = function (${CODE_ARGS.join(', ')}) {
${def.code}
};
registerProcessor(${JSON.stringify(name)}, class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ${JSON.stringify(descriptors)}; }
  constructor() { super(); this.state = {}; this.failed = false; this.silent = null; this.inBuf = [null, null]; }
  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (this.failed) { for (const c of output) c.fill(0); return true; }
    // always hand the code two input channels: silence when nothing is
    // connected, the same channel twice for mono sources such as a microphone
    const n = output[0] ? output[0].length : 128;
    if (!this.silent || this.silent.length !== n) this.silent = new Float32Array(n);
    const src = inputs[0] || [];
    this.inBuf[0] = src[0] || this.silent;
    this.inBuf[1] = src[1] || src[0] || this.silent;
    const input = this.inBuf;
    const params = {};
    for (const k in parameters) params[k] = parameters[k][0];
    const sr = sampleRate;
    try {
      __userProcess(input, output, params, this.state, sr, parameters, input, output, params, this.state, sr, parameters);
      for (const c of output) for (let i = 0; i < c.length; i++) if (c[i] !== c[i] || c[i] > 4 || c[i] < -4) c[i] = c[i] !== c[i] ? 0 : Math.max(-4, Math.min(4, c[i]));
    } catch (e) {
      this.failed = true;
      this.port.postMessage({ error: String((e && e.message) || e) });
      for (const c of output) c.fill(0);
    }
    return true;
  }
});`;
}

const moduleCache = new WeakMap(); // ctx -> Map(name -> Promise)

function addModuleOnce(ctx, name, source) {
  let m = moduleCache.get(ctx);
  if (!m) moduleCache.set(ctx, (m = new Map()));
  if (!m.has(name)) {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    p.catch(() => m.delete(name));
    m.set(name, p);
  }
  return m.get(name);
}

/** Compile a custom definition on a context; resolves to its processor name. */
export async function compileCustom(ctx, def) {
  const name = `sw-${defKey(def)}`;
  try {
    await addModuleOnce(ctx, name, workletSource(def, name));
  } catch (e) {
    throw new Error(`The code could not be compiled: ${e.message || e}`);
  }
  return name;
}

/** Dry/wet wrapper so every plugin has bypass and mix without re-wiring. */
function wrap(ctx, effectIn, effectOut, latency = 0) {
  const input = ctx.createGain();
  input.channelCount = 2;
  input.channelCountMode = 'explicit';
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  dry.gain.value = 0;
  if (latency > 0) {
    // an effect that needs look-ahead: the dry path waits the same time, so the
    // Mix knob and bypass never smear the sound
    const wait = ctx.createDelay(1);
    wait.delayTime.value = latency;
    input.connect(wait).connect(dry).connect(output);
  } else input.connect(dry).connect(output);
  if (effectIn) input.connect(effectIn);
  if (effectOut) effectOut.connect(wet).connect(output);
  return {
    input,
    output,
    setMix(enabled, mix = 1) {
      const t = ctx.currentTime;
      const m = Math.max(0, Math.min(1, mix));
      const d = enabled ? 1 - m : 1;
      const w = enabled ? m : 0;
      if (ctx instanceof OfflineAudioContext) {
        dry.gain.value = d;
        wet.gain.value = w;
      } else {
        dry.gain.setTargetAtTime(d, t, 0.01);
        wet.gain.setTargetAtTime(w, t, 0.01);
      }
    },
    disconnect() {
      try {
        input.disconnect();
        output.disconnect();
        effectOut?.disconnect();
      } catch {
        /* already gone */
      }
    },
  };
}

function setParam(ctx, param, value) {
  if (!param) return;
  if (ctx instanceof OfflineAudioContext) param.value = value;
  else param.setTargetAtTime(value, ctx.currentTime, 0.01);
}

// ---------- voice allocation for instruments ----------
function voiceAllocator(ctx, voices, setVoice, releaseTime) {
  const state = voices.map(() => ({ busyUntil: 0, pitch: null, startedAt: 0 }));
  const pick = (start) => {
    let best = 0;
    for (let i = 0; i < state.length; i++) {
      if (state[i].busyUntil <= start) return i;
      if (state[i].startedAt < state[best].startedAt) best = i;
    }
    return best; // steal the oldest
  };
  return {
    playNote(pitch, velocity, start, end) {
      const i = pick(start);
      state[i] = { busyUntil: end + releaseTime(), pitch, startedAt: start };
      setVoice(voices[i], pitch, velocity, start, end);
    },
    noteOn(pitch, velocity) {
      const t = ctx.currentTime;
      const i = pick(t);
      state[i] = { busyUntil: Infinity, pitch, startedAt: t };
      setVoice(voices[i], pitch, velocity, t, null);
    },
    noteOff(pitch) {
      const t = ctx.currentTime;
      state.forEach((s, i) => {
        if (s.pitch === pitch && s.busyUntil === Infinity) {
          s.busyUntil = t + releaseTime();
          setVoice(voices[i], pitch, null, null, t);
        }
      });
    },
    allOff() {
      const t = ctx.currentTime;
      state.forEach((s, i) => {
        s.busyUntil = 0;
        setVoice(voices[i], null, null, null, t, true);
      });
    },
  };
}

// ---------- custom (user code) ----------
async function createCustom(ctx, inst, hooks) {
  const def = inst.def;
  const name = await compileCustom(ctx, def);
  const initial = Object.fromEntries(def.params.map((p) => [p.id, inst.params?.[p.id] ?? Number(p.default)]));
  const onError = (e) => hooks.onError?.(`Stopped: ${e.data?.error || 'the code threw an error'}`);

  if (def.type === 'instrument') {
    const out = ctx.createGain();
    const voices = [];
    for (let i = 0; i < INSTRUMENT_VOICES; i++) {
      const node = new AudioWorkletNode(ctx, name, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], parameterData: { ...initial, gate: 0 } });
      node.port.onmessage = onError;
      node.onprocessorerror = () => hooks.onError?.('The plugin crashed.');
      node.connect(out);
      voices.push(node);
    }
    const P = (v, id) => v.parameters.get(id);
    const alloc = voiceAllocator(
      ctx,
      voices,
      (v, pitch, vel, start, end, hard) => {
        if (start != null) {
          P(v, 'freq').setValueAtTime(midiToFreq(pitch), start);
          P(v, 'velocity').setValueAtTime(vel, start);
          P(v, 'gate').setValueAtTime(1, start);
        }
        if (end != null) {
          if (hard) P(v, 'gate').cancelScheduledValues(end);
          P(v, 'gate').setValueAtTime(0, end);
        }
      },
      () => Number(inst.params?.release ?? def.params.find((p) => p.id === 'release')?.default ?? 0.5) + 0.05,
    );
    const w = wrap(ctx, null, null);
    out.connect(w.output);
    return {
      kind: 'custom',
      instrument: true,
      input: w.input,
      output: w.output,
      info: def.params,
      ...alloc,
      setState(i) {
        for (const p of def.params) for (const v of voices) setParam(ctx, P(v, p.id), i.params?.[p.id] ?? Number(p.default));
        out.gain.value = i.enabled === false ? 0 : 1;
      },
      dispose() {
        voices.forEach((v) => v.disconnect());
        w.disconnect();
      },
    };
  }

  const node = new AudioWorkletNode(ctx, name, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], parameterData: initial });
  node.port.onmessage = onError;
  node.onprocessorerror = () => hooks.onError?.('The plugin crashed.');
  const w = wrap(ctx, node, node);
  return {
    kind: 'custom',
    input: w.input,
    output: w.output,
    info: def.params,
    setState(i) {
      for (const p of def.params) setParam(ctx, node.parameters.get(p.id), i.params?.[p.id] ?? Number(p.default));
      w.setMix(i.enabled !== false, i.mix ?? 1);
    },
    dispose() {
      node.disconnect();
      w.disconnect();
    },
  };
}

// ---------- external: WAM 2 / JS module / WASM ----------
const importCache = new Map();
const wamHosts = new WeakMap();

// Plugins are files on this computer: one the person loaded (stored with their songs) or an
// example that ships with the app. Code is never fetched from the internet; older projects
// that point at a web address get this message instead (and the app refuses the request).
const NO_WEB_PLUGINS = 'This plugin was loaded from a web address. Plugins now load only from files on this computer: load its .js or .wasm file instead.';
export function isBundledPluginUrl(url) {
  try { return new URL(url, self.location.href).origin === self.location.origin; } catch { return false; }
}

async function importModule(inst, hooks) {
  const key = inst.source === 'url' ? `url:${inst.url}` : `asset:${inst.assetId}`;
  if (!importCache.has(key)) {
    const p = (async () => {
      let url = inst.url;
      if (inst.source !== 'file' && !isBundledPluginUrl(url)) throw new Error(NO_WEB_PLUGINS);
      if (inst.source === 'file') {
        const asset = await hooks.getAsset(inst.assetId);
        if (!asset) throw new Error('The plugin file is no longer stored in this browser. Load it again.');
        url = URL.createObjectURL(asset.blob);
      }
      return import(/* @vite-ignore */ url);
    })();
    p.catch(() => importCache.delete(key));
    importCache.set(key, p);
  }
  return importCache.get(key);
}

/** Work out what a loaded JavaScript module offers. */
export function moduleFormat(mod) {
  const d = mod.default ?? mod;
  if (d && typeof d.createInstance === 'function') return 'wam';
  if (typeof d === 'function' || typeof d?.create === 'function' || typeof mod.create === 'function') return 'module';
  return null;
}

async function createWam(ctx, inst, mod) {
  const WamClass = mod.default;
  let host = wamHosts.get(ctx);
  if (!host) {
    host = initializeWamHost(ctx);
    wamHosts.set(ctx, host);
  }
  const [groupId] = await host;
  const wam = await WamClass.createInstance(groupId, ctx, inst.wamState || undefined);
  const node = wam.audioNode;
  let info = [];
  try {
    const pinfo = await node.getParameterInfo();
    info = Object.values(pinfo).map((p) => ({
      id: p.id,
      name: p.label || p.id,
      min: p.minValue ?? 0,
      max: p.maxValue ?? 1,
      default: p.defaultValue ?? 0,
      step: p.type === 'int' || p.type === 'choice' || p.type === 'boolean' ? 1 : (p.maxValue - p.minValue) / 200 || 0.01,
    }));
  } catch {
    /* plugin has no parameters */
  }
  const isInstrument = !!(wam.descriptor?.isInstrument || node.numberOfInputs === 0);
  const w = wrap(ctx, isInstrument ? null : node, isInstrument ? null : node);
  if (isInstrument) node.connect(w.output);
  const midi = (bytes, time) => node.scheduleEvents?.({ type: 'wam-midi', time, data: { bytes } });
  const held = new Map();
  return {
    kind: 'external',
    format: 'wam',
    instrument: isInstrument,
    wam,
    input: w.input,
    output: w.output,
    info,
    name: wam.descriptor?.name,
    playNote(pitch, vel, start, end) {
      midi([0x90, pitch, Math.max(1, Math.round(vel * 127))], start);
      midi([0x80, pitch, 0], end);
    },
    noteOn(pitch, vel) {
      held.set(pitch, true);
      midi([0x90, pitch, Math.max(1, Math.round(vel * 127))], ctx.currentTime);
    },
    noteOff(pitch) {
      held.delete(pitch);
      midi([0x80, pitch, 0], ctx.currentTime);
    },
    allOff() {
      for (let n = 0; n < 128; n++) midi([0x80, n, 0], ctx.currentTime);
    },
    setState(i) {
      const values = {};
      for (const p of info) if (i.params?.[p.id] != null) values[p.id] = { id: p.id, value: i.params[p.id], normalized: false };
      if (Object.keys(values).length) node.setParameterValues?.(values);
      w.setMix(i.enabled !== false, isInstrument ? 1 : i.mix ?? 1);
      if (isInstrument) w.output.gain.value = i.enabled === false ? 0 : 1;
    },
    dispose() {
      try {
        node.disconnect();
        node.destroy?.();
      } catch {
        /* already gone */
      }
      w.disconnect();
    },
  };
}

/**
 * Plain JavaScript plugin module. The default export (or a `create` export) is
 * called with the audio context and returns { input, output, params?, setParam?,
 * noteOn?, noteOff? } — or just one AudioNode used as both input and output.
 */
async function createSimple(ctx, inst, mod) {
  const factory = typeof mod.default === 'function' ? mod.default : mod.default?.create?.bind(mod.default) || mod.create;
  let made = await factory(ctx);
  if (made instanceof AudioNode) made = { input: made, output: made };
  if (!made?.output) throw new Error('The module did not return audio nodes ({ input, output }).');
  const info = (made.params || []).map((p) => ({ id: p.id, name: p.name || p.id, min: p.min ?? 0, max: p.max ?? 1, default: p.default ?? p.min ?? 0, step: p.step ?? 0.01 }));
  const isInstrument = !made.input && typeof made.noteOn === 'function';
  const w = wrap(ctx, isInstrument ? null : made.input, isInstrument ? null : made.output);
  if (isInstrument) made.output.connect(w.output);
  return {
    kind: 'external',
    format: 'module',
    instrument: isInstrument,
    input: w.input,
    output: w.output,
    info,
    name: made.name,
    playNote(pitch, vel, start, end) {
      made.noteOn?.(pitch, vel, start);
      made.noteOff?.(pitch, end);
    },
    noteOn: (pitch, vel) => made.noteOn?.(pitch, vel, ctx.currentTime),
    noteOff: (pitch) => made.noteOff?.(pitch, ctx.currentTime),
    allOff: () => made.allNotesOff?.(),
    setState(i) {
      for (const p of info) if (i.params?.[p.id] != null) made.setParam?.(p.id, i.params[p.id]);
      w.setMix(i.enabled !== false, isInstrument ? 1 : i.mix ?? 1);
    },
    dispose() {
      made.dispose?.();
      w.disconnect();
    },
  };
}

// WASM convention: exports memory, in_ptr(), out_ptr() (byte offsets of 128
// float32 samples each), process(frames); optional param_count() and
// set_param(index, value) for parameters named "Param 1…n" in 0–1.
const WASM_PROCESSOR = `
registerProcessor('sw-wasm-host', class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const mod = options.processorOptions.module;
    this.inst = [new WebAssembly.Instance(mod, {}), new WebAssembly.Instance(mod, {})];
    this.failed = false;
    this.port.onmessage = (e) => {
      for (const i of this.inst) if (i.exports.set_param) i.exports.set_param(e.data.index, e.data.value);
    };
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const inp = inputs[0] || [];
    if (this.failed) { for (const c of out) c.fill(0); return true; }
    try {
      for (let ch = 0; ch < out.length; ch++) {
        const ex = this.inst[ch].exports;
        const mem = new Float32Array(ex.memory.buffer);
        const ip = ex.in_ptr() >> 2, op = ex.out_ptr() >> 2;
        const src = inp[ch] || inp[0];
        const n = out[ch].length;
        if (src) mem.set(src, ip); else mem.fill(0, ip, ip + n);
        ex.process(n);
        out[ch].set(mem.subarray(op, op + n));
      }
    } catch (e) {
      this.failed = true;
      this.port.postMessage({ error: String(e && e.message || e) });
    }
    return true;
  }
});`;

const wasmCache = new Map();

async function createWasm(ctx, inst, hooks) {
  let compiled = wasmCache.get(inst.assetId || inst.url);
  if (!compiled) {
    let bytes;
    if (inst.source === 'file') {
      const asset = await hooks.getAsset(inst.assetId);
      if (!asset) throw new Error('The plugin file is no longer stored in this browser. Load it again.');
      bytes = await asset.blob.arrayBuffer();
    } else {
      if (!isBundledPluginUrl(inst.url)) throw new Error(NO_WEB_PLUGINS);
      const res = await fetch(inst.url);
      if (!res.ok) throw new Error(`The plugin file could not be read (${res.status}).`);
      bytes = await res.arrayBuffer();
    }
    compiled = await WebAssembly.compile(bytes);
    wasmCache.set(inst.assetId || inst.url, compiled);
  }
  const exports = WebAssembly.Module.exports(compiled).map((e) => e.name);
  for (const need of ['memory', 'in_ptr', 'out_ptr', 'process']) {
    if (!exports.includes(need)) throw new Error(`This .wasm file doesn't follow the plugin layout (missing “${need}”).`);
  }
  let count = 0;
  if (exports.includes('param_count')) {
    try {
      count = Number(new WebAssembly.Instance(compiled, {}).exports.param_count()) || 0;
    } catch {
      count = 0;
    }
  }
  await addModuleOnce(ctx, 'sw-wasm-host', WASM_PROCESSOR);
  const node = new AudioWorkletNode(ctx, 'sw-wasm-host', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { module: compiled } });
  node.port.onmessage = (e) => hooks.onError?.(`Stopped: ${e.data?.error}`);
  const info = Array.from({ length: Math.min(32, count) }, (_, i) => ({ id: `p${i}`, name: `Param ${i + 1}`, min: 0, max: 1, default: 0.5, step: 0.01 }));
  const w = wrap(ctx, node, node);
  return {
    kind: 'external',
    format: 'wasm',
    input: w.input,
    output: w.output,
    info,
    setState(i) {
      info.forEach((p, index) => node.port.postMessage({ index, value: i.params?.[p.id] ?? p.default }));
      w.setMix(i.enabled !== false, i.mix ?? 1);
    },
    dispose() {
      node.disconnect();
      w.disconnect();
    },
  };
}

async function createExternal(ctx, inst, hooks) {
  if (inst.format === 'wasm') return createWasm(ctx, inst, hooks);
  const mod = await importModule(inst, hooks);
  const format = moduleFormat(mod);
  if (format === 'wam') return createWam(ctx, inst, mod);
  if (format === 'module') return createSimple(ctx, inst, mod);
  throw new Error('This file is not a Web Audio Module or a plugin module (no createInstance or default function).');
}

/** Load an external plugin once to learn its name, kind and parameters. */
export async function probeExternal(ctx, inst, hooks) {
  const rt = await createExternal(ctx, inst, hooks);
  const result = { format: rt.format, instrument: !!rt.instrument, info: rt.info, name: rt.name };
  rt.dispose();
  return result;
}

// ---------- bridge: audio send/return + MIDI out ----------
function createBridge(ctx, inst, hooks) {
  const w = wrap(ctx, null, null);
  const isLive = !(ctx instanceof OfflineAudioContext);
  // offline: just the dry signal
  if (!isLive) {
    w.input.connect(w.output);
    return { kind: 'bridge', input: w.input, output: w.output, info: [], setState() {}, dispose: () => w.disconnect() };
  }
  const dry = ctx.createGain();
  const send = ctx.createGain();
  const ret = ctx.createGain();
  w.input.connect(dry).connect(w.output);
  w.input.connect(send);
  ret.connect(w.output);
  const sendDest = ctx.createMediaStreamDestination();
  send.connect(sendDest);
  const audioEl = new Audio();
  audioEl.autoplay = true;
  let current = { out: null, inp: null };
  let returnStream = null;
  let returnSource = null;

  const openReturn = async (deviceId) => {
    returnSource?.disconnect();
    returnStream?.getTracks().forEach((t) => t.stop());
    returnSource = null;
    returnStream = null;
    if (!deviceId) return;
    try {
      returnStream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      returnSource = ctx.createMediaStreamSource(returnStream);
      returnSource.connect(ret);
    } catch (e) {
      hooks.onError?.(`Return input unavailable: ${e.message}`);
    }
  };
  const openSend = async (deviceId) => {
    if (!deviceId) {
      audioEl.pause();
      audioEl.srcObject = null;
      return;
    }
    try {
      if (typeof audioEl.setSinkId !== 'function') throw new Error('this browser cannot choose audio outputs (try Chrome or Edge)');
      await audioEl.setSinkId(deviceId === 'default' ? '' : deviceId);
      audioEl.srcObject = sendDest.stream;
      await audioEl.play();
    } catch (e) {
      hooks.onError?.(`Send output unavailable: ${e.message}`);
    }
  };

  return {
    kind: 'bridge',
    input: w.input,
    output: w.output,
    info: [],
    get returnStream() {
      return returnStream;
    },
    setState(i) {
      const p = { dry: 1, send: 1, ret: 1, ...(i.params || {}) };
      const on = i.enabled !== false;
      setParam(ctx, dry.gain, on ? p.dry : 1);
      setParam(ctx, send.gain, on ? p.send : 0);
      setParam(ctx, ret.gain, on ? p.ret : 0);
      const b = i.bridge || {};
      if (b.outputDeviceId !== current.out) {
        current.out = b.outputDeviceId;
        openSend(b.outputDeviceId);
      }
      if (b.inputDeviceId !== current.inp) {
        current.inp = b.inputDeviceId;
        openReturn(b.inputDeviceId);
      }
      w.setMix(true, 1);
    },
    dispose() {
      audioEl.pause();
      audioEl.srcObject = null;
      returnStream?.getTracks().forEach((t) => t.stop());
      returnSource?.disconnect();
      send.disconnect();
      w.disconnect();
    },
  };
}

// ---------- native: Velstave's own effects from Web Audio nodes ----------
async function createNative(ctx, inst) {
  const def = NATIVE_EFFECTS[inst.nativeType];
  if (!def) throw new Error(`This project uses an effect this version of Velstave doesn't have (${inst.nativeType}).`);
  const fx = await def.build(ctx, inst);
  const latency = instanceLatency(inst, ctx.sampleRate);
  const w = wrap(ctx, fx.input, fx.output, latency);
  return {
    kind: 'native',
    latency,
    input: w.input,
    output: w.output,
    info: def.params,
    probes: fx.probes, // read-only nodes the plugin's display draws from
    setState(i) {
      fx.update({ ...Object.fromEntries(def.params.map((p) => [p.id, p.default])), ...(i.params || {}) });
      w.setMix(i.enabled !== false, i.mix ?? 1);
    },
    dispose() {
      try { fx.input.disconnect(); fx.output.disconnect(); } catch { /* already */ }
      w.disconnect();
    },
  };
}

/** Seconds of look-ahead an instance adds (enabled or bypassed alike, so the mix stays aligned). */
export function instanceLatency(inst, sampleRate) {
  if (inst?.kind !== 'native') return 0;
  const def = NATIVE_EFFECTS[inst.nativeType];
  return def?.latency ? def.latency(sampleRate) : 0;
}

/** A track's total plugin delay, which the mixer makes up on every other track. */
export function trackLatency(track, sampleRate) {
  return (track.plugins || []).reduce((sum, inst) => sum + instanceLatency(inst, sampleRate), 0);
}

/** Make the live nodes for one plugin instance on a context. */
export async function createRuntime(ctx, inst, hooks = {}) {
  if (inst.kind === 'native') return createNative(ctx, inst);
  if (inst.kind === 'custom') return createCustom(ctx, inst, hooks);
  if (inst.kind === 'external') return createExternal(ctx, inst, hooks);
  if (inst.kind === 'bridge') return createBridge(ctx, inst, hooks);
  throw new Error(`Unknown plugin kind ${inst.kind}`);
}

/** What makes a runtime need rebuilding (params alone don't). */
export function runtimeKey(inst) {
  if (inst.kind === 'native') return `n:${inst.nativeType}`;
  if (inst.kind === 'custom') return `c:${defKey(inst.def)}`;
  if (inst.kind === 'external') return `e:${inst.format}:${inst.url || inst.assetId}`;
  return 'b';
}


/**
 * Bring a track chain's plugins (effects and instrument) in line with the
 * track: create what's new, dispose what's gone, re-wire the order and apply
 * parameters. Safe to call often; a newer call supersedes an older one.
 */
export async function syncTrackPlugins(ctx, track, chain, hooks = {}) {
  const version = (chain._syncVersion = (chain._syncVersion || 0) + 1);
  const status = hooks.status || (() => {});
  const wanted = track.plugins || [];
  const byId = new Map(wanted.map((p) => [p.id, p]));

  const ensure = (map, inst) => {
    let entry = map.get(inst.id);
    if (entry && entry.key !== runtimeKey(inst)) {
      entry.runtime?.dispose();
      map.delete(inst.id);
      entry = null;
    }
    if (!entry) {
      entry = { key: runtimeKey(inst), runtime: null };
      map.set(inst.id, entry);
      status(inst.id, 'loading');
      entry.promise = createRuntime(ctx, inst, { ...hooks, onError: (m) => status(inst.id, 'error', m) })
        .then((rt) => {
          if (map.get(inst.id) !== entry) return rt.dispose();
          entry.runtime = rt;
          status(inst.id, 'ready', null, rt);
        })
        .catch((e) => {
          entry.failed = true;
          status(inst.id, 'error', e.message || String(e));
        });
    }
    return entry;
  };

  for (const [id, entry] of chain.plugins) {
    if (!byId.has(id)) {
      entry.runtime?.dispose();
      chain.plugins.delete(id);
      status(id, null);
    }
  }
  wanted.forEach((inst) => ensure(chain.plugins, inst));

  // instrument slot (instrument tracks only)
  const instInst = track.type === 'midi' ? track.instrument : null;
  const instMap = chain._instMap || (chain._instMap = new Map());
  for (const [id, entry] of instMap) {
    if (!instInst || id !== instInst.id) {
      entry.runtime?.dispose();
      instMap.delete(id);
      status(id, null);
    }
  }
  if (instInst) ensure(instMap, instInst);

  await Promise.all([...chain.plugins.values(), ...instMap.values()].map((e) => e.promise));
  if (chain._syncVersion !== version) return;

  const ordered = [];
  for (const inst of wanted) {
    const rt = chain.plugins.get(inst.id)?.runtime;
    if (!rt) continue;
    rt.setState(inst);
    ordered.push(rt);
  }
  const prev = chain._wired || [];
  if (prev.length !== ordered.length || prev.some((r, i) => r !== ordered[i])) chain.setPluginOrder(ordered);

  const instRt = instInst ? instMap.get(instInst.id)?.runtime : null;
  if (instRt) instRt.setState(instInst);
  if ((chain.instrument?.runtime || null) !== (instRt || null)) {
    chain.instrument?.runtime?.allOff?.();
    chain.setInstrumentOutput(instRt ? instRt.output : null);
  }
  chain.instrument = instRt ? { runtime: instRt } : null;
}
