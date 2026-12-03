// Project state with undo/redo. Edits are written as functions that mutate a
// fresh copy of the project; drags take one snapshot up front and then update
// without recording each mouse move.
import { useCallback, useRef, useState } from 'react';
import { clone } from './model.js';

const LIMIT = 80;

export function useProject(initial) {
  const [state, setState] = useState(() => ({ present: initial, past: [], future: [] }));
  const ref = useRef(state);
  // Saving and native close callbacks can run before React paints an edit.
  // Keep the authoritative snapshot current synchronously, including batched
  // edits, so getProject() never returns the previous render's document.
  const commit = useCallback((next) => {
    ref.current = next;
    setState(next);
  }, []);

  const update = useCallback((mutate, { record = true } = {}) => {
    const s = ref.current;
    const next = clone(s.present);
    mutate(next);
    commit(record
      ? { present: next, past: [...s.past.slice(-(LIMIT - 1)), s.present], future: [] }
      : { ...s, present: next });
  }, [commit]);

  /** Remember the current state for undo before a drag that updates silently. */
  const snapshot = useCallback(() => {
    const s = ref.current;
    commit({ present: s.present, past: [...s.past.slice(-(LIMIT - 1)), s.present], future: [] });
  }, [commit]);

  const undo = useCallback(() => {
    const s = ref.current;
    if (s.past.length) commit({ present: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.present, ...s.future] });
  }, [commit]);

  const redo = useCallback(() => {
    const s = ref.current;
    if (s.future.length) commit({ present: s.future[0], past: [...s.past, s.present], future: s.future.slice(1) });
  }, [commit]);

  const replace = useCallback((project) => commit({ present: project, past: [], future: [] }), [commit]);
  const getProject = useCallback(() => ref.current.present, []);

  return {
    project: state.present,
    getProject,
    update,
    snapshot,
    undo,
    redo,
    replace,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
