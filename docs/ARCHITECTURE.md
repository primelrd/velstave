# Architecture

One repository builds two things:

| Product | Built by | Output | Entry |
| --- | --- | --- | --- |
| **The desktop studio** (the product) | `npm run build:app:win`: Vite `--mode app`, then electron-builder | `dist-app/`, packed into `release/Velstave-Setup-<version>-Windows-x64.exe` | `src/main.jsx` → `src/studio/Studio.jsx` |
| A small download website (optional) | `npm run build` | `dist/` | `src/main.jsx` → `src/App.jsx` → `src/site/*` |

The studio is plain React on top of the Web Audio and Web MIDI APIs, running in Electron. Audio processing that needs its own code runs in AudioWorklets on the audio thread. Nothing runs on a server.

## Desktop process (`electron/`)

| File | Role |
| --- | --- |
| `main.cjs` | Creates the window and locks the network (see [SECURITY.md](../SECURITY.md)). Serves `dist-app/` from the private `app://slatewave` address. Grants the studio page only media, MIDI, speaker selection, clipboard writing and full screen. Holds the single-instance lock, which routes projects Windows asks it to open to the running window. Keeps timers and audio at full priority when the window is minimized or covered. |
| `files.cjs` | Project files and exports. The main process decides every path, through native dialogs, the recent list, or a file Windows or a drop handed over. Writes are atomic (temporary file, then rename). Project files are size-capped and checked for the project header before they enter the recent list. |
| `preload.cjs` | The narrow bridge `window.slatewaveDesktop`: the close lifecycle, the file calls, open requests, the speech model's status, the window state and the interface zoom. Some calls answer only in automated test mode. |
| `launch-args.cjs` | Finds the project path in Windows' launch arguments (spaces, Unicode, quotes, relative paths). |
| `speech-model.cjs` | Serves the bundled speech model (`resources/models`) to the page at `app://slatewave/user-models/`. Paths that leave the folder are refused. |
| `window-state.cjs`, `protocol-path.cjs` | The window's saved position, and safe mapping from `app://` addresses to files in `dist-app/`. |
| `installer.nsh` | Additions to the Windows installer: refreshes Explorer's file associations, removes the earlier name's ProgID, and cleans both project associations on uninstall. |

## Audio engine (`src/audio/`, no React)

| File | Role |
| --- | --- |
| `AudioEngine.js` | The AudioContext, transport and look-ahead scheduler, live notes, microphone recording and monitoring, meters, the live waveform tap, a detector for sound while stopped, and `window.slatewaveDiagnostics()`. |
| `audioWatchdog.js` | Audio health. It notices a stopped audio clock, invalid samples, or failing effect code, then restarts audio on a fresh context at the same place. It never restarts while recording. |
| `schedule.js` | Schedules clips, notes, drums and automation in a beat window. Live playback and offline export share it, so exports match what you hear. |
| `chain.js` | Each track's chain (EQ → compressor → drive → delay → reverb → automation → pan → fader) and the master bus (mastering chain → limiter → ceiling → analyser). |
| `instruments.js`, `modelInstruments.js` | Synthesised and modelled instruments, the drum kit, sample playback. |
| `render.js` | Offline export through the same chains and scheduler, rendered in windows. |
| `pluginHost.js` | Plugin runtimes: `native` (built-in effects), `custom` (JavaScript compiled into AudioWorklets), `external` (plugin files: WAM, JS module, WASM) and `bridge` (audio and MIDI devices). |
| `nativeEffects.js`, `fxEffects.js`, `dynamicsEffects.js`, `pitchEffects.js`, `proEffects.js` and their `*Worklets.js` / `*Core.js` | The built-in effects and their audio-thread code. |
| `pluginTemplates.js`, `advancedEffects.js`, `factoryPresets.js` | Custom-effect templates and the factory presets. |
| `builtinUpgrades.js` | When a song opens: refreshes unmodified old copies of fixed built-in effects, and renames effects saved under the earlier product name. |
| `transcribe.js`, `transcribeWorker.js` | Lyrics transcription on this computer. Audio is resampled to 16 kHz mono and checked for voice first, then run through Whisper tiny.en (transformers.js and ONNX Runtime Web) in a worker. Remote models are switched off. |
| `mp3.js` | MP3 export with LAME (lamejs, LGPL-3.0), loaded unmodified from `vendor/lamejs/` by a worker. Adds ID3 title and cover tags. |
| `analyze.js` | BS.1770 loudness, tempo, key and stereo analysis. |
| `storage.js` | IndexedDB: songs (autosave, recovery and version history), audio bytes, plugin files. |
| `dsp.js`, `noiseGate.js`, `micTiming.js`, `peaks.js`, `wav.js`, `noteSculpt.js` | Helpers. |

## Studio interface (`src/studio/`)

- **The main component.** `Studio.jsx` owns the project state (with undo and redo), shortcuts, recording, files, export and the layout.
- **The window's areas.** `TransportBar.jsx` (Play/Pause, Stop, Record, tempo, meter, snap) sits on top. The edit bar, timeline (`Timeline.jsx`, `Region.jsx`) and bottom panel are on the left and centre. `StudioSidebar.jsx` is on the right.
- **The editors.** `PianoRoll.jsx`, `DrumSequencer.jsx`, `SynthPanel.jsx`, `MixerPanel.jsx`, `EffectsRack.jsx` and `PluginRack.jsx`. The visual plugin editors are in `NativeEditors.jsx` and `ProEditors.jsx`.
- **Start and setup.** `StartWindow.jsx` is the project chooser (New Empty Project, Open Existing Project, Recent projects) and the "leave this song?" dialog. `SetupWizard.jsx` is the first-run setup.
- **Settings.** `SettingsDialog.jsx` and `DiagnosticsPanel.jsx` hold the settings, About, the licences and the hardware tests.
- **Data and look.** `projectFile.js` is the project file format. `model.js` is the project model. `workspace.js` and `themes.js` handle layouts and colours. `lyricsDoc.js`, `LyricsWriter.jsx` and `GenerateLyrics.jsx` handle lyrics.
- **Languages.** `i18n.jsx` and `strings.js` cover 7 languages. The language follows Windows unless you choose one.

## Names inside the code

The product is called Velstave. Some internal identifiers keep the lower-case development name `slatewave`, because existing songs, settings and projects depend on them:

- the `app://slatewave` address;
- `slatewave:` storage keys and IPC channels;
- the `SLATEWAVE-PROJECT` header (both project extensions share it);
- the Windows app id `com.slatewave.studio`;
- the `--slatewave-*` test switches and `SLATEWAVE_*` test variables.

[MIGRATION.md](MIGRATION.md) explains each one. The product name shown to people comes from `package.json` (`productName`, read by `src/brand.js` and Electron).

## Tests

| Command | What it covers |
| --- | --- |
| `npm test` | Pure Node tests: scheduling, editing, DSP, project files, presets, lyrics, launch arguments, identity |
| `npm run test:audio` | Real Chromium audio renders |
| `npm run test:network` | The packaged app's network lock |
| `npm run test:desktop`, `test:open` and the other `test:*-app` scripts | Drive the packaged app over the DevTools protocol, with real input events |

[BUILDING.md](BUILDING.md) has the full list.
