// Region.offset stays in original-file seconds; reverse flips the selected range.
export const clipPlaybackRate = (region) => 2 ** ((region.pitch || 0) / 12);

export function audioClipSourceWindow(region, bufferDuration, secondsPerBeat) {
  const duration = region.length * secondsPerBeat * clipPlaybackRate(region);
  let start = region.reverse ? bufferDuration - (region.offset || 0) - duration : (region.offset || 0);
  if (region.loop && bufferDuration > 0) start = ((start % bufferDuration) + bufferDuration) % bufferDuration;
  else start = Math.max(0, start);
  return { start, duration };
}

/** Keep both halves on the exact source material heard before the cut. */
export function splitAudioClip(region, cut, secondsPerBeat, bufferDuration) {
  const at = Math.max(0, Math.min(region.length, cut));
  const remaining = region.length - at;
  const factor = secondsPerBeat * clipPlaybackRate(region);
  let leftOffset = (region.offset || 0) + (region.reverse ? remaining * factor : 0);
  let rightOffset = (region.offset || 0) + (region.reverse ? 0 : at * factor);
  if (region.loop && bufferDuration > 0) {
    leftOffset = ((leftOffset % bufferDuration) + bufferDuration) % bufferDuration;
    rightOffset = ((rightOffset % bufferDuration) + bufferDuration) % bufferDuration;
  }
  return {
    left: { length: at, offset: leftOffset, fadeIn: Math.min(region.fadeIn || 0, at), fadeOut: 0 },
    right: { start: region.start + at, length: remaining, offset: rightOffset, fadeIn: 0, fadeOut: Math.min(region.fadeOut || 0, remaining) },
  };
}

export function trimAudioClip(region, side, requestedDelta, { secondsPerBeat, bufferDuration, minLength }) {
  const factor = secondsPerBeat * clipPlaybackRate(region);
  const offset = region.offset || 0;
  if (side === 'right') {
    const maxLength = region.loop ? Infinity : region.reverse ? region.length + offset / factor : (bufferDuration - offset) / factor;
    const length = Math.max(Math.min(minLength, maxLength), Math.min(maxLength, region.length + requestedDelta));
    let nextOffset = region.reverse ? offset + (region.length - length) * factor : offset;
    if (region.loop && bufferDuration > 0) nextOffset = ((nextOffset % bufferDuration) + bufferDuration) % bufferDuration;
    return { length, offset: Math.max(0, nextOffset) };
  }
  let delta = Math.max(-region.start, Math.min(region.length - minLength, requestedDelta));
  if (!region.loop) {
    const available = region.reverse ? bufferDuration - offset - region.length * factor : offset;
    delta = Math.max(delta, -Math.max(0, available) / factor);
  }
  let nextOffset = region.reverse ? offset : offset + delta * factor;
  if (region.loop && bufferDuration > 0) nextOffset = ((nextOffset % bufferDuration) + bufferDuration) % bufferDuration;
  return { start: region.start + delta, length: region.length - delta, offset: Math.max(0, nextOffset) };
}
