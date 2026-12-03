// Editors for the pitch tools. What they draw comes from the running effect
// (the pitch it detects and the pitch it sends out, reported by the worklet)
// or from the same formulas the effect uses (the vibrato curve), never from a
// decorative animation.
import { useEffect, useRef } from 'react';
import { engine, windowHidden } from '../audio/AudioEngine.js';
import { SCALE_NAMES, SCALES, NOTE_NAMES } from '../audio/pitchCore.js';
import { Knob } from './controls.jsx';

const withDefaults = (def, inst) => ({ ...Object.fromEntries(def.params.map((x) => [x.id, x.default])), ...(inst.params || {}) });
const noteLabel = (m) => `${NOTE_NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;

function useKnobs(def, p, set, snapshot) {
  return (id, label, fmt) => {
    const d = def.params.find((x) => x.id === id);
    return <Knob key={id} label={label} value={p[id]} min={d.min} max={d.max} step={d.step} defaultValue={d.default} onStart={snapshot} onChange={(v) => set((q) => (q.params = { ...(q.params || {}), [id]: v }))} format={fmt} />;
  };
}

function Toggle({ label, on, onClick, hint }) {
  return (
    <button type="button" title={hint} aria-pressed={on} onClick={onClick} className={`rounded border px-2 py-1 text-xs ${on ? 'border-teal bg-teal/15 text-teal' : 'border-line text-mute hover:text-text'}`}>{label}</button>
  );
}

function useLive(inst) {
  return () => engine.pluginRuntime(inst.id)?.probes?.live || null;
}

/** Pitch over the last seconds against the scale's notes: what came in and what goes out. */
function PitchLane({ inst, scaleSteps, root, height = 170, label = 'Pitch display' }) {
  const cv = useRef(null);
  const readout = useRef(null);
  const center = useRef(60);
  const live = useLive(inst);
  useEffect(() => {
    let raf;
    let last = 0;
    let accent = null;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      const c = cv.current;
      // at most 30 pictures a second, none while minimized: the display never competes with the audio
      if (!c || windowHidden() || now - last < 33) return;
      last = now;
      const g = c.getContext('2d');
      accent ||= getComputedStyle(c).getPropertyValue('--color-teal') || '#fff';
      const w = c.width, h = c.height;
      const L = live();
      const hist = L?.history || [];
      const at = engine.ctx?.currentTime || 0;
      const span = 4;
      const recent = hist.filter((x) => x.voiced && at - x.t < span && Number.isFinite(x.midi));
      if (recent.length) {
        const mids = recent.map((x) => x.midi).sort((a, b) => a - b);
        center.current += (mids[Math.floor(mids.length / 2)] - center.current) * 0.05;
      }
      // the drawn range is always 14 rows around a real note number
      if (!Number.isFinite(center.current) || center.current < 12 || center.current > 120) center.current = 60;
      const lo = Math.round(center.current) - 7;
      const hi = lo + 14;
      const y = (m) => h - ((m - lo) / (hi - lo)) * h;
      g.clearRect(0, 0, w, h);
      g.font = '9px sans-serif';
      for (let m = lo; m <= hi; m++) {
        const pc = (((m - root) % 12) + 12) % 12;
        const allowed = scaleSteps.includes(pc);
        g.fillStyle = allowed ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.25)';
        g.fillRect(0, y(m + 0.5), w, h / (hi - lo));
        g.strokeStyle = allowed ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.05)';
        g.beginPath(); g.moveTo(28, y(m)); g.lineTo(w, y(m)); g.stroke();
        if (allowed) { g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillText(noteLabel(m), 2, y(m) + 3); }
      }
      const trace = (key, color, width) => {
        g.strokeStyle = color; g.lineWidth = width; g.beginPath();
        let pen = false;
        for (const x of hist) {
          const px = 28 + ((x.t - (at - span)) / span) * (w - 28);
          if (px < 28 || !x.voiced || x[key] == null) { pen = false; continue; }
          pen ? g.lineTo(px, y(x[key])) : g.moveTo(px, y(x[key]));
          pen = true;
        }
        g.stroke();
      };
      trace('midi', 'rgba(160,160,170,0.9)', 1.5);
      trace('out', accent, 2.25);
      g.lineWidth = 1;
      if (readout.current) {
        if (L?.voiced) {
          const off = Math.round((L.midi - Math.round(L.midi)) * 100);
          readout.current.textContent = `${noteLabel(L.midi)} ${off >= 0 ? '+' : ''}${off}¢ → ${noteLabel(L.out)} ${Math.round((L.out - Math.round(L.out)) * 100)}¢`;
          readout.current.dataset.inHz = L.hz.toFixed(1);
          readout.current.dataset.outMidi = L.out.toFixed(2);
        } else readout.current.textContent = 'Waiting for a voice…';
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [inst.id, root, scaleSteps.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="relative">
      <canvas ref={cv} width={460} height={height} className="w-[460px] max-w-full rounded-md border border-line bg-ink" style={{ height }} aria-label={label} data-pitch-lane="" />
      <span ref={readout} className="absolute right-2 top-1.5 rounded bg-black/50 px-1.5 py-0.5 font-mono text-[11px] text-text" data-pitch-readout="">Waiting for a voice…</span>
    </div>
  );
}

export function PitchGlideEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnobs(def, p, set, snapshot);
  const setP = (patch) => set((q) => (q.params = { ...(q.params || {}), ...patch }), { record: true });
  const steps = SCALES[SCALE_NAMES[Math.round(p.scale)]] || SCALES.chromatic;
  return (
    <div className="space-y-2" data-native-editor="pitch-glide">
      <PitchLane inst={inst} scaleSteps={steps} root={Math.round(p.key)} />
      <p className="text-[11px] text-dim">Grey: the pitch you sang. Bright line: the pitch Pitch Glide sends out. Light rows are the notes of the scale it tunes to.</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
        <label className="flex items-center gap-1">Key
          <select aria-label="Key" value={Math.round(p.key)} onChange={(e) => setP({ key: Number(e.target.value) })} className="rounded border border-line bg-ink px-1.5 py-1 text-text">
            {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1">Scale
          <select aria-label="Scale" value={Math.round(p.scale)} onChange={(e) => setP({ scale: Number(e.target.value) })} className="rounded border border-line bg-ink px-1.5 py-1 text-text">
            {SCALE_NAMES.map((n, i) => <option key={n} value={i}>{n[0].toUpperCase() + n.slice(1)}</option>)}
          </select>
        </label>
        <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Tuning style">
          <Toggle label="Natural" on={p.natural > 0.5} onClick={() => setP({ natural: 1 })} hint="Keeps vibrato and slides; corrects the note underneath" />
          <Toggle label="Robotic" on={p.natural <= 0.5} onClick={() => setP({ natural: 0, speed: 0 })} hint="Snaps every moment to the nearest note" />
        </div>
        <Toggle label="Preserve formants" on={p.preserve > 0.5} onClick={() => setP({ preserve: p.preserve > 0.5 ? 0 : 1 })} hint="On: the voice keeps its character when the pitch moves" />
      </div>
      <div className="flex flex-wrap gap-3">
        {knob('speed', 'Retune', (v) => (v < 1 ? 'instant' : `${Math.round(v)}ms`))}
        {knob('strength', 'Correction', (v) => `${Math.round(v * 100)}%`)}
        {knob('humanize', 'Humanize', (v) => `${Math.round(v * 100)}%`)}
        {knob('formant', 'Formant', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}st`)}
        {knob('mix', 'Dry/wet', (v) => `${Math.round(v * 100)}%`)}
      </div>
    </div>
  );
}

/** The vibrato Voice Motion adds after a note starts: the same formula as the effect (without the natural wobble). */
function vibratoCurve(p, seconds, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * seconds;
    const ramp = Math.max(0, Math.min(1, (t - p.delay / 1000) / Math.max(0.001, p.attack / 1000)));
    const env = ramp * ramp * (3 - 2 * ramp);
    const ph = 2 * Math.PI * p.rate * Math.max(0, t);
    const sine = Math.sin(ph);
    const wave = sine * (1 - p.shape) + (2 / Math.PI) * Math.asin(sine) * p.shape;
    pts.push([t, p.depth * env * wave]);
  }
  return pts;
}

export function VoiceMotionEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnobs(def, p, set, snapshot);
  const setP = (patch, opts) => set((q) => (q.params = { ...(q.params || {}), ...patch }), opts);
  const W = 460, H = 150, SECS = 2.5, MAXC = 150;
  const x = (t) => (t / SECS) * W;
  const y = (c) => H / 2 - (c / MAXC) * (H / 2 - 8);
  const curve = vibratoCurve(p, SECS, 400);
  const svg = useRef(null);
  const liveRef = useRef(null);
  const live = useLive(inst);
  useEffect(() => {
    let raf;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const L = live();
      const el = liveRef.current;
      if (!el) return;
      const now = engine.ctx?.currentTime || 0;
      const hist = (L?.history || []).filter((h) => h.voiced && now - h.t < SECS);
      // what is really coming out: the output's distance from the note centre, in cents
      el.setAttribute('d', hist.map((h, i) => `${i ? 'L' : 'M'}${(x(SECS - (now - h.t))).toFixed(1)},${y(Math.max(-MAXC, Math.min(MAXC, (h.out - h.target) * 100))).toFixed(1)}`).join(' '));
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [inst.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = (which) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    snapshot();
    const box = svg.current.getBoundingClientRect();
    const move = (ev) => {
      const t = Math.max(0, Math.min(SECS, ((ev.clientX - box.left) / box.width) * SECS));
      if (which === 'onset') setP({ delay: Math.round(Math.min(1000, t * 1000) / 10) * 10 }, { record: false });
      else {
        const c = ((H / 2 - ((ev.clientY - box.top) / box.height) * H) / (H / 2 - 8)) * MAXC;
        setP({ attack: Math.round(Math.max(0, Math.min(1500, t * 1000 - p.delay)) / 10) * 10, depth: Math.round(Math.max(0, Math.min(150, Math.abs(c)))) }, { record: false });
      }
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="space-y-2" data-native-editor="voice-motion">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-[460px] max-w-full rounded-md border border-line bg-ink" style={{ touchAction: 'none', aspectRatio: `${W}/${H}` }} aria-label="Vibrato curve">
        {[-100, -50, 0, 50, 100].map((c) => <line key={c} x1={0} x2={W} y1={y(c)} y2={y(c)} stroke={c === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)'} />)}
        {[0.5, 1, 1.5, 2].map((t) => <text key={t} x={x(t) + 2} y={H - 3} fontSize="10" fill="rgba(255,255,255,0.62)">{t}s</text>)}
        <rect x={0} y={0} width={x(p.delay / 1000)} height={H} fill="rgba(0,0,0,0.25)" />
        <path d={curve.map(([t, c], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(c).toFixed(1)}`).join(' ')} fill="none" stroke="var(--color-text)" strokeWidth="1.75" data-vibrato-curve="" />
        <path ref={liveRef} fill="none" stroke="var(--color-teal)" strokeWidth="1.5" opacity="0.85" />
        <circle role="slider" aria-label="Vibrato onset" aria-valuenow={p.delay} tabIndex={0} cx={x(p.delay / 1000)} cy={y(0)} r="6" fill="var(--color-amber)" style={{ cursor: 'ew-resize' }} onPointerDown={drag('onset')}>
          <title>{`Vibrato starts ${p.delay} ms into each note (drag)`}</title>
        </circle>
        <circle role="slider" aria-label="Vibrato full depth" aria-valuenow={p.depth} tabIndex={0} cx={x((p.delay + p.attack) / 1000)} cy={y(p.depth)} r="6" fill="var(--color-teal)" style={{ cursor: 'move' }} onPointerDown={drag('full')}>
          <title>{`Full depth ${p.depth} cents after ${p.attack} ms more (drag)`}</title>
        </circle>
      </svg>
      <p className="text-[11px] text-dim">White: the vibrato added after each note starts (±cents). Drag the amber point to set when it begins and the other point for how long it takes to reach full depth and how deep it goes. Bright line: the pitch really coming out.</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Vibrato style">
          <Toggle label="Natural" on={p.natural > 0.5} onClick={() => setP({ natural: 1 }, { record: true })} hint="Rate and depth drift slightly, like a singer" />
          <Toggle label="Artificial" on={p.natural <= 0.5} onClick={() => setP({ natural: 0 }, { record: true })} hint="Perfectly even" />
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        {knob('rate', 'Rate', (v) => `${v.toFixed(1)}Hz`)}
        {knob('depth', 'Depth', (v) => `${Math.round(v)}¢`)}
        {knob('delay', 'Onset', (v) => `${Math.round(v)}ms`)}
        {knob('attack', 'Fade-in', (v) => `${Math.round(v)}ms`)}
        {knob('shape', 'Shape', (v) => (v < 0.05 ? 'sine' : v > 0.95 ? 'triangle' : `${Math.round(v * 100)}%`))}
        {knob('flatten', 'Flatten own', (v) => `${Math.round(v * 100)}%`)}
        {knob('mix', 'Dry/wet', (v) => `${Math.round(v * 100)}%`)}
      </div>
    </div>
  );
}

/** A vowel's spectral envelope (three formant bumps), and where the formant control moves it. */
function FormantView({ shift, pitchSemis = 0, preserve = true }) {
  const W = 460, H = 90;
  const fx = (f) => (Math.log(f / 100) / Math.log(60)) * W; // 100 Hz .. 6 kHz
  const env = (f, k) => [[700, 110, 1], [1220, 120, 0.55], [2600, 160, 0.3]].reduce((s, [fc, bw, g]) => s + g / (1 + ((f / k - fc) / bw) ** 2), 0);
  const moved = 2 ** ((shift + (preserve ? 0 : pitchSemis)) / 12);
  const path = (k) => Array.from({ length: 200 }, (_, i) => { const f = 100 * 60 ** (i / 199); return `${i ? 'L' : 'M'}${fx(f).toFixed(1)},${(H - 6 - env(f, k) * (H - 16)).toFixed(1)}`; }).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-[460px] max-w-full rounded-md border border-line bg-ink" style={{ aspectRatio: `${W}/${H}` }} aria-label="Formants">
      {[200, 500, 1000, 2000, 5000].map((f) => <text key={f} x={fx(f) + 2} y={H - 2} fontSize="10" fill="rgba(255,255,255,0.62)">{f >= 1000 ? `${f / 1000}k` : f}</text>)}
      <path d={path(1)} fill="none" stroke="rgba(160,160,170,0.8)" strokeWidth="1.5" />
      <path d={path(moved)} fill="none" stroke="var(--color-teal)" strokeWidth="2" data-formant-ratio={moved.toFixed(3)} />
    </svg>
  );
}

export function PitchShifterEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnobs(def, p, set, snapshot);
  const total = (p.semis || 0) + (p.fine || 0) / 100;
  return (
    <div className="space-y-2" data-native-editor="pitch-shifter">
      <PitchLane inst={inst} scaleSteps={SCALES.chromatic} root={0} height={120} label="Pitch in and out" />
      <FormantView shift={p.formant} pitchSemis={total} preserve={p.preserve > 0.5} />
      <p className="text-[11px] text-dim">Top: the pitch coming in (grey) and going out. Bottom: the voice&apos;s formants before (grey) and after. With formants preserved they stay put while the notes move.</p>
      <div className="flex flex-wrap items-center gap-3">
        {knob('semis', 'Semitones', (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`)}
        {knob('fine', 'Fine', (v) => `${v > 0 ? '+' : ''}${Math.round(v)}¢`)}
        {knob('formant', 'Formant', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}st`)}
        {knob('mix', 'Dry/wet', (v) => `${Math.round(v * 100)}%`)}
        <Toggle label="Preserve formants" on={p.preserve > 0.5} onClick={() => set((q) => (q.params = { ...(q.params || {}), preserve: p.preserve > 0.5 ? 0 : 1 }), { record: true })} />
      </div>
    </div>
  );
}

export function FormantShifterEditor({ inst, set, snapshot, def }) {
  const p = withDefaults(def, inst);
  const knob = useKnobs(def, p, set, snapshot);
  return (
    <div className="space-y-2" data-native-editor="formant-shifter">
      <FormantView shift={p.formant} />
      <p className="text-[11px] text-dim">Grey: the voice&apos;s resonances as they are. Bright: where they move. Up sounds smaller and brighter, down sounds bigger and darker; the notes stay the same.</p>
      <div className="flex flex-wrap gap-3">
        {knob('formant', 'Formant', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}st`)}
        {knob('mix', 'Dry/wet', (v) => `${Math.round(v * 100)}%`)}
      </div>
    </div>
  );
}
