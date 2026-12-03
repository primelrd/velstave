# Project compatibility and upgrades

Velstave 0.1.0 Beta follows development builds named Slatewave Studio.

## Project files

- New saves and Save As use **.velstave**.
- Open, recent projects, Windows double-click/Open With and drag-and-drop accept **.velstave** and legacy **.slatewave**, including uppercase suffixes.
- Saving a legacy file opens Save As with a suggested .velstave copy. Cancellation keeps the old file unchanged. After success, Save updates the new copy. The old file remains on disk and in Recent until you remove it.
- No bulk rename or automatic deletion occurs. The binary header, project format and audio content remain compatible. Older builds may need the old extension to recognize a file. Keep a backup when returning to an older build.

## Existing installations and data

The Windows app ID (`com.slatewave.studio`), private studio origin (`app://slatewave`), storage keys, IPC identifiers and file headers retain their earlier spelling to preserve installations, songs, settings and plugins. Existing installations reuse their installation folder and `%APPDATA%\Slatewave Studio` data folder; new installations use `%APPDATA%\Velstave`.

The installer registers both extensions as Velstave Project with an icon, open command and Open With entry. It does not force Windows UserChoice. If another program is already the default, choose Velstave manually in **Open with → Choose another app → Always**. Uninstall removes program registrations while leaving projects and application data intact.

Old plugin, preset, theme and workspace files remain readable. New exports use Velstave filenames; their internal schema markers retain the old names for compatibility. Older effect names in saved songs are mapped without changing settings. Remote plugin URLs no longer load; use local plugin files.

## Limits of testing

Automated tests use temporary profiles and generated fixtures. They do not install over the owner's working installation or inspect private songs. A real device, a clean Windows installation and the owner's desktop shortcut after upgrade still need manual verification.
