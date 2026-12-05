# Desktop source validation

This page records checks of the current desktop source. The published Windows beta is unsigned; release assets are separate from source-documentation updates.

## Current source checks — 2026-12-05

- Unit and engine suite: audio scheduling and processing, project-file round trips, MIDI, lyrics, themes, instruments, effects and identity.
- Desktop build: `npm run build` produces only `dist-app/`.
- Project files: one `.velstave` file type, a `VELSTAVE-PROJECT` header, save/reopen, recent files, cancelled dialogs and filesystem access checks.
- Desktop integration: an isolated profile exercises setup, project opening, playback, save/reopen, export, themes, backgrounds and workspaces.
- Source presentation: real app screenshots, original demo sessions, checked relative image/document paths and rendered Markdown review.

The unit/engine suite, real Chromium audio renders, isolated desktop open/save integration and active network checks passed. The desktop build passed. Installer scripts were syntax-checked; the installer was not executed on this source revision. Commands are documented in [BUILDING.md](BUILDING.md).

## Published beta checks

The 0.1.0-beta.1 Windows beta was checked on 2026-12-03 with generated projects and separate test profiles. Unit/engine, desktop/file-management, active network restrictions, process network observations, isolated installer assertions and installer-payload checks passed for that build. The release includes checksums and a source manifest.

## Limits

- Physical microphones and MIDI devices, interactive Windows default-app choices and a clean Windows installation still need manual verification.
- No administrative firewall test or independent penetration test was performed. Process polling cannot establish absence of every short-lived connection.
- The current source was not installed over a working user installation. Existing personal projects and settings were not inspected or modified.
- Name screening is provisional and does not establish trademark clearance.

See [privacy](../PRIVACY.md), [third-party notices](../THIRD_PARTY_NOTICES.md) and [known limitations](../KNOWN_LIMITATIONS.md).
