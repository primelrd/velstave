// Visual editors for Velstave's own effects. Each draws what the audio is
// really doing: the EQ curve is computed from real filter nodes with the
// same settings, the spectrum and meters read the running effect's analysers.
import { useEffect, useMemo, useRef } from 'react';
import { engine } from '../audio/AudioEngine.js';
import { NATIVE_EFFECTS, eqBandsOf, filterQ } from '../audio/nativeEffects.js';
import { Knob } from './controls.jsx';
import { BandControlEditor, MixGlueEditor, VelvetLevelEditor } from './DynamicsEditors.jsx';
import { ReverbEditor, DelayEditor, ModEditor, ShapeEditor, WidenerEditor, TransientEditor, GateEditor, LimiterEditor, LoudnessEditor, DenoiseEditor } from './FxEditors.jsx';
import { PitchGlideEditor, VoiceMotionEditor, PitchShifterEditor, FormantShifterEditor } from './PitchEditors.jsx';
import { DynamicEqEditor, TunerEditor, StereoAnalyzerEditor, SpatialEditor } from './ProEditors.jsx';

const W = 460;
const H = 180;
const F_MIN = 20;
const F_MAX = 20000;
const DB = 18;
const xOf = (f) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * W;
const fOf = (x) => F_MIN * (F_MAX / F_MIN) ** (Math.max(0, Math.min(W, x)) / W);
const yOf = (db) => H / 2 - (db / DB) * (H / 2 - 8);
const dbOf = (y) => ((H / 2 - y) / (H / 2 - 8)) * DB;

// one tiny offline context only to ask real BiquadFilterNodes for their response
let probeCtx;
function response(bands, output) {
  probeCtx = probeCtx || new OfflineAudioContext(1, 1, 44100);
  const freqs = new Float32Array(W);
  for (let x = 0; x < W; x++) freqs[x] = fOf(x);
  const total = new Float32Array(W).fill(output);
  const mag = new Float32Array(W);
  const phase = new Float32Array(W);
  for (const b of bands) {
    if (!b.on) continue;
    const f = probeCtx.createBiquadFilter();
    f.type = b.type;
    f.frequency.value = b.freq;
    f.gain.value = b.gain;
    f.Q.value = filterQ(b.type, b.q);
    f.getFrequencyResponse(freqs, mag, phase);
    for (let x = 0; x < W; x++) total[x] += 20 * Math.log10(Math.max(1e-6, mag[x]));
  }
  return total;
}

function SpectrumEQ({ inst, set, snapshot }) {
  const p = inst.params || {};
  const bands = eqBandsOf(p);
  const curve = useMemo(() => response(bands, p.output ?? 0), [JSON.stringify(bands), p.output]); // eslint-disable-line react-hooks/exhaustive-deps
  const spectrum = useRef(null);
  const svg = useRef(null);
  useEffect(() => {
    let raf;
    let bins;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const an = engine.pluginRuntime(inst.id)?.probes?.analyser;
      const cv = spectrum.current;
      if (!an || !cv) return;
      bins = bins || new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(bins);
      const g = cv.getContext('2d');
      g.clearRect(0, 0, W, H);
      g.beginPath();
      g.moveTo(0, H);
      const nyq = an.context.sampleRate / 2;
      for (let x = 0; x < W; x += 2) {
        const v = bins[Math.min(bins.length - 1, Math.round((fOf(x) / nyq) * bins.length))];
        g.lineTo(x, Math.min(H, Math.max(0, H - ((v + 100) / 100) * H)));
      }
      g.lineTo(W, H);
      g.fillStyle = 'rgba(56, 189, 248, 0.18)';
      g.fill();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [inst.id]);
  const drag = (i) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    snapshot();
    const box = svg.current.getBoundingClientRect();
    const move = (ev) => {
      const x = ((ev.clientX - box.left) / box.width) * W;
      const y = ((ev.clientY - box.top) / box.height) * H;
      const b = bands[i];
      set((q) => {
        q.params = { ...(q.params || {}), [`b${i}on`]: 1, [`b${i}f`]: Math.round(fOf(x)) };
        if (b.type !== 'highpass' && b.type !== 'lowpass') q.params[`b${i}g`] = Math.round(Math.max(-DB, Math.min(DB, dbOf(y))) * 10) / 10;
      });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const wheel = (i) => (e) => {
    e.preventDefault();
    // shelves have no Q in Web Audio: the wheel only shapes bells and the cut filters
    if (bands[i].type === 'lowshelf' || bands[i].type === 'highshelf') return;
    set((q) => { q.params = { ...(q.params || {}), [`b${i}q`]: Math.max(0.2, Math.min(12, +(bands[i].q * (e.deltaY < 0 ? 1.1 : 0.9)).toFixed(2))) }; });
  };
  const path = Array.from(curve, (v, x) => `${x ? 'L' : 'M'}${x},${yOf(Math.max(-DB, Math.min(DB, v))).toFixed(1)}`).join(' ');
  const colors = ['#94a3b8', '#f59e0b', '#84cc16', '#22d3ee', '#a78bfa', '#94a3b8'];
  return (
    <div className="space-y-2" data-native-editor="spectrum-eq">
      <div className="relative overflow-hidden rounded-md border border-line bg-ink" style={{ width: W, maxWidth: '100%', aspectRatio: `${W}/${H}` }}>
        <canvas ref={spectrum} width={W} height={H} className="absolute inset-0 h-full w-full" />
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" style={{ touchAction: 'none' }}>
          {[100, 1000, 10000].map((f) => <line key={f} x1={xOf(f)} x2={xOf(f)} y1={0} y2={H} stroke="rgba(255,255,255,0.08)" />)}
          {[-12, -6, 0, 6, 12].map((d) => <line key={d} x1={0} x2={W} y1={yOf(d)} y2={yOf(d)} stroke={d === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'} />)}
          {[100, 1000, 10000].map((f) => <text key={`t${f}`} x={xOf(f) + 3} y={H - 4} fontSize="10" fill="rgba(255,255,255,0.62)">{f >= 1000 ? `${f / 1000}k` : f}</text>)}
          <path d={path} fill="none" stroke="var(--color-text)" strokeWidth="2" data-eq-curve="" />
          {bands.map((b, i) => (
            <circle key={i} role="slider" aria-label={`EQ band ${i + 1}`} aria-valuenow={Math.round(b.freq)} tabIndex={0} cx={xOf(b.freq)} cy={b.type === 'highpass' || b.type === 'lowpass' ? yOf(0) : yOf(b.gain)} r={b.on ? 7 : 5}
              fill={b.on ? colors[i] : 'transparent'} stroke={colors[i]} strokeWidth="2" style={{ cursor: 'grab' }} onPointerDown={drag(i)} onWheel={wheel(i)}
              onDoubleClick={() => set((q) => { q.params = { ...(q.params || {}), [`b${i}on`]: b.on ? 0 : 1 }; })}>
              <title>{`${b.type} · ${Math.round(b.freq)} Hz${b.type === 'highpass' || b.type === 'lowpass' ? '' : ` · ${b.gain} dB`} · Q ${b.q} (drag, scroll for Q, double-click on/off)`}</title>
            </circle>
          ))}
        </svg>
      </div>
      <p className="text-[11px] text-dim">Drag a point to change frequency and gain, scroll over it for width (Q), double-click to switch a band on or off. Grey points are the low cut and high cut.</p>
      <Knob label="Output" value={p.output ?? 0} min={-18} max={18} step={0.1} defaultValue={0} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), output: v }))} format={(v) => `${v.toFixed(1)} dB`} />
    </div>
  );
}

function useMeterLoop(draw, deps) {
  useEffect(() => {
    let raf;
    const loop = () => { raf = requestAnimationFrame(loop); draw(); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
const peakDb = (an, buf) => {
  an.getFloatTimeDomainData(buf);
  let pk = 0;
  for (const v of buf) pk = Math.max(pk, Math.abs(v));
  return pk > 0 ? 20 * Math.log10(pk) : -90;
};

function PeakCatcher({ inst, set, snapshot, def }) {
  const p = { ...Object.fromEntries(def.params.map((x) => [x.id, x.default])), ...(inst.params || {}) };
  const cv = useRef(null);
  const hist = useRef([]);
  const gr = useRef(null);
  useMeterLoop(() => {
    const pr = engine.pluginRuntime(inst.id)?.probes;
    const c = cv.current;
    if (!pr || !c) return;
    const buf = (pr._buf ||= new Float32Array(pr.inMeter.fftSize));
    const inDb = peakDb(pr.inMeter, buf);
    const red = pr.meter.reductionDb;
    hist.current.push({ inDb, red });
    if (hist.current.length > c.width) hist.current.shift();
    const g = c.getContext('2d');
    const h = c.height;
    const y = (d) => h * (Math.max(-60, Math.min(0, d)) / -60);
    g.clearRect(0, 0, c.width, h);
    hist.current.forEach((s, x) => {
      g.fillStyle = 'rgba(148,163,184,0.45)';
      g.fillRect(x, y(s.inDb), 1, h - y(s.inDb)); // incoming peaks
      g.fillStyle = 'rgba(244,63,94,0.85)';
      g.fillRect(x, 0, 1, (Math.min(0, s.red) / -24) * (h * 0.4)); // gain reduction from the top
    });
    g.strokeStyle = '#f59e0b';
    g.setLineDash([4, 3]);
    g.beginPath();
    g.moveTo(0, y(p.threshold));
    g.lineTo(c.width, y(p.threshold));
    g.stroke();
    g.setLineDash([]);
    if (gr.current) gr.current.textContent = `${red.toFixed(1)} dB`;
  }, [inst.id, p.threshold]);
  const knob = (id, label, fmt) => {
    const d = def.params.find((x) => x.id === id);
    return <Knob key={id} label={label} value={p[id]} min={d.min} max={d.max} step={d.step} defaultValue={d.default} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [id]: v }))} format={fmt} />;
  };
  return (
    <div className="space-y-2" data-native-editor="peak-catcher">
      <div className="flex items-stretch gap-2">
        <canvas ref={cv} width={360} height={110} className="h-[110px] w-[360px] max-w-full rounded-md border border-line bg-ink" aria-label="Incoming peaks against the threshold" />
        <div className="flex w-20 flex-col items-center justify-center rounded-md border border-line bg-ink text-center">
          <span className="text-[10px] uppercase tracking-wider text-dim">Caught</span>
          <span ref={gr} className="font-mono text-lg text-rec" data-gain-reduction="">0.0 dB</span>
        </div>
      </div>
      <p className="text-[11px] text-dim">Grey: peaks coming in. Amber dashes: the threshold. Red from the top: how much each peak is turned down.</p>
      <div className="flex flex-wrap gap-3">
        {knob('input', 'Input', (v) => `${v.toFixed(1)}dB`)}
        {knob('threshold', 'Threshold', (v) => `${v.toFixed(1)}dB`)}
        {knob('ratio', 'Ratio', (v) => `${v.toFixed(1)}:1`)}
        {knob('attack', 'Attack', (v) => `${v.toFixed(1)}ms`)}
        {knob('release', 'Release', (v) => `${Math.round(v)}ms`)}
        {knob('knee', 'Knee', (v) => `${v.toFixed(1)}dB`)}
        {knob('makeup', 'Makeup', (v) => `${v.toFixed(1)}dB`)}
        {knob('sidechain', 'Sidechain HPF', (v) => (v < 1 ? 'off' : `${Math.round(v)}Hz`))}
      </div>
      <select aria-label="Peak Catcher preset" value="" onChange={(e) => { if (!e.target.value) return; snapshot(); set((q) => (q.params = { ...(q.params || {}), ...def.presets[e.target.value] }), { record: true }); }} className="rounded-md border border-line bg-ink px-2 py-1 text-xs text-text">
        <option value="">Preset…</option>
        {Object.keys(def.presets).map((n) => <option key={n}>{n}</option>)}
      </select>
    </div>
  );
}

function SoftS({ inst, set, snapshot, def }) {
  const p = { ...Object.fromEntries(def.params.map((x) => [x.id, x.default])), ...(inst.params || {}) };
  const cv = useRef(null);
  const det = useRef(null);
  useMeterLoop(() => {
    const pr = engine.pluginRuntime(inst.id)?.probes;
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    const fx = (f) => (Math.log(f / 1000) / Math.log(16)) * w; // 1 kHz .. 16 kHz
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(167,139,250,0.18)';
    g.fillRect(fx(p.freq), 0, w - fx(p.freq), h); // the band it listens to
    if (pr?.bandMeter) {
      const bins = (pr._bins ||= new Float32Array(pr.bandMeter.frequencyBinCount));
      pr.bandMeter.getFloatFrequencyData(bins);
      const nyq = pr.bandMeter.context.sampleRate / 2;
      g.strokeStyle = '#c4b5fd';
      g.beginPath();
      for (let x = 0; x < w; x += 2) {
        const f = 1000 * 16 ** (x / w);
        const v = bins[Math.min(bins.length - 1, Math.round((f / nyq) * bins.length))];
        const y = Math.min(h, Math.max(0, h - ((v + 100) / 100) * h));
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      if (det.current) {
        const red = pr.meter.reductionDb;
        det.current.style.width = `${Math.min(100, (-red / Math.max(1, p.amount)) * 100)}%`;
        det.current.parentElement.title = `${red.toFixed(1)} dB of sibilance removed`;
        det.current.dataset.reduction = red.toFixed(1);
      }
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = '9px sans-serif';
    [1000, 2000, 4000, 8000, 16000].forEach((f) => g.fillText(`${f / 1000}k`, fx(f) + 2, h - 3));
    g.fillStyle = '#c4b5fd';
    g.fillText(`S above ${(p.freq / 1000).toFixed(1)} kHz`, fx(p.freq) + 4, 12);
  }, [inst.id, p.freq, p.amount]);
  const knob = (id, label, fmt) => {
    const d = def.params.find((x) => x.id === id);
    return <Knob key={id} label={label} value={p[id]} min={d.min} max={d.max} step={d.step} defaultValue={d.default} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [id]: v }))} format={fmt} />;
  };
  return (
    <div className="space-y-2" data-native-editor="soft-s">
      <canvas ref={cv} width={400} height={100} className="h-[100px] w-[400px] max-w-full rounded-md border border-line bg-ink" aria-label="Sibilance band" />
      <div className="flex items-center gap-2 text-[11px] text-mute">Detected
        <div className="h-2 w-40 overflow-hidden rounded bg-ink" role="meter" aria-label="Sibilance reduction"><div ref={det} className="h-full bg-violet-400" style={{ width: 0 }} /></div>
        <button type="button" aria-pressed={p.listen > 0.5} onClick={() => set((q) => (q.params = { ...(q.params || {}), listen: p.listen > 0.5 ? 0 : 1 }), { record: true })} className={`rounded border px-2 py-0.5 ${p.listen > 0.5 ? 'border-violet-400 bg-violet-400/15 text-violet-300' : 'border-line text-text'}`}>Listen to the S band</button>
      </div>
      <div className="flex flex-wrap gap-3">
        {knob('freq', 'Frequency', (v) => `${(v / 1000).toFixed(1)}k`)}
        {knob('threshold', 'Threshold', (v) => `${v.toFixed(1)}dB`)}
        {knob('amount', 'Max cut', (v) => `${v.toFixed(1)}dB`)}
        {knob('release', 'Release', (v) => `${Math.round(v)}ms`)}
      </div>
    </div>
  );
}

export default function NativeEditor({ inst, set, snapshot }) {
  const def = NATIVE_EFFECTS[inst.nativeType];
  if (!def) return <p className="text-xs text-rec">This effect isn't available in this version of Velstave.</p>;
  if (inst.nativeType === 'spectrum-eq') return <SpectrumEQ inst={inst} set={set} snapshot={snapshot} />;
  const Editor = {
    'peak-catcher': PeakCatcher,
    'soft-s': SoftS,
    'pitch-glide': PitchGlideEditor,
    'voice-motion': VoiceMotionEditor,
    'pitch-shifter': PitchShifterEditor,
    'formant-shifter': FormantShifterEditor,
    'band-control': BandControlEditor,
    'mix-glue': MixGlueEditor,
    'velvet-level': VelvetLevelEditor,
    'room-reverb': ReverbEditor,
    'hall-reverb': ReverbEditor,
    'plate-reverb': ReverbEditor,
    'stereo-delay': DelayEditor,
    'tape-delay': DelayEditor,
    chorus: ModEditor,
    'vocal-doubler': ModEditor,
    flanger: ModEditor,
    phaser: ModEditor,
    tremolo: ModEditor,
    'auto-pan': ModEditor,
    'tape-saturation': ShapeEditor,
    'soft-clipper': ShapeEditor,
    bitcrusher: ShapeEditor,
    'stereo-widener': WidenerEditor,
    'transient-shaper': TransientEditor,
    'noise-gate': GateEditor,
    'noise-reduction': DenoiseEditor,
    'master-limiter': LimiterEditor,
    'loudness-meter': LoudnessEditor,
    'dynamic-eq': DynamicEqEditor,
    tuner: TunerEditor,
    'stereo-analyzer': StereoAnalyzerEditor,
    spatial: SpatialEditor,
  }[inst.nativeType];
  if (!Editor) return <p className="text-xs text-rec">No editor for this effect yet.</p>;
  return <Editor inst={inst} set={set} snapshot={snapshot} def={def} />;
}
