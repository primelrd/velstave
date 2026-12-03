// Settings → Hardware tests: a live MIDI monitor and a microphone check, so the
// musician can confirm their own devices work. Nothing here pretends to pass:
// every result comes from what the connected hardware actually sends.
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, Square, Circle, Headphones, AlertTriangle, Activity } from 'lucide-react';
import { engine, audioLatencySetting, setAudioLatencySetting } from '../audio/AudioEngine.js';
import { useT } from './i18n.jsx';
import { parseMidi, describeMidi } from './midiMessages.js';
import { version as APP_VERSION } from '../../package.json';

const LOG_LIMIT = 60;

export function MidiMonitor() {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const [inputs, setInputs] = useState(null);
  const [log, setLog] = useState([]);
  const [held, setHeld] = useState({});
  const [error, setError] = useState('');
  useEffect(() => {
    const t = (k) => tRef.current(k);
    if (!navigator.requestMIDIAccess) {
      setError(t('diag.midiUnsupported'));
      return undefined;
    }
    let access;
    let alive = true;
    const listeners = new Map();
    const push = (line) => setLog((l) => [{ at: new Date().toLocaleTimeString(), line }, ...l].slice(0, LOG_LIMIT));
    const bind = () => {
      if (!alive) return;
      const list = [];
      access.inputs.forEach((input) => {
        list.push({ id: input.id, name: input.name || 'MIDI input', maker: input.manufacturer || '', state: input.state });
        if (listeners.has(input.id)) return;
        const onMessage = (e) => {
          const m = parseMidi(e.data);
          if (m.type === 'clock' || m.type === 'active-sensing') return;
          push(`${input.name || 'MIDI'}: ${describeMidi(m)}`);
          if (m.type === 'note-on') setHeld((h) => ({ ...h, [`${m.channel}:${m.note}`]: m }));
          if (m.type === 'note-off') setHeld((h) => { const n = { ...h }; delete n[`${m.channel}:${m.note}`]; return n; });
        };
        // addEventListener keeps the studio's own note handler working alongside
        input.addEventListener('midimessage', onMessage);
        listeners.set(input.id, { input, onMessage });
      });
      setInputs(list);
    };
    navigator.requestMIDIAccess().then((a) => {
      access = a;
      bind();
      access.addEventListener('statechange', (e) => {
        push(`${e.port.type === 'input' ? 'Input' : 'Output'} “${e.port.name}”: ${e.port.state}`);
        if (e.port.state === 'disconnected') setHeld({});
        bind();
      });
    }).catch((err) => alive && setError(`${t('diag.midiUnsupported')} ${err.message || ''}`));
    return () => {
      alive = false;
      listeners.forEach(({ input, onMessage }) => input.removeEventListener('midimessage', onMessage));
    };
  }, []);
  const live = (inputs || []).filter((i) => i.state !== 'disconnected');
  return (
    <section aria-label={t('diag.midi')} className="space-y-2 rounded-lg border border-line p-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-text"><Keyboard size={15} /> {t('diag.midi')}</h4>
      {error && <p className="text-xs text-rec">{error}</p>}
      {inputs && live.length === 0 && <p className="text-xs text-mute">{t('diag.midiNone')}</p>}
      {live.length > 0 && (
        <ul className="space-y-1 text-xs" aria-label="MIDI inputs">
          {live.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-text"><span className="h-2 w-2 rounded-full bg-teal" />{i.name}{i.maker && <span className="text-dim">· {i.maker}</span>}</li>
          ))}
        </ul>
      )}
      <p className="text-xs text-mute">{t('diag.midiRoute')}</p>
      <div className="flex min-h-6 flex-wrap gap-1" aria-label="Notes held now">
        {Object.values(held).map((m) => <span key={`${m.channel}:${m.note}`} className="rounded bg-teal/20 px-1.5 py-0.5 font-mono text-[11px] text-teal">{m.name} v{m.velocity}</span>)}
      </div>
      <div className="flex items-center justify-between text-[11px] text-dim">
        <span>{t('diag.midiLog')}</span>
        <button type="button" onClick={() => setLog([])} className="rounded px-1.5 py-0.5 hover:text-text">{t('diag.clear')}</button>
      </div>
      <ol aria-label="MIDI messages" className="studio-scroll h-28 overflow-auto rounded bg-ink p-2 font-mono text-[11px] leading-relaxed text-text" dir="ltr">
        {log.map((l, i) => <li key={log.length - i}><span className="text-dim">{l.at}</span> {l.line}</li>)}
      </ol>
    </section>
  );
}

const dbOf = (v) => (v > 1e-5 ? 20 * Math.log10(v) : -100);

export function MicTest({ prefs }) {
  const t = useT();
  const [state, setState] = useState('idle'); // idle | live | recording
  const [level, setLevel] = useState(-100);
  const [message, setMessage] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [monitor, setMonitor] = useState(false);
  const [monitorVolume, setMonitorVolume] = useState(0.5);
  const [take, setTake] = useState(null);
  const rig = useRef(null);

  const stop = () => {
    const r = rig.current;
    rig.current = null;
    if (!r) return;
    cancelAnimationFrame(r.raf);
    clearTimeout(r.recordTimer);
    if (r.recorder?.state === 'recording') r.recorder.stop();
    r.stream.getTracks().forEach((track) => track.stop());
    r.ctx.close().catch(() => {});
    setState('idle');
    setLevel(-100);
  };
  useEffect(() => stop, []);
  useEffect(() => () => take && URL.revokeObjectURL(take.url), [take]);
  useEffect(() => {
    const r = rig.current;
    if (r) r.monitorGain.gain.setTargetAtTime(monitor ? monitorVolume : 0, r.ctx.currentTime, 0.02);
  }, [monitor, monitorVolume]);

  const start = async () => {
    stop();
    setMessage('');
    let stream;
    try {
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      if (prefs.inputId) audio.deviceId = { exact: prefs.inputId };
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (err) {
      const name = err?.name || '';
      setMessage(name === 'NotAllowedError' || name === 'SecurityError' ? t('diag.denied') : name === 'NotFoundError' || name === 'OverconstrainedError' ? t('diag.noMic') : err.message);
      return;
    }
    const track = stream.getAudioTracks()[0];
    setDeviceName(track?.label || '');
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    if (prefs.outputId && typeof ctx.setSinkId === 'function') await ctx.setSinkId(prefs.outputId).catch(() => {});
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const monitorGain = ctx.createGain();
    monitorGain.gain.value = monitor ? monitorVolume : 0;
    source.connect(analyser);
    source.connect(monitorGain).connect(ctx.destination);
    const data = new Float32Array(analyser.fftSize);
    const r = { stream, ctx, analyser, monitorGain, raf: 0, recorder: null, recordTimer: 0 };
    rig.current = r;
    track?.addEventListener('ended', () => {
      if (rig.current !== r) return;
      stop();
      setMessage(t('diag.unplugged'));
    });
    const tick = () => {
      if (rig.current !== r) return;
      analyser.getFloatTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
      setLevel((prev) => Math.max(dbOf(peak), prev - 1.5));
      r.raf = requestAnimationFrame(tick);
    };
    tick();
    setState('live');
  };

  const record = () => {
    const r = rig.current;
    if (!r || typeof MediaRecorder === 'undefined') return;
    const chunks = [];
    const recorder = new MediaRecorder(r.stream);
    r.recorder = recorder;
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      let peak = 0;
      try {
        const decodeCtx = new OfflineAudioContext(1, 1, 44100);
        const buffer = await decodeCtx.decodeAudioData(await blob.arrayBuffer());
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const d = buffer.getChannelData(c);
          for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        }
      } catch {
        /* undecodable: reported as silent below */
      }
      setTake((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url: URL.createObjectURL(blob), peakDb: dbOf(peak) };
      });
      setMessage(peak > 0.003 ? t('diag.heard', { db: dbOf(peak).toFixed(1) }) : t('diag.silent'));
      if (rig.current === r) setState('live');
    };
    recorder.start();
    setState('recording');
    r.recordTimer = setTimeout(() => recorder.state === 'recording' && recorder.stop(), 5000);
  };

  const meter = Math.max(0, Math.min(1, (level + 60) / 60));
  return (
    <section aria-label={t('diag.mic')} className="space-y-2 rounded-lg border border-line p-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-text"><Mic size={15} /> {t('diag.mic')}</h4>
      <p className="flex items-start gap-1.5 text-xs text-amber-300"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {t('diag.feedback')}</p>
      <div className="flex flex-wrap items-center gap-2">
        {state === 'idle' ? (
          <button type="button" onClick={start} className="rounded-md bg-teal px-3 py-1.5 text-xs font-semibold text-ink hover:bg-teal-strong">{t('diag.micStart')}</button>
        ) : (
          <button type="button" onClick={stop} className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-teal"><Square size={12} /> {t('diag.micStop')}</button>
        )}
        <button type="button" disabled={state !== 'live'} onClick={record} className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-text hover:border-rec disabled:opacity-40">
          <Circle size={12} className="text-rec" /> {state === 'recording' ? t('diag.recording') : t('diag.record')}
        </button>
      </div>
      {deviceName && state !== 'idle' && <p className="text-xs text-mute">{t('diag.device', { name: deviceName })}</p>}
      <div className="flex items-center gap-2 text-xs text-mute">
        <span className="w-20 shrink-0">{t('diag.level')}</span>
        <div role="meter" aria-label={t('diag.level')} aria-valuemin={-60} aria-valuemax={0} aria-valuenow={Math.round(level)} className="h-2.5 flex-1 overflow-hidden rounded bg-ink">
          <div className={`h-full ${level > -3 ? 'bg-rec' : level > -12 ? 'bg-amber-400' : 'bg-teal'}`} style={{ width: `${meter * 100}%` }} />
        </div>
        <span className="w-14 text-right font-mono text-text">{level <= -99 ? '-∞' : `${level.toFixed(0)} dB`}</span>
      </div>
      <label className="flex items-center gap-2 text-xs text-text">
        <input type="checkbox" className="accent-teal" checked={monitor} onChange={(e) => setMonitor(e.target.checked)} />
        <Headphones size={13} /> {t('diag.monitor')}
      </label>
      {monitor && (
        <label className="flex items-center gap-2 text-xs text-mute">
          {t('diag.monitorVolume')}
          <input type="range" min={0} max={1} step={0.01} value={monitorVolume} onChange={(e) => setMonitorVolume(Number(e.target.value))} className="fader flex-1" />
        </label>
      )}
      {message && <p role="status" className="text-xs text-teal">{message}</p>}
      {take && <audio controls src={take.url} className="h-8 w-full" aria-label="Test recording" />}
    </section>
  );
}

/** Audio engine health: the numbers that explain stutters, refreshed every second. */
function AudioHealth() {
  const [copied, setCopied] = useState('');
  const [d, setD] = useState(() => window.slatewaveDiagnostics?.() || {});
  const [latency, setLatency] = useState(audioLatencySetting);
  useEffect(() => {
    const id = setInterval(() => setD(window.slatewaveDiagnostics?.() || {}), 1000);
    return () => clearInterval(id);
  }, []);
  const a = d.audio;
  const s = d.scheduler || {};
  const row = (k, v) => <div className="flex justify-between gap-3"><dt className="text-mute">{k}</dt><dd className="text-text" data-health={k}>{v}</dd></div>;
  return (
    <section aria-label="Audio engine" className="space-y-2 rounded-lg border border-line p-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-text"><Activity size={15} /> Audio engine
        {/* for bug reports: the engine's own state as text (track names included; check before sharing) */}
        <button type="button" data-copy-diagnostics="" onClick={async () => { const d = { version: APP_VERSION, ...engine.diagnostics() }; try { await navigator.clipboard.writeText(JSON.stringify(d, null, 1)); setCopied('Copied'); } catch { setCopied('Could not copy'); } setTimeout(() => setCopied(''), 2000); }} className="ml-auto rounded border border-line px-2 py-0.5 text-[11px] font-normal text-text hover:border-teal">{copied || 'Copy diagnostics'}</button>
      </h4>
      {!a ? <p className="text-xs text-mute">The audio engine starts when you play or record.</p> : (
        <dl className="grid gap-1 text-xs">
          {row('State', a.state)}
          {row('Sample rate', `${a.sampleRate} Hz`)}
          {row('Output', a.outputDevice)}
          {row('Buffer', `${a.latencySetting} · ${a.baseLatencyMs} ms + ${a.outputLatencyMs} ms output`)}
          {row('Scheduler', s.ticks ? `${s.ticks} ticks · worst gap ${Math.round(s.worstGapMs || 0)} ms · ${s.lateWindows || 0} late` : 'not playing yet')}
          {row('Window', s.visibility)}
          {row('Plugin delay compensation', `${d.pdcMs ?? 0} ms`)}
          {row('Sound card dropouts', typeof a.playout === 'string' ? a.playout : `${a.playout.fallbackFramesEvents} (${a.playout.fallbackDurationMs} ms)`)}
        </dl>
      )}
      <label className="flex items-center justify-between gap-3 text-xs text-text">Buffer size
        <select aria-label="Audio buffer" value={latency} onChange={(e) => { setAudioLatencySetting(e.target.value); setLatency(e.target.value); }} className="rounded border border-line bg-ink px-2 py-1 text-text">
          <option value="interactive">Smallest (live playing, more strain)</option>
          <option value="balanced">Balanced (default)</option>
          <option value="playback">Safest (heavy projects)</option>
        </select>
      </label>
      <p className="text-[11px] text-dim">A late scheduler or sound-card dropouts mean the computer could not keep up: pick a safer buffer (applies after restarting Velstave). Velstave keeps full audio priority when it is minimized or behind other windows.</p>
      <div className="space-y-1.5 border-t border-line pt-2" data-audio-watchdog={s.watchdog || 'off'}>
        <div className="text-xs font-semibold text-text">Audio watchdog {s.watchdog === 'on' ? '· watching' : '· starts with the audio'}</div>
        <p className="text-xs text-mute">Twice a second it checks that the audio clock is moving and that no track sends broken values. If the audio gets stuck it is restarted on its own, keeping your place in the song.</p>
        {(s.incidents || []).length > 0 ? (
          <ol className="space-y-1 text-xs" aria-label="Audio incidents" data-incidents={(s.incidents || []).length}>
            {[...(s.incidents || [])].reverse().map((x, i) => <li key={i} className="rounded border border-line px-2 py-1"><span className="font-mono text-mute">{x.at.slice(11, 19)}</span> <span className="text-text">{x.message}</span> <span className="text-amber">→ {x.action}</span></li>)}
          </ol>
        ) : <p className="text-xs text-dim">No incidents since Velstave started.</p>}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-mute">Test recovery:</span>
          {[['nan', 'Broken values'], ['hang', 'Stuck effect (2.5 s)'], ['throw', 'Effect error']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => engine.testRecovery(k)} className="rounded border border-line px-2 py-0.5 text-text hover:border-teal" data-test-recovery={k}>{label}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

function PhantomLog() {
  const t = useT();
  const [log, setLog] = useState(() => window.slatewaveDiagnostics?.().phantomLog || []);
  useEffect(() => {
    const id = setInterval(() => setLog(window.slatewaveDiagnostics?.().phantomLog || []), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <section aria-label={t('diag.phantom')} className="space-y-2 rounded-lg border border-line p-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-text"><AlertTriangle size={15} /> {t('diag.phantom')}</h4>
      <p className="text-xs text-mute">{t('diag.phantomHint')}</p>
      {log.length === 0 ? <p className="text-xs text-teal">{t('diag.phantomNone')}</p> : (
        <ol aria-label="Unexpected sounds" className="studio-scroll max-h-28 overflow-auto rounded bg-ink p-2 font-mono text-[11px] text-text" dir="ltr">
          {log.slice().reverse().map((e, i) => <li key={i}>{new Date(e.at).toLocaleTimeString()} · {e.track} · {e.levelDb} dB{e.effects.length ? ` · ${e.effects.join(', ')}` : ''}</li>)}
        </ol>
      )}
    </section>
  );
}

export default function DiagnosticsPanel({ prefs }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <p className="text-xs text-mute">{t('diag.unverified')}</p>
      <AudioHealth />
      <PhantomLog />
      <MicTest prefs={prefs} />
      <MidiMonitor />
    </div>
  );
}
