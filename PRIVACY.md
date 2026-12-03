# Privacy

**Velstave keeps your work on your computer.** It has no accounts, no telemetry, no analytics, no advertising, no crash reporting and no automatic updates, and it makes no network connections.

## What stays on your computer

Everything you make or bring in stays on your computer, unless you copy it somewhere yourself:

- recordings and imported audio;
- songs, MIDI, lyrics, effect and instrument settings, workspaces and preferences;
- the list of recent projects.

| What | Where |
| --- | --- |
| Songs kept inside Velstave, with their audio, settings and preferences | Velstave's data folder |
| Project files you save | Wherever you save them (`.velstave` files) |
| Exports (WAV, MP3) | Wherever you save them |
| Recent projects list, window position | Velstave's data folder |

Velstave's data folder on Windows is:

- `%APPDATA%\Velstave` for a new installation;
- `%APPDATA%\Slatewave Studio` if you used a build released under the earlier name. Velstave keeps using that folder, so nothing is lost; see [docs/MIGRATION.md](docs/MIGRATION.md).

To open it, type the path into File Explorer's address bar.

## Processing

All audio processing happens on your computer. That includes recording, playback, effects, mixing, exporting and the speech recognition used by **Generate lyrics**. The speech model ships inside the app and is never downloaded or updated. No audio, text or file is sent to any server, AI service or other company.

## Network behaviour

Velstave is built not to use the network at all. [SECURITY.md](SECURITY.md) describes the three layers that close it.

### How this was tested

These checks ran on the packaged Windows app, version 0.1.0-beta.1:

1. **Twelve network mechanisms were tested from inside the studio, and all were blocked.** The test checks rejected operations and the blocked-request log.
2. **Then the main features ran.** None of them attempted a network request:
   - creating a project and tracks;
   - playback;
   - recording;
   - saving and reopening;
   - WAV and MP3 export;
   - Settings.
3. **A connection monitor watched the app's processes** during automated test runs. It saw no connection to any outside address, only the test tool's own connection on the computer itself (`127.0.0.1`).

### What wasn't verified

- **No firewall test.** The developer computer had no administrator rights, so a firewall rule couldn't be set and Wi-Fi couldn't be switched off for a full offline run.
- **Windows itself.** The checks cover Velstave's own processes. Windows may do its own network activity, for example SmartScreen checking a downloaded installer. That isn't Velstave's traffic.

## Links

The studio contains no web links of its own. If a web address is ever opened from it, it opens in your own web browser, outside Velstave. From then on it's an ordinary website visit, not something Velstave sends.

## Removing your data

1. Uninstall Velstave in Windows Settings → Apps. This removes the program but keeps your data folder, so a reinstall finds your songs.
2. To remove your songs and settings too, delete the data folder listed above.
3. Project files and exports you saved elsewhere are yours to keep or delete.

## Plugins

A plugin file you load yourself runs inside the studio and can read your songs. It can't send anything anywhere, because the app refuses every network request. [SECURITY.md](SECURITY.md) has the details.

## Changes

Any change to this behaviour will be listed in [CHANGELOG.md](CHANGELOG.md) and in this file.
