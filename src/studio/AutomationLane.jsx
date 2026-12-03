// Volume or pan automation drawn under a track: click to add a point, drag
// points to move them, double-click a point to remove it.
import { snapBeat, uid } from './model.js';
import { startDrag } from './drag.js';

export const AUTO_H = 64;

export default function AutomationLane({ track, project, update, snapshot, width }) {
  const kind = track.autoLane;
  const points = [...(track.automation?.[kind] || [])].sort((a, b) => a.beat - b.beat);
  const zoom = project.zoom;
  const pad = 6;
  const h = AUTO_H - pad * 2;
  const yOf = (v) => pad + (1 - v) * h;
  const vOf = (y) => Math.max(0, Math.min(1, 1 - (y - pad) / h));
  const fallback = kind === 'volume' ? 1 : (track.pan + 1) / 2;

  const setPoints = (fn, opts) =>
    update((p) => {
      const t = p.tracks.find((x) => x.id === track.id);
      t.automation = t.automation || { volume: [], pan: [] };
      t.automation[kind] = fn(t.automation[kind] || []);
    }, opts);

  const onLaneDown = (e) => {
    if (e.button !== 0 || e.target.dataset.point) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const beat = Math.max(0, snapBeat(project, (e.clientX - rect.left) / zoom));
    const value = vOf(e.clientY - rect.top);
    const id = uid('a');
    setPoints((pts) => [...pts, { id, beat, value }]);
    dragPoint(e, { id, beat, value }, rect);
  };

  const dragPoint = (e, pt, rect) => {
    startDrag(e, (dx, dy) => {
      const beat = Math.max(0, snapBeat(project, pt.beat + dx / zoom));
      const value = vOf(yOf(pt.value) + dy);
      setPoints((pts) => pts.map((q) => (q.id === pt.id ? { ...q, beat, value } : q)), { record: false });
    });
    void rect;
  };

  const path = points.length
    ? [`M 0 ${yOf(points[0].value)}`, ...points.map((p) => `L ${p.beat * zoom} ${yOf(p.value)}`), `L ${width} ${yOf(points[points.length - 1].value)}`].join(' ')
    : `M 0 ${yOf(fallback)} L ${width} ${yOf(fallback)}`;

  const label = kind === 'volume' ? 'Volume' : 'Pan';
  return (
    <div
      className="relative border-b border-line-soft bg-deck/80"
      style={{ height: AUTO_H, width, touchAction: 'none' }}
      onPointerDown={onLaneDown}
      title={`${label} automation: click to add a point, drag to move, double-click a point to delete`}
    >
      <svg className="absolute inset-0" width={width} height={AUTO_H}>
        {kind === 'pan' && <line x1={0} x2={width} y1={yOf(0.5)} y2={yOf(0.5)} style={{ stroke: 'var(--color-line)' }} strokeDasharray="3 4" />}
        <path d={path} fill="none" stroke={track.color} strokeWidth="2" strokeDasharray={points.length ? undefined : '5 5'} opacity={points.length ? 1 : 0.5} />
        {points.map((p) => (
          <circle
            key={p.id}
            data-point="1"
            cx={p.beat * zoom}
            cy={yOf(p.value)}
            r="5"
            style={{ fill: 'var(--color-ink)' }}
            stroke={track.color}
            strokeWidth="2"
            className="cursor-move"
            role="slider"
            tabIndex={0}
            aria-label={`${label} automation at beat ${(p.beat + 1).toFixed(2)}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(p.value * 100)}
            onKeyDown={(e) => {
              const step = project.snap ? 4 / project.grid : 0.0625;
              let beat = p.beat;
              let value = p.value;
              if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                e.stopPropagation();
                setPoints((pts) => pts.filter((q) => q.id !== p.id));
                return;
              }
              if (e.key === 'ArrowLeft') beat = Math.max(0, beat - step);
              else if (e.key === 'ArrowRight') beat = Math.min(width / zoom, beat + step);
              else if (e.key === 'ArrowUp') value = Math.min(1, value + (e.shiftKey ? 0.1 : 0.01));
              else if (e.key === 'ArrowDown') value = Math.max(0, value - (e.shiftKey ? 0.1 : 0.01));
              else if (e.key === 'Home') value = 0;
              else if (e.key === 'End') value = 1;
              else return;
              e.preventDefault();
              e.stopPropagation();
              setPoints((pts) => pts.map((q) => q.id === p.id ? { ...q, beat, value } : q));
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              snapshot();
              dragPoint(e, p);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setPoints((pts) => pts.filter((q) => q.id !== p.id));
            }}
          >
            <title>{kind === 'volume' ? `${Math.round(p.value * 100)}%` : p.value < 0.48 ? `L ${Math.round((0.5 - p.value) * 200)}` : p.value > 0.52 ? `R ${Math.round((p.value - 0.5) * 200)}` : 'Center'}</title>
          </circle>
        ))}
      </svg>
      <div className="pointer-events-none sticky left-2 top-1 inline-block rounded bg-ink/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-mute">
        {label} {points.length === 0 && '· click to add points'}
      </div>
    </div>
  );
}
