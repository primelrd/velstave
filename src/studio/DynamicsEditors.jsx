// Editors for Band Control, Mix Glue and Velvet Level. Each picture shows what
// that processor really does: Band Control the live spectrum split into its
// bands with each band's gain reduction, Mix Glue a needle reading the gain
// reduction, Velvet Level its own transfer curve with the live level on it.
import { useRef, useState } from 'react';
import { engine } from '../audio/AudioEngine.js';
import { GLUE_RATIOS, GLUE_ATTACKS, GLUE_RELEASES, velvetReduction } from '../audio/dynamicsEffects.js';
import { Knob } from './controls.jsx';
import { useMeterLoop } from './meterLoop.js';

const withDefaults = (def, inst) => ({ ...Object.fromEntries(def.params.map((x) => [x.id, x.default])), ...(inst.params || {}) });
const probesOf = (inst) => engine.pluginRuntime(inst.id)?.probes;
const levelDb = (an, buf) => {
  an.getFloatTimeDomainData(buf);
  let s = 0;
  for (const v of buf) s += v * v;
  const r = Math.sqrt((2 * s) / buf.length);
  return r > 0 ? 20 * Math.log10(r) : -90;
};

function useKnob(def, p, set, snapshot) {
  return (id, label, fmt) => {
    const d = def.params.find((x) => x.id === id);
    return <Knob key={id} label={label} value={p[id]} min={d.min} max={d.max} step={d.step} defaultValue={d.default} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [id]: v }))} format={fmt} />;
  };
}

const BAND_COLORS = ['#f59e0b', '#22d3ee', '#a78bfa'];
const F_MIN = 20, F_MAX = 20000;

export function BandControlEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnob(def, p, set, snapshot);
  const [band, setBand] = useState(1);
  const cv = useRef(null);
  const W = 460, H = 150;
  const xOf = (f) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * W;
  const fOf = (x) => F_MIN * (F_MAX / F_MIN) ** (Math.max(0, Math.min(W, x)) / W);
  const setP = (patch, opts) => set((q) => (q.params = { ...(q.params || {}), ...patch }), opts);
  useMeterLoop(() => {
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d');
    const pr = probesOf(inst);
    g.clearRect(0, 0, W, H);
    const edges = [0, xOf(p.f1), xOf(p.f2), W];
    for (let b = 0; b < 3; b++) {
      const red = pr?.meters?.[b]?.reductionDb ?? 0;
      g.fillStyle = `${BAND_COLORS[b]}22`;
      g.fillRect(edges[b], 0, edges[b + 1] - edges[b], H);
      // the band's gain reduction pushes its ceiling down (24 dB = half the height)
      const drop = (Math.min(0, red) / -24) * (H / 2);
      g.fillStyle = `${BAND_COLORS[b]}aa`;
      g.fillRect(edges[b], 0, edges[b + 1] - edges[b], drop);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.font = '10px sans-serif';
      g.fillText(`${['Low', 'Mid', 'High'][b]} ${red.toFixed(1)} dB`, edges[b] + 4, H - 6);
      c.dataset[`reduction${b}`] = red.toFixed(1);
    }
    const an = pr?.analyser;
    if (an) {
      const bins = (pr._bins ||= new Float32Array(an.frequencyBinCount));
      an.getFloatFrequencyData(bins);
      const nyq = an.context.sampleRate / 2;
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.beginPath();
      for (let x = 0; x < W; x += 2) {
        const v = bins[Math.min(bins.length - 1, Math.round((fOf(x) / nyq) * bins.length))];
        const y = Math.min(H, Math.max(0, H - ((v + 100) / 100) * H));
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
  }, [inst.id, p.f1, p.f2]);
  const dragCross = (id) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    snapshot();
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    const move = (ev) => {
      const f = fOf(((ev.clientX - box.left) / box.width) * W);
      if (id === 'f1') setP({ f1: Math.round(Math.max(40, Math.min(1000, Math.min(f, p.f2 / 1.5)))) }, { record: false });
      else setP({ f2: Math.round(Math.max(800, Math.min(12000, Math.max(f, p.f1 * 1.5))) / 10) * 10 }, { record: false });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const flag = (k, label) => (
    <button type="button" aria-pressed={p[`${k}${band}`] > 0.5} onClick={() => setP({ [`${k}${band}`]: p[`${k}${band}`] > 0.5 ? 0 : 1 }, { record: true })}
      className={`rounded border px-2 py-1 text-xs ${p[`${k}${band}`] > 0.5 ? 'border-teal bg-teal/15 text-teal' : 'border-line text-mute hover:text-text'}`}>{label}</button>
  );
  return (
    <div className="space-y-2" data-native-editor="band-control">
      <div className="relative" style={{ width: W, maxWidth: '100%' }}>
        <canvas ref={cv} width={W} height={H} className="block w-full rounded-md border border-line bg-ink" aria-label="Bands and their gain reduction" />
        {['f1', 'f2'].map((id) => (
          <div key={id} role="slider" aria-label={id === 'f1' ? 'Low / mid crossover' : 'Mid / high crossover'} aria-valuenow={p[id]} tabIndex={0} onPointerDown={dragCross(id)}
            className="absolute top-0 bottom-0 w-3 -translate-x-1/2 cursor-ew-resize" style={{ left: `${(xOf(p[id]) / W) * 100}%`, touchAction: 'none' }} title={`${Math.round(p[id])} Hz (drag)`}>
            <div className="mx-auto h-full w-0.5 bg-white/70" />
            <span className="absolute left-2 top-1 whitespace-nowrap rounded bg-black/60 px-1 font-mono text-[10px] text-text">{p[id] >= 1000 ? `${(p[id] / 1000).toFixed(1)}k` : Math.round(p[id])}</span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-dim">White: the sound coming in. Coloured blocks from the top: how far each band is being turned down. Drag the white lines to move the crossovers.</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded border border-line" role="tablist" aria-label="Band">
          {['Low', 'Mid', 'High'].map((n, b) => (
            <button key={n} type="button" role="tab" aria-selected={band === b} onClick={() => setBand(b)} className={`px-3 py-1 text-xs ${band === b ? 'text-ink' : 'text-mute hover:text-text'}`} style={band === b ? { background: BAND_COLORS[b] } : undefined}>{n}</button>
          ))}
        </div>
        {flag('s', 'Solo')}
        {flag('x', 'Bypass')}
      </div>
      <div className="flex flex-wrap gap-3" key={band}>
        {knob(`t${band}`, 'Threshold', (v) => `${v.toFixed(1)}dB`)}
        {knob(`r${band}`, 'Ratio', (v) => `${v.toFixed(1)}:1`)}
        {knob(`a${band}`, 'Attack', (v) => `${v.toFixed(1)}ms`)}
        {knob(`rl${band}`, 'Release', (v) => `${Math.round(v)}ms`)}
        {knob(`g${band}`, 'Gain', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}dB`)}
        {knob('output', 'Output', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}dB`)}
      </div>
    </div>
  );
}

function Steps({ label, options, value, onPick }) {
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-mute">
      <span className="w-14">{label}</span>
      <div className="flex overflow-hidden rounded border border-line" role="group" aria-label={label}>
        {options.map((o, i) => (
          <button key={o} type="button" aria-pressed={Math.round(value) === i} onClick={() => onPick(i)} className={`px-1.5 py-0.5 font-mono ${Math.round(value) === i ? 'bg-teal/20 text-teal' : 'hover:bg-raised hover:text-text'}`}>{o}</button>
        ))}
      </div>
    </div>
  );
}

export function MixGlueEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnob(def, p, set, snapshot);
  const cv = useRef(null);
  const needle = useRef(0);
  const pick = (id) => (i) => set((q) => (q.params = { ...(q.params || {}), [id]: i }), { record: true });
  useMeterLoop(() => {
    const c = cv.current;
    if (!c) return;
    const pr = probesOf(inst);
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    const red = pr?.meter?.reductionDb ?? 0;
    needle.current += (Math.max(-20, red) - needle.current) * 0.35; // a needle has a little weight
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h - 10, R = h - 26;
    const ang = (dB) => Math.PI + (Math.PI * (20 + dB)) / 20 * 0.999; // 0 dB on the right, -20 on the left
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, R, Math.PI, 2 * Math.PI); g.stroke();
    g.font = '10px sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.6)';
    for (const d of [0, -2, -4, -6, -10, -14, -20]) {
      const a = ang(d);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6)); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
      g.fillText(String(d), cx + Math.cos(a) * (R + 10) - 6, cy + Math.sin(a) * (R + 10) + 3);
    }
    const a = ang(needle.current);
    g.strokeStyle = getComputedStyle(c).getPropertyValue('--color-teal') || '#fff';
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4)); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText('GAIN REDUCTION dB', cx - 50, cy - 12);
    c.dataset.reduction = red.toFixed(1);
  }, [inst.id]);
  return (
    <div className="space-y-2" data-native-editor="mix-glue">
      <div className="flex flex-wrap items-start gap-3">
        <canvas ref={cv} width={260} height={140} className="rounded-md border border-line bg-ink" aria-label="Gain reduction needle" />
        <div className="space-y-1.5">
          <Steps label="Ratio" options={GLUE_RATIOS.map((r) => `${r}:1`)} value={p.ratio} onPick={pick('ratio')} />
          <Steps label="Attack" options={GLUE_ATTACKS.map((a) => `${a}`)} value={p.attack} onPick={pick('attack')} />
          <Steps label="Release" options={GLUE_RELEASES.map((r) => (r === 'Auto' ? 'Auto' : `${r}`))} value={p.release} onPick={pick('release')} />
          <p className="text-[10px] text-dim">Attack in ms, release in seconds. Auto lets go quickly after a hit and slowly after a long loud passage.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        {knob('threshold', 'Threshold', (v) => `${v.toFixed(1)}dB`)}
        {knob('makeup', 'Makeup', (v) => `${v.toFixed(1)}dB`)}
        {knob('sidechain', 'Sidechain HPF', (v) => (v < 1 ? 'off' : `${Math.round(v)}Hz`))}
      </div>
      <p className="text-[11px] text-dim">Put Mix Glue on a group of sounds (a backing-vocal track, the drums) to make them move as one. Use the plugin&apos;s Mix knob for parallel compression.</p>
    </div>
  );
}

export function VelvetLevelEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnob(def, p, set, snapshot);
  const svg = useRef(null);
  const dot = useRef(null);
  const label = useRef(null);
  const W = 220, H = 220, LO = -60;
  const x = (d) => ((d - LO) / -LO) * W;
  const y = (d) => H - ((d - LO) / -LO) * H;
  const curve = [];
  for (let i = 0; i <= 60; i++) { const inDb = LO + i; curve.push([inDb, inDb + velvetReduction(inDb - p.threshold, p.curve) + p.output]); }
  useMeterLoop(() => {
    const pr = probesOf(inst);
    if (!pr?.inMeter || !dot.current) return;
    const buf = (pr._buf ||= new Float32Array(pr.inMeter.fftSize));
    const inDb = Math.max(LO, levelDb(pr.inMeter, buf));
    const red = pr.meter.reductionDb;
    dot.current.setAttribute('cx', x(inDb));
    dot.current.setAttribute('cy', y(Math.max(LO, inDb + red + p.output)));
    if (label.current) { label.current.textContent = `${red.toFixed(1)} dB`; label.current.dataset.reduction = red.toFixed(1); }
  }, [inst.id, p.output]);
  return (
    <div className="space-y-2" data-native-editor="velvet-level">
      <div className="flex flex-wrap items-start gap-3">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="rounded-md border border-line bg-ink" aria-label="Velvet Level transfer curve">
          {[-48, -36, -24, -12].map((d) => <g key={d}><line x1={x(d)} x2={x(d)} y1={0} y2={H} stroke="rgba(255,255,255,0.06)" /><line x1={0} x2={W} y1={y(d)} y2={y(d)} stroke="rgba(255,255,255,0.06)" /></g>)}
          <line x1={0} y1={H} x2={W} y2={0} stroke="rgba(255,255,255,0.18)" strokeDasharray="3 3" />
          <line x1={x(p.threshold)} x2={x(p.threshold)} y1={0} y2={H} stroke="var(--color-amber)" strokeDasharray="4 3" opacity="0.7" />
          <path d={curve.map(([i, o], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(Math.max(LO, Math.min(0, o))).toFixed(1)}`).join(' ')} fill="none" stroke="var(--color-text)" strokeWidth="2" data-velvet-curve="" />
          <circle ref={dot} r="5" cx={-10} cy={-10} fill="var(--color-teal)" />
          <text x={4} y={12} fontSize="10" fill="rgba(255,255,255,0.62)">out</text>
          <text x={W - 18} y={H - 4} fontSize="10" fill="rgba(255,255,255,0.62)">in</text>
        </svg>
        <div className="space-y-1">
          <div className="rounded-md border border-line bg-ink px-3 py-2 text-center">
            <div className="text-[10px] uppercase tracking-wider text-dim">Levelling</div>
            <div ref={label} className="font-mono text-lg text-text">0.0 dB</div>
          </div>
          <p className="max-w-[200px] text-[11px] text-dim">The line bends more the further past the threshold (amber) you go: gentle at first, firm when pushed. The dot is the sound right now. After a long loud phrase it lets go slowly.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        {knob('threshold', 'Threshold', (v) => `${v.toFixed(1)}dB`)}
        {knob('curve', 'Softness', (v) => v.toFixed(1))}
        {knob('attack', 'Attack', (v) => `${Math.round(v)}ms`)}
        {knob('release', 'Recovery', (v) => `${v.toFixed(1)}s`)}
        {knob('drive', 'Drive', (v) => `${Math.round(v * 100)}%`)}
        {knob('output', 'Output', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}dB`)}
      </div>
    </div>
  );
}
