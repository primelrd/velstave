# Velstave brand

**The mark is B, the Geometric Signal Mark** (`b-geometric-signal-mark.svg`): five level bars whose tops trace a signal, white on a near-black rounded square. It was drawn from scratch for this project and carries no text, so it stayed unchanged when the product was renamed. Its five bars also echo the five lines of a musical stave, which the name Velstave refers to.

Simple bar marks are common in audio software. Before the mark is registered or relied on as a trademark, have a design search done.

## Where it is used

| Place | File |
| --- | --- |
| In the studio (top bar, setup wizard, Settings → About) | `src/site/Logo.jsx`, drawn from the same shapes; in the studio it takes the theme's accent colour |
| Website favicon | `public/favicon.svg` |
| Windows app, taskbar, Start menu and desktop shortcuts, installer | `electron/icon.ico` (16 to 256 px, each size drawn from the vector) and `electron/icon.png` (512 px, window icon) |
| Project files (`.velstave`) in File Explorer | `electron/project-file.ico`, from `project-file-icon.svg` |
| Repository, release notes, documentation | `icons/velstave-16.png` … `icons/velstave-512.png`, `icons/velstave.ico` |

All of these are made from the SVG by one script:

```bash
npx electron scripts/make-brand-icon.cjs docs/branding/b-geometric-signal-mark.svg electron/icon.png
npx electron scripts/make-brand-icon.cjs docs/branding/b-geometric-signal-mark.svg docs/branding/icons/
cp docs/branding/icons/velstave.ico electron/icon.ico
```

## Not used

- **C, the Resonance symbol** (`c-resonance-symbol.svg`) and **A, the Organic Wave Signature** (`a-organic-wave-signature.svg`) were earlier candidates that weren't chosen.
- `preview-sizes.png` shows the three candidates at 16 to 128 px.
