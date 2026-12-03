export const clampMicOffset = (value) => Math.max(-250, Math.min(250, Number(value) || 0));

// Positive manual offsets move a take later; negative offsets move it earlier.
// Trimming the captured pre-roll gives the same correction without negative clips.
export function recordingAlignment({ startBeat, secondsPerBeat, preRoll, reportedLatency, offsetMs }) {
  const trim = preRoll + Math.max(0, reportedLatency || 0) - clampMicOffset(offsetMs) / 1000;
  return { offset: Math.max(0, trim), startBeat: startBeat + Math.max(0, -trim) / secondsPerBeat };
}

// A deterministic, short broadband probe makes a correlation peak distinguishable
// from music, fan noise, or another periodic signal in the room.
export function calibrationProbe(sampleRate) {
  const signal = new Float32Array(Math.round(sampleRate * 0.025));
  let seed = 0x5a17;
  for (let i = 0; i < signal.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    signal[i] = ((seed / 0xffffffff) * 2 - 1) * Math.sin(Math.PI * i / signal.length) * 0.18;
  }
  return signal;
}

export function findProbeDelay(recorded, probe, sampleRate, expectedFrame, maxSeconds = 0.6) {
  let best = 0, bestFrame = -1;
  const first = Math.max(0, Math.floor(expectedFrame));
  const last = Math.min(recorded.length - probe.length, first + Math.floor(sampleRate * maxSeconds));
  let probeEnergy = 0;
  for (const x of probe) probeEnergy += x * x;
  // Decimate for a small, bounded search, then refine to a sample around its peak.
  const score = (at, stride) => {
    let dot = 0, energy = 0;
    for (let j = 0; j < probe.length; j += stride) { dot += recorded[at + j] * probe[j]; energy += recorded[at + j] ** 2; }
    return Math.abs(dot) / Math.sqrt(Math.max(1e-20, energy * probeEnergy / stride));
  };
  for (let at = first; at <= last; at += 1) {
    const value = score(at, 8);
    if (value > best) { best = value; bestFrame = at; }
  }
  if (bestFrame < 0 || best < 0.28 || score(bestFrame, 1) < 0.25) throw new Error('No clear calibration sound reached the microphone. Use speakers or an audio loopback and try again.');
  return (bestFrame - expectedFrame) / sampleRate;
}
