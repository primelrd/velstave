// Follow Playhead: while a song plays, the timeline view moves along with the
// playhead. The person's own scrolling (dragging the scrollbar, the wheel, a
// sideways trackpad swipe, the scrollbar's keys) always wins: it holds the view
// where they put it. Following comes back by itself once they have left the
// scrolling alone for RESUME_MS (never while the scrollbar is still held), or at
// once with "Back to playhead", a seek, Play or Go to start. A loop wrap doesn't
// count as asking. With Follow Playhead off (saved with the song) the view never
// moves by itself.
//
// 1.3.5 paused following on the first manual scroll and only resumed on Back, a
// seek or Play, so after one stray trackpad nudge the view stopped following for
// the rest of the song. 1.3.6 adds the inactivity resume and the held state.
export const RESUME_MS = 2500;

const state = { paused: false, held: false, lastInput: 0 };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(state.paused));
const now = () => performance.now();

/** Is following paused right now? Also where the inactivity resume happens. */
export function followPaused() {
  if (state.paused && !state.held && now() - state.lastInput >= RESUME_MS) {
    state.paused = false;
    emit();
  }
  return state.paused;
}
/** The person scrolled the timeline themselves (each wheel step, drag move, key or button press). */
export function pauseFollow() {
  state.lastInput = now();
  if (!state.paused) { state.paused = true; emit(); }
}
/** The person pressed (true) or released (false) the scrollbar: no resume while it is held. */
export function holdFollow(on) {
  state.held = !!on;
  if (on) pauseFollow();
  else state.lastInput = now();
}
/** Follow again at once (Back to playhead, a seek, Play, Go to start). */
export function resumeFollow() {
  state.held = false;
  if (state.paused) { state.paused = false; emit(); }
}
export function onFollowChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
/** The song's setting (on unless turned off). */
export const followEnabled = (project) => project?.followPlayhead !== false;

/** Where the playhead sits in the view while following (share of the visible width). */
export const FOLLOW_AT = 0.75;
/**
 * The scroll position the view should have while following, or null to leave it.
 * Smooth: once the playhead reaches FOLLOW_AT of the view, the view moves with it
 * frame by frame. If the playhead is out of view (Back, a seek, a loop wrap while
 * following) the view jumps so the playhead is near the left edge.
 */
export function followTarget(x, scrollLeft, visible) {
  if (visible <= 0) return null;
  if (x < scrollLeft || x > scrollLeft + visible) return Math.max(0, x - visible * 0.1);
  const at = scrollLeft + visible * FOLLOW_AT;
  if (x > at) return Math.max(0, x - visible * FOLLOW_AT);
  return null;
}
