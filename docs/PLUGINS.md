# Plugins and effects

Every track has an effect chain (the **Effects** tab), and instrument tracks have an instrument slot. **Add Plugin** opens the Plugin Manager. Sound flows left to right through the rack.

## What every plugin has

Every plugin has:

- its own editor;
- a preset bar with factory presets and your own (save, rename, duplicate, delete, import, export);
- A/B compare and Reset;
- power (bypass) and a Mix control;
- a custom name, colour and icon.

Effects that need look-ahead report their delay, and the other tracks are delayed to match (plugin delay compensation, also applied in exports).

## Built-in effects

Each built-in effect has a measured render test (`npm run test:audio`, `npm test`) showing its controls change the sound as described.

| Group | Effects |
| --- | --- |
| Vocal | Pitch Glide (automatic tuning), Voice Motion (vibrato), Soft S (de-esser), Pitch Shifter, Formant Shifter; Note Sculpt (a clip editor for sung notes) |
| EQ and dynamics | Spectrum EQ, Dynamic EQ, Peak Catcher, Band Control (3-band compressor), Mix Glue (bus compressor), Velvet Level (leveller), Transient Shaper, Noise Gate, Noise Reduction, Limiter |
| Space and modulation | Room Reverb, Hall Reverb, Plate Reverb, Stereo Delay, Tape Echo, Chorus, Vocal Doubler, Flanger, Phaser, Tremolo, Auto-Pan, Spatial, Stereo Widener |
| Colour | Tape Saturation, Soft Clipper, Bitcrusher |
| Tools | Tuner, Loudness Meter, Stereo Analyzer |

The pitch tools follow one voice or instrument at a time: chords and full mixes have no single pitch to follow.

## Custom effects (code you write)

**Create custom plugin** lets you write `process(input, output, params, state, sampleRate, raw)` in JavaScript and define its controls (id, label, min, max, default, step).

- **Where it runs.** The code is compiled into an AudioWorklet, which has no network or file APIs.
- **Starting points.** Templates include Phone Voice, Empty Big Room, Party Bathroom, Slowed + Reverb, Vinyl / Lo-Fi Cassette, Vocal Tuning, Chorus / Doubler, 8D Spatial Orbit, Walkie-Talkie, Underwater, Stereo Widening and Bass Enhancement.
- **Instrument plugins** get `params.freq`, `params.gate` and `params.velocity`, with 8 voices.
- **Saving.** Effects are saved with your songs and can be exported and imported as `.velstave-plugin.json` (legacy `.slatewave-plugin.json` files remain importable).
- **Tests.** `npm run test:plugins` renders every template and checks the output is finite, bounded and fast enough.

## Plugin files from your computer

**Load plugin file** accepts three kinds of file:

- **Web Audio Modules** (WAM 2.0), through `@webaudiomodules/sdk`;
- **JavaScript plugin modules** exporting `default (ctx) => ({ input, output, params, setParam })`;
- **WebAssembly files** exporting `memory`, `in_ptr`, `out_ptr`, `process(frames)` and optionally `param_count` / `set_param`.

The file is stored with your songs, so projects keep working. Two examples ship in `public/plugins/` and can be loaded from the Plugin Manager: `tremolo.js`, and `drive.wasm` (rebuilt with `node scripts/make-drive-wasm.mjs`).

**Security.** A plugin file runs inside the studio page and can read your songs. It can't reach the network: the app refuses every request. Load only files you trust. See [SECURITY.md](../SECURITY.md).

Plugins can't be loaded from web addresses. Earlier builds allowed it; a project that refers to such a plugin opens with that plugin reported as missing.

## Audio and MIDI bridge

The **Send/Return & MIDI Bridge** connects a track to other programs and hardware through the computer's audio and MIDI devices:

- send the track to an audio output;
- bring an audio input back, and record it onto a new track;
- send its notes and MIDI clock to a MIDI output.

It works during live playback only. Exports use the track's dry sound.

## Not supported

- VST3 and CLAP plugins: they would need a native host process.
- Time-stretching clips to a new tempo.
