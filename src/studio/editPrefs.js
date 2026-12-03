// Editing preferences kept on this computer (not in the song): what a
// right-click does, and which tool the piano roll starts with.
import { useEffect, useState } from 'react';

const KEY = 'slatewave:edit';
const DEFAULTS = {
  // 'notes': right-click erases notes, clips get their menu (Velstave's original behaviour)
  // 'all': right-click erases notes and clips; 'none': right-click always opens a menu
  rightClick: 'notes',
  pianoTool: 'draw',
};
const listeners = new Set();

export function getEditPrefs() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setEditPrefs(patch) {
  const next = { ...getEditPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: keep for this session only */ }
  for (const fn of listeners) fn(next);
  return next;
}

export const erasesNotes = (prefs) => prefs.rightClick !== 'none';
export const erasesClips = (prefs) => prefs.rightClick === 'all';

export function useEditPrefs() {
  const [prefs, setPrefs] = useState(getEditPrefs);
  useEffect(() => {
    listeners.add(setPrefs);
    return () => listeners.delete(setPrefs);
  }, []);
  return [prefs, setEditPrefs];
}
