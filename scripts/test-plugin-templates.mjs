// Runs every built-in plugin template's code outside the browser, the way the
// AudioWorklet runner calls it (same argument names, two input channels, 128-
// sample blocks), and checks the output is finite, bounded and audible.
import { TEMPLATES, BLANK } from '../src/audio/pluginTemplates.js';

const ARGS = ['input', 'output', 'params', 'state', 'sampleRate', 'raw', 'INPUT', 'OUTPUT', 'PARAMS', 'STATE', 'SAMPLERATE', 'RAW'];
const SR = 44100;
const BLOCK = 128;
const SECONDS = 4;

function testSignal(n) {
  // a plucked chord + drum-like noise bursts, roughly -12 dBFS
  const out = new Float32Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const beat = t % 0.5;
    seed = (seed * 16807) % 2147483647;
    const noise = (seed / 2147483647) * 2 - 1;
    out[i] =
      0.12 * Math.exp(-beat * 4) * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t)) +
      0.2 * noise * Math.exp(-beat * 40);
  }
  return out;
}

const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
let failed = 0;

for (const tpl of [...TEMPLATES, BLANK]) {
  const fn = new Function(...ARGS, tpl.code);
  const params = Object.fromEntries(tpl.params.map((p) => [p.id, p.default]));
  if (tpl.type === 'instrument') Object.assign(params, { freq: 220, gate: 1, velocity: 0.8 });
  const raw = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, new Float32Array([v])]));
  const total = Math.ceil((SR * SECONDS) / BLOCK) * BLOCK;
  const src = tpl.type === 'instrument' ? new Float32Array(total) : testSignal(total);
  const outL = new Float32Array(total);
  const outR = new Float32Array(total);
  const state = {};
  const silent = new Float32Array(BLOCK);
  const t0 = performance.now();
  try {
    for (let b = 0; b < total; b += BLOCK) {
      const inp = tpl.type === 'instrument' ? [silent, silent] : [src.subarray(b, b + BLOCK), src.subarray(b, b + BLOCK)];
      const output = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      // release the instrument halfway so its envelope is exercised too
      if (tpl.type === 'instrument' && b > total / 2) params.gate = 0;
      fn(inp, output, params, state, SR, raw, inp, output, params, state, SR, raw);
      outL.set(output[0], b);
      outR.set(output[1], b);
    }
  } catch (e) {
    console.log(`FAIL ${tpl.name}: threw ${e.message}`);
    failed++;
    continue;
  }
  const ms = performance.now() - t0;
  const all = [...outL, ...outR];
  const finite = all.every(Number.isFinite);
  const peak = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const ratio = rms(outL) / (rms(src) || 0.1);
  const realtime = (SECONDS * 1000) / ms;
  const ok = finite && peak < 2 && peak > 0.01 && (tpl.type === 'instrument' || (ratio > 0.15 && ratio < 4)) && realtime > 8;
  if (!ok) failed++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${tpl.name.padEnd(24)} peak ${peak.toFixed(3)}  level x${ratio.toFixed(2)}  ${realtime.toFixed(0)}x realtime${finite ? '' : '  NaN!'}`,
  );
}
// every factory preset renders finite audio, and the presets of one effect really sound different
function render(tpl, values, src) {
  const fn = new Function(...ARGS, tpl.code);
  const params = { ...Object.fromEntries(tpl.params.map((p) => [p.id, p.default])), ...values };
  const raw = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, new Float32Array([v])]));
  const out = new Float32Array(src.length);
  const state = {};
  for (let b = 0; b < src.length; b += BLOCK) {
    const inp = [src.subarray(b, b + BLOCK), src.subarray(b, b + BLOCK)];
    const output = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    fn(inp, output, params, state, SR, raw, inp, output, params, state, SR, raw);
    out.set(output[0], b);
  }
  return out;
}
const sig = testSignal(Math.ceil((SR * 2) / BLOCK) * BLOCK);
// a single voice a little sharp of A4 for the tuner (it corrects one voice, not chords); bass under the chord for bass tools
const voice = Float32Array.from({ length: sig.length }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 452 * i / SR) + 0.1 * Math.sin(2 * Math.PI * 904 * i / SR));
const withBass = Float32Array.from(sig, (v, i) => v + 0.25 * Math.sin(2 * Math.PI * 55 * i / SR));
for (const tpl of TEMPLATES.filter((t) => t.presets)) {
  const input = tpl.name === 'Vocal Tuning' ? voice : tpl.name === 'Bass Enhancement' ? withBass : sig;
  const outs = Object.entries(tpl.presets).map(([n, v]) => [n, render(tpl, v, input)]);
  let minDiff = Infinity;
  for (const [n, o] of outs) if (!o.every(Number.isFinite)) { console.log(`FAIL ${tpl.name} / ${n}: not finite`); failed++; }
  for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) {
    const a = outs[i][1], b = outs[j][1];
    let d = 0, e = 0;
    for (let k = SR / 2; k < a.length; k++) { d += (a[k] - b[k]) ** 2; e += a[k] * a[k] + b[k] * b[k]; }
    minDiff = Math.min(minDiff, Math.sqrt(d / (e / 2 || 1e-12)));
  }
  const ok = minDiff > 0.05;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${tpl.name.padEnd(24)} ${outs.length} presets, closest pair differs by ${(minDiff * 100).toFixed(0)}%`);
}
// every control of every template changes the sound (min / middle / max, from the defaults or a preset)
{
  const silentCtl = [];
  for (const tpl of TEMPLATES.filter((t) => t.type === 'effect')) {
    const input = tpl.name === 'Vocal Tuning' ? voice : tpl.name === 'Bass Enhancement' ? withBass : sig;
    const bases = [{}, ...Object.values(tpl.presets || {})];
    for (const p of tpl.params) {
      let best = 0;
      for (const base of bases) {
        const outs = [p.min, (p.min + p.max) / 2, p.max].map((v) => render(tpl, { ...base, [p.id]: v }, input));
        for (const [a, b] of [[0, 2], [0, 1]]) {
          let d = 0, e = 0;
          for (let k = SR / 2; k < outs[a].length; k++) { d += (outs[a][k] - outs[b][k]) ** 2; e += outs[a][k] ** 2 + outs[b][k] ** 2; }
          best = Math.max(best, Math.sqrt(d / (e / 2 || 1e-12)));
        }
        if (best > 0.02) break;
      }
      if (best <= 0.02) silentCtl.push(`${tpl.name}.${p.id} (${(best * 100).toFixed(2)}%)`);
    }
  }
  if (silentCtl.length) { failed++; console.log(`FAIL controls with no audible effect: ${silentCtl.join(', ')}`); }
  else console.log(`ok   every control of ${TEMPLATES.filter((t) => t.type === 'effect').length} template effects changes the sound`);
}
// Slowed + Reverb above 1 plays higher (nightcore), below 1 lower
{
  const tpl = TEMPLATES.find((t) => t.name === 'Slowed + Reverb');
  const tone = Float32Array.from({ length: SR * 2 - ((SR * 2) % BLOCK) }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 440 * i / SR));
  const hz = (o) => { let n = 0; for (let k = SR / 2 + 1; k < o.length; k++) if (o[k - 1] < 0 && o[k] >= 0) n++; return n / ((o.length - SR / 2) / SR); };
  const up = hz(render(tpl, { slow: 1.25, mix: 0 }, tone)), down = hz(render(tpl, { slow: 0.8, mix: 0 }, tone));
  const ok = Math.abs(up / 440 - 1.25) < 0.04 && Math.abs(down / 440 - 0.8) < 0.04;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} Slowed + Reverb speed   1.25 -> ${up.toFixed(0)} Hz, 0.8 -> ${down.toFixed(0)} Hz (from 440)`);
}
if (failed) {
  console.error(`${failed} template(s) failed`);
  process.exit(1);
}
