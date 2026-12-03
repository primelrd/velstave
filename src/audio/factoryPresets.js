// Factory presets for every Velstave plugin that processes sound, plus display
// presets for the measuring tools. Each preset is a set of real parameter
// values (checked against the plugin's own ranges by test-presets) and a short
// note on what it is for. Presets a plugin already defines in its own file are
// kept; these are added beside them. Template effects (Phone Voice, Underwater…)
// are found by name, so songs saved before presets existed get them too.

const P = (note, params) => ({ note, params });

export const NATIVE_FACTORY = {
  'spectrum-eq': {
    'Vocal Clarity': P('Low cut at 90 Hz, less mud, a little presence and air.', { b0on: 1, b0f: 90, b1g: -2, b1f: 250, b2f: 450, b2g: -1.5, b2q: 1.2, b3f: 3200, b3g: 2.5, b3q: 1, b4f: 11000, b4g: 2 }),
    'Warm Bass': P('Round lows, softer top for bass or kick.', { b0on: 1, b0f: 30, b1f: 90, b1g: 3, b2f: 350, b2g: -2, b3f: 2500, b3g: -1.5, b4g: -3, b4f: 7000 }),
    'Bright Acoustic': P('Clean lows and a shimmering top for guitar or piano.', { b0on: 1, b0f: 80, b1g: -1, b2f: 600, b2g: -1, b3f: 4000, b3g: 2, b4f: 10000, b4g: 3 }),
    'Telephone Band': P('Only the middle of the sound: a narrow, lo-fi band.', { b0on: 1, b0f: 450, b5on: 1, b5f: 3200, b2f: 1500, b2g: 4, b2q: 0.8 }),
    'De-Mud': P('Cuts the boxy 200–500 Hz area that clouds a mix.', { b2f: 320, b2g: -4, b2q: 1.4 }),
  },
  'peak-catcher': {
    'Strong Peaks': P('Hard, fast control of loud moments.', { threshold: -26, ratio: 10, attack: 0.3, release: 80, knee: 2, makeup: 5 }),
    'Drum Punch': P('Slower attack lets each hit through, then holds the body.', { threshold: -20, ratio: 4, attack: 12, release: 90, knee: 4, makeup: 3, sidechain: 60 }),
    'Smooth Leveling': P('Gentle, slow and wide: evens out a whole performance.', { threshold: -28, ratio: 2.5, attack: 20, release: 400, knee: 12, makeup: 3 }),
  },
  'soft-s': {
    'Gentle': P('Takes the edge off bright "s" sounds only.', { freq: 6500, threshold: -24, amount: 6, release: 80 }),
    'Strong': P('For harsh, close-mic sibilance.', { freq: 6000, threshold: -34, amount: 14, release: 70 }),
    'Female Vocal': P('Higher band for bright, high voices.', { freq: 8000, threshold: -28, amount: 10, release: 80 }),
    'Male Vocal': P('Lower band for deeper voices.', { freq: 5000, threshold: -28, amount: 10, release: 90 }),
  },
  'pitch-shifter': {
    'Octave Down': P('A deep voice one octave lower.', { semis: -12, fine: 0, preserve: 1, mix: 1 }),
    'Octave Up': P('One octave higher, voice character kept.', { semis: 12, fine: 0, preserve: 1, mix: 1 }),
    'Fifth Harmony': P('A fifth above, mixed with the original.', { semis: 7, fine: 0, preserve: 1, mix: 0.45 }),
    'Chipmunk': P('Higher and with the formants moved: cartoon voice.', { semis: 7, preserve: 0, mix: 1 }),
    'Thicken': P('A few cents off, blended: a fuller sound.', { semis: 0, fine: 12, preserve: 1, mix: 0.4 }),
  },
  'formant-shifter': {
    'Bigger Voice': P('A larger, darker voice at the same pitch.', { formant: -2.5, mix: 1 }),
    'Smaller Voice': P('A brighter, smaller voice at the same pitch.', { formant: 2.5, mix: 1 }),
    'Giant': P('Very deep character.', { formant: -5, mix: 1 }),
    'Pixie': P('Very small, bright character.', { formant: 5, mix: 1 }),
  },
  'plate-reverb': { 'Short Plate': P('Tight, bright plate for drums.', { size: 0.3, decay: 0.9, damping: 0.2, mix: 0.25 }), 'Long Plate': P('Lush, long plate for ballads.', { size: 0.8, decay: 4, damping: 0.35, predelay: 30, mix: 0.25 }) },
  'room-reverb': { 'Small Room': P('A small, natural room.', { size: 0.25, decay: 0.5, damping: 0.5, mix: 0.2 }), 'Warm Chamber': P('A wood-and-plaster chamber, warm and even.', { size: 0.5, decay: 1.4, damping: 0.65, diffusion: 0.8, mix: 0.25 }) },
  'hall-reverb': { 'Large Hall': P('A big concert space.', { size: 0.85, decay: 4, predelay: 35, mix: 0.3 }), 'Dreamy Space': P('Endless, soft wash.', { size: 1, decay: 6, damping: 0.6, predelay: 80, mix: 0.5 }) },
  'stereo-delay': { 'Wide Quarter': P('Quarter-note echoes spread left and right.', { timeL: 500, timeR: 510, feedback: 0.35, mix: 0.25 }), 'Short Doubler': P('Very short delays: width without echoes.', { timeL: 18, timeR: 27, feedback: 0, mix: 0.35 }), 'Dark Echo': P('Echoes that fade into the background.', { timeL: 375, timeR: 375, feedback: 0.5, highcut: 2500, mix: 0.25 }) },
  'tape-delay': { 'Space Echo': P('Long, warbly repeats.', { timeL: 520, timeR: 535, feedback: 0.6, wow: 0.5, flutter: 0.4, drive: 0.45, mix: 0.35 }), 'Lo-Fi Repeat': P('Gritty, dark repeats.', { timeL: 250, timeR: 260, feedback: 0.45, drive: 0.8, highcut: 2200, mix: 0.3 }) },
  chorus: { 'Wide Vocal': P('Gentle width on a voice.', { rate: 0.6, depth: 0.35, delay: 16, spread: 0.9, mix: 0.3 }), 'Deep Chorus': P('Strong, swirling chorus.', { rate: 1.2, depth: 0.85, delay: 20, spread: 0.7, mix: 0.55 }) },
  'vocal-doubler': { 'Natural Double': P('Sounds like a second take.', { depth: 0.5, delay: 22, rate: 1, mix: 0.45 }) },
  flanger: { 'Subtle Shimmer': P('A light, slow sweep.', { rate: 0.1, depth: 0.4, feedback: 0.3, mix: 0.35 }), 'Metallic': P('Ringing, resonant sweep.', { rate: 0.4, depth: 0.8, feedback: 0.9, mix: 0.6 }), 'Through Zero': P('Inverted feedback, hollow and dramatic.', { rate: 0.2, depth: 0.9, feedback: -0.8, mix: 0.6 }) },
  phaser: { 'Funky Guitar': P('Classic quick phase.', { rate: 1.2, depth: 0.7, feedback: 0.5, mix: 0.6 }), 'Gentle Motion': P('Slow, soft movement for pads.', { rate: 0.08, depth: 0.5, feedback: 0.2, mix: 0.4 }), 'Deep Resonance': P('Strong notches and resonance.', { rate: 0.3, depth: 1, feedback: 0.85, mix: 0.7 }) },
  tremolo: { 'Helicopter': P('Very fast chop.', { rate: 12, depth: 0.9, shape: 1 }) },
  'auto-pan': { 'Ping Pong': P('Quick left-right bounce.', { rate: 4, depth: 0.9, shape: 1 }), 'Wide Circle': P('Slow full sweep.', { rate: 0.3, depth: 1, shape: 0 }) },
  'tape-saturation': { 'Hot Tape': P('Pushed tape: thick and rounded.', { drive: 0.75, bias: 0.4, tone: 11000, output: -3 }) },
  'soft-clipper': {
    'Gentle Ceiling': P('Rounds just the loudest peaks.', { drive: 0.1, ceiling: -1.5, softness: 0.6 }),
    'Drum Smash': P('Louder drums, clipped smoothly.', { drive: 0.6, ceiling: -4, softness: 0.3, output: -1 }),
    'Bass Grit': P('Heavy, warm distortion for bass.', { drive: 0.9, ceiling: -8, softness: 0.2, output: 2 }),
  },
  bitcrusher: { '8-Bit Game': P('Old console sound.', { bits: 4, down: 12 }) },
  'transient-shaper': { 'Soften Attack': P('Rounds off spiky hits.', { attack: -50, sustain: 10 }) },
  'noise-gate': {
    'Vocal Cleanup': P('Quiets breaths and room between phrases.', { threshold: -48, range: 25, attack: 2, hold: 60, release: 150, hpf: 80 }),
    'Tight Drums': P('Short, clean hits.', { threshold: -32, range: 60, attack: 0.5, hold: 15, release: 60 }),
    'Hum Killer': P('Stops low hum between notes.', { threshold: -45, range: 40, attack: 1, hold: 40, release: 120, hpf: 150 }),
  },
  'noise-reduction': {
    'Light': P('Removes a little hiss.', { reduction: 8, sensitivity: -2 }),
    'Medium': P('Clear background noise.', { reduction: 18, sensitivity: 0 }),
    'Strong': P('Heavy noise (may sound watery).', { reduction: 32, sensitivity: 4 }),
  },
  'master-limiter': { 'Safe Ceiling': P('Only stops overs: no loudness change.', { input: 0, ceiling: -1, release: 150 }) },
  'stereo-widener': { 'Subtle Width': P('A little extra space.', { width: 1.2, bassMono: 120 }) },
  'band-control': {},
  // display presets for the measuring tools (they never change the sound)
  'loudness-meter': {
    'Streaming (−14 LUFS)': P('Spotify, YouTube and most streaming services.', { target: -14 }),
    'Apple Music (−16 LUFS)': P('Apple Music and quieter streaming targets.', { target: -16 }),
    'Broadcast (−23 LUFS)': P('EBU R128 TV and radio.', { target: -23 }),
    'Loud Club (−9 LUFS)': P('Loud dance-music masters.', { target: -9 }),
  },
  tuner: {
    'Standard A440': P('Modern concert pitch.', { reference: 440, mute: 0 }),
    'Baroque A415': P('Early-music pitch.', { reference: 415, mute: 0 }),
    'A432': P('Alternative tuning.', { reference: 432, mute: 0 }),
    'Silent Tuning': P('Track muted while you tune.', { reference: 440, mute: 1 }),
  },
  'stereo-analyzer': {
    'Fast Response': P('Lowest correlation held briefly.', { hold: 0.3 }),
    'Long Hold': P('Keeps the worst moment on screen.', { hold: 5 }),
  },
};

export const TEMPLATE_FACTORY = {
  'Phone Voice': {
    'Vintage Telephone': P('Old landline: narrow and a bit crunchy.', { lowcut: 400, highcut: 3000, grit: 0.4, crush: 0.3, mix: 1 }),
    'Old AM Radio': P('Distant AM broadcast, dark and noisy.', { lowcut: 500, highcut: 2400, grit: 0.6, crush: 0.5, mix: 1 }),
    'Clear FM Radio': P('Clean radio band with a little colour.', { lowcut: 180, highcut: 5000, grit: 0.1, crush: 0, mix: 1 }),
    'Car Radio': P('Small speakers in a car.', { lowcut: 260, highcut: 4200, grit: 0.25, crush: 0.1, mix: 1 }),
    'Walkie-Talkie': P('Very narrow and gritty.', { lowcut: 700, highcut: 2600, grit: 0.8, crush: 0.6, mix: 1 }),
    'Small Speaker': P('A tiny laptop or phone speaker.', { lowcut: 600, highcut: 4800, grit: 0.15, crush: 0.05, mix: 1 }),
    'Damaged Radio': P('Broken, crushed and noisy.', { lowcut: 550, highcut: 2000, grit: 1, crush: 0.9, mix: 1 }),
    'Dark Broadcast': P('Muffled, late-night radio.', { lowcut: 300, highcut: 1900, grit: 0.3, crush: 0.2, mix: 1 }),
  },
  'Slowed + Reverb': {
    'Classic Slowed + Reverb': P('Lower, slower and washed in reverb.', { slow: 0.82, size: 0.8, highcut: 4500, mix: 0.5 }),
    'Nightcore': P('Faster and higher, bright, little reverb.', { slow: 1.25, size: 0.3, highcut: 12000, mix: 0.15 }),
    'Dark Slow': P('Very low and dark.', { slow: 0.7, size: 0.7, highcut: 2500, mix: 0.45 }),
    'Dreamy Room': P('Slightly slowed in a soft room.', { slow: 0.9, size: 0.55, highcut: 6000, mix: 0.4 }),
    'Ambient Stretch': P('Slow, huge and distant.', { slow: 0.75, size: 1, highcut: 3500, mix: 0.75 }),
    'Tape Speed': P('Just a little slower, like a tired tape.', { slow: 0.95, size: 0.2, highcut: 8000, mix: 0.1 }),
  },
  Underwater: {
    'Just Below Surface': P('Slightly muffled, just under the water.', { depth: 0.3, motion: 0.2, mix: 1 }),
    'Shallow Water': P('Clearly underwater, still close.', { depth: 0.5, motion: 0.3, mix: 1 }),
    'Deep Dive': P('Deep and murky.', { depth: 0.8, motion: 0.4, mix: 1 }),
    'Ocean Floor': P('As deep as it goes.', { depth: 1, motion: 0.5, mix: 1 }),
    'Distant Underwater Source': P('Deep, with the dry sound mixed in.', { depth: 0.85, motion: 0.6, mix: 0.7 }),
  },
  'Empty Big Room': {
    'Small Room': P('A small, empty room.', { size: 0.3, decay: 0.35, damping: 0.5, mix: 0.3 }),
    'Vocal Booth': P('Dry and close.', { size: 0.15, decay: 0.2, damping: 0.7, mix: 0.2 }),
    'Warm Chamber': P('Soft walls, warm tail.', { size: 0.55, decay: 0.6, damping: 0.7, mix: 0.35 }),
    'Large Hall': P('A big empty hall.', { size: 0.9, decay: 0.85, damping: 0.3, mix: 0.45 }),
    'Dreamy Space': P('Huge and soft.', { size: 1, decay: 0.95, damping: 0.55, mix: 0.6 }),
  },
  'Party Bathroom': {
    'Next Door': P('The party in the next room.', { muffle: 0.85, thump: 0.7, tile: 0.2, mix: 1 }),
    'In The Bathroom': P('Tiled walls, bass through the door.', { muffle: 0.6, thump: 0.6, tile: 0.7, mix: 1 }),
    'Outside The Club': P('Mostly bass, from outside the door.', { muffle: 1, thump: 0.9, tile: 0.1, mix: 1 }),
  },
  'Vinyl / Lo-Fi Cassette': {
    'Old Record': P('Warm vinyl with crackle.', { warmth: 0.6, wow: 0.2, crackle: 0.5, mix: 1 }),
    'Worn Cassette': P('Wobbly tape, little crackle.', { warmth: 0.7, wow: 0.6, crackle: 0.1, mix: 1 }),
    'Lo-Fi Study': P('Soft, warm and gentle.', { warmth: 0.8, wow: 0.3, crackle: 0.25, mix: 0.8 }),
  },
  'Vocal Tuning': {
    'Natural (C major)': P('Gentle correction to C major.', { amount: 0.7, root: 0, scale: 1, speed: 0.3, mix: 1 }),
    'Hard Tune (chromatic)': P('Snaps to the nearest note.', { amount: 1, root: 0, scale: 0, speed: 1, mix: 1 }),
    'A Minor Soft': P('Soft correction to A minor.', { amount: 0.6, root: 9, scale: 2, speed: 0.25, mix: 1 }),
  },
  'Chorus / Doubler': {
    'Tight Double': P('A close second voice.', { rate: 0.5, depth: 2, delay: 15, mix: 0.4 }),
    'Wide Chorus': P('Wide and lush.', { rate: 0.9, depth: 6, delay: 25, mix: 0.55 }),
    'Seasick': P('Deep, slow wobble.', { rate: 0.3, depth: 11, delay: 35, mix: 0.6 }),
  },
  '8D Spatial Orbit': {
    'Slow Orbit': P('Circles the listener slowly.', { rate: 0.08, depth: 1, mix: 1 }),
    'Fast Spin': P('Quick circles around the head.', { rate: 0.6, depth: 1, mix: 1 }),
    'Gentle Drift': P('Sways a little left and right.', { rate: 0.1, depth: 0.5, mix: 1 }),
  },
  'Walkie-Talkie': {
    'Clean Radio': P('A clear two-way radio.', { grit: 0.3, squelch: 0.002, mix: 1 }),
    'Rough Signal': P('Distorted and noisy.', { grit: 0.85, squelch: 0.01, mix: 1 }),
    'Far Away': P('Weak signal, lots of squelch.', { grit: 0.6, squelch: 0.03, mix: 1 }),
  },
  'Stereo Widening': {
    'Subtle': P('A little extra width.', { width: 1.2, mono: 0.2, mix: 1 }),
    'Wide': P('Very wide.', { width: 1.8, mono: 0.2, mix: 1 }),
    'Mono Check': P('Everything in mono, to test.', { width: 0, mono: 0, mix: 1 }),
  },
  'Bass Enhancement': {
    'Sub Boost': P('More deep sub.', { amount: 0.9, frequency: 55, harmonics: 0, mix: 1 }),
    'Small Speaker Bass': P('Harmonics so bass shows on small speakers.', { amount: 0.6, frequency: 180, harmonics: 1, mix: 1 }),
    'Warm Low End': P('Rounded, warm bass.', { amount: 0.3, frequency: 100, harmonics: 0.35, mix: 1 }),
  },
};

/** Attach factory presets to the registries (keeps any preset they already have). */
export function installFactoryPresets(nativeEffects, templates) {
  for (const [type, presets] of Object.entries(nativeEffects ? NATIVE_FACTORY : {})) {
    const def = nativeEffects[type];
    if (!def) continue;
    def.presets = { ...(def.presets || {}) };
    def.presetNotes = { ...(def.presetNotes || {}) };
    for (const [name, { note, params }] of Object.entries(presets)) {
      if (!def.presets[name]) def.presets[name] = params;
      def.presetNotes[name] = note;
    }
  }
  for (const t of templates || []) {
    const presets = TEMPLATE_FACTORY[t.name];
    if (!presets) continue;
    t.presets = Object.fromEntries(Object.entries(presets).map(([n, p]) => [n, p.params]));
    t.presetNotes = Object.fromEntries(Object.entries(presets).map(([n, p]) => [n, p.note]));
  }
}

/** Presets of a template effect by its name (also for songs saved before presets existed). */
export function templatePresets(name) {
  const p = TEMPLATE_FACTORY[name];
  return p ? Object.fromEntries(Object.entries(p).map(([n, x]) => [n, x.params])) : {};
}
export function templatePresetNotes(name) {
  const p = TEMPLATE_FACTORY[name];
  return p ? Object.fromEntries(Object.entries(p).map(([n, x]) => [n, x.note])) : {};
}
