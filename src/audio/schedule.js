// Schedules everything in a project between two beat positions onto any audio
// context. Live playback calls it in small look-ahead windows; the offline
// bounce calls it once for the whole song, so what you hear is what you export.
import { synthVoice, drumHit, playSample, reversedBuffer, samplerNote, DEFAULT_SYNTH, DEFAULT_KIT } from './instruments.js';
import { audibleSet } from './chain.js';

export const STEP_BEATS = 0.25; // one sequencer step is a 1/16 note

export function regionEnd(r) {
  return r.start + r.length;
}

/** Fade curve: 0..1 position -> 0..1 gain. 'equal' is equal-power (sin), else linear. */
export function fadeShape(curve) {
  return curve === 'equal' ? (x) => Math.sin((Math.max(0, Math.min(1, x)) * Math.PI) / 2) : (x) => Math.max(0, Math.min(1, x));
}

/** Linear interpolation over automation points sorted by beat. */
export function automationValue(points, beat, fallback) {
  if (!points || points.length === 0) return fallback;
  if (beat <= points[0].beat) return points[0].value;
  const last = points[points.length - 1];
  if (beat >= last.beat) return last.value;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (beat <= b.beat) {
      const f = (beat - a.beat) / Math.max(1e-9, b.beat - a.beat);
      return a.value + (b.value - a.value) * f;
    }
  }
  return last.value;
}

function scheduleAutomation(param, points, from, to, beatToTime, map) {
  if (!points || points.length === 0) return;
  const sorted = [...points].sort((a, b) => a.beat - b.beat);
  param.cancelScheduledValues(beatToTime(from));
  param.setValueAtTime(map(automationValue(sorted, from)), beatToTime(from));
  for (const p of sorted) {
    if (p.beat > from && p.beat <= to) param.linearRampToValueAtTime(map(p.value), beatToTime(p.beat));
  }
  param.linearRampToValueAtTime(map(automationValue(sorted, to)), beatToTime(to));
}

/** Beats (relative to region start) at which repeating content events fall. */
function* repeatingEvents(region, contentLen, eventStart, eventLength = 0) {
  const len = Math.max(STEP_BEATS, contentLen);
  const reps = Math.ceil((region.length + (region.offset || 0)) / len) + 1;
  for (let k = 0; k < reps; k++) {
    const rel = eventStart - (region.offset || 0) + k * len;
    if (rel < -1e-9 && rel + eventLength <= 0) continue;
    if (rel >= region.length - 1e-9) break;
    yield rel;
  }
}

export function scheduleWindow({ ctx, project, chains, buffers, from, to, beatToTime, first, cycleEnd = null, sources, voices, onNote = null, onDrum = null }) {
  const spb = 60 / project.bpm;
  const audible = audibleSet(project.tracks);
  for (const track of project.tracks) {
    const chain = chains.get(track.id);
    if (!chain) continue;
    const dest = chain.input;

    const auto = track.automation || {};
    scheduleAutomation(chain.autoGain.gain, auto.volume, from, to, beatToTime, (v) => v);
    scheduleAutomation(chain.panner.pan, auto.pan, from, to, beatToTime, (v) => v * 2 - 1);

    for (const region of track.regions) {
      const s = region.start;
      const e = regionEnd(region);
      const hardEnd = cycleEnd != null ? Math.min(e, cycleEnd) : e;
      if (e <= from || s >= to) continue;

      if (track.type === 'audio') {
        const startsHere = s >= from && s < to;
        const inProgress = first && s < from && e > from;
        if (!startsHere && !inProgress) continue;
        const buffer = buffers.get(region.bufferId);
        if (!buffer) continue;
        const playFrom = startsHere ? s : from;
        if (playFrom >= hardEnd) continue;
        const rate = Math.pow(2, (region.pitch || 0) / 12);
        let offset = (region.offset || 0) + (playFrom - s) * spb * rate;
        if (region.loop) offset %= buffer.duration;
        else if (offset >= buffer.duration) continue;

        const src = ctx.createBufferSource();
        // Clip offsets are measured in source seconds. Reversal mirrors the
        // selected source range so a trimmed clip reverses its own material.
        src.buffer = region.reverse ? reversedBuffer(buffer) : buffer;
        src.playbackRate.value = rate;
        if (region.reverse) {
          const clipSourceLength = region.length * spb * rate;
          const rawStart = buffer.duration - (region.offset || 0) - clipSourceLength;
          const reverseStart = region.loop ? ((rawStart % buffer.duration) + buffer.duration) % buffer.duration : Math.max(0, rawStart);
          offset = reverseStart + (playFrom - s) * spb * rate;
          if (region.loop) offset %= buffer.duration;
        }
        if (region.loop) {
          src.loop = true;
          src.loopStart = 0;
          src.loopEnd = buffer.duration;
        }
        const g = ctx.createGain();
        const fi = Math.min(region.fadeIn || 0, region.length);
        const fo = Math.min(region.fadeOut || 0, region.length - fi);
        const shape = fadeShape(region.fadeCurve);
        const env = (b) => {
          let v = 1;
          if (fi > 0 && b < s + fi) v = Math.min(v, shape((b - s) / fi));
          if (fo > 0 && b > e - fo) v = Math.min(v, shape((e - b) / fo));
          return Math.max(0, Math.min(1, v));
        };
        const when = beatToTime(playFrom);
        const gain = (region.gain ?? 1);
        // Fades follow their curve exactly (linear or equal-power), in playback
        // and export alike. Web Audio refuses overlapping automation, and moves
        // an event whose time has already passed to "now": so each curve starts
        // no earlier than the present and strictly after the previous event (in
        // seconds), and a fade that is partly over starts where it has got to.
        const beatSecs = beatToTime(1) - beatToTime(0);
        let lastSec = -Infinity;
        const curveTo = (from, to) => {
          const now = ctx.currentTime;
          // late (the clock passed it while scheduling): start a moment from now, holding the level it has reached
          const late = beatToTime(from) < now;
          const start = Math.max(late ? now + 0.005 : beatToTime(from), lastSec + 1e-4);
          const end = beatToTime(to);
          if (end <= start + 1e-4) return;
          const at = from + (start - beatToTime(from)) / beatSecs;
          const n = 64;
          const values = new Float32Array(n);
          for (let k = 0; k < n; k++) values[k] = env(at + ((to - at) * k) / (n - 1)) * gain;
          if (late && lastSec < now) g.gain.setValueAtTime(values[0], now);
          g.gain.setValueCurveAtTime(values, start, end - start);
          // a little room after a moved curve: the browser may place it a render block later than asked
          lastSec = end + (late ? 0.01 : 0);
        };
        const fadingIn = fi > 0 && playFrom < s + fi;
        if (fadingIn) curveTo(playFrom, s + fi);
        else {
          g.gain.setValueAtTime(env(playFrom) * gain, when);
          lastSec = Math.max(when, ctx.currentTime);
        }
        if (fo > 0) curveTo(Math.max(playFrom, e - fo), e);
        src.connect(g).connect(dest);
        src.start(Math.max(when, ctx.currentTime), offset);
        src.stop(beatToTime(hardEnd));
        src.onended = () => g.disconnect();
        sources.push(src);
      } else if (track.type === 'midi') {
        const synth = { ...DEFAULT_SYNTH, ...(track.synth || {}) };
        for (const n of region.notes || []) {
          for (const rel of repeatingEvents(region, region.contentLen, n.start, n.length)) {
            const abs = s + rel;
            const noteStart = Math.max(s, abs);
            const noteEnd = Math.min(abs + n.length, hardEnd);
            const resume = first && noteStart < from && noteEnd > from;
            if ((!resume && noteStart < from - 1e-9) || noteStart >= to - 1e-9 || noteEnd <= Math.max(from, noteStart)) continue;
            const playFrom = resume ? from : noteStart;
            const len = noteEnd - playFrom;
            const t0 = beatToTime(playFrom);
            const t1 = t0 + len * spb;
            const vel = n.velocity ?? 0.8;
            const plug = chain.instrument?.runtime;
            if (plug) plug.playNote(n.pitch, vel, Math.max(t0, ctx.currentTime), t1);
            else if (track.sampler?.bufferId && buffers.get(track.sampler.bufferId)) {
              // melodic sampler: the sample is transposed relative to its root key
              const note = samplerNote(track.sampler, n.pitch);
              if (note) voices.push(playSample(ctx, dest, buffers.get(track.sampler.bufferId), note.settings, t0, { rate: note.rate, velocity: vel, duration: len * spb, adsr: true }));
            } else voices.push(synthVoice(ctx, dest, synth, n.pitch, t0, vel, len * spb));
            if (audible.has(track.id)) onNote?.(track, n.pitch, vel, t0, t1);
          }
        }
      } else if (track.type === 'drums') {
        const kit = { ...DEFAULT_KIT, ...(track.kit || {}) };
        const pattern = region.pattern;
        const steps = pattern.steps;
        const anyRowSolo = Object.values(kit.rows || {}).some((row) => row.solo);
        for (const [row, cells] of Object.entries(pattern.rows)) {
          const rowSettings = kit.rows?.[row] || {};
          if (rowSettings.mute || (anyRowSolo && !rowSettings.solo)) continue;
          for (let i = 0; i < steps; i++) {
            if (!cells[i]) continue;
            const vel = cells[i] === 2 ? 1 : 0.7;
            const swing = Math.max(0, Math.min(0.75, pattern.swing || 0));
            const rolls = Math.max(1, Math.min(4, Math.round(pattern.rolls?.[row]?.[i] || 1)));
            // Subdivide the swung step itself, so offbeat rolls finish before
            // the following downbeat rather than spilling across its hits.
            const stepLength = STEP_BEATS * (i % 2 ? 1 - swing : 1 + swing);
            for (let roll = 0; roll < rolls; roll++) {
            const eventBeat = i * STEP_BEATS + (i % 2 ? swing * STEP_BEATS : 0) + roll * stepLength / rolls;
            for (const rel of repeatingEvents(region, steps * STEP_BEATS, eventBeat)) {
              const abs = s + rel;
              if (abs < from - 1e-9 || abs >= to - 1e-9 || abs >= hardEnd) continue;
              const v = drumHit(ctx, dest, row, beatToTime(abs), kit, vel, buffers);
              if (v) voices.push(v);
              if (audible.has(track.id)) onDrum?.(track, row, vel, beatToTime(abs));
            }
            }
          }
        }
      }
    }
  }
}

/** Last beat that holds any content. */
export function projectEndBeat(project) {
  let end = 0;
  for (const t of project.tracks) for (const r of t.regions) end = Math.max(end, regionEnd(r));
  return end;
}
