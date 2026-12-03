# Windows beta release checks

Verified on 2026-12-03 for version 0.1.0-beta.1. These checks use generated projects and separate test profiles; they do not inspect private songs or install over a working installation.

| Check | Result |
| --- | --- |
| Unit and engine suite | Passed, including old/new project filenames, cancelled migration, overwrite confirmation, mixed recent files and local resource containment |
| Packaged project opening | Passed: launch, second instance, drag-and-drop, legacy and invalid projects, missing recent files and unsaved-work choices |
| Legacy migration | Edited five-track project saved and reopened as .velstave; subsequent Save updated the new file; original .slatewave bytes unchanged |
| Packaged desktop and file management | Passed: generated audio and MIDI, save/restart, portable-file reopening, WAV export, recent-file removal, recycle-bin confirmation and song restoration |
| Runtime network test | Twelve attempted network mechanisms blocked without offline emulation; normal project, recording and export operations made no further requests |
| Process network monitor | No outside TCP connections, non-loopback UDP endpoints or new system DNS-cache entries observed over 97.2 seconds; test DevTools used loopback |
| Isolated installer | 31 assertions passed: install, upgrade, both Windows associations, Unicode paths, icon/open command, repair, single window and uninstall; fixture hashes unchanged and Explorer cache restored |
| Installer network monitor | No endpoints or new DNS-cache entries observed over 87.9 seconds |
| MP3 encoder replacement | Modified external encoder executed and encoded generated PCM while app.asar stayed unchanged; original encoder bytes restored |
| Installer payload | Extracted app.asar and encoder hashes match the tested package |
| Bundled content | 33 code-generated library WAVs match source; no project files, MP3 songs or private recordings in the app archive |
| Source privacy | Automated scan found no private names, personal email addresses, local user paths or credentials in the selected public source; public repository account is intentional |
| Packaged privacy review | Reviewed automated flags: upstream model identifiers, cryptographic math variables, numeric constants and Emscripten virtual filesystem paths; no personal metadata identified |
| Screenshots | Eight fresh captures from the packaged app, using a generated session that is not bundled |
| Licensing | GPL-3.0-or-later for original code; third-party notices, preferred encoder source and MPL component source included; publisher declarations identified where upstream omits a root license file |

## Limits

- The installer tests use separately named builds from current source, with a legacy-association baseline. They are not a test of every historical binary or the owner's real installation.
- Interactive **Open With → Always**, physical microphones/MIDI devices and a fresh Windows computer still need manual checking. Automated recording checks use generated input.
- No administrative firewall test or independent penetration test was performed. Process polling cannot establish absence of every possible short-lived connection; it supplements the app's network restrictions and active mechanism tests.
- Name screening is provisional and does not establish trademark clearance. A complete current registry search was not available.
- Source and dependency review cannot establish exhaustive legal clearance or originality of all code. Exact notice provenance is recorded in public/licenses/upstream/provenance.json.

See [BUILDING.md](BUILDING.md), [MIGRATION.md](MIGRATION.md), [PRIVACY.md](../PRIVACY.md), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) and [KNOWN_LIMITATIONS.md](../KNOWN_LIMITATIONS.md).
