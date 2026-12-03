// Editors for the studio tools: the Dynamic EQ's curve (still and moving), the
// Tuner's needle, the Stereo Analyzer's goniometer and meters, and a top-down
// room for Spatial where the sound is dragged around the listener.
import { useRef, useState } from 'react';
import { engine } from '../audio/AudioEngine.js';
import { DYN_BANDS, peakingResponse, detectPitch, noteOf, stereoStats } from '../audio/proEffects.js';
import { Knob } from './controls.jsx';
import { useMeterLoop } from './meterLoop.js';

const withDefaults = (def, inst) => ({ ...Object.fromEntries(def.params.map((x) => [x.id, x.default])), ...(inst.params || {}) });
const probes = (inst) => engine.pluginRuntime(inst.id)?.probes;
const css = (el, name, fallback) => (el && getComputedStyle(el).getPropertyValue(name).trim()) || fallback;
const fmtNum = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

function ParamKnob({ def, p, id, set, snapshot, label, format }) {
  const d = def.params.find((x) => x.id === id);
  return <Knob label={label || d.name.replace(/ (ms|Hz|dB|s|°|m)$/, '')} value={p[id]} min={d.min} max={d.max} step={d.step} defaultValue={d.default} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [id]: v }))} format={format || fmtNum} />;
}
const toggle = (set, snapshot, id, on) => { snapshot(); set((q) => (q.params = { ...(q.params || {}), [id]: on ? 1 : 0 })); };

// ---------------- Dynamic EQ ----------------
const BAND_COLORS = ['#f59e0b', '#38bdf8', '#f472b6'];
export function DynamicEqEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const [band, setBand] = useState(1);
  const cv = useRef(null);
  const W = 460, H = 150, fx = (f) => (Math.log10(f / 20) / 3) * W, yDb = (d) => H / 2 - (d / 18) * (H / 2);
  useMeterLoop(() => {
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { g.beginPath(); g.moveTo(fx(f), 0); g.lineTo(fx(f), H); g.stroke(); }
    g.beginPath(); g.moveTo(0, yDb(0)); g.lineTo(W, yDb(0)); g.stroke();
    const pr = probes(inst);
    // live spectrum behind
    if (pr?.spectrum) {
      const an = pr.spectrum, bins = (pr._bins ||= new Float32Array(an.frequencyBinCount));
      an.getFloatFrequencyData(bins);
      const sr = an.context.sampleRate;
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x < W; x += 2) { const f = 20 * 10 ** ((x / W) * 3), v = bins[Math.min(bins.length - 1, Math.round((f / (sr / 2)) * bins.length))]; g.lineTo(x, H - Math.max(0, (v + 100) / 100) * H); }
      g.lineTo(W, H); g.fill();
    }
    const live = pr?.live?.bands || [];
    const curve = (withDyn) => {
      g.beginPath();
      for (let x = 0; x <= W; x += 2) {
        const f = 20 * 10 ** ((x / W) * 3);
        let d = 0;
        for (let b = 0; b < DYN_BANDS; b++) if (p[`d${b}on`] > 0.5) d += peakingResponse(f, p[`d${b}f`], p[`d${b}q`], p[`d${b}g`] + (withDyn ? live[b]?.dyn || 0 : 0));
        if (x === 0) g.moveTo(x, yDb(d)); else g.lineTo(x, yDb(d));
      }
      g.stroke();
    };
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.35)'; curve(false);
    g.lineWidth = 2; g.strokeStyle = css(c, '--color-teal', '#2dd4bf'); curve(true);
    for (let b = 0; b < DYN_BANDS; b++) {
      if (p[`d${b}on`] < 0.5) continue;
      const x = fx(p[`d${b}f`]), dyn = live[b]?.dyn || 0;
      g.fillStyle = BAND_COLORS[b];
      g.beginPath(); g.arc(x, yDb(p[`d${b}g`] + dyn), b === band ? 6 : 4, 0, 7); g.fill();
      // the cut happening now, as a bar under the point
      if (dyn < -0.05) { g.fillRect(x - 2, yDb(p[`d${b}g`]), 4, yDb(p[`d${b}g`] + dyn) - yDb(p[`d${b}g`])); }
    }
    c.dataset.cuts = live.map((x) => (x?.dyn || 0).toFixed(1)).join(',');
  }, [inst.id, JSON.stringify(p), band]);
  return (
    <div className="space-y-2" data-native-editor="dynamic-eq">
      <canvas ref={cv} width={W} height={H} className="w-[460px] max-w-full rounded-md border border-line bg-ink" aria-label="Dynamic EQ curve" />
      <div className="flex items-center gap-1.5 text-[11px]" role="tablist" aria-label="Dynamic EQ bands">
        {Array.from({ length: DYN_BANDS }, (_, b) => (
          <button key={b} type="button" role="tab" aria-selected={band === b} onClick={() => setBand(b)} className={`rounded border px-2 py-0.5 ${band === b ? 'border-teal text-text' : 'border-line text-mute'}`}>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: BAND_COLORS[b], opacity: p[`d${b}on`] > 0.5 ? 1 : 0.3 }} />Band {b + 1}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-mute"><input type="checkbox" aria-label={`Band ${band + 1} on`} checked={p[`d${band}on`] > 0.5} onChange={(e) => toggle(set, snapshot, `d${band}on`, e.target.checked)} className="accent-teal" /> On</label>
      </div>
      <div className="flex flex-wrap gap-3">
        {['f', 'q', 'g', 't', 'r', 'c'].map((k) => <ParamKnob key={k} def={def} p={p} id={`d${band}${k}`} set={set} snapshot={snapshot} label={{ f: 'Freq', q: 'Q', g: 'Gain', t: 'Threshold', r: 'Ratio', c: 'Max cut' }[k]} format={k === 'f' ? (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`) : undefined} />)}
        <span className="mx-1 w-px self-stretch bg-line" />
        {['attack', 'release', 'output'].map((id) => <ParamKnob key={id} def={def} p={p} id={id} set={set} snapshot={snapshot} />)}
      </div>
      <p className="text-[10px] text-dim">The grey line is the EQ at rest; the coloured line moves as each band cuts. A band only cuts while its part of the sound is above its threshold.</p>
    </div>
  );
}

// ---------------- Tuner ----------------
export function TunerEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const [reading, setReading] = useState(null);
  const last = useRef(0);
  useMeterLoop(() => {
    const now = performance.now();
    if (now - last.current < 90) return;
    last.current = now;
    const pr = probes(inst);
    if (!pr?.an) return;
    const buf = (pr._buf ||= new Float32Array(pr.an.fftSize));
    pr.an.getFloatTimeDomainData(buf);
    // half the sample rate is plenty for pitch, and four times less work
    const half = (pr._half ||= new Float32Array(buf.length / 2));
    for (let i = 0; i < half.length; i++) half[i] = (buf[2 * i] + buf[2 * i + 1]) / 2;
    const hit = detectPitch(half, pr.sampleRate / 2);
    setReading(hit ? { ...noteOf(hit.hz, p.reference), hz: hit.hz } : null);
  }, [inst.id, p.reference]);
  const c = reading?.cents ?? 0;
  const inTune = reading && Math.abs(c) <= 5;
  return (
    <div className="space-y-2" data-native-editor="tuner">
      <div className="flex items-center gap-4 rounded-md border border-line bg-ink p-3" data-tuner-note={reading ? `${reading.name}${reading.octave}` : ''} data-tuner-cents={reading ? reading.cents : ''}>
        <div className={`w-20 text-center font-mono text-4xl font-semibold ${inTune ? 'text-teal' : 'text-text'}`}>{reading ? reading.name : '—'}<span className="text-base text-mute">{reading ? reading.octave : ''}</span></div>
        <div className="flex-1">
          <div className="relative h-8">
            {[-50, -25, 0, 25, 50].map((t) => <div key={t} className="absolute top-0 h-full w-px bg-line" style={{ left: `${50 + t}%` }}><span className="absolute top-full -translate-x-1/2 text-[10px] text-dim">{t > 0 ? `+${t}` : t}</span></div>)}
            {reading && <div className={`absolute top-0 h-full w-1 -translate-x-1/2 rounded transition-[left] duration-100 ${inTune ? 'bg-teal' : 'bg-amber'}`} style={{ left: `${50 + Math.max(-50, Math.min(50, c))}%` }} />}
          </div>
          <div className="mt-3 flex justify-between text-[11px] text-mute"><span>{reading ? `${reading.hz.toFixed(1)} Hz` : 'Play one note'}</span><span>{reading ? `${c > 0 ? '+' : ''}${c.toFixed(1)} cents${inTune ? ' · in tune' : c < 0 ? ' · flat' : ' · sharp'}` : ''}</span></div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <ParamKnob def={def} p={p} id="reference" set={set} snapshot={snapshot} label="A =" format={(v) => `${v.toFixed(1)}`} />
        <label className="flex items-center gap-1.5 text-xs text-mute"><input type="checkbox" aria-label="Mute while tuning" checked={p.mute > 0.5} onChange={(e) => toggle(set, snapshot, 'mute', e.target.checked)} className="accent-teal" /> Mute the track while tuning</label>
      </div>
    </div>
  );
}

// ---------------- Stereo Analyzer ----------------
export function StereoAnalyzerEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const cv = useRef(null);
  const out = useRef(null);
  const held = useRef({ min: 1, at: 0 });
  useMeterLoop(() => {
    const c = cv.current;
    const pr = probes(inst);
    if (!c) return;
    const g = c.getContext('2d'), s = c.width;
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.moveTo(0, 0); g.lineTo(s, s); g.moveTo(s, 0); g.lineTo(0, s); g.stroke();
    if (!pr?.anL) return;
    const L = (pr._l ||= new Float32Array(pr.anL.fftSize)), R = (pr._r ||= new Float32Array(pr.anR.fftSize));
    pr.anL.getFloatTimeDomainData(L); pr.anR.getFloatTimeDomainData(R);
    g.fillStyle = css(c, '--color-teal', '#2dd4bf');
    for (let i = 0; i < L.length; i += 2) g.fillRect(s / 2 + (L[i] - R[i]) * 0.7071 * s * 0.8, s / 2 - (L[i] + R[i]) * 0.7071 * s * 0.8, 1.5, 1.5);
    const st = stereoStats(L, R);
    const now = performance.now();
    if (st.correlation < held.current.min || now - held.current.at > p.hold * 1000) held.current = { min: st.correlation, at: now };
    const o = out.current;
    if (o) {
      o.querySelector('[data-k="corr"]').style.left = `${((st.correlation + 1) / 2) * 100}%`;
      o.querySelector('[data-k="hold"]').style.left = `${((held.current.min + 1) / 2) * 100}%`;
      o.querySelector('[data-k="text"]').textContent = `Correlation ${st.correlation.toFixed(2)} · lowest ${held.current.min.toFixed(2)} · balance ${Math.abs(st.balanceDb) < 0.1 ? 'centre' : `${Math.abs(st.balanceDb).toFixed(1)} dB ${st.balanceDb > 0 ? 'right' : 'left'}`} · width ${Math.round(st.width * 100)}%`;
      o.dataset.correlation = st.correlation.toFixed(2);
      o.dataset.width = st.width.toFixed(2);
    }
  }, [inst.id, p.hold]);
  return (
    <div className="space-y-2" data-native-editor="stereo-analyzer">
      <div className="flex items-end gap-3">
        <canvas ref={cv} width={170} height={170} className="rounded-md border border-line bg-ink" aria-label="Goniometer" />
        <div ref={out} className="w-56 space-y-1 text-[10px] text-dim" data-stereo-readout="">
          <div className="relative h-2 rounded bg-gradient-to-r from-rec/70 via-amber/60 to-teal/70">
            <div data-k="hold" className="absolute -top-0.5 h-3 w-0.5 bg-rec" style={{ left: '100%' }} />
            <div data-k="corr" className="absolute -top-1 h-4 w-1 rounded bg-white" style={{ left: '100%' }} />
          </div>
          <div className="flex justify-between"><span>-1 out of phase</span><span>0</span><span>+1 mono</span></div>
          <p data-k="text" className="text-mute" />
          <p>Up is mono, sideways is wide; diagonals are hard left and right. Below 0 parts of the sound cancel on one speaker.</p>
        </div>
      </div>
      <ParamKnob def={def} p={p} id="hold" set={set} snapshot={snapshot} label="Hold" format={(v) => `${v.toFixed(1)}s`} />
    </div>
  );
}

// ---------------- Spatial ----------------
export function SpatialEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const box = useRef(null);
  const S = 200, R = S / 2 - 12, maxD = 30;
  // distance on a square-root scale, so near positions get room
  const rOf = (d) => (Math.sqrt(d) / Math.sqrt(maxD)) * R;
  const az = (p.azimuth * Math.PI) / 180;
  const sx = S / 2 + Math.sin(az) * rOf(p.distance), sy = S / 2 - Math.cos(az) * rOf(p.distance);
  const onDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    snapshot();
    const place = (ev) => {
      const b = box.current.getBoundingClientRect(), k = S / b.width;
      const dx = (ev.clientX - b.left) * k - S / 2, dy = S / 2 - (ev.clientY - b.top) * k;
      const r = Math.min(R, Math.hypot(dx, dy));
      const d = Math.max(0.3, Math.round(((r / R) ** 2) * maxD * 10) / 10);
      const a = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
      set((q) => (q.params = { ...(q.params || {}), azimuth: a, distance: d }), { record: false });
    };
    place(e);
    const up = () => { window.removeEventListener('pointermove', place); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', place);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="space-y-2" data-native-editor="spatial">
      <div className="flex items-start gap-3">
        <svg ref={box} viewBox={`0 0 ${S} ${S}`} width={S} height={S} className="cursor-crosshair rounded-md border border-line bg-ink" onPointerDown={onDown} aria-label="Where the sound is: drag it around the listener" style={{ touchAction: 'none' }}>
          {[1, 3, 10, 30].map((d) => <g key={d}><circle cx={S / 2} cy={S / 2} r={rOf(d)} fill="none" stroke="rgba(255,255,255,0.1)" /><text x={S / 2 + 3} y={S / 2 - rOf(d) + 9} fontSize="10" fill="rgba(255,255,255,0.35)">{d} m</text></g>)}
          <text x={S / 2} y={10} fontSize="10" textAnchor="middle" fill="rgba(255,255,255,0.62)">front</text>
          <text x={S / 2} y={S - 3} fontSize="10" textAnchor="middle" fill="rgba(255,255,255,0.62)">behind</text>
          {/* the listener, facing up */}
          <circle cx={S / 2} cy={S / 2} r={7} fill="rgba(255,255,255,0.25)" />
          <path d={`M${S / 2 - 4},${S / 2 - 5} L${S / 2},${S / 2 - 12} L${S / 2 + 4},${S / 2 - 5}`} fill="rgba(255,255,255,0.5)" />
          <line x1={S / 2} y1={S / 2} x2={sx} y2={sy} stroke="var(--color-teal)" strokeDasharray="3 3" opacity="0.6" />
          <circle cx={sx} cy={sy} r={7 + p.elevation / 15} fill="var(--color-teal)" data-spatial-source={`${p.azimuth},${p.distance}`} />
        </svg>
        <div className="space-y-1 text-[11px] text-mute">
          <div className="font-mono text-text">{p.azimuth}° · {p.distance.toFixed(1)} m · {p.elevation > 0 ? `${p.elevation}° up` : p.elevation < 0 ? `${-p.elevation}° down` : 'ear height'}</div>
          <p className="w-44 text-[10px] text-dim">Drag the dot: around the listener for direction, outwards for distance. Best heard on headphones.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        {['azimuth', 'elevation', 'distance', 'air', 'mix', 'output'].map((id) => <ParamKnob key={id} def={def} p={p} id={id} set={set} snapshot={snapshot} />)}
      </div>
    </div>
  );
}
