// Decode raw MIDI bytes into readable events for the MIDI monitor.
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** MIDI note number → name with octave, where 60 is C4 (middle C). */
export const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;

/**
 * One MIDI message → { type, channel (1-16), ... }. Note-on with velocity 0 is
 * a note-off, as the MIDI specification requires.
 */
export function parseMidi(data) {
  const bytes = Array.from(data || []);
  const status = bytes[0];
  if (!Number.isInteger(status) || status < 0x80) return { type: 'unknown', bytes };
  if (status >= 0xf0) {
    const system = { 0xf8: 'clock', 0xfa: 'start', 0xfb: 'continue', 0xfc: 'stop', 0xfe: 'active-sensing', 0xf0: 'sysex' }[status] || 'system';
    return { type: system, bytes };
  }
  const kind = status >> 4;
  const channel = (status & 0x0f) + 1;
  const [a = 0, b = 0] = bytes.slice(1);
  switch (kind) {
    case 0x9:
      return b === 0 ? { type: 'note-off', channel, note: a, velocity: 0, name: noteName(a), bytes } : { type: 'note-on', channel, note: a, velocity: b, name: noteName(a), bytes };
    case 0x8:
      return { type: 'note-off', channel, note: a, velocity: b, name: noteName(a), bytes };
    case 0xb:
      if (a === 64) return { type: 'sustain', channel, controller: a, value: b, down: b >= 64, bytes };
      return { type: 'control', channel, controller: a, value: b, bytes };
    case 0xe:
      return { type: 'pitch-bend', channel, value: ((b << 7) | a) - 8192, bytes };
    case 0xc:
      return { type: 'program', channel, value: a, bytes };
    case 0xa:
    case 0xd:
      return { type: 'pressure', channel, value: kind === 0xa ? b : a, bytes };
    default:
      return { type: 'unknown', channel, bytes };
  }
}

/** One line of text for the monitor log. */
export function describeMidi(m) {
  const ch = m.channel ? `ch ${m.channel}` : '';
  switch (m.type) {
    case 'note-on': return `Note on  ${m.name} (${m.note})  velocity ${m.velocity}  ${ch}`;
    case 'note-off': return `Note off ${m.name} (${m.note})  ${ch}`;
    case 'sustain': return `Sustain pedal ${m.down ? 'down' : 'up'} (CC64 = ${m.value})  ${ch}`;
    case 'control': return `Control CC${m.controller} = ${m.value}  ${ch}`;
    case 'pitch-bend': return `Pitch bend ${m.value}  ${ch}`;
    case 'program': return `Program change ${m.value}  ${ch}`;
    case 'pressure': return `Pressure ${m.value}  ${ch}`;
    default: return `${m.type} [${m.bytes.map((x) => x.toString(16).padStart(2, '0')).join(' ')}]`;
  }
}
