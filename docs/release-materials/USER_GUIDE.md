# Velstave 0.1.0 Beta: user guide and feature inventory

Every feature listed here was checked in the packaged app (0.1.0-beta.1). The screenshots in `screenshots/` are real captures of the packaged app, taken by `scripts/capture-screenshots-app.mjs`. The song shown in them was made for the pictures and does not ship with Velstave.

Velstave is a free, open-source desktop music-production application for Windows, developed with assistance from Claude AI under human direction. It works entirely on your computer: no account, no telemetry, no network connections.

## Quick start (5 minutes)

1. **Install.** Run `Velstave-Setup-0.1.0-beta.1-Windows-x64.exe`. Windows SmartScreen may ask you to confirm, because the installer isn't code-signed yet.
2. **Set up.** The first time, a short setup asks for your language, look and workspace. You can also choose and test your speakers, microphone and MIDI keyboard there, or skip those.
3. **Start a project.** A small window appears over the studio:
   - **New Empty Project** gives you an empty studio. There is no pre-made music.
   - **Open Existing Project…** opens a `.velstave` or legacy `.slatewave` file.
   - **Recent projects** lists what you worked on lately.
4. **Add a track.** Use **+ Instrument**, **+ Drums**, **+ Audio** or **+ Sampler** in the bar above the timeline.
5. **Make some notes.**
   - Double-click a track's lane to make a clip, then draw notes in the **Piano roll** (instrument tracks) or click steps in the **Drum sequencer** (drum tracks).
   - Or turn on **Keys** and play with your computer keyboard (A–K play, Z/X change the octave).
6. **Play it.** Press **Play** (or Space). The button turns into **Pause** while it plays. **Stop** (or Enter) goes back to the start.
7. **Save.** Press **Save** (Ctrl+S). The first time you choose where the `.velstave` file goes. Velstave also keeps every song in its own list and saves it automatically.
8. **Export.** Use **Export** to make a WAV or MP3 of your song.

![The studio](screenshots/01-studio-timeline.png)

## The studio, area by area

| Area | What it's for |
| --- | --- |
| **Top bar** | Undo/redo, **Play/Pause · Stop · Record**, Cycle (loop), the position and time, tempo (BPM), meter, metronome (Click) and count-in, Snap and grid, zoom, Follow Playhead, Keys and MIDI, interface theme, Save, Export |
| **Add track / Clip bar** | New tracks, and clip tools: Split, Duplicate, Copy, Paste, Edit, Delete, clip colour |
| **Timeline** | Track headers (name, Mute, Solo, record arm, automation, volume) and the clips on each track. Drag clips to move them, drag their edges to trim them, and right-click an audio clip for more |
| **Bottom panel** | **Editor** (piano roll, drum sequencer, sampler), **Mixer**, **Effects** (the track's effect chain) and **Keyboard** |
| **Right sidebar** | **Discover** (sounds), **Plugins** (the plugin library), **Projects**, **Master** (mastering) and **Analyze** (loudness, spectrum, stereo), plus a small song player |

![The start window](screenshots/02-start-chooser.png)

## Recording and playback

- **Recording.** Arm a track (its microphone button), then press **Record** (or R).
  - The button turns red and a timer shows the take's length.
  - The waveform draws live for as long as you record, with an optional one-bar count-in first.
  - Press Record or Stop to finish.
- **Follow Playhead** (the button by the zoom controls) keeps the view moving with the music. Scroll by hand and the view stays where you put it; following comes back by itself a moment after you stop scrolling. **Back to playhead** brings it back at once.
- **Cycle** loops the bar range marked at the top of the ruler. Click the ruler to move the playhead.

## Plugins and effects

- **Every track has an effect chain**, in the **Effects** tab. Sound flows left to right.
  - Add effects from the **Plugins** library in the sidebar.
  - Drag cards to change their order.
  - Turn one off with its power button.
- **Each effect has its own editor.** It has presets (Velstave's and your own), Save, A/B comparison and Reset, all at the top of its card.
- **How this sound was made** (in the Effects bar) lists the track's instrument and every effect with its settings and purpose. **Hear without effects** lets you compare the track with and without them.
- **Velstave includes over 40 effects:** EQs, compressors, reverbs, delays, modulation, saturation, pitch correction and vocal tools, creative effects and analysers.
- **You can load more:**
  - plugin files from your computer (Web Audio Modules, JavaScript plugin modules, WebAssembly);
  - your own custom effects written in JavaScript (Plugin Manager);
  - a bridge that sends and returns audio and MIDI through your audio and MIDI devices.

![Effects and the explanation panel](screenshots/03-effects-and-plugin-editor.png)

## Creating, opening and saving projects

| To | Do this |
| --- | --- |
| Start a new, empty project | The start window's **New Empty Project**, or **Projects → New empty song** |
| Open a `.velstave` file | **Open Existing Project…** in the start window, the folder button in the top bar, or Ctrl+O |
| Open a recent project | Click it in the start window's **Recent projects**. If a file was moved or deleted, **Remove from list** takes it off the list; the file itself is never touched |
| Save | **Save** (Ctrl+S); **Save As** is Ctrl+Shift+S |
| Keep working safely | If a song's file has unsaved changes and you open another project, Velstave asks: **Save Current Project**, **Discard Changes** or **Cancel** |

## Opening project files from Windows

**Installing Velstave registers `.velstave` and legacy `.slatewave` files** as "Velstave Project", with their own icon.

- **Double-click a project file:** it opens in Velstave.
- **If Velstave is already open:** the project opens in the same window. Velstave comes to the front, and asks about unsaved changes first.

**If double-clicking opens another program,** Windows has remembered that program as the default. To choose Velstave:

1. Right-click the `.velstave` file and choose **Open with → Choose another app**.
2. Pick **Velstave**.
3. Tick **Always use this app to open .velstave files** (Windows 11: **Always**).

You can also set it in **Windows Settings → Apps → Default apps**: search for `.velstave`, then choose Velstave.

## Drag and drop

| Drop | Result |
| --- | --- |
| A `.velstave` or legacy `.slatewave` file anywhere on the studio | Opens it as a project, asking about unsaved changes first |
| Audio files (WAV, MP3, OGG, FLAC, M4A) on the timeline | Imports them as audio clips |
| Other files | Velstave explains it can't open them |

## Importing audio

- **Drag** audio files onto the timeline, or use the **Import** button in the top bar.
- **Samples** go into the sampler and drum pads from the **Discover** sounds or your own files.

## Exporting

**Export** (top bar) renders the whole song, or the cycle range, to:

- **WAV**: 16-bit, at 44.1 or 48 kHz;
- **MP3**: 128–320 kbps, tagged with the title and artwork.

You can choose a tail length so reverbs ring out. Export works offline.

![Export](screenshots/07-export.png)

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Space | Play / Pause |
| Enter | Stop (back to the start) |
| Home | Go to the start |
| R | Record |
| C | Cycle on/off |
| S | Split the selected clip at the playhead |
| Delete or Backspace | Delete the selected clip |
| Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y | Undo / Redo |
| Ctrl+S / Ctrl+Shift+S | Save / Save As |
| Ctrl+O | Open a project |
| Ctrl+D | Duplicate the selected clip |
| Ctrl+C / Ctrl+V | Copy / Paste a clip |
| A–K (with Keys on) | Play notes on the selected instrument |
| Z / X (with Keys on) | Octave down / up |

## Customising

- **Themes and colours:** 13 themes, plus your own colours (the palette button).
- **Interface size:** 100% to 200% (Settings).
- **Workspaces:** rearrange the panels, then save and reset layouts.
- **Background:** your own picture or GIF behind the studio.
- **Hardware:** audio output and input devices, mic timing calibration, and a MIDI monitor (Settings → Hardware tests).

![Settings](screenshots/08-settings.png)

## Other screenshots

The piano roll (`04-piano-roll.png`), the drum sequencer (`05-drum-sequencer.png`) and the mixer (`06-mixer.png`) are also in `screenshots/`.

## Version and build

| | |
| --- | --- |
| Version | 0.1.0 Beta (0.1.0-beta.1) |
| Platform | Windows 10/11, x64 |
| Installer | `Velstave-Setup-0.1.0-beta.1-Windows-x64.exe` (unsigned) |
| Built with | Electron 45 |
| Network | None: Velstave makes no network connections. Nothing is uploaded, there are no accounts and no telemetry (see PRIVACY.md). |

## Known limitations

See `KNOWN_LIMITATIONS.md` in the repository. In short:

- Windows only (macOS and Linux builds are untested).
- No VST3 or CLAP plugin hosting.
- No pitch bend inside notes.
- The installer is not code-signed.
- Lyric generation uses a small English speech model (it ships with the app and runs on your computer); it often mishears sung words.

## Safely migrating an older project

Open the `.slatewave` file as usual. **Save** or **Save As** asks where to write a new `.velstave` copy. Cancel leaves the original unchanged. After a successful save, later saves update the new copy. No files are renamed in bulk; keep the old copy as a backup. Earlier builds may not recognize the new extension.
