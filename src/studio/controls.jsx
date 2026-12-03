// Small shared studio controls: knobs, toggle buttons, level meters.
import { useEffect, useRef } from 'react';
import { engine } from '../audio/AudioEngine.js';

export function Knob({ label, value, min, max, step = 0.01, onChange, onStart, format = (v) => v.toFixed(2), defaultValue, size = 40, color = 'var(--color-teal)' }) {
  const drag = useRef(null);
  const f = (value - min) / (max - min);
  const angle = -135 + f * 270;
  const setFrom = (v) => {
    const clamped = Math.min(max, Math.max(min, v));
    const stepped = Math.round(clamped / step) * step;
    onChange(Number(stepped.toFixed(6)));
  };
  const onPointerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    onStart?.();
    drag.current = { y: e.clientY, v: value };
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const fine = e.shiftKey ? 0.2 : 1;
    const dy = drag.current.y - e.clientY;
    setFrom(drag.current.v + (dy / 150) * (max - min) * fine);
  };
  const end = () => (drag.current = null);
  const r = size / 2 - 4;
  const arc = (from, to) => {
    const a0 = ((from - 90) * Math.PI) / 180;
    const a1 = ((to - 90) * Math.PI) / 180;
    const x0 = size / 2 + r * Math.cos(a0);
    const y0 = size / 2 + r * Math.sin(a0);
    const x1 = size / 2 + r * Math.cos(a1);
    const y1 = size / 2 + r * Math.sin(a1);
    return `M ${x0} ${y0} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  return (
    <div className="flex flex-col items-center gap-1 no-select" title={`${label}: ${format(value)} (drag up/down, double-click to reset)`}>
      <svg
        width={size}
        height={size}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        tabIndex={0}
        className="cursor-ns-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-teal rounded-full"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => defaultValue !== undefined && (onStart?.(), onChange(defaultValue))}
        onKeyDown={(e) => {
          if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Home', 'End'].includes(e.key)) e.preventDefault();
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') (onStart?.(), setFrom(value + step * 5));
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') (onStart?.(), setFrom(value - step * 5));
          if (e.key === 'Home') (onStart?.(), setFrom(min));
          if (e.key === 'End') (onStart?.(), setFrom(max));
        }}
      >
        <path d={arc(-135, 135)} style={{ stroke: 'var(--color-line)' }} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        {f > 0.001 && <path d={arc(-135, angle)} style={{ stroke: color }} strokeWidth="3.5" fill="none" strokeLinecap="round" />}
        <circle cx={size / 2} cy={size / 2} r={r - 5} style={{ fill: 'var(--color-raised)' }} />
        <line
          x1={size / 2}
          y1={size / 2}
          x2={size / 2 + (r - 7) * Math.cos(((angle - 90) * Math.PI) / 180)}
          y2={size / 2 + (r - 7) * Math.sin(((angle - 90) * Math.PI) / 180)}
          style={{ stroke: 'var(--color-text)' }}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <div className="text-[10px] uppercase tracking-wide text-mute leading-none">{label}</div>
      <div className="font-mono text-[10px] text-text leading-none">{format(value)}</div>
    </div>
  );
}

export function Toggle({ on, onClick, children, title, tone = 'teal', className = '' }) {
  const tones = {
    teal: 'bg-teal text-ink border-teal',
    amber: 'bg-amber text-ink border-amber',
    rec: 'bg-rec text-white border-rec',
    sky: 'bg-sky-400 text-ink border-sky-400',
  };
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex items-center justify-center rounded-md border text-[11px] font-semibold transition-colors ${
        on ? tones[tone] : 'border-line bg-panel-2 text-mute hover:text-text hover:border-dim'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function IconButton({ children, title, onClick, disabled, active, className = '' }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center rounded-md transition-colors disabled:opacity-35 ${
        active ? 'bg-teal/15 text-teal' : 'text-mute hover:bg-raised hover:text-text'
      } ${className}`}
    >
      {children}
    </button>
  );
}

/** A live peak meter that reads the engine on every animation frame. */
export function Meter({ trackId, master = false, vertical = true, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    let raf;
    let held = 0;
    let level = 0;
    const draw = () => {
      const el = ref.current;
      if (el) {
        const peak = master ? engine.masterLevel() : engine.trackLevel(trackId);
        level = Math.max(peak, level * 0.9);
        held = Math.max(level, held - 0.006);
        const db = level > 0 ? 20 * Math.log10(level) : -90;
        const f = Math.max(0, Math.min(1, (db + 60) / 60));
        const bar = el.firstChild;
        const clip = el.lastChild;
        if (vertical) bar.style.height = `${f * 100}%`;
        else bar.style.width = `${f * 100}%`;
        clip.style.opacity = level >= 0.99 ? '1' : '0';
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [trackId, master, vertical]);
  return (
    <div ref={ref} className={`relative overflow-hidden rounded-sm bg-ink ${className}`} aria-hidden="true">
      <div
        className={`absolute ${vertical ? 'bottom-0 left-0 right-0' : 'left-0 top-0 bottom-0'}`}
        style={{
          background: vertical
            ? 'linear-gradient(to top, var(--color-meter) 0%, var(--color-meter) 60%, var(--color-amber) 85%, var(--color-rec) 100%)'
            : 'linear-gradient(to right, var(--color-meter) 0%, var(--color-meter) 60%, var(--color-amber) 85%, var(--color-rec) 100%)',
          backgroundSize: vertical ? '100% var(--meter-len, 100%)' : 'var(--meter-len, 100%) 100%',
          height: vertical ? '0%' : undefined,
          width: vertical ? undefined : '0%',
        }}
      />
      <div className={`absolute bg-rec ${vertical ? 'top-0 left-0 right-0 h-[3px]' : 'right-0 top-0 bottom-0 w-[3px]'}`} style={{ opacity: 0 }} />
    </div>
  );
}

export const gainToDb = (g) => (g <= 0.0001 ? '-∞' : (20 * Math.log10(g)).toFixed(1));
