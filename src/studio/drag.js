/** Follow the pointer until release. onMove gets (dx, dy, event). */
export function startDrag(e, onMove, onEnd) {
  // A second finger (or another pointer) must not move or finish this drag.
  const pointerId = e.pointerId;
  const target = e.currentTarget;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  let ended = false;
  const ownsPointer = (ev) => pointerId == null || ev.pointerId == null || ev.pointerId === pointerId;
  if (e.cancelable) e.preventDefault();
  try { target?.setPointerCapture?.(pointerId); } catch { /* The pointer may already have been released. */ }
  const move = (ev) => {
    if (!ownsPointer(ev)) return;
    if (ev.cancelable) ev.preventDefault();
    const dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    moved = true;
    onMove(dx, dy, ev);
  };
  const up = (ev) => {
    if (ended || (ev.type !== 'blur' && !ownsPointer(ev))) return;
    ended = true;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('blur', up);
    try { target?.releasePointerCapture?.(pointerId); } catch { /* The target can disappear after a cross-track move. */ }
    onEnd?.(moved, ev);
  };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('blur', up);
}
