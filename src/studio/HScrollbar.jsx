// A large, always-visible horizontal scrollbar for a scrolling editor whose
// left `offset` pixels stay pinned (track headers, piano keys). It drives the
// editor's own scroll position, so the ruler, grid, clips and playhead (all
// inside that one scroller) always move together. Shift + mouse wheel scrolls
// sideways; trackpads scroll the editor natively and the bar follows.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const MIN_THUMB = 48;

// `onUserScroll` is told whenever the person (not the program) scrolls: dragging, the bar's keys and
// buttons, Shift + wheel, or a sideways wheel (trackpad). `onHold(true|false)` is told when the
// person presses and releases the bar, so the caller can wait while it is held.
export default function HScrollbar({ target, offset = 0, label = 'Scroll horizontally', onUserScroll, onHold }) {
  const told = useRef(onUserScroll);
  told.current = onUserScroll;
  const held = useRef(onHold);
  held.current = onHold;
  const track = useRef(null);
  const drag = useRef(null);
  const [m, setM] = useState({ client: 0, scroll: 0, left: 0, trackW: 0 });

  useEffect(() => {
    const el = target.current;
    if (!el) return undefined;
    const read = () => setM({ client: el.clientWidth, scroll: el.scrollWidth, left: el.scrollLeft, trackW: track.current?.clientWidth || 0 });
    read();
    el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (track.current) ro.observe(track.current);
    // the content grows and shrinks with zoom and song length
    const mo = new MutationObserver(read);
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    const onWheel = (e) => {
      if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        told.current?.();
        el.scrollLeft += e.deltaY;
      } else if (Math.abs(e.deltaX) >= 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        // a sideways trackpad swipe scrolls natively; the person is navigating. A mostly vertical
        // swipe (scrolling the tracks) carries a little sideways noise and doesn't count.
        told.current?.();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('scroll', read);
      el.removeEventListener('wheel', onWheel);
      ro.disconnect();
      mo.disconnect();
    };
  }, [target]);

  const max = Math.max(0, m.scroll - m.client);
  const visible = Math.max(1, m.client - offset);
  const total = Math.max(visible, m.scroll - offset);
  const thumbW = max > 0 ? Math.min(m.trackW, Math.max(MIN_THUMB, (m.trackW * visible) / total)) : m.trackW;
  const room = Math.max(1, m.trackW - thumbW);
  const thumbX = max > 0 ? (Math.min(m.left, max) / max) * room : 0;

  const scrollTo = (left) => {
    told.current?.();
    const el = target.current;
    if (el) el.scrollLeft = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, left));
  };
  const nudge = (fraction) => scrollTo((target.current?.scrollLeft || 0) + visible * fraction);

  const beginDrag = (e, startLeft) => {
    if (e.button !== 0 || max <= 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, left: startLeft };
    held.current?.(true);
  };
  const onMove = (e) => {
    if (!drag.current) return;
    scrollTo(drag.current.left + ((e.clientX - drag.current.x) * max) / room);
  };
  const endDrag = () => {
    if (drag.current) held.current?.(false);
    drag.current = null;
  };
  // clicking the bar outside the handle centres the handle there, then drags
  const onTrackDown = (e) => {
    if (e.target !== e.currentTarget || max <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const left = ((e.clientX - rect.left - thumbW / 2) / room) * max;
    scrollTo(left);
    beginDrag(e, Math.max(0, Math.min(max, left)));
  };
  const onKey = (e) => {
    const keys = { ArrowLeft: -0.1, ArrowRight: 0.1, PageUp: -0.9, PageDown: 0.9 };
    if (keys[e.key]) nudge(keys[e.key]);
    else if (e.key === 'Home') scrollTo(0);
    else if (e.key === 'End') scrollTo(max);
    else return;
    e.preventDefault();
  };

  const btn = 'grid h-full w-6 shrink-0 place-items-center text-mute hover:bg-raised hover:text-text disabled:opacity-30';
  return (
    <div className="flex h-[18px] shrink-0 items-stretch border-t border-line bg-panel-2" data-hscrollbar="">
      {offset > 0 && <div className="shrink-0 border-r border-line" style={{ width: offset }} />}
      <button type="button" tabIndex={-1} aria-label={`${label}: left`} disabled={m.left <= 0} onClick={() => nudge(-0.5)} className={btn}><ChevronLeft size={14} /></button>
      <div
        ref={track}
        role="scrollbar"
        aria-label={label}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={max > 0 ? Math.round((m.left / max) * 100) : 0}
        tabIndex={0}
        onKeyDown={onKey}
        onPointerDown={onTrackDown}
        onPointerMove={onMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative my-[3px] min-w-0 flex-1 cursor-pointer rounded-full bg-ink/70 outline-none focus-visible:ring-1 focus-visible:ring-teal"
        style={{ touchAction: 'none' }}
      >
        <div
          data-hscrollbar-thumb=""
          onPointerDown={(e) => beginDrag(e, target.current?.scrollLeft || 0)}
          onPointerMove={onMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={`absolute inset-y-0 rounded-full ${max > 0 ? 'cursor-grab bg-[var(--color-scroll)] hover:bg-teal active:cursor-grabbing active:bg-teal' : 'bg-line'}`}
          style={{ left: thumbX, width: thumbW, touchAction: 'none' }}
        />
      </div>
      <button type="button" tabIndex={-1} aria-label={`${label}: right`} disabled={m.left >= max} onClick={() => nudge(0.5)} className={btn}><ChevronRight size={14} /></button>
    </div>
  );
}
