# Changelog

## 0.1.0 Beta (0.1.0-beta.1)

The first public version. Earlier builds (1.x, named Slatewave Studio) were internal development builds; [docs/MIGRATION.md](docs/MIGRATION.md) explains how to update from them.

- New project saves use `.velstave`; Open, recent projects, drag-and-drop and Windows registration accept both extensions.
- Saving a legacy file asks for a new copy and leaves the original intact.
- GPL-3.0-or-later selected for the original software.


- **New name: Velstave.** It appears in the app, the installer, the shortcuts and the file type. Existing songs, settings, presets and `.slatewave` projects keep working.
- **Version numbering starts again** at 0.1.0 Beta.
- **No network connections.** The app refuses every outgoing request, resolves no host names and does no background networking.
- **The speech model ships with the app.** "Generate lyrics" works without any download.
- **Plugins load from files only,** never from web addresses.
- **Hardened program settings.** Electron's security fuses are all set to their safe values.
- **Built-in effect names** no longer carry a product name (for example "Hall Reverb"). Older songs are renamed when they open.
- **Plugin search.** Searching the plugin library for "built-in" lists the built-in effects.
- **Unchanged from the last development build:**
  - New Empty Project, Open Existing Project and Recent projects at start;
  - Play/Pause, Stop and Record;
  - double-click and drag-and-drop opening of projects;
  - no bundled music.
