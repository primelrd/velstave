import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/AudioEngine.js';

/** Draw the actual post-limiter master signal; no synthetic animation. */
export default function MasterVisualizer({ compact = false }) {
  const canvas = useRef(null);
  const [mode, setMode] = useState('spectrum');
  useEffect(() => {
    let frame;
    let samples;
    let previous;
    const draw = () => {
      const el = canvas.current;
      if (!el) return;
      const width = Math.max(1, el.clientWidth);
      const height = Math.max(1, el.clientHeight);
      const ratio = window.devicePixelRatio || 1;
      if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) {
        el.width = Math.round(width * ratio);
        el.height = Math.round(height * ratio);
      }
      const ctx = el.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const style = getComputedStyle(el);
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = style.getPropertyValue('--color-line').trim() || '#45515a';
      ctx.beginPath(); ctx.moveTo(0, height / 2); ctx.lineTo(width, height / 2); ctx.stroke();
      const analyser = engine.master?.analyser;
      if (analyser) {
        const size = mode === 'spectrum' ? analyser.frequencyBinCount : analyser.fftSize;
        if (previous !== analyser || samples?.length !== size) {
          samples = new Uint8Array(size);
          previous = analyser;
        }
        ctx.strokeStyle = style.getPropertyValue('--color-teal').trim() || '#2dd4bf';
        ctx.fillStyle = ctx.strokeStyle;
        if (mode === 'spectrum') {
          analyser.getByteFrequencyData(samples);
          const count = 64;
          const nyquist = (engine.ctx?.sampleRate || 44100) / 2;
          for (let i = 0; i < count; i++) {
            const low = Math.floor(20 * (nyquist / 20) ** (i / count) / nyquist * size);
            const high = Math.max(low + 1, Math.floor(20 * (nyquist / 20) ** ((i + 1) / count) / nyquist * size));
            let peak = 0;
            for (let bin = low; bin < Math.min(size, high); bin++) peak = Math.max(peak, samples[bin]);
            const h = peak / 255 * (height - 4);
            ctx.fillRect(i * width / count, height - h, Math.max(1, width / count - 1), h);
          }
        } else {
          analyser.getByteTimeDomainData(samples);
          ctx.beginPath();
          for (let x = 0; x < width; x++) {
            const y = (samples[Math.floor(x / width * size)] / 255) * height;
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  if (compact) return (
    <button type="button" aria-label={`Transport ${mode}; switch visualizer`} title="Switch spectrum / waveform" onClick={() => setMode(mode === 'spectrum' ? 'waveform' : 'spectrum')} className="hidden h-8 w-24 shrink-0 overflow-hidden rounded border border-line bg-ink min-[1400px]:block">
      <canvas ref={canvas} role="img" aria-label={`Transport master ${mode}`} className="h-full w-full" />
    </button>
  );
  return (
    <section aria-label="Live master visualizer" className="flex w-72 min-w-56 shrink-0 flex-col gap-3 rounded-lg border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
        <span className="mr-auto font-semibold text-text">Master signal</span>
        {['spectrum', 'waveform'].map((value) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`rounded border px-2 py-1 ${mode === value ? 'border-teal text-teal' : 'border-line'}`}>{value === 'spectrum' ? 'Spectrum' : 'Waveform'}</button>
        ))}
      </div>
      <canvas ref={canvas} role="img" aria-label={`Live master ${mode}`} className="min-h-24 w-full flex-1 rounded bg-ink" />
      <p className="text-xs text-dim">Live output after the master limiter. Play the song or an instrument to see its signal.</p>
    </section>
  );
}
