# The `.velstave` project file

Projects save as `.velstave` files.

A project file is one self-contained file: the project document plus every recorded or imported sound and every local plugin file it uses. A song therefore opens on another computer, or after a reinstall, without losing audio. The code is in `src/studio/projectFile.js`.

## Layout

| Bytes | Content |
| --- | --- |
| 17 | ASCII `VELSTAVE-PROJECT` followed by a newline (`\n`) |
| 4 | Header length, unsigned 32-bit little-endian |
| header length | UTF-8 JSON header (below), at most 64 MiB |
| the rest | The sounds and plugin files, back to back, at the offsets the header lists |

## Header

```json
{
  "format": "velstave-project",
  "version": 1,
  "app": "0.1.0-beta.1",
  "savedAt": "2026-12-01T12:00:00.000Z",
  "project": { "id": "…", "name": "…", "bpm": 120, "timeSig": [4, 4], "tracks": [ … ], … },
  "files": [ { "kind": "audio", "id": "…", "name": "take.wav", "type": "audio/wav", "offset": 0, "length": 123456 } ]
}
```

| Field | Meaning |
| --- | --- |
| `format` | Always `velstave-project` |
| `version` | The format version; only `1` exists so far |
| `app` | The app version that saved the file. It is informational only: the reader checks `version`, never `app` |
| `savedAt` | When it was saved (UTC) |
| `project` | The project document |
| `files[].kind` | `audio` or `plugin-asset` |

## Checks when a file opens

- The header bytes, the header length and the JSON must be valid.
- `format` must match, and `version` must be a known one. A newer version is refused with a clear message.
- The project must have an id, a tempo between 20 and 400 BPM, and valid tracks (`audio`, `midi` or `drums`) and clips.
- Optional parts are checked and dropped if invalid: lyrics, lyric style, artwork (kept only if its bytes are a real PNG, JPEG, WebP or GIF of the declared type), and ideas (alternative arrangements).
- Every file entry must lie inside the file.
- Built-in effects saved under older names, or as unmodified old copies of fixed effects, are upgraded (`src/audio/builtinUpgrades.js`). The person's settings are kept.

The desktop app also checks the 18-byte header before a file enters the recent list, so an invalid file is never remembered.

## Format rules

- New fields are added as optional, with defaults for files that lack them.
- An older file is upgraded in memory when it opens. It is never rewritten until the person saves.
- A change that older versions couldn't read raises `version`.
