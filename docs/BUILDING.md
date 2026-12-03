# Building, testing and reproducing the installer

## Requirements

- Windows 10 or 11, 64-bit. The installer is built for Windows; macOS and Linux targets are configured but untested.
- Node.js 22 or newer, and npm. In Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm.ps1`.
- About 2 GB of free disk space for dependencies and the build.

## First setup

```bash
npm ci                 # exact dependency versions from package-lock.json
npm run fetch:model    # the speech model the app bundles (about 41 MB), checked against pinned SHA-256
```

`fetch:model` downloads the seven model files from the pinned revision on Hugging Face into `vendor-models/` (git-ignored). It's the only step that uses the network besides `npm ci`, and it runs on the developer's computer, never in the app.

- With a copy already on disk: `node scripts/fetch-speech-model.mjs --from <folder>`.
- To verify what's there: `node scripts/fetch-speech-model.mjs --check`. The build commands also run this check, and stop if the model is missing or altered.

## Build

| Command | Result |
| --- | --- |
| `npm run app` | Build the studio and start it in Electron (development) |
| `npm run build:studio` | Build only the studio bundle (`dist-app/`) |
| `npm run build:app:win` | Regenerate the third-party notices, build the studio, and package `release/Velstave-Setup-<version>-Windows-x64.exe` plus `release/win-unpacked/` |
| `npm run build` | The optional download website (`dist/`); it lists the installer if `release/` has one |

## Tests

| Command | What it checks |
| --- | --- |
| `npm test` | Node tests: audio regressions, scheduling, editing, project files, presets, lyrics, plugin templates, launch arguments, the product identity and migration |
| `npm run test:audio` | Real audio renders in Chromium's Web Audio and AudioWorklets |
| `npm run test:network` | **The packaged app makes no network connections.** It tries every way out from the page and checks each is refused, then runs the main features and requires zero attempts |
| `npm run test:desktop` | Setup wizard, empty project, tracks, playback, save and reopen, WAV export, closing with unsaved work, restart |
| `npm run test:open` | Opening projects: launch path (double-click), second launch, drag and drop, older and invalid files, unsaved-work prompt, recent list |
| `npm run test:scroll` | Play/Pause, Stop, Follow Playhead and manual scrolling |
| `test:controls`, `test:idle`, `test:recording`, `test:editing`, `test:sidebar`, `test:vocal`, `test:effects`, `test:samples`, `test:background`, `test:rack`, `test:workspace`, `test:themes`, `test:lyrics`, `test:lyricsync`, `test:lyricheaders`, `test:window`, `test:background-picture`, `test:livewave`, `test:headers`, `test:editors`, `test:transcribe`, `test:artwork`, `test:tools`, `test:files`, `test:mp3`, `test:ideas`, `test:ghosts`, `test:library`, `test:toggles`, `test:scale`, `test:visuals`, `test:recovery` | One area each, against the packaged app |

How the packaged-app tests run:

- They drive `release/win-unpacked/Velstave.exe` over the DevTools protocol, with real input events.
- They use a throwaway profile, so your own songs are never touched.
- The window is muted, so nothing plays through your speakers.
- Set `SLATEWAVE_DEV=1` to run them against the development build (`npm run build:studio` first) instead.
- `test:transcribe` needs a spoken WAV, made with `scripts/lib/speech-reference.ps1` (Windows' speech synthesiser).
- The desktop check uses generated microphone input by default. Physical-device checks require explicitly setting `VELSTAVE_TEST_REAL_DEVICES=1`.
- `node scripts/test-encoder-replacement-app.mjs` verifies that the external LGPL encoder can be replaced while the app archive remains unchanged, then restores its original bytes.

## Checking the network yourself

```powershell
powershell -File scripts/network-monitor.ps1 -Out network.json -StopFile stop.flag
# in another window: run any of the app tests, or use the app; then create stop.flag
```

The monitor records every TCP connection and UDP endpoint of the Velstave processes. No administrator rights are needed. `remoteTcp` lists connections to outside addresses; it should be empty. The tests' own DevTools connection appears as `127.0.0.1` (loopback).

## Install, upgrade and uninstall test

`scripts/windows-install-test/` installs separately named test builds, so a real installation is never touched. It then checks the file associations, double-click opening, an upgrade from the earlier name, repair and uninstall. See its README.

## Before publishing source

```bash
PRIVATE_TERMS="name1,name2" npm run audit:personal -- <folder>
```

This scans a folder for e-mail addresses, user-profile paths, tokens, keys, phone numbers and picture metadata. `PRIVATE_TERMS` adds names (people, accounts, computer user names) to look for without writing them into the repository.

`node scripts/make-public-export.mjs <empty folder> --manifest <file.md>` writes the publishable source, without the development history or internal material, and a manifest of what is and isn't included.

## Reproducing the installer

The steps:

1. Build from the same commit, with the same Node.js major version and `npm ci`.
2. Run `npm run fetch:model`.
3. Run `npm run build:app:win`.

What to expect:

- **The same contents.** The app archive and the bundled files should match the release, because the speech model and the dependencies are pinned. This hasn't been verified on a second computer.
- **Different installer hash.** The installer itself won't be byte-identical, because the packager stamps build times. Compare the files inside instead: `app.asar`, the resources and the model.

To unpack the installer for comparison, use 7-Zip: `7z x Velstave-Setup-*.exe`.
