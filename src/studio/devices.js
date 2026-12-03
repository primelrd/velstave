// Audio device choices (output and microphone), remembered on this computer.
const KEY = 'slatewave:devices';

export function loadDevicePrefs() {
  try {
    return { outputId: '', inputId: '', micTimingOffsetMs: 0, ...(JSON.parse(localStorage.getItem(KEY)) || {}) };
  } catch {
    return { outputId: '', inputId: '', micTimingOffsetMs: 0 };
  }
}

export function saveDevicePrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* not remembered */
  }
}

/** List audio devices; with `ask`, request microphone access first so names show. */
export async function listAudioDevices(ask = false) {
  if (!navigator.mediaDevices?.enumerateDevices) return { inputs: [], outputs: [] };
  if (ask) {
    try {
      (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
    } catch {
      /* refused: names stay hidden */
    }
  }
  const all = await navigator.mediaDevices.enumerateDevices();
  return {
    inputs: all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications'),
    outputs: all.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications'),
  };
}

export const canPickOutput = () => typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
