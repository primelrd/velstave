<div align="center">

<img src="docs/branding/icons/velstave-128.png" alt="Velstave" width="80" height="80">

# Velstave

### Your music. Your studio. Your computer.

A free, open-source music studio for Windows. Make beats, record, write lyrics, shape sounds and finish your mix — entirely offline.

**[Download for Windows](https://github.com/primelrd/velstave/releases/download/v0.1.0-beta.1/Velstave-Setup-0.1.0-beta.1-Windows-x64.exe)** · **[Release notes & checksums](https://github.com/primelrd/velstave/releases/tag/v0.1.0-beta.1)** · **[Getting started](docs/release-materials/USER_GUIDE.md)**

Windows 10 / 11 · 64-bit · 0.1.0 Beta · GPL-3.0-or-later

No account. No subscription. No telemetry. Your songs stay on your machine.

</div>

![Velstave with an original multi-track arrangement, instruments and drums](docs/showcase/01-studio.webp)

## From the first pattern to the final bounce

Record audio, draw melodies and program drums on one timeline. Trim, split, loop, reverse and fade clips, automate a mix, then export WAV or MP3.

![An original session playing in the real Velstave studio](docs/showcase/10-studio-playback.gif)

The gallery shows the actual app with original demo sessions made for this showcase. These songs are not bundled with the installer. [Capture details](docs/showcase/README.md).

### Build a beat

Program a drum pattern in the step sequencer, then arrange it alongside bass, keys and audio tracks. Built-in drum kits and synthesised sounds give you a place to start.

![Velstave drum step sequencer with an original programmed rhythm](docs/showcase/02-beat-sequencer.webp)

### Give an idea some notes

Draw chords and melodies in the piano roll or play with your computer keyboard or a MIDI controller. Explore modelled pianos, electric pianos, organs, guitars, mallets and synths.

![An original chord progression in Velstave's piano roll](docs/showcase/03-piano-roll.webp)

<details>
<summary><strong>Explore the instrument controls</strong></summary>

![Velstave's built-in instrument controls](docs/showcase/07-instruments-animated.webp)

</details>

### Keep the words beside the music

Write verses and choruses in Lyrics Writer, time lines with tap-to-sync, and place lyric headers on tracks. The bundled English speech model can transcribe a vocal recording locally or help time your own words.

![Original lyrics organised into sections beside a Velstave arrangement](docs/showcase/04-lyrics-writer-animated.webp)

### Shape your sound

Build an effects chain with more than 40 built-in effects: EQ, compression, reverb, delay, modulation, saturation and vocal tools, with individual editors and factory presets. Write custom JavaScript effects or load supported local plugin modules, Web Audio Modules and WebAssembly plugins. [Plugin guide](docs/PLUGINS.md).

![Velstave effects workflow with the real plugin rack and editor](docs/showcase/05-effects-animated.webp)

### Bring the mix together

Balance tracks in the mixer, use the mastering chain, and inspect loudness and stereo information before exporting. Your music belongs to you; the software licence does not apply to the songs you make.

![Velstave mixer with the showcase session's tracks and master channel](docs/showcase/06-mixer-animated.webp)

### Make the studio feel like yours

Choose a theme, customise colours, resize the interface from 100% to 200%, and rearrange and save workspaces. Add a still image or animated GIF behind the studio, with blur, brightness, dimming, opacity and framing controls. Moving backgrounds can also be held still.

![A second Velstave theme with a distinct original showcase session](docs/showcase/08-themes.webp)

![A custom animated background running behind the actual Velstave interface](docs/showcase/11-animated-background-live.gif)

<details>
<summary><strong>See the background and blur controls</strong></summary>

![Velstave appearance settings showing the custom background controls](docs/showcase/09-background-settings-animated.webp)

</details>

### Start with a workspace that fits

Choose **Beginner Studio**, **Mixing & Mastering** or **Recording & Vocals**, then rearrange the panels to suit your workflow. These setups configure the workspace; they do not add a pre-made song.

![Velstave startup workspace choices](docs/showcase/12-workspaces-animated.webp)

![A different real Velstave workspace arranged for recording](docs/showcase/13-voice-workspace.webp)

## Install

1. Download **[Velstave-Setup-0.1.0-beta.1-Windows-x64.exe](https://github.com/primelrd/velstave/releases/download/v0.1.0-beta.1/Velstave-Setup-0.1.0-beta.1-Windows-x64.exe)** from the [Windows beta release](https://github.com/primelrd/velstave/releases/tag/v0.1.0-beta.1).
2. Run the installer, then open **Velstave** from the Start menu or desktop.
3. Choose **New Empty Project**, add an instrument or drum track, create a clip and press **Play**.

Save a portable `.velstave` project with **Ctrl+S**; use **Ctrl+Shift+S** for another copy. Export WAV or MP3 when your mix is ready. Autosave, version history and a song recycle bin help you keep track of your work.

The beta installer is unsigned, so Windows SmartScreen may ask for confirmation. Physical-device testing is limited, and a clean Windows installation has not been verified. VST3 and CLAP are not supported; load only local plugin code you trust. See [known limitations](KNOWN_LIMITATIONS.md) and [release verification](docs/RELEASE_CHECKS.md).

Uninstalling removes the program and leaves your songs alone. [Privacy and local data](PRIVACY.md).

## Build from source

Requires Windows, Node.js 22 or newer, and npm. In PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`.

```bash
git clone https://github.com/primelrd/velstave.git
cd velstave
npm ci
npm run fetch:model     # once: download and verify the bundled speech model
npm run app             # build and launch the desktop studio
```

```bash
npm run build:app:win   # create the Windows installer in release/
npm test               # unit and engine checks
```

Dependency installation and the model download need the internet. The desktop app runs offline. See [the build guide](docs/BUILDING.md) for all checks and packaging details.

## Documentation and contributing

| Looking for… | Start here |
| --- | --- |
| First session, shortcuts and project files | [User guide](docs/release-materials/USER_GUIDE.md) |
| Effects and custom plugins | [Plugin guide](docs/PLUGINS.md) |
| Privacy and security | [Privacy](PRIVACY.md) · [Security](SECURITY.md) |
| Beta status and verified checks | [Known limitations](KNOWN_LIMITATIONS.md) · [Release checks](docs/RELEASE_CHECKS.md) · [Changelog](CHANGELOG.md) |
| Development and file formats | [Building](docs/BUILDING.md) · [Architecture](docs/ARCHITECTURE.md) · [Project format](docs/PROJECT_FORMAT.md) |
| Bug reports, ideas, translations or code | [Contributing](CONTRIBUTING.md) · [Issues](https://github.com/primelrd/velstave/issues) |

## Licence

Velstave's original software is **GPL-3.0-or-later**. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party software and its terms are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and inside the app under **Settings → Open-source licences**.

Developed with assistance from Claude AI under human direction.
