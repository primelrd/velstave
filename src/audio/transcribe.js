// Turning a recording into timed lyrics, on this computer. The audio is
// resampled to 16 kHz mono and checked for voice first: speech recognisers
// tend to "hear" words in music or silence, so stretches without a voice are
// never transcribed and words that land in them are dropped. Words are grouped
// into phrases at pauses and sentence ends. The recogniser's times run late, so
// they are corrected from the recording itself (lyricsTiming.refinePhraseTimes).
import { refinePhraseTimes } from '../studio/lyricsTiming.js';

export const SPEECH_MODEL = 'Xenova/whisper-tiny.en';

/** Frames of 30 ms: is there enough voice-band energy to be speech or singing? */
export function voiceActivity(mono, sr) {
  const hop = Math.round(sr * 0.03);
  const frames = [];
  let peak = 0;
  for (let i = 0; i + hop <= mono.length; i += hop) {
    let e = 0, zc = 0;
    for (let j = i; j < i + hop; j++) { e += mono[j] * mono[j]; if (j > i && (mono[j] >= 0) !== (mono[j - 1] >= 0)) zc++; }
    const rms = Math.sqrt(e / hop);
    frames.push({ t: i / sr, rms, zcr: zc / hop });
    peak = Math.max(peak, rms);
  }
  const floor = Math.max(0.004, peak * 0.06);
  // voice: loud enough, and changing: syllables make loudness and brightness move
  // several times a second, a held tone or drone stays flat (low voices have few
  // zero crossings, so their count alone can't tell a voice from a tone)
  const cv = (vals) => { const m = vals.reduce((a, b) => a + b, 0) / vals.length; if (m <= 0) return 0; return Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length) / m; };
  const reach = 10; // ±0.3 s
  frames.forEach((f, i) => {
    const near = frames.slice(Math.max(0, i - reach), i + reach + 1);
    f.voice = f.rms > floor && (cv(near.map((x) => x.rms)) > 0.15 || cv(near.map((x) => x.zcr)) > 0.15);
  });
  const share = frames.length ? frames.filter((f) => f.voice).length / frames.length : 0;
  return { frames, share, floor };
}

/** Group recognised words into phrases: a new phrase after a pause of `gap` seconds or a sentence end. */
export function wordsToPhrases(words, gap = 0.6) {
  const phrases = [];
  let cur = null;
  for (const w of words) {
    const text = w.text.trim();
    if (!text) continue;
    if (!cur || w.start - cur.end > gap) { cur = { start: w.start, end: w.end, words: [] }; phrases.push(cur); }
    cur.words.push({ w: text, t: w.start, e: w.end });
    cur.end = w.end;
    if (/[.!?]$/.test(text)) cur = null;
  }
  return phrases.map((p) => ({ time: p.start, end: p.end, text: p.words.map((x) => x.w).join(' '), words: p.words }));
}

/** The recogniser's sound labels ("[Music]", "(applause)", "♪") are not lyrics. */
export const isNoiseTag = (text) => /^\s*[[(*♪]/.test(text) || /^[\s\p{P}♪]*$/u.test(text);

/** Keep only words whose time has voice under it (drops words "heard" in silence or music). */
export function keepVoicedWords(words, activity) {
  const { frames } = activity;
  // the recogniser's word times can sit a few tenths late, past the end of the word
  // and into the pause after it, so look half a second either side
  const voicedAt = (a, b) => frames.some((f) => f.voice && f.t + 0.03 >= a - 0.5 && f.t <= b + 0.5);
  return words.filter((w) => voicedAt(w.start, w.end));
}

/** 16 kHz mono from an AudioBuffer (a window of it, in seconds). */
export async function to16kMono(buffer, from = 0, to = buffer.duration) {
  const len = Math.max(1, Math.round((to - from) * 16000));
  const ctx = new OfflineAudioContext(1, len, 16000);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0, from, to - from);
  return (await ctx.startRendering()).getChannelData(0).slice();
}

let worker = null;
let nextId = 1;
const waiting = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./transcribeWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); if (w) { waiting.delete(data.id); data.ok ? w.resolve(data) : w.reject(new Error(data.error)); } };
  }
  return worker;
}

/**
 * Transcribe part of an AudioBuffer. Resolves to { phrases, voiceShare, empty, reason }.
 * Times are seconds from `from` within the buffer.
 */
export async function transcribe(buffer, { from = 0, to = buffer.duration } = {}) {
  const audio = await to16kMono(buffer, from, to);
  const activity = voiceActivity(audio, 16000);
  if (activity.share < 0.05) return { phrases: [], voiceShare: activity.share, empty: true, reason: 'No voice was found in this audio, so no lyrics were written.' };
  const id = nextId++;
  const res = await new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ id, audio, model: SPEECH_MODEL }, [audio.buffer]);
  });
  const words = res.chunks.map((c) => ({ text: c.text, start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] + 0.3 })).filter((w) => !isNoiseTag(w.text));
  const kept = keepVoicedWords(words, activity);
  const raw = wordsToPhrases(kept);
  const { phrases, lag, snapped, onsets, offsets } = refinePhraseTimes(raw, activity.frames, activity.floor);
  // where the voice clearly starts and stops after/before a pause (useful only when there are pauses: an isolated vocal)
  return { phrases, voiceShare: activity.share, empty: phrases.length === 0, dropped: words.length - kept.length, lag, snapped, onsets, offsets, reason: phrases.length ? null : 'The recogniser found no clear words.' };
}

/** The desktop app's speech model (null in a plain browser). */
export const speechModel = typeof window !== 'undefined' ? window.slatewaveDesktop?.speechModel || null : null;
