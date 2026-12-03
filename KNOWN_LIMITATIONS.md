# Known limitations (0.1.0 Beta)

What Velstave doesn't do yet, or does only partly.

## Platform and packaging

- **Windows only.** Only the Windows build has been tested. macOS and Linux targets are configured but unverified.
- **Unsigned installer.** It isn't code-signed, so Windows SmartScreen may ask you to confirm.
- **Not tested on a clean computer.** Install, update and uninstall were tested on the development computer with a separately named test build (registration, double-click opening, upgrade from the earlier name, repair, uninstall). They haven't been tested on a fresh Windows installation.
- **Default program.** If Windows already has another program set for either project extension, it keeps that choice. Choose Velstave once with Open with → Always.
- **Earlier name in a few places.** After an update from a build released under the earlier name:
  - the install folder keeps its old name;
  - the data folder keeps its old name;
  - old project files keep their `.slatewave` extension until you save a new `.velstave` copy.

  See [docs/MIGRATION.md](docs/MIGRATION.md).
- **Desktop shortcut after an update (not tested).** The renamed Start menu shortcut was tested. The desktop shortcut wasn't: if an old "Slatewave Studio" icon remains on the desktop, delete it and use the Velstave one.

## Timeline

- **Follow Playhead waits 2.5 s** after your last scroll before following again. The delay is fixed; there is no setting for it yet.
- **Trackpads.** A mostly vertical swipe never stops following; a sideways swipe does. A diagonal swipe counts as whichever direction is larger.

## Instruments

- **No vocal or acoustic samples ship.** The instruments are synthesised, so a sound made from a recorded voice or a real orchestral instrument can only be approached.
- **No pitch bend inside notes.**
- **No master fine-tuning.** A whole song can be shifted by cents only with the Pitch Shifter on each track.

## Lyrics

- **The speech model is small.** Generated lyrics and alignment use Whisper tiny, which understands English only. It often mishears sung words, especially in full mixes.
  - Times are best with an isolated vocal.
  - Lines it can't place are left untimed or marked as estimates, for you to fix with Tap to sync or typed times.
- **Lyric timing follows what you hear,** using the output latency reported by Windows. Bluetooth and other high-latency outputs aren't verified.

## Plugins and devices

- **No VST3 or CLAP hosting.** Web Audio Modules, JavaScript plugin modules, WebAssembly and Velstave's own custom-effect format are supported. A bridge sends and returns audio and MIDI to other programs through audio and MIDI devices.
- **Plugins load from files only.** Plugins can't be loaded from web addresses. A project made with an earlier build that refers to one opens with that plugin missing.
- **Plugin files aren't sandboxed.** A plugin file you load runs inside the studio and can read your songs; it can't reach the network. See [SECURITY.md](SECURITY.md).
- **Limited hardware testing.** MIDI keyboards, several audio devices and real microphones were tested only with the hardware available. Automated tests use Chromium's test microphone.

## Settings and interface

- **Some settings live in the studio's local storage.** These include the theme, interface size and workspace. A crash or forced quit in the seconds right after a change can lose that change. Songs, the studio background and the window position are stored durably.
- **Translations of newer texts are machine-quality,** including the setup wizard and the plugin editors. Corrections from native speakers are welcome.

## Not built yet

- Take comping and track stacks.
- Pitch-to-MIDI.
