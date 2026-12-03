// Editors for the effect collection. Each picture is the effect's own maths
// or its live report: the reverb's room and reflection paths, the delay's
// repeats, the LFO and where it is now, the shaper's transfer curve, the stereo
// field, the gate's and limiter's levels, the loudness readings.
import { useRef } from 'react';
import { engine } from '../audio/AudioEngine.js';
import { earlyReflections, shapeSample } from '../audio/fxWorklets.js';
import { Knob } from './controls.jsx';
import { useMeterLoop } from './meterLoop.js';

const withDefaults = (def, inst) => ({ ...Object.fromEntries(def.params.map((x) => [x.id, x.default])), ...(inst.params || {}) });
const probes = (inst) => engine.pluginRuntime(inst.id)?.probes;
const accent = 'var(--color-teal)';

function Knobs({ def, p, set, snapshot, ids, fmt = {} }) {
  return (
    <div className="flex flex-wrap gap-3">
      {(ids || def.params.map((x) => x.id)).map((id) => {
        const d = def.params.find((x) => x.id === id);
        if (!d) return null;
        const f = fmt[id] || ((v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)));
        return <Knob key={id} label={d.name.replace(/ (ms|Hz|dB|s|%)$/, '')} value={p[id]} min={d.min} max={d.max} step={d.step} defaultValue={d.default} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [id]: v }))} format={f} />;
      })}
    </div>
  );
}
const setP = (set) => (patch, opts) => set((q) => (q.params = { ...(q.params || {}), ...patch }), opts);

// ---------------- reverb: the room seen from above ----------------
export function ReverbEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const kind = { 'room-reverb': 0, 'hall-reverb': 1, 'plate-reverb': 2 }[inst.nativeType];
  const W = 300, H = 200, pad = 14;
  const rw = W - pad * 2;
  const rh = kind === 2 ? rw * 0.5 : rw * 0.75 * (H - pad * 2) / (rw * 0.75) ;
  const box = { x: pad, y: pad, w: rw, h: Math.min(H - pad * 2, rh) };
  const X = (u) => box.x + u * box.w;
  const Y = (v) => box.y + v * box.h;
  const lis = { x: 0.5, y: 0.8 };
  const svg = useRef(null);
  const meter = useRef(null);
  const refl = earlyReflections(p.srcX, p.srcY, p.size, kind).filter((r) => r.ix !== undefined);
  // where the path to each image source crosses the room's wall (that's where the sound bounces)
  const hit = (r) => {
    const dx = r.ix - lis.x, dy = r.iy - lis.y;
    const ts = [dx < 0 ? -lis.x / dx : dx > 0 ? (1 - lis.x) / dx : Infinity, dy < 0 ? -lis.y / dy : dy > 0 ? (1 - lis.y) / dy : Infinity];
    const t = Math.min(...ts);
    return { x: lis.x + dx * t, y: lis.y + dy * t };
  };
  const drag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    snapshot();
    const b = svg.current.getBoundingClientRect();
    const move = (ev) => {
      const u = ((ev.clientX - b.left) / b.width * W - box.x) / box.w;
      const v = ((ev.clientY - b.top) / b.height * H - box.y) / box.h;
      setP(set)({ srcX: Math.round(Math.max(0.05, Math.min(0.95, u)) * 100) / 100, srcY: Math.round(Math.max(0.05, Math.min(0.95, v)) * 100) / 100 }, { record: false });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  useMeterLoop(() => {
    const live = probes(inst)?.live;
    if (meter.current) meter.current.style.width = `${Math.min(100, Math.max(0, (20 * Math.log10((live?.wet || 0) + 1e-9) + 60) / 60 * 100))}%`;
  }, [inst.id]);
  const dims = kind === 1 ? 18 + p.size * 30 : kind === 2 ? 2 + p.size * 3 : 4 + p.size * 14;
  // decay curve: RT60 seconds to fall 60 dB, after the pre-delay
  const T = Math.max(1, p.decay * 1.3 + p.predelay / 1000);
  const curve = Array.from({ length: 80 }, (_, i) => { const t = (i / 79) * T; const lvl = t < p.predelay / 1000 ? -60 : Math.max(-60, (-60 * (t - p.predelay / 1000)) / p.decay); return `${i ? 'L' : 'M'}${(i / 79) * 150},${(-lvl / 60) * 70 + 5}`; }).join(' ');
  return (
    <div className="space-y-2" data-native-editor={inst.nativeType}>
      <div className="flex flex-wrap gap-2">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="rounded-md border border-line bg-ink" style={{ touchAction: 'none' }} aria-label="Room">
          <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.35)" strokeWidth={kind === 2 ? 3 : 1.5} rx={kind === 2 ? 2 : 0} />
          {kind !== 2 && refl.map((r) => { const h = hit(r); return <polyline key={r.wall} points={`${X(p.srcX)},${Y(p.srcY)} ${X(h.x)},${Y(h.y)} ${X(lis.x)},${Y(lis.y)}`} fill="none" stroke={accent} strokeOpacity={Math.min(0.9, 0.25 + r.gain * p.early * 0.6)} strokeWidth="1" data-reflection={r.wall} />; })}
          {kind === 2 && Array.from({ length: 9 }, (_, i) => <line key={i} x1={box.x + 6} x2={box.x + box.w - 6} y1={box.y + ((i + 1) * box.h) / 10} y2={box.y + ((i + 1) * box.h) / 10} stroke="rgba(255,255,255,0.12)" />)}
          <line x1={X(p.srcX)} y1={Y(p.srcY)} x2={X(lis.x)} y2={Y(lis.y)} stroke="rgba(255,255,255,0.5)" strokeDasharray="2 3" />
          <circle cx={X(lis.x)} cy={Y(lis.y)} r="6" fill="var(--color-text)"><title>You (the listener)</title></circle>
          <circle role="slider" aria-label="Sound source position" aria-valuetext={`${Math.round(p.srcX * 100)}% across, ${Math.round(p.srcY * 100)}% deep`} tabIndex={0} cx={X(p.srcX)} cy={Y(p.srcY)} r="8" fill="var(--color-amber)" style={{ cursor: 'move' }} onPointerDown={drag}><title>The sound (drag it around the room)</title></circle>
          <text x={box.x + 4} y={box.y + box.h - 4} fontSize="10" fill="rgba(255,255,255,0.62)">{kind === 2 ? 'plate' : `${dims.toFixed(0)} m wide`}</text>
        </svg>
        <div className="space-y-1">
          <svg viewBox="0 0 150 80" width={150} height={80} className="rounded-md border border-line bg-ink" aria-label="Decay">
            <path d={curve} fill="none" stroke="var(--color-text)" strokeWidth="1.5" data-decay-curve="" />
            <text x={4} y={76} fontSize="10" fill="rgba(255,255,255,0.62)">{`-60 dB at ${(p.decay + p.predelay / 1000).toFixed(1)} s`}</text>
          </svg>
          <div className="h-1.5 w-[150px] overflow-hidden rounded bg-ink" role="meter" aria-label="Reverb level"><div ref={meter} className="h-full bg-teal" style={{ width: 0 }} /></div>
          <p className="w-[150px] text-[10px] text-dim">{kind === 2 ? 'A plate has no walls: the sound is dense from the start.' : 'Lines: the first reflections, from each wall to you. Drag the amber sound.'}</p>
        </div>
      </div>
      <Knobs def={def} p={p} set={set} snapshot={snapshot} ids={['size', 'decay', 'damping', 'predelay', 'diffusion', 'early', 'width', 'mix']} fmt={{ decay: (v) => `${v.toFixed(2)}s`, predelay: (v) => `${Math.round(v)}ms`, mix: (v) => `${Math.round(v * 100)}%` }} />
    </div>
  );
}

// ---------------- delay: the repeats on a timeline ----------------
export function DelayEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const W = 460, H = 120, SPAN = 2.5;
  const x = (s) => 10 + (s / SPAN) * (W - 20);
  const svg = useRef(null);
  const repeats = [];
  const tone = Math.max(0.15, Math.min(1, (p.highcut - 1000) / 12000));
  for (let n = 1; n < 30; n++) {
    const lvl = p.feedback ** (n - 1);
    if (lvl < 0.02) break;
    if (p.pingpong > 0.5) repeats.push({ t: (p.timeL / 1000) * n, side: n % 2 ? 'L' : 'R', lvl });
    else { repeats.push({ t: (p.timeL / 1000) * n, side: 'L', lvl }); repeats.push({ t: (p.timeR / 1000) * n, side: 'R', lvl }); }
  }
  const drag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    snapshot();
    const b = svg.current.getBoundingClientRect();
    const move = (ev) => {
      const t = (((ev.clientX - b.left) / b.width) * W - 10) / (W - 20) * SPAN * 1000;
      const fb = 1 - ((ev.clientY - b.top) / b.height * H - 10) / (H / 2 - 14);
      const ms = Math.round(Math.max(1, Math.min(2500, t)));
      setP(set)({ timeL: ms, ...(p.pingpong > 0.5 ? { timeR: ms } : {}), feedback: Math.round(Math.max(0, Math.min(0.95, fb)) * 100) / 100 }, { record: false });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const bpm = engine.project?.bpm || 120;
  const beat = 60000 / bpm;
  const sync = [['1/4', beat], ['1/8', beat / 2], ['1/8 dotted', beat * 0.75], ['1/16', beat / 4], ['1/4 triplet', (beat * 2) / 3]];
  return (
    <div className="space-y-2" data-native-editor={inst.nativeType}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-[460px] max-w-full rounded-md border border-line bg-ink" style={{ touchAction: 'none', aspectRatio: `${W}/${H}` }} aria-label="Echo timeline">
        <line x1={10} x2={W - 10} y1={H / 2} y2={H / 2} stroke="rgba(255,255,255,0.2)" />
        <text x={W - 26} y={14} fontSize="10" fill="rgba(255,255,255,0.62)">L</text>
        <text x={W - 26} y={H - 6} fontSize="10" fill="rgba(255,255,255,0.62)">R</text>
        <rect x={x(0) - 1.5} y={10} width={3} height={H - 20} fill="var(--color-text)" />
        {repeats.filter((r) => r.t <= SPAN).map((r, i) => {
          const h = (H / 2 - 14) * r.lvl;
          return <rect key={i} data-echo={r.side} x={x(r.t) - 2} y={r.side === 'L' ? H / 2 - h : H / 2} width={4} height={h} fill={accent} opacity={0.35 + 0.65 * tone ** (i / 3)} />;
        })}
        <circle role="slider" aria-label="First echo" aria-valuetext={`${p.timeL} ms, feedback ${Math.round(p.feedback * 100)}%`} tabIndex={0} cx={x(p.timeL / 1000)} cy={H / 2 - (H / 2 - 14)} r="6" fill="var(--color-amber)" style={{ cursor: 'move' }} onPointerDown={drag}><title>Drag: sideways for time, up/down for feedback</title></circle>
      </svg>
      <div className="flex flex-wrap items-center gap-1 text-[11px] text-mute">
        Sync to {Math.round(bpm)} BPM:
        {sync.map(([label, ms]) => <button key={label} type="button" onClick={() => setP(set)({ timeL: Math.round(ms), timeR: Math.round(p.pingpong > 0.5 || inst.nativeType === 'tape-delay' ? ms + (inst.nativeType === 'tape-delay' ? 12 : 0) : ms * 1.5) }, { record: true })} className="rounded border border-line px-1.5 py-0.5 text-text hover:border-teal">{label}</button>)}
        {inst.nativeType === 'stereo-delay' && <button type="button" aria-pressed={p.pingpong > 0.5} onClick={() => setP(set)({ pingpong: p.pingpong > 0.5 ? 0 : 1 }, { record: true })} className={`rounded border px-1.5 py-0.5 ${p.pingpong > 0.5 ? 'border-teal text-teal' : 'border-line text-text'}`}>Ping-pong</button>}
      </div>
      <Knobs def={def} p={p} set={set} snapshot={snapshot} ids={def.params.map((d) => d.id).filter((id) => id !== 'pingpong')} fmt={{ timeL: (v) => `${Math.round(v)}ms`, timeR: (v) => `${Math.round(v)}ms`, feedback: (v) => `${Math.round(v * 100)}%`, mix: (v) => `${Math.round(v * 100)}%` }} />
    </div>
  );
}

// ---------------- modulation: the LFO and what it moves ----------------
export function ModEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const cv = useRef(null);
  const mode = inst.nativeType;
  useMeterLoop(() => {
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    const shape = p.shape || 0;
    const wave = (ph) => { const s = Math.sin(ph); return s * (1 - shape) + (2 / Math.PI) * Math.asin(s) * shape; };
    const live = probes(inst)?.live;
    const ph = live?.phase ?? 0;
    const depth = p.depth ?? 0.5, base = p.delay ?? 12;
    const ink = getComputedStyle(c).getPropertyValue('--color-text') || '#fff';
    const accent = getComputedStyle(c).getPropertyValue('--color-teal') || '#0ff';
    const now = 0.5 + 0.5 * wave(ph); // where the sweep is right now, 0..1
    const faint = 'rgba(255,255,255,0.15)';
    const line = (pts, color, width = 1.5) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
    const dot = (x, y, r = 5, color = accent) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill(); };
    const top = 18, bot = h - 6;
    // each effect drawn as what it does to the sound, moving with the live sweep
    if (mode === 'flanger' || mode === 'phaser') {
      // frequency response, 20 Hz–20 kHz: a comb of notches (flanger) or a few wide notches (phaser) gliding with the sweep
      const fx = (x) => 20 * 1000 ** (x / w);
      const mag = (f) => {
        if (mode === 'flanger') {
          const tau = (0.3 + 5 * depth * now) / 1000, gfb = Math.max(-0.95, Math.min(0.95, p.feedback ?? 0.5)) || 0.3;
          return Math.hypot(1 + gfb * Math.cos(2 * Math.PI * f * tau), gfb * Math.sin(2 * Math.PI * f * tau)) / (1 + Math.abs(gfb));
        }
        const fc = 200 * 20 ** (depth * now);
        return [fc, fc * 3.3].reduce((m, n) => m * (1 - 0.92 * Math.exp(-(Math.log2(f / n) ** 2) / 0.08)), 1);
      };
      [100, 1000, 10000].forEach((f) => { const x = (Math.log10(f / 20) / 3) * w; line([[x, top], [x, bot]], faint, 1); });
      const pts = [];
      for (let x = 0; x <= w; x += 2) pts.push([x, bot - mag(fx(x)) * (bot - top)]);
      g.fillStyle = 'rgba(45,212,191,0.12)';
      g.beginPath(); g.moveTo(0, bot); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(w, bot); g.fill();
      line(pts, ink);
    } else if (mode === 'tremolo') {
      // a steady tone whose level the effect carves: the outline is the volume over two cycles
      const env = (x) => 1 - depth * (0.5 + 0.5 * wave((x / w) * 4 * Math.PI + ph));
      g.strokeStyle = faint; g.lineWidth = 1; g.beginPath();
      for (let x = 0; x <= w; x += 1) { const y = h / 2 + 4 - Math.sin(x * 0.9) * env(x) * (h / 2 - 14); x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      const upper = [], lower = [];
      for (let x = 0; x <= w; x += 2) { const a = env(x) * (h / 2 - 14); upper.push([x, h / 2 + 4 - a]); lower.push([x, h / 2 + 4 + a]); }
      line(upper, ink); line(lower, ink);
      dot(4, h / 2 + 4 - env(0) * (h / 2 - 14));
    } else if (mode === 'auto-pan') {
      // the stereo field: the sound travels between the speakers
      const cx = w / 2, cy = h / 2 + 8, span = w / 2 - 40;
      line([[40, cy], [w - 40, cy]], faint, 1);
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = '11px sans-serif';
      g.fillText('L', 22, cy + 4); g.fillText('R', w - 30, cy + 4);
      line([[cx - span * depth, cy - 14], [cx - span * depth, cy + 14]], faint, 1);
      line([[cx + span * depth, cy - 14], [cx + span * depth, cy + 14]], faint, 1);
      for (let k = 8; k >= 1; k--) dot(cx + span * depth * wave(ph - k * 0.12), cy, 4, `rgba(45,212,191,${0.05 * (9 - k)})`);
      dot(cx + span * depth * wave(ph), cy, 7);
    } else if (mode === 'vocal-doubler') {
      // the voice and its copy: a little later and slightly detuned, drifting
      const lag = (base + depth * 6 * wave(ph)) / 40;
      const voice = (x, off, det) => Math.sin((x / w) * 6 * Math.PI * det - off * 2 * Math.PI) * Math.exp(-(((x / w) - 0.5) ** 2) / 0.12);
      const a = [], b = [];
      const ya = 40, yb = h - 24;
      for (let x = 0; x <= w; x += 2) { a.push([x, ya - voice(x, 0, 1) * 13]); b.push([x, yb - voice(x, lag, 1 + depth * 0.03) * 13]); }
      line(a, ink); line(b, accent);
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = '10px sans-serif';
      g.fillText('voice', 6, ya - 5); g.fillText('copy', 6, yb - 5);
    } else {
      // chorus: three voices, each with its own delay swaying around the base delay (0–40 ms across)
      const msX = (ms) => (ms / 40) * w;
      [0, 10, 20, 30, 40].forEach((ms) => line([[msX(ms), top], [msX(ms), bot]], faint, 1));
      for (let k = 0; k < 3; k++) {
        const y = top + 14 + k * ((bot - top - 20) / 2);
        const at = (q) => base + depth * 6 * wave(ph + q + (k * 2 * Math.PI) / 3);
        line([[msX(base), y], [msX(base + depth * 6), y]], 'rgba(255,255,255,0.3)', 3);
        for (let t = 6; t >= 1; t--) dot(msX(at(-t * 0.15)), y, 3, `rgba(45,212,191,${0.07 * (7 - t)})`);
        dot(msX(at(0)), y, 5);
      }
    }
    g.font = '10px sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.6)';
    const label = {
      chorus: () => `delay sways ${base.toFixed(0)}–${(base + depth * 6).toFixed(1)} ms`,
      'vocal-doubler': () => `copy drifts around ${base.toFixed(0)} ms`,
      flanger: () => `delay sweeps 0.3–${(0.3 + 5 * depth).toFixed(1)} ms`,
      phaser: () => `notches sweep 200 Hz–${Math.round(200 * 20 ** depth)} Hz`,
      tremolo: () => `level dips to ${Math.round((1 - depth) * 100)}%`,
      'auto-pan': () => `travels ${Math.round(depth * 100)}% to each side`,
    }[mode]?.() || '';
    g.fillText(`${(p.rate ?? 1).toFixed(2)} Hz · ${label}`, 6, 12);
    c.dataset.phase = ph.toFixed(2);
  }, [inst.id, p.depth, p.rate, p.shape, p.delay, p.feedback]);
  return (
    <div className="space-y-2" data-native-editor={mode}>
      <canvas ref={cv} width={460} height={110} data-mod-view={mode} className="w-[460px] max-w-full rounded-md border border-line bg-ink" aria-label={{ chorus: 'Chorus voices', 'vocal-doubler': 'Voice and copy', flanger: 'Flanger comb response', phaser: 'Phaser notches', tremolo: 'Tremolo volume', 'auto-pan': 'Stereo position' }[mode] || 'Modulation'} />
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ rate: (v) => `${v.toFixed(2)}Hz`, mix: (v) => `${Math.round(v * 100)}%`, depth: (v) => `${Math.round(v * 100)}%` }} />
    </div>
  );
}

// ---------------- saturation, clipping, crushing: the transfer curve ----------------
export function ShapeEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const mode = { 'tape-saturation': 0, 'soft-clipper': 1, bitcrusher: 2 }[inst.nativeType];
  const S = 150;
  const f = (x) => {
    if (mode === 2) { const q = 2 ** (Math.round(p.bits) - 1); return Math.round(Math.max(-1, Math.min(1, x)) * q) / q; }
    return shapeSample(x, mode, p.drive, mode === 0 ? p.bias : 10 ** (p.ceiling / 20), mode === 1 ? p.softness : 0);
  };
  const curve = Array.from({ length: 121 }, (_, i) => { const x = -1 + (i / 120) * 2; return `${i ? 'L' : 'M'}${((x + 1) / 2) * S},${S / 2 - (f(x) * S) / 2}`; }).join(' ');
  const wave = Array.from({ length: 200 }, (_, i) => {
    const t = i / 199;
    const k = mode === 2 ? Math.floor(t * 199 / Math.max(1, Math.round(p.down))) * Math.max(1, Math.round(p.down)) / 199 : t;
    const x = 0.95 * Math.sin(2 * Math.PI * 2 * k);
    return `${i ? 'L' : 'M'}${t * 300},${50 - f(x) * 45}`;
  }).join(' ');
  const input = Array.from({ length: 200 }, (_, i) => `${i ? 'L' : 'M'}${(i / 199) * 300},${50 - 0.95 * Math.sin(2 * Math.PI * 2 * (i / 199)) * 45}`).join(' ');
  return (
    <div className="space-y-2" data-native-editor={inst.nativeType}>
      <div className="flex flex-wrap gap-2">
        <svg viewBox={`0 0 ${S} ${S}`} width={S} height={S} className="rounded-md border border-line bg-ink" aria-label="Transfer curve">
          <line x1={0} y1={S} x2={S} y2={0} stroke="rgba(255,255,255,0.15)" strokeDasharray="3 3" />
          {mode === 1 && <line x1={0} x2={S} y1={S / 2 - (10 ** (p.ceiling / 20) * S) / 2} y2={S / 2 - (10 ** (p.ceiling / 20) * S) / 2} stroke="var(--color-amber)" strokeDasharray="4 3" />}
          <path d={curve} fill="none" stroke={accent} strokeWidth="2" data-transfer-curve="" />
          <text x={4} y={12} fontSize="10" fill="rgba(255,255,255,0.62)">out</text>
          <text x={S - 14} y={S - 4} fontSize="10" fill="rgba(255,255,255,0.62)">in</text>
        </svg>
        <svg viewBox="0 0 300 100" width={300} height={100} className="self-start rounded-md border border-line bg-ink" aria-label="A sine through it">
          <path d={input} fill="none" stroke="rgba(170,170,180,0.5)" strokeWidth="1" />
          <path d={wave} fill="none" stroke="var(--color-text)" strokeWidth="1.5" />
        </svg>
      </div>
      <p className="text-[11px] text-dim">Left: input level across, output level up (the dashed diagonal would change nothing). Right: a loud sine before (grey) and after.</p>
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ mix: (v) => `${Math.round(v * 100)}%`, bits: (v) => `${Math.round(v)}`, down: (v) => `÷${Math.round(v)}` }} />
    </div>
  );
}

// ---------------- stereo widener: the stereo field ----------------
export function WidenerEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const cv = useRef(null);
  const corr = useRef(null);
  useMeterLoop(() => {
    const c = cv.current;
    const pr = probes(inst);
    if (!c) return;
    const g = c.getContext('2d');
    const s = c.width;
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
    if (!pr?.anL) return;
    const L = (pr._l ||= new Float32Array(pr.anL.fftSize)), R = (pr._r ||= new Float32Array(pr.anR.fftSize));
    pr.anL.getFloatTimeDomainData(L); pr.anR.getFloatTimeDomainData(R);
    // goniometer: mono is a vertical line, wide stereo spreads sideways
    g.fillStyle = getComputedStyle(c).getPropertyValue('--color-teal') || '#0ff';
    let lr = 0, ll = 0, rr = 0;
    for (let i = 0; i < L.length; i += 2) {
      const m = (L[i] + R[i]) * 0.7071, sd = (L[i] - R[i]) * 0.7071;
      g.fillRect(s / 2 + sd * s * 0.8, s / 2 - m * s * 0.8, 1.5, 1.5);
      lr += L[i] * R[i]; ll += L[i] * L[i]; rr += R[i] * R[i];
    }
    const k = ll && rr ? lr / Math.sqrt(ll * rr) : 1;
    if (corr.current) { corr.current.style.left = `${((k + 1) / 2) * 100}%`; corr.current.parentElement.title = `Correlation ${k.toFixed(2)} (+1 mono, 0 wide, -1 out of phase)`; corr.current.dataset.correlation = k.toFixed(2); }
  }, [inst.id]);
  return (
    <div className="space-y-2" data-native-editor="stereo-widener">
      <div className="flex items-end gap-3">
        <canvas ref={cv} width={150} height={150} className="rounded-md border border-line bg-ink" aria-label="Stereo field" />
        <div className="w-40 space-y-1 text-[10px] text-dim">
          <div className="relative h-2 rounded bg-gradient-to-r from-rec/70 via-amber/60 to-teal/70"><div ref={corr} className="absolute -top-1 h-4 w-1 rounded bg-white" style={{ left: '100%' }} /></div>
          <div className="flex justify-between"><span>-1</span><span>0</span><span>+1</span></div>
          <p>Stereo field (up = mono). Keep the correlation above 0 so the song still works on one speaker.</p>
        </div>
      </div>
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ width: (v) => `${Math.round(v * 100)}%`, bassMono: (v) => (v < 1 ? 'off' : `${Math.round(v)}Hz`) }} />
    </div>
  );
}

// ---------------- level-history editors: transient shaper, gate, limiter ----------------
function History({ inst, draw, deps, label, height = 110 }) {
  const cv = useRef(null);
  useMeterLoop(() => {
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    draw(g, c, probes(inst)?.live);
  }, [inst.id, ...deps]);
  return <canvas ref={cv} width={460} height={height} className="w-[460px] max-w-full rounded-md border border-line bg-ink" aria-label={label} />;
}
const yDb = (h, d, lo = -60) => h * (Math.max(lo, Math.min(0, d)) / lo);

export function TransientEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  // a hit's envelope before (grey) and after: attack lifts the front, sustain the ring
  const env = Array.from({ length: 120 }, (_, i) => { const t = i / 119; return t < 0.05 ? t / 0.05 : Math.exp(-(t - 0.05) * 6); });
  const shaped = env.map((v, i) => { const t = i / 119; const a = t < 0.12 ? 1 + (p.attack / 100) * 0.8 * (1 - t / 0.12) : 1; const s = t > 0.15 ? 1 + (p.sustain / 100) * 0.7 * Math.min(1, (t - 0.15) * 4) : 1; return Math.max(0, v * a * s); });
  const path = (vals) => vals.map((v, i) => `${i ? 'L' : 'M'}${(i / 119) * 300},${95 - Math.min(1.8, v) * 48}`).join(' ');
  return (
    <div className="space-y-2" data-native-editor="transient-shaper">
      <div className="flex flex-wrap items-start gap-2">
        <svg viewBox="0 0 300 100" width={300} height={100} className="rounded-md border border-line bg-ink" aria-label="Hit envelope">
          <path d={path(env)} fill="none" stroke="rgba(170,170,180,0.6)" />
          <path d={path(shaped)} fill="none" stroke={accent} strokeWidth="2" data-transient-envelope="" />
        </svg>
        <History inst={inst} label="Gain applied" height={100} deps={[]} draw={(g, c, live) => {
          const hist = live?.history || [];
          const n = hist.length;
          hist.forEach((s, i) => {
            const x = c.width - (n - i) * 3;
            g.fillStyle = 'rgba(56,189,248,0.8)'; g.fillRect(x, c.height / 2 - (s.max / 18) * (c.height / 2), 2, (s.max / 18) * (c.height / 2));
            g.fillStyle = 'rgba(244,63,94,0.8)'; g.fillRect(x, c.height / 2, 2, (-s.min / 18) * (c.height / 2));
          });
          g.fillStyle = 'rgba(255,255,255,0.5)'; g.font = '9px sans-serif'; g.fillText('boost', 4, 10); g.fillText('cut', 4, c.height - 4);
        }} />
      </div>
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ attack: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`, sustain: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%` }} />
    </div>
  );
}

export function GateEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  return (
    <div className="space-y-2" data-native-editor="noise-gate">
      <History inst={inst} label="Level against the threshold" deps={[p.threshold]} draw={(g, c, live) => {
        const hist = live?.history || [];
        const n = hist.length;
        hist.forEach((s, i) => {
          const x = c.width - (n - i) * 2;
          g.fillStyle = s.open > 0.5 ? 'rgba(56,189,248,0.18)' : 'rgba(0,0,0,0)';
          g.fillRect(x, 0, 2, c.height);
          g.fillStyle = 'rgba(200,200,210,0.75)';
          const y = yDb(c.height, s.level, -80);
          g.fillRect(x, y, 2, c.height - y);
        });
        g.strokeStyle = '#f59e0b'; g.setLineDash([4, 3]);
        g.beginPath(); g.moveTo(0, yDb(c.height, p.threshold, -80)); g.lineTo(c.width, yDb(c.height, p.threshold, -80)); g.stroke(); g.setLineDash([]);
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.font = '9px sans-serif'; g.fillText('blue = gate open', 4, 10);
      }} />
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ threshold: (v) => `${v.toFixed(1)}dB`, range: (v) => `${Math.round(v)}dB`, hpf: (v) => (v < 1 ? 'off' : `${Math.round(v)}Hz`) }} />
    </div>
  );
}

export function LimiterEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  return (
    <div className="space-y-2" data-native-editor="master-limiter">
      <History inst={inst} label="Peaks against the ceiling" deps={[p.ceiling]} draw={(g, c, live) => {
        const hist = live?.history || [];
        const n = hist.length;
        const y = (d) => yDb(c.height, d, -30);
        hist.forEach((s, i) => {
          const x = c.width - (n - i) * 2;
          g.fillStyle = 'rgba(200,200,210,0.45)'; g.fillRect(x, y(s.inDb), 2, c.height - y(s.inDb));
          g.fillStyle = 'rgba(56,189,248,0.9)'; g.fillRect(x, y(s.outDb), 2, c.height - y(s.outDb));
          g.fillStyle = 'rgba(244,63,94,0.85)'; g.fillRect(x, 0, 2, (-s.grDb / 12) * c.height * 0.3);
        });
        g.strokeStyle = '#f59e0b'; g.beginPath(); g.moveTo(0, y(p.ceiling)); g.lineTo(c.width, y(p.ceiling)); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '9px sans-serif'; g.fillText(`ceiling ${p.ceiling.toFixed(1)} dB · grey in, blue out, red = turned down`, 4, c.height - 4);
        if (live) c.dataset.reduction = (live.grDb || 0).toFixed(1);
      }} />
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ input: (v) => `+${v.toFixed(1)}dB`, ceiling: (v) => `${v.toFixed(1)}dB`, release: (v) => `${Math.round(v)}ms` }} />
    </div>
  );
}

export function LoudnessEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const nums = useRef(null);
  return (
    <div className="space-y-2" data-native-editor="loudness-meter">
      <div ref={nums} className="flex gap-2" data-loudness="">
        {['momentary', 'short', 'integrated'].map((k) => (
          <div key={k} className="w-28 rounded-md border border-line bg-ink px-2 py-1.5 text-center">
            <div className="text-[10px] uppercase tracking-wider text-dim">{k === 'short' ? 'Short-term' : k}</div>
            <div className="font-mono text-lg text-text" data-lufs={k}>–</div>
          </div>
        ))}
      </div>
      <History inst={inst} label="Loudness over time" deps={[p.target]} draw={(g, c, live) => {
        const hist = live?.history || [];
        const y = (v) => c.height * (Math.max(-40, Math.min(0, v)) / -40);
        g.strokeStyle = '#f59e0b'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(0, y(p.target)); g.lineTo(c.width, y(p.target)); g.stroke(); g.setLineDash([]);
        g.strokeStyle = getComputedStyle(c).getPropertyValue('--color-teal') || '#0ff'; g.beginPath();
        hist.forEach((s, i) => { const x = c.width - (hist.length - i) * 2; i ? g.lineTo(x, y(s.short)) : g.moveTo(x, y(s.short)); });
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '9px sans-serif'; g.fillText(`target ${p.target} LUFS (streaming services often use -14)`, 4, 10);
        const el = nums.current;
        if (live && el) for (const k of ['momentary', 'short', 'integrated']) { const v = live[k]; const t = el.querySelector(`[data-lufs="${k}"]`); if (t) t.textContent = Number.isFinite(v) && v > -70 ? `${v.toFixed(1)}` : '–'; }
      }} />
      <Knobs def={def} p={p} set={set} snapshot={snapshot} fmt={{ target: (v) => `${v.toFixed(1)}` }} />
    </div>
  );
}

export function DenoiseEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const learning = p.learn > 0.5;
  const toggleLearn = () => {
    const live = probes(inst)?.live;
    set((q) => {
      q.params = { ...(q.params || {}), learn: learning ? 0 : 1 };
      // keep what was learned with the song
      if (learning && live?.noise) q.noiseProfile = live.noise;
    }, { record: true });
  };
  return (
    <div className="space-y-2" data-native-editor="noise-reduction">
      <History inst={inst} label="Noise profile and reduction" deps={[]} draw={(g, c, live) => {
        const prof = live?.noise || inst.noiseProfile;
        const xs = (k, n) => (Math.log(1 + k) / Math.log(1 + n)) * c.width;
        if (prof) {
          const mx = Math.max(...prof, 1e-9);
          g.strokeStyle = 'rgba(200,200,210,0.6)'; g.beginPath();
          prof.forEach((v, k) => { const y = c.height - Math.max(0, (20 * Math.log10(v / mx) + 60) / 60) * c.height * 0.9; k ? g.lineTo(xs(k, prof.length), y) : g.moveTo(0, y); });
          g.stroke();
        }
        if (live?.gains) {
          g.fillStyle = 'rgba(244,63,94,0.35)';
          live.gains.forEach((v, k) => { const x = xs(k * 8, 513); g.fillRect(x, 0, 3, (1 - v) * c.height * 0.5); });
        }
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '9px sans-serif';
        g.fillText(live?.learned || inst.noiseProfile ? 'grey: the learned noise · red: how much each band is turned down' : 'Not learned yet: play a few seconds of noise alone with Learn on', 4, 10);
      }} />
      <div className="flex items-center gap-2 text-xs">
        <button type="button" aria-pressed={learning} onClick={toggleLearn} className={`rounded border px-2 py-1 font-semibold ${learning ? 'border-rec bg-rec/15 text-rec' : 'border-line text-text hover:border-teal'}`}>{learning ? 'Stop learning' : 'Learn the noise'}</button>
        {inst.noiseProfile && <span className="text-dim" data-noise-learned="">Noise profile saved with the song.</span>}
      </div>
      <Knobs def={def} p={p} set={set} snapshot={snapshot} ids={['reduction', 'sensitivity']} fmt={{ reduction: (v) => `${Math.round(v)}dB`, sensitivity: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}dB` }} />
    </div>
  );
}
