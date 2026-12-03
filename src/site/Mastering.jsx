// /mastering: a hands-on mastering chain for a finished mix. Load a file, set
// EQ / glue compression / width / loudness / ceiling, compare before and after
// while it plays, and download the result as WAV. Every setting is the user's.
import { useEffect, useRef, useState } from 'react';
import { Upload, Play, Pause, Download, Loader2, RotateCcw, ArrowRight } from 'lucide-react';
import SiteLayout from './Layout.jsx';
import { Link } from '../router.jsx';
import { drawWaveform } from '../audio/peaks.js';
import { encodeWav, downloadBlob } from '../audio/wav.js';
import { Knob } from '../studio/controls.jsx';

const FLAT = { low: 0, mid: 0, high: 0, threshold: -18, ratio: 2, width: 1, gain: 0, ceiling: -1 };
const PRESETS = {
  Flat: FLAT,
  Gentle: { low: 1, mid: 0, high: 1.5, threshold: -20, ratio: 1.8, width: 1.05, gain: 2, ceiling: -1 },
  Punchy: { low: 2.5, mid: 1, high: 1, threshold: -22, ratio: 3, width: 1, gain: 4, ceiling: -1 },
  Warm: { low: 3, mid: -1, high: -2, threshold: -20, ratio: 2.2, width: 0.95, gain: 3, ceiling: -1 },
  Bright: { low: -0.5, mid: 0.5, high: 4, threshold: -20, ratio: 2, width: 1.15, gain: 3, ceiling: -1 },
  Loud: { low: 1.5, mid: 0.5, high: 2, threshold: -26, ratio: 4, width: 1.1, gain: 7, ceiling: -0.5 },
};

// A compressor can overshoot during its attack. A final bounded transfer
// curve makes the chosen sample-peak ceiling hold for live and offline audio.
export function ceilingCurve(db) {
  const ceiling = Math.pow(10, db / 20);
  return Float32Array.from({ length: 65537 }, (_, i) =>
    Math.max(-ceiling, Math.min(ceiling, (i / 65536) * 2 - 1)));
}

/** Build the mastering chain on any context; returns its input node. */
function buildChain(ctx, s, dest) {
  const input = ctx.createGain();
  // upmix mono files to stereo so the width stage treats both sides alike
  input.channelCount = 2;
  input.channelCountMode = 'explicit';
  input.channelInterpretation = 'speakers';
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 120;
  low.gain.value = s.low;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1500;
  mid.Q.value = 0.7;
  mid.gain.value = s.mid;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 8000;
  high.gain.value = s.high;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = s.threshold;
  comp.ratio.value = s.ratio;
  comp.attack.value = 0.02;
  comp.release.value = 0.25;
  comp.knee.value = 8;
  // stereo width: L' = a·L + b·R, R' = b·L + a·R
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  const a = (1 + s.width) / 2;
  const b = (1 - s.width) / 2;
  const g = (v) => {
    const n = ctx.createGain();
    n.gain.value = v;
    return n;
  };
  const ll = g(a), rl = g(b), lr = g(b), rr = g(a);
  split.connect(ll, 0).connect(merge, 0, 0);
  split.connect(rl, 1).connect(merge, 0, 0);
  split.connect(lr, 0).connect(merge, 0, 1);
  split.connect(rr, 1).connect(merge, 0, 1);
  const makeup = g(Math.pow(10, s.gain / 20));
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = s.ceiling;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.06;
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve(s.ceiling);
  ceiling.oversample = 'none';
  input.connect(low).connect(mid).connect(high).connect(comp).connect(split);
  merge.connect(makeup).connect(limiter).connect(ceiling).connect(dest);
  return { input, nodes: { low, mid, high, comp, ll, rl, lr, rr, makeup, limiter, ceiling } };
}

function applyLive(chain, s, ctx) {
  const t = ctx.currentTime;
  const n = chain.nodes;
  n.low.gain.setTargetAtTime(s.low, t, 0.02);
  n.mid.gain.setTargetAtTime(s.mid, t, 0.02);
  n.high.gain.setTargetAtTime(s.high, t, 0.02);
  n.comp.threshold.setTargetAtTime(s.threshold, t, 0.02);
  n.comp.ratio.setTargetAtTime(s.ratio, t, 0.02);
  const a = (1 + s.width) / 2;
  const b = (1 - s.width) / 2;
  n.ll.gain.setTargetAtTime(a, t, 0.02);
  n.rr.gain.setTargetAtTime(a, t, 0.02);
  n.rl.gain.setTargetAtTime(b, t, 0.02);
  n.lr.gain.setTargetAtTime(b, t, 0.02);
  n.makeup.gain.setTargetAtTime(Math.pow(10, s.gain / 20), t, 0.02);
  n.limiter.threshold.setTargetAtTime(s.ceiling, t, 0.02);
  n.ceiling.curve = ceilingCurve(s.ceiling);
}

export default function Mastering() {
  const [file, setFile] = useState(null);
  const [buffer, setBuffer] = useState(null);
  const [settings, setSettings] = useState(PRESETS.Gentle);
  const [preset, setPreset] = useState('Gentle');
  const [mastered, setMastered] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [over, setOver] = useState(false);
  const audio = useRef({});
  const canvasRef = useRef(null);
  const headRef = useRef(null);
  const inputRef = useRef(null);
  const loadVersion = useRef(0);

  const ctx = () => {
    if (!audio.current.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      const c = new AC();
      const out = c.createGain();
      const analyser = c.createAnalyser();
      out.connect(analyser).connect(c.destination);
      const dry = c.createGain();
      const wet = c.createGain();
      dry.connect(out);
      const chain = buildChain(c, settings, wet);
      wet.connect(out);
      audio.current = { ctx: c, out, dry, wet, chain, analyser, offset: 0 };
    }
    const c = audio.current.ctx;
    if (c.state === 'suspended') c.resume();
    return c;
  };

  const load = async (f) => {
    if (!f) return;
    const version = ++loadVersion.current;
    setError(null);
    setLoading(true);
    try {
      stop();
      const c = ctx();
      const buf = await c.decodeAudioData(await f.arrayBuffer());
      if (version !== loadVersion.current) return;
      setFile(f);
      setBuffer(buf);
      audio.current.offset = 0;
    } catch {
      if (version !== loadVersion.current) return;
      setError(`“${f.name}” couldn't be read. Try a WAV, MP3 or OGG file.`);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };

  // draw the waveform
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !buffer) return;
    const draw = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      c.width = w * dpr;
      c.height = h * dpr;
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      drawWaveform(g, buffer, { startSec: 0, durSec: buffer.duration, width: w, height: h, color: '#2dd4bf' });
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(c);
    return () => resize.disconnect();
  }, [buffer]);

  // live settings + before/after switch
  useEffect(() => {
    const a = audio.current;
    if (!a.ctx) return;
    applyLive(a.chain, settings, a.ctx);
    const t = a.ctx.currentTime;
    a.dry.gain.setTargetAtTime(mastered ? 0 : 1, t, 0.015);
    a.wet.gain.setTargetAtTime(mastered ? 1 : 0, t, 0.015);
  }, [settings, mastered]);

  // playhead
  useEffect(() => {
    let raf;
    const tick = () => {
      const a = audio.current;
      if (headRef.current && buffer) {
        const pos = a.src ? a.offset + (a.ctx.currentTime - a.startedAt) : a.offset || 0;
        headRef.current.style.left = `${Math.min(100, (pos / buffer.duration) * 100)}%`;
        if (a.src && pos >= buffer.duration) stop(true);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function stop(toStart = false) {
    const a = audio.current;
    if (a.src) {
      a.offset = toStart ? 0 : a.offset + (a.ctx.currentTime - a.startedAt);
      a.src.onended = null;
      try {
        a.src.stop();
      } catch {
        /* already stopped */
      }
      a.src.disconnect();
      a.src = null;
    }
    if (toStart) a.offset = 0;
    setPlaying(false);
  }

  const play = (from = audio.current.offset || 0) => {
    if (!buffer) return;
    const c = ctx();
    const a = audio.current;
    if (a.src) stop();
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(a.dry);
    src.connect(a.chain.input);
    a.offset = from >= buffer.duration ? 0 : from;
    a.startedAt = c.currentTime;
    src.start(0, a.offset);
    a.src = src;
    a.dry.gain.value = mastered ? 0 : 1;
    a.wet.gain.value = mastered ? 1 : 0;
    setPlaying(true);
  };

  const seek = (e) => {
    if (!buffer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * buffer.duration;
    if (audio.current.src) play(pos);
    else audio.current.offset = pos;
  };

  const set = (k) => (v) => {
    setPreset('Custom');
    setSettings((s) => ({ ...s, [k]: v }));
  };

  const exportWav = async () => {
    if (!buffer || busy || loading) return;
    setError(null);
    setBusy(true);
    try {
      const off = new OfflineAudioContext(2, buffer.length, buffer.sampleRate);
      const src = off.createBufferSource();
      src.buffer = buffer;
      const chain = buildChain(off, settings, off.destination);
      src.connect(chain.input);
      src.start();
      const out = await off.startRendering();
      downloadBlob(encodeWav(out), `${(file?.name || 'track').replace(/\.[^.]+$/, '')}-mastered.wav`);
    } catch (err) {
      setError(`Export failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => () => {
    loadVersion.current++;
    if (audio.current.src) {
      try { audio.current.src.stop(); } catch { /* already stopped */ }
      audio.current.src.disconnect();
    }
    audio.current.ctx?.close();
  }, []);

  const db = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;

  return (
    <SiteLayout>
      <section className="bg-ink pb-16 pt-32 text-center text-white md:pt-40">
        <div className="mx-auto max-w-[760px] px-4">
          <h1 className="text-[32px] font-bold leading-[1.1] tracking-tight md:text-5xl xl:text-[64px]">Master your mix, by hand.</h1>
          <p className="mx-auto mt-6 max-w-[640px] text-base leading-relaxed text-white/75 md:text-lg">
            A clean mastering chain that runs in your browser: EQ, glue compression, stereo width, loudness and a brick-wall ceiling. Your file never leaves your computer.
          </p>
        </div>
      </section>

      <section className="bg-ink pb-20 text-white">
        <div className="mx-auto max-w-[1100px] px-4 md:px-8">
          <div
            className={`rounded-2xl border bg-deck p-5 md:p-8 ${over ? 'border-teal' : 'border-line'}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              load(e.dataTransfer.files[0]);
            }}
          >
            <input ref={inputRef} type="file" accept="audio/*,.wav,.mp3,.ogg" className="hidden" onChange={(e) => { load(e.target.files[0]); e.target.value = ''; }} />
            {!buffer ? (
              <button
                type="button"
                onClick={() => inputRef.current.click()}
                className="flex w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-line py-16 text-mute hover:border-teal hover:text-text"
              >
                <span className="grid h-16 w-16 place-items-center rounded-full bg-teal text-ink"><Upload size={28} /></span>
                <span className="text-lg font-bold text-white">{loading ? 'Reading your audio…' : 'Choose a track to master'}</span>
                <span className="text-sm">or drop a WAV, MP3 or OGG file here</span>
              </button>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    aria-label={playing ? 'Pause' : 'Play'}
                    onClick={() => (playing ? stop() : play())}
                    className="grid h-11 w-11 place-items-center rounded-full bg-teal text-ink hover:bg-teal-strong"
                  >
                    {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="translate-x-[1px]" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{file?.name}</div>
                    <div className="text-xs text-mute">{buffer.duration.toFixed(1)} s · {buffer.sampleRate / 1000} kHz · {buffer.numberOfChannels === 1 ? 'mono' : 'stereo'}</div>
                  </div>
                  <div className="flex rounded-full bg-panel p-1 text-sm font-semibold" role="group" aria-label="Compare">
                    <button type="button" aria-pressed={!mastered} onClick={() => setMastered(false)} className={`rounded-full px-4 py-1.5 ${!mastered ? 'bg-white text-ink' : 'text-mute'}`}>Before</button>
                    <button type="button" aria-pressed={mastered} onClick={() => setMastered(true)} className={`rounded-full px-4 py-1.5 ${mastered ? 'bg-teal text-ink' : 'text-mute'}`}>After</button>
                  </div>
                  <button type="button" onClick={() => inputRef.current.click()} className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-text hover:border-teal">Another file</button>
                </div>
                <div className="relative mt-5 h-28 cursor-pointer overflow-hidden rounded-lg bg-ink" onClick={seek} title="Click to jump">
                  <canvas ref={canvasRef} className="h-full w-full" />
                  <div ref={headRef} className="pointer-events-none absolute bottom-0 top-0 w-px bg-white" />
                </div>
              </>
            )}
            {loading && buffer && <p role="status" className="mt-4 text-sm text-mute">Reading your audio…</p>}
            {error && <p role="alert" className="mt-4 rounded-lg bg-rec/15 px-3 py-2 text-sm text-rec">{error}</p>}

            <div className="mt-8 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-mute">Starting points</span>
              {Object.keys(PRESETS).map((name) => (
                <button
                  type="button"
                  key={name}
                  onClick={() => {
                    setPreset(name);
                    setSettings(PRESETS[name]);
                  }}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${preset === name ? 'border-teal bg-teal/15 text-teal' : 'border-line text-mute hover:text-text'}`}
                >
                  {name}
                </button>
              ))}
              <button type="button" onClick={() => (setPreset('Flat'), setSettings(FLAT))} className="ml-auto inline-flex items-center gap-1 text-sm text-mute hover:text-text">
                <RotateCcw size={14} /> Reset
              </button>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Panel title="Tone">
                <Knob label="Low" value={settings.low} min={-8} max={8} step={0.5} defaultValue={0} onChange={set('low')} format={db} size={46} />
                <Knob label="Mid" value={settings.mid} min={-8} max={8} step={0.5} defaultValue={0} onChange={set('mid')} format={db} size={46} />
                <Knob label="High" value={settings.high} min={-8} max={8} step={0.5} defaultValue={0} onChange={set('high')} format={db} size={46} />
              </Panel>
              <Panel title="Glue">
                <Knob label="Threshold" value={settings.threshold} min={-40} max={0} step={1} defaultValue={-18} onChange={set('threshold')} format={(v) => `${v} dB`} size={46} />
                <Knob label="Ratio" value={settings.ratio} min={1} max={8} step={0.1} defaultValue={2} onChange={set('ratio')} format={(v) => `${v.toFixed(1)}:1`} size={46} />
              </Panel>
              <Panel title="Width">
                <Knob label="Stereo" value={settings.width} min={0} max={1.6} step={0.01} defaultValue={1} onChange={set('width')} format={(v) => `${Math.round(v * 100)}%`} size={46} />
              </Panel>
              <Panel title="Loudness">
                <Knob label="Gain" value={settings.gain} min={0} max={12} step={0.5} defaultValue={0} onChange={set('gain')} format={db} size={46} />
                <Knob label="Ceiling" value={settings.ceiling} min={-6} max={0} step={0.1} defaultValue={-1} onChange={set('ceiling')} format={db} size={46} />
              </Panel>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6">
              <p className="text-sm text-mute">Drag knobs up and down (Shift for fine steps). Double-click a knob to reset it.</p>
              <button
                type="button"
                disabled={!buffer || busy || loading}
                onClick={exportWav}
                className="inline-flex items-center gap-2 rounded-full bg-teal px-6 py-3 text-base font-bold text-ink hover:bg-teal-strong disabled:opacity-40"
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />} Download mastered WAV
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1312px] px-4 py-20 md:px-8 md:py-[120px] xl:px-0">
        <h2 className="text-center text-[32px] font-bold tracking-tight md:text-[40px]">What each stage does</h2>
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[
            ['Tone', 'Three broad shelves and a bell shape the overall balance: more weight down low, presence in the middle, air on top.'],
            ['Glue', 'A slow, gentle compressor holds the loud and quiet parts of the mix closer together so it feels like one performance.'],
            ['Width', 'Narrows or widens the stereo image by blending the left and right channels. 100% leaves it untouched.'],
            ['Loudness', 'Gain pushes the level up into a brick-wall limiter, which stops the peaks at the ceiling you choose.'],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl bg-paper p-6">
              <h3 className="text-xl font-bold">{t}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[#4a5568]">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-12 text-center">
          <Link to="/download" className="inline-flex items-center gap-2 rounded-full bg-slate-ink px-6 py-3 text-base font-bold text-white hover:bg-black">
            Make the mix in Velstave first <ArrowRight size={18} />
          </Link>
        </div>
      </section>
    </SiteLayout>
  );
}

function Panel({ title, children }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-mute">{title}</h3>
      <div className="flex flex-wrap gap-4">{children}</div>
    </div>
  );
}
