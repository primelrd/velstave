// Pictures for every classic Velstave effect, each drawn from (and moving) the
// effect's real parameters: Phone Voice as a radio receiver whose glowing band
// is the frequencies that get through; Underwater as a pool where the sound
// source sinks deeper (deeper = more muffled, more wobble); Slowed + Reverb as
// a turntable showing speed, the pitch change in semitones and the reverb tail.
// Plain SVG, redrawn only when a setting changes: nothing runs per frame.
import { useRef } from 'react';
import { templatePresets } from '../audio/factoryPresets.js';

const val = (inst, p) => Math.min(p.max, Math.max(p.min, inst.params?.[p.id] ?? p.default));
const byId = (inst) => Object.fromEntries(inst.def.params.map((p) => [p.id, { ...p, v: val(inst, p) }]));
const dragOn = (ref, onMove, snapshot) => (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  snapshot?.();
  const at = (ev) => { const r = ref.current.getBoundingClientRect(); onMove(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); };
  at(e);
  const up = () => { window.removeEventListener('pointermove', at); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', at);
  window.addEventListener('pointerup', up);
};
const Modes = ({ inst, set, label }) => {
  const presets = templatePresets(inst.def.name);
  const names = Object.keys(presets);
  if (!names.length) return null;
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {names.map((n) => (
        <button key={n} type="button" aria-pressed={inst.preset === n} onClick={() => set((q) => { q.params = { ...(q.params || {}), ...presets[n] }; q.preset = n; }, { record: true })}
          className={`rounded border px-1.5 py-0.5 text-xs ${inst.preset === n ? 'border-sky-400 bg-sky-400/15 text-text' : 'border-line text-mute hover:text-text'}`}>{n}</button>
      ))}
    </div>
  );
};

// ---------------- Phone Voice: a radio receiver ----------------
function PhoneRadio({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 110, fx = (f) => 20 + (Math.log10(f / 100) / Math.log10(10000 / 100)) * (W - 40);
  const fromX = (x) => 100 * 10 ** (((x * W - 20) / (W - 40)) * 2);
  const lo = fx(p.lowcut.v), hi = fx(p.highcut.v);
  // drag the band: the nearer edge follows the mouse
  const onDown = dragOn(ref, (x) => {
    const f = fromX(x);
    const lowSide = Math.abs(x * W - lo) < Math.abs(x * W - hi);
    set((q) => { q.params = { ...(q.params || {}), ...(lowSide ? { lowcut: Math.round(Math.min(p.lowcut.max, Math.max(p.lowcut.min, f))) } : { highcut: Math.round(Math.min(p.highcut.max, Math.max(p.highcut.min, f))) }) }; q.preset = null; }, { record: false });
  }, snapshot);
  const grit = p.grit.v, crush = p.crush.v;
  return (
    <div className="space-y-1.5" data-template-visual="phone-voice">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-ew-resize rounded-lg border border-line" style={{ background: 'linear-gradient(#2a2117, #17120c)' }} onPointerDown={onDown} aria-label="Radio band: drag its edges to choose which frequencies get through">
        {[100, 300, 1000, 3000, 10000].map((f) => <g key={f}><line x1={fx(f)} x2={fx(f)} y1={18} y2={H - 26} stroke="rgba(255,230,180,0.18)" /><text x={fx(f)} y={H - 12} fontSize="10" textAnchor="middle" fill="rgba(255,230,180,0.75)">{f >= 1000 ? `${f / 1000}k` : f}</text></g>)}
        <rect x={lo} y={22} width={Math.max(2, hi - lo)} height={H - 52} rx={4} fill="rgba(255,190,90,0.28)" stroke="rgba(255,200,110,0.9)" />
        {/* the static the grit and crush add, drawn as noise ticks */}
        {Array.from({ length: Math.round(grit * 24 + crush * 16) }, (_, i) => <line key={i} x1={lo + ((i * 37) % Math.max(4, hi - lo))} x2={lo + ((i * 37) % Math.max(4, hi - lo))} y1={30 + ((i * 13) % 30)} y2={36 + ((i * 13) % 30)} stroke="rgba(255,230,190,0.55)" />)}
        <line x1={(lo + hi) / 2} x2={(lo + hi) / 2} y1={14} y2={H - 26} stroke="#ff5a3c" strokeWidth="2" />
        <text data-band="" x={10} y={13} fontSize="10" fill="rgba(255,230,180,0.8)">{`${Math.round(p.lowcut.v)} Hz – ${(p.highcut.v / 1000).toFixed(1)} kHz`}</text>
      </svg>
      <Modes inst={inst} set={set} label="Radio type" />
    </div>
  );
}

// ---------------- Underwater: how deep the sound is ----------------
function UnderwaterScene({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 140, surface = 24;
  const y = surface + p.depth.v * (H - surface - 18);
  const x = 40 + p.motion.v * (W - 80);
  const onDown = dragOn(ref, (fx, fy) => set((q) => { q.params = { ...(q.params || {}), depth: Math.round(Math.min(1, Math.max(0, (fy * H - surface) / (H - surface - 18))) * 100) / 100, motion: Math.round(Math.min(1, Math.max(0, (fx * W - 40) / (W - 80))) * 100) / 100 }; q.preset = null; }, { record: false }), snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="underwater">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-grab rounded-lg border border-line" onPointerDown={onDown} aria-label="Drag the sound down to sink it deeper (more muffled) and sideways for more water movement">
        <defs><linearGradient id="uw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6ec6e8" /><stop offset="0.2" stopColor="#1d6f96" /><stop offset="1" stopColor="#04182a" /></linearGradient></defs>
        <rect width={W} height={H} fill="url(#uw)" />
        <rect width={W} height={surface} fill="#bfe9f7" opacity="0.5" />
        <path d={`M0 ${surface} ${Array.from({ length: 22 }, (_, i) => `Q ${i * 20 + 10} ${surface - 4 - p.motion.v * 4} ${i * 20 + 20} ${surface}`).join(' ')}`} fill="none" stroke="#e8f8ff" strokeWidth="1.5" />
        {[0.25, 0.5, 0.75].map((d) => <text key={d} x={W - 6} y={surface + d * (H - surface - 18) + 4} fontSize="10" textAnchor="end" fill="rgba(220,245,255,0.7)">{d === 0.25 ? 'shallow' : d === 0.5 ? 'deep' : 'deeper'}</text>)}
        {/* bubbles rising from the source */}
        {[0, 1, 2].map((i) => <circle key={i} cx={x + (i - 1) * 6} cy={Math.max(surface + 4, y - 14 - i * 12)} r={2 + i} fill="none" stroke="rgba(230,250,255,0.7)" />)}
        <circle cx={x} cy={y} r={9} fill="#ffd166" stroke="#fff" strokeWidth="2" data-underwater-source={`${p.depth.v},${p.motion.v}`} />
        <text x={8} y={H - 6} fontSize="10" fill="rgba(220,245,255,0.85)">{`depth ${Math.round(p.depth.v * 100)}% · movement ${Math.round(p.motion.v * 100)}%`}</text>
      </svg>
      <Modes inst={inst} set={set} label="Underwater depth" />
    </div>
  );
}

// ---------------- Slowed + Reverb: speed, pitch, tail ----------------
function SlowedTurntable({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 130;
  const speed = p.slow.v, semis = 12 * Math.log2(speed);
  const onDown = dragOn(ref, (fx) => set((q) => { q.params = { ...(q.params || {}), slow: Math.round((p.slow.min + fx * (p.slow.max - p.slow.min)) * 100) / 100 }; q.preset = null; }, { record: false }), snapshot);
  const sx = 30 + ((speed - p.slow.min) / (p.slow.max - p.slow.min)) * (W - 60);
  const tail = p.size.v, wet = p.mix.v;
  return (
    <div className="space-y-1.5" data-template-visual="slowed-reverb">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-ew-resize rounded-lg border border-line bg-ink" onPointerDown={onDown} aria-label="Drag left to slow down (lower), right to speed up (higher)">
        {/* the record: a slower record turns less per second */}
        <circle cx={60} cy={52} r={36} fill="#111" stroke="rgba(255,255,255,0.25)" />
        {[28, 20, 12].map((r) => <circle key={r} cx={60} cy={52} r={r} fill="none" stroke="rgba(255,255,255,0.08)" />)}
        <circle cx={60} cy={52} r={7} fill="var(--color-sky-400)" />
        <line x1={60} y1={52} x2={60 + 34 * Math.cos(speed * 2.2)} y2={52 - 34 * Math.sin(speed * 2.2)} stroke="var(--color-sky-400)" strokeWidth="2" />
        <text x={110} y={34} fontSize="13" fontWeight="600" fill="var(--color-text)">{`${Math.round(speed * 100)}% speed`}</text>
        <text x={110} y={52} fontSize="12" fill="var(--color-text)">{`${semis >= 0 ? '+' : ''}${semis.toFixed(1)} semitones`}</text>
        <text x={110} y={70} fontSize="11" fill="var(--color-mute)">{speed < 1 ? 'slowed: lower and darker' : speed > 1 ? 'nightcore: higher and brighter' : 'original speed'}</text>
        {/* reverb tail: how long and how loud */}
        <path d={`M270 70 ${Array.from({ length: 24 }, (_, i) => `L ${270 + i * 6} ${70 - 40 * wet * Math.exp(-i / (3 + tail * 18))}`).join(' ')} L ${270 + 23 * 6} 70 Z`} fill="var(--color-sky-400)" opacity="0.35" />
        <text x={270} y={84} fontSize="10" fill="var(--color-mute)">{`reverb ${Math.round(tail * 100)}% · mix ${Math.round(wet * 100)}%`}</text>
        {/* the speed slider */}
        <line x1={30} x2={W - 30} y1={108} y2={108} stroke="var(--color-line)" strokeWidth="4" strokeLinecap="round" />
        <line x1={30 + ((1 - p.slow.min) / (p.slow.max - p.slow.min)) * (W - 60)} x2={30 + ((1 - p.slow.min) / (p.slow.max - p.slow.min)) * (W - 60)} y1={100} y2={116} stroke="var(--color-mute)" />
        <circle cx={sx} cy={108} r={8} fill="var(--color-sky-400)" data-slowed-speed={speed} />
        <text x={30} y={126} fontSize="10" fill="var(--color-mute)">slower</text>
        <text x={W - 30} y={126} fontSize="10" textAnchor="end" fill="var(--color-mute)">faster</text>
      </svg>
      <Modes inst={inst} set={set} label="Slowed + Reverb style" />
    </div>
  );
}


// ---------------- shared: a drag surface that sets one or two parameters ----------------
const setParams = (set, patch) => set((q) => { q.params = { ...(q.params || {}), ...patch }; q.preset = null; }, { record: false });
const round = (v, step = 0.01) => Math.round(v / step) * step;
const lerp = (p, f) => p.min + f * (p.max - p.min);
const frac = (p) => (p.v - p.min) / (p.max - p.min || 1);

// ---------------- Vocal Tuning: the scale on a keyboard and how hard notes are pulled ----------------
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALE_STEPS = [null, [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]];
function TuningKeys({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const root = Math.round(p.root.v), scale = Math.round(p.scale.v);
  const inScale = (k) => !SCALE_STEPS[scale] || SCALE_STEPS[scale].includes((k - root + 12) % 12);
  const W = 420, H = 120, kw = W / 12;
  // the correction curve: how far a 50-cent-flat note has been pulled after t seconds
  const speed = p.speed.v, amount = p.amount.v;
  const curve = Array.from({ length: 60 }, (_, i) => { const t = i / 59; const k = 1 - Math.exp(-t * (0.5 + speed * 40)); return `${i ? 'L' : 'M'}${250 + t * 160},${108 - 46 * amount * k}`; }).join(' ');
  const onCurve = dragOn(ref, (fx, fy) => { if (fx * W < 250) return; setParams(set, { amount: round(Math.min(1, Math.max(0, (108 - fy * H) / 46))), speed: round(Math.min(1, Math.max(0.01, ((fx * W - 250) / 160)))) }); }, snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="vocal-tuning">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] rounded-lg border border-line bg-ink" onPointerDown={onCurve} aria-label="Notes of the scale (click a key for the root) and the correction curve (drag it: up = stronger, right = faster)">
        {KEYS.map((k, i) => {
          const black = k.includes('#');
          return (
            <g key={k} onPointerDown={(e) => { e.stopPropagation(); snapshot?.(); setParams(set, { root: i }); }} style={{ cursor: 'pointer' }}>
              <rect x={i * (240 / 12)} y={8} width={240 / 12 - 2} height={70} rx={3} fill={i === root ? 'var(--color-sky-400)' : inScale(i) ? (black ? '#55555f' : '#e8e8ee') : (black ? '#1b1b20' : '#5a5a62')} />
              <text x={i * (240 / 12) + (240 / 24) - 1} y={92} fontSize="10" textAnchor="middle" fill={inScale(i) ? 'var(--color-text)' : 'var(--color-dim)'}>{k}</text>
            </g>
          );
        })}
        <line x1={250} x2={410} y1={108} y2={108} stroke="var(--color-line)" />
        <line x1={250} x2={410} y1={62} y2={62} stroke="var(--color-line)" strokeDasharray="3 3" />
        <path d={curve} fill="none" stroke="var(--color-sky-400)" strokeWidth="2" />
        <text x={250} y={20} fontSize="10" fill="var(--color-mute)">{`pull ${Math.round(amount * 100)}% · response ${Math.round(speed * 100)}%`}</text>
        <text x={8} y={112} fontSize="10" fill="var(--color-mute)" data-tuning-root={`${KEYS[root]} ${['chromatic', 'major', 'minor'][scale]}`}>{`${KEYS[root]} ${['chromatic', 'major', 'minor'][scale]}`}</text>
      </svg>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Scale">
        {['Chromatic', 'Major', 'Minor'].map((n, i) => <button key={n} type="button" aria-pressed={scale === i} onClick={() => { snapshot?.(); setParams(set, { scale: i }); }} className={`rounded border px-1.5 py-0.5 text-xs ${scale === i ? 'border-sky-400 bg-sky-400/15 text-text' : 'border-line text-mute hover:text-text'}`}>{n}</button>)}
      </div>
      <Modes inst={inst} set={set} label="Tuning style" />
    </div>
  );
}

// ---------------- Chorus / Doubler: the copy's delay swaying around the original ----------------
function DoublerLanes({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 110, msX = (ms) => 20 + (ms / 60) * (W - 40);
  const path = Array.from({ length: 80 }, (_, i) => { const t = (i / 79) * 2; const ms = p.delay.v + p.depth.v * Math.sin(2 * Math.PI * p.rate.v * t); return `${i ? 'L' : 'M'}${msX(ms)},${18 + (i / 79) * 70}`; }).join(' ');
  const onDown = dragOn(ref, (fx, fy) => setParams(set, { delay: round(Math.min(p.delay.max, Math.max(p.delay.min, ((fx * W - 20) / (W - 40)) * 60)), 0.5), depth: round(Math.min(p.depth.max, Math.max(0, (1 - fy) * p.depth.max)), 0.1) }), snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="chorus-doubler">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-crosshair rounded-lg border border-line bg-ink" onPointerDown={onDown} aria-label="Where the copy sits behind the original over two seconds: drag sideways for delay, up for more sway">
        {[0, 10, 20, 30, 40, 50, 60].map((ms) => <g key={ms}><line x1={msX(ms)} x2={msX(ms)} y1={14} y2={92} stroke="rgba(255,255,255,0.07)" /><text x={msX(ms)} y={104} fontSize="10" textAnchor="middle" fill="var(--color-dim)">{ms} ms</text></g>)}
        <line x1={msX(0)} x2={msX(0)} y1={14} y2={92} stroke="var(--color-text)" strokeWidth="2" />
        <text x={msX(0) + 4} y={12} fontSize="10" fill="var(--color-mute)">original</text>
        <path d={path} fill="none" stroke="var(--color-sky-400)" strokeWidth="2" opacity={0.4 + 0.6 * p.mix.v} />
        <text x={W - 20} y={12} fontSize="10" textAnchor="end" fill="var(--color-text)" data-doubler={`${p.delay.v},${p.depth.v}`}>{`copy ${p.delay.v.toFixed(1)} ms ± ${p.depth.v.toFixed(1)} · ${p.rate.v.toFixed(2)} Hz`}</text>
      </svg>
      <Modes inst={inst} set={set} label="Doubler style" />
    </div>
  );
}

// ---------------- 8D Spatial Orbit: the path around the head ----------------
function OrbitView({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const S = 150, c = S / 2, rMax = 60;
  const r = 12 + p.depth.v * (rMax - 12);
  const onDown = dragOn(ref, (fx, fy) => { const dx = fx * S - c, dy = fy * S - c; setParams(set, { depth: round(Math.min(1, Math.max(0, (Math.hypot(dx, dy) - 12) / (rMax - 12)))) }); }, snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="spatial-orbit">
      <div className="flex items-center gap-3">
        <svg ref={ref} viewBox={`0 0 ${S} ${S}`} width={S} height={S} className="shrink-0 cursor-crosshair rounded-lg border border-line bg-ink" onPointerDown={onDown} aria-label="The orbit around your head: drag outwards for a wider orbit">
          <circle cx={c} cy={c} r={r} fill="none" stroke="var(--color-sky-400)" strokeWidth="2" strokeDasharray="4 4" />
          <circle cx={c} cy={c} r={10} fill="rgba(255,255,255,0.25)" />
          <path d={`M${c - 4},${c - 6} L${c},${c - 14} L${c + 4},${c - 6}`} fill="rgba(255,255,255,0.6)" />
          <circle cx={c + r} cy={c} r={6} fill="var(--color-sky-400)" data-orbit-depth={p.depth.v} />
          <path d={`M${c + r * Math.cos(-0.5)},${c + r * Math.sin(-0.5)} A ${r} ${r} 0 0 0 ${c + r * Math.cos(-1.1)},${c + r * Math.sin(-1.1)}`} fill="none" stroke="var(--color-sky-400)" strokeWidth="3" />
        </svg>
        <div className="space-y-1 text-xs text-mute">
          <div className="text-sm font-semibold text-text">{`one orbit every ${(1 / p.rate.v).toFixed(1)} s`}</div>
          <div>{`width ${Math.round(p.depth.v * 100)}% · mix ${Math.round(p.mix.v * 100)}%`}</div>
          <div>Best on headphones.</div>
        </div>
      </div>
      <Modes inst={inst} set={set} label="Orbit style" />
    </div>
  );
}

// ---------------- Walkie-Talkie: a handset with signal and squelch ----------------
function WalkieTalkie({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 100;
  const onDown = dragOn(ref, (fx, fy) => { if (fx * W < 150) return; const f = Math.min(1, Math.max(0, (fx * W - 170) / 230)); if (fy < 0.5) setParams(set, { grit: round(f) }); else setParams(set, { squelch: round(f * 0.1, 0.001) }); }, snapshot);
  const bars = 5 - Math.round(p.grit.v * 4);
  return (
    <div className="space-y-1.5" data-template-visual="walkie-talkie">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] rounded-lg border border-line" style={{ background: 'linear-gradient(#1d2318, #10130d)' }} onPointerDown={onDown} aria-label="Drag the top bar for radio grit, the bottom bar for squelch (how loud you must be to get through)">
        <rect x={20} y={14} width={70} height={76} rx={10} fill="#2b3324" stroke="#7d8f6a" />
        <line x1={40} y1={14} x2={40} y2={0} stroke="#7d8f6a" strokeWidth="4" />
        {Array.from({ length: 5 }, (_, i) => <rect key={i} x={30 + i * 11} y={70 - i * 8} width={8} height={10 + i * 8} fill={i < bars ? '#b6e36b' : '#3a4430'} />)}
        <text x={170} y={26} fontSize="10" fill="#c9dbb0">grit</text>
        <rect x={170} y={30} width={230} height={10} rx={5} fill="#3a4430" />
        <rect x={170} y={30} width={230 * p.grit.v} height={10} rx={5} fill="#e9c46a" data-grit={p.grit.v} />
        <text x={170} y={66} fontSize="10" fill="#c9dbb0">squelch</text>
        <rect x={170} y={70} width={230} height={10} rx={5} fill="#3a4430" />
        <rect x={170} y={70} width={230 * (p.squelch.v / 0.1)} height={10} rx={5} fill="#b6e36b" />
      </svg>
      <Modes inst={inst} set={set} label="Radio style" />
    </div>
  );
}

// ---------------- Stereo Widening: the stereo image between the speakers ----------------
function WideningField({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 110, c = W / 2;
  const half = (p.width.v / 2) * 170;
  const onDown = dragOn(ref, (fx) => setParams(set, { width: round(Math.min(2, Math.max(0, (Math.abs(fx * W - c) / 170) * 2))) }), snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="stereo-widening">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-ew-resize rounded-lg border border-line bg-ink" onPointerDown={onDown} aria-label="Drag outwards to widen the stereo image, inwards to narrow it">
        <rect x={14} y={30} width={22} height={34} rx={4} fill="#444" /><rect x={W - 36} y={30} width={22} height={34} rx={4} fill="#444" />
        <ellipse cx={c} cy={50} rx={Math.max(4, half)} ry={20 + p.mono.v * 10} fill="var(--color-sky-400)" opacity="0.3" stroke="var(--color-sky-400)" data-width={p.width.v} />
        <line x1={c} x2={c} y1={22} y2={80} stroke="rgba(255,255,255,0.25)" strokeDasharray="3 3" />
        <text x={c} y={100} fontSize="10" textAnchor="middle" fill="var(--color-mute)">{p.width.v < 0.05 ? 'mono' : p.width.v > 1.05 ? `wider than the original (${Math.round(p.width.v * 100)}%)` : `${Math.round(p.width.v * 100)}% of the original width`}</text>
        <text x={8} y={14} fontSize="10" fill="var(--color-dim)">{`spread of the middle ${Math.round(p.mono.v * 100)}% · still mono-safe`}</text>
      </svg>
      <Modes inst={inst} set={set} label="Width style" />
    </div>
  );
}

// ---------------- Bass Enhancement: the boosted low band and the harmonics it adds ----------------
function BassHarmonics({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 120, fx = (f) => 20 + (Math.log10(f / 30) / Math.log10(1200 / 30)) * (W - 40);
  const f0 = p.frequency.v;
  const onDown = dragOn(ref, (x, y) => { const f = 30 * 10 ** (((x * W - 20) / (W - 40)) * Math.log10(1200 / 30)); setParams(set, { frequency: Math.round(Math.min(250, Math.max(50, f))), amount: round(Math.min(1, Math.max(0, (100 - y * H) / 80))) }); }, snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="bass-enhancement">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-crosshair rounded-lg border border-line bg-ink" onPointerDown={onDown} aria-label="Drag the low bump: sideways for the bass cutoff, up for more bass">
        {[50, 100, 250, 500, 1000].map((f) => <g key={f}><line x1={fx(f)} x2={fx(f)} y1={10} y2={100} stroke="rgba(255,255,255,0.07)" /><text x={fx(f)} y={114} fontSize="10" textAnchor="middle" fill="var(--color-dim)">{f}</text></g>)}
        <path d={`M20,100 L20,${100 - 80 * p.amount.v} Q ${fx(f0)},${100 - 80 * p.amount.v} ${fx(f0 * 1.6)},100 Z`} fill="var(--color-sky-400)" opacity="0.35" data-bass={`${f0},${p.amount.v}`} />
        {[2, 3, 4, 5].map((h) => <rect key={h} x={fx(f0 * h) - 3} y={100 - 70 * p.harmonics.v / h} width={6} height={70 * p.harmonics.v / h} fill="#f59e0b" />)}
        <text x={W - 20} y={20} fontSize="10" textAnchor="end" fill="var(--color-text)">{`below ${Math.round(f0)} Hz +${Math.round(p.amount.v * 100)}% · harmonics ${Math.round(p.harmonics.v * 100)}%`}</text>
      </svg>
      <Modes inst={inst} set={set} label="Bass style" />
    </div>
  );
}

// ---------------- Empty Big Room: the room's size and how its tail fades ----------------
function BigRoom({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const W = 420, H = 120;
  const rw = 40 + p.size.v * 140, rh = 30 + p.size.v * 70;
  const tail = Array.from({ length: 40 }, (_, i) => `${i ? 'L' : 'M'}${240 + i * 4.3},${100 - 80 * p.mix.v * Math.exp(-i / (2 + p.decay.v * 30))}`).join(' ');
  const onDown = dragOn(ref, (x, y) => { if (x * W < 230) setParams(set, { size: round(Math.min(1, Math.max(0, ((x * W - 20) - 40) / 140))) }); else setParams(set, { decay: round(Math.min(1, Math.max(0, (x * W - 240) / 172))), damping: round(Math.min(1, Math.max(0, y))) }); }, snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="big-room">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] cursor-crosshair rounded-lg border border-line bg-ink" onPointerDown={onDown} aria-label="Left: drag to resize the room. Right: drag the tail longer, lower for a darker tail">
        <rect x={20} y={110 - rh} width={rw} height={rh} fill="none" stroke="var(--color-sky-400)" strokeWidth="2" data-room-size={p.size.v} />
        <circle cx={20 + rw * 0.3} cy={110 - rh * 0.35} r={4} fill="var(--color-text)" />
        {[1, 2, 3].map((k) => <circle key={k} cx={20 + rw * 0.3} cy={110 - rh * 0.35} r={k * rw * 0.18} fill="none" stroke="var(--color-sky-400)" opacity={0.5 / k} />)}
        <path d={tail} fill="none" stroke={`hsl(200 70% ${70 - p.damping.v * 35}%)`} strokeWidth="2" />
        <text x={240} y={16} fontSize="10" fill="var(--color-text)">{`size ${Math.round(p.size.v * 100)}% · tail ${Math.round(p.decay.v * 100)}% · ${p.damping.v > 0.5 ? 'dark' : 'bright'} walls`}</text>
      </svg>
      <Modes inst={inst} set={set} label="Room style" />
    </div>
  );
}

// ---------------- Party Bathroom: the party through the wall ----------------
function PartyWall({ inst, set, snapshot }) {
  const p = byId(inst);
  const W = 420, H = 120;
  // 1.3.6: no generated crowd or party bed any more; only your audio goes through the wall. The
  // controls are the card's knobs below (this picture used to repeat them as sliders).
  return (
    <div className="space-y-1.5" data-template-visual="party-bathroom">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[420px] rounded-lg border border-line" style={{ background: '#15141b' }} aria-label="Your music through the wall: how thick the wall is, how much bass gets through, how much the tiles echo">
        {Array.from({ length: Math.round(4 + p.tile.v * 10) }, (_, i) => <rect key={i} x={240 + (i % 5) * 34} y={10 + Math.floor(i / 5) * 34} width={30} height={30} fill="none" stroke="rgba(200,220,255,0.3)" />)}
        <rect x={200} y={0} width={10 + p.muffle.v * 26} height={H} fill="#6b5a4a" data-wall={p.muffle.v} />
        {[0, 1, 2].map((k) => <circle key={k} cx={100} cy={40} r={10 + k * 12 * p.thump.v} fill="none" stroke="#f59e0b" opacity={0.7 - k * 0.2} />)}
      </svg>
      <Modes inst={inst} set={set} label="Room style" />
    </div>
  );
}

// ---------------- Vinyl / Lo-Fi Cassette: a record with wobble, crackle and warmth ----------------
function VinylRecord({ inst, set, snapshot }) {
  const p = byId(inst);
  const ref = useRef(null);
  const S = 130, c = S / 2;
  const groove = (r) => Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * 2 * Math.PI; const rr = r + Math.sin(a * 3) * p.wow.v * 3; return `${i ? 'L' : 'M'}${c + rr * Math.cos(a)},${c + rr * Math.sin(a)}`; }).join(' ');
  const onDown = dragOn(ref, (x, y) => setParams(set, { wow: round(Math.min(1, Math.max(0, x))), crackle: round(Math.min(1, Math.max(0, 1 - y))) }), snapshot);
  return (
    <div className="space-y-1.5" data-template-visual="vinyl">
      <div className="flex items-center gap-3">
        <svg ref={ref} viewBox={`0 0 ${S} ${S}`} width={S} height={S} className="shrink-0 cursor-crosshair rounded-lg border border-line" style={{ background: `hsl(30 ${30 + p.warmth.v * 40}% ${10 + p.warmth.v * 6}%)` }} onPointerDown={onDown} aria-label="Drag right for more wow and flutter, up for more crackle">
          <circle cx={c} cy={c} r={58} fill="#111" />
          {[52, 44, 36, 28].map((r) => <path key={r} d={groove(r)} fill="none" stroke="rgba(255,255,255,0.12)" />)}
          <circle cx={c} cy={c} r={14} fill={`hsl(25 ${50 + p.warmth.v * 40}% 45%)`} />
          {Array.from({ length: Math.round(p.crackle.v * 30) }, (_, i) => <circle key={i} cx={c + Math.cos(i * 2.4) * (20 + (i * 7) % 36)} cy={c + Math.sin(i * 2.4) * (20 + (i * 7) % 36)} r={0.9} fill="#fff" />)}
        </svg>
        <div className="space-y-1 text-xs text-mute" data-vinyl={`${p.wow.v},${p.crackle.v}`}>
          <div>{`wow & flutter ${Math.round(p.wow.v * 100)}%`}</div>
          <div>{`crackle ${Math.round(p.crackle.v * 100)}%`}</div>
          <div>{`warmth ${Math.round(p.warmth.v * 100)}%`}</div>
        </div>
      </div>
      <Modes inst={inst} set={set} label="Record style" />
    </div>
  );
}

const VISUALS = { 'Phone Voice': PhoneRadio, Underwater: UnderwaterScene, 'Slowed + Reverb': SlowedTurntable, 'Vocal Tuning': TuningKeys, 'Chorus / Doubler': DoublerLanes, '8D Spatial Orbit': OrbitView, 'Walkie-Talkie': WalkieTalkie, 'Stereo Widening': WideningField, 'Bass Enhancement': BassHarmonics, 'Empty Big Room': BigRoom, 'Party Bathroom': PartyWall, 'Vinyl / Lo-Fi Cassette': VinylRecord };
/** The picture for a classic effect, or null when it has none. */
export function TemplateVisual({ inst, set, snapshot }) {
  const V = inst.kind === 'custom' ? VISUALS[inst.def?.name] : null;
  if (!V || !inst.def.params?.length) return null;
  return <div className="mb-2"><V inst={inst} set={set} snapshot={snapshot} /></div>;
}
