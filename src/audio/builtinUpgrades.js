// A project keeps its own copy of each built-in effect's code, so a fix to a
// built-in effect would never reach songs saved before it. When a project
// opens, copies that are byte-for-byte a known older shipped version are
// replaced with the current code; the musician's settings stay, and any copy
// whose code was edited by hand is left exactly as it is.
import { TEMPLATES } from './pluginTemplates.js';

/** FNV-1a fingerprint of a code string. */
export function codeFingerprint(code) {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Shipped versions that made sound from silence (fixed 2026-11-25), and Party Bathroom's
// version with a generated party bed (shipped 1.1.0 to 1.3.5, removed in 1.3.6).
const SUPERSEDED = {
  'Vinyl / Lo-Fi Cassette': ['e6d076dd'],
  'Party Bathroom': ['91fe863a', '9168d448'],
};

// The app was called Slatewave before 0.1.0, and its own effects carried that name. A song
// keeps each effect's name, so older songs get the current names when they open.
export const LEGACY_EFFECT_NAMES = {
  'Slatewave Auto-Pan': 'Auto-Pan',
  'Slatewave Band Control': 'Band Control',
  'Slatewave Bitcrusher': 'Bitcrusher',
  'Slatewave Chorus': 'Chorus',
  'Slatewave Dynamic EQ': 'Dynamic EQ',
  'Slatewave Flanger': 'Flanger',
  'Slatewave Formant Shifter': 'Formant Shifter',
  'Slatewave Hall': 'Hall Reverb',
  'Slatewave Limiter': 'Limiter',
  'Slatewave Loudness Meter': 'Loudness Meter',
  'Slatewave Mix Glue': 'Mix Glue',
  'Slatewave Noise Gate': 'Noise Gate',
  'Slatewave Noise Reduction': 'Noise Reduction',
  'Slatewave Peak Catcher': 'Peak Catcher',
  'Slatewave Phaser': 'Phaser',
  'Slatewave Pitch Glide': 'Pitch Glide',
  'Slatewave Pitch Shifter': 'Pitch Shifter',
  'Slatewave Plate': 'Plate Reverb',
  'Slatewave Room': 'Room Reverb',
  'Slatewave Soft Clipper': 'Soft Clipper',
  'Slatewave Soft S': 'Soft S',
  'Slatewave Spatial': 'Spatial',
  'Slatewave Spectrum EQ': 'Spectrum EQ',
  'Slatewave Stereo Analyzer': 'Stereo Analyzer',
  'Slatewave Stereo Delay': 'Stereo Delay',
  'Slatewave Stereo Widener': 'Stereo Widener',
  'Slatewave Tape Echo': 'Tape Echo',
  'Slatewave Tape Saturation': 'Tape Saturation',
  'Slatewave Transient Shaper': 'Transient Shaper',
  'Slatewave Tremolo': 'Tremolo',
  'Slatewave Tuner': 'Tuner',
  'Slatewave Velvet Level': 'Velvet Level',
  'Slatewave Vocal Doubler': 'Vocal Doubler',
  'Slatewave Voice Motion': 'Voice Motion',
};

/** Upgrade unmodified old copies in place; returns how many were upgraded. */
export function upgradeBuiltinPlugins(project, { extraKnown = {} } = {}) {
  let upgraded = 0;
  for (const track of project?.tracks || []) {
    for (const inst of [...(track.plugins || []), track.instrument].filter(Boolean)) {
      if (inst.kind === 'native' && LEGACY_EFFECT_NAMES[inst.name]) { inst.name = LEGACY_EFFECT_NAMES[inst.name]; upgraded++; continue; }
      if (inst.kind !== 'custom' || !inst.def?.code) continue;
      const name = inst.def.name;
      const known = [...(SUPERSEDED[name] || []), ...(extraKnown[name] || [])];
      if (!known.includes(codeFingerprint(inst.def.code))) continue;
      const current = TEMPLATES.find((t) => t.name === name);
      if (!current || current.code === inst.def.code) continue;
      inst.def = { ...inst.def, code: current.code, params: current.params };
      for (const p of current.params) if (inst.params?.[p.id] === undefined) inst.params = { ...inst.params, [p.id]: p.default };
      upgraded++;
    }
  }
  return upgraded;
}
