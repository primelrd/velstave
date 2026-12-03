# Security policy

## Reporting a problem

Report security problems privately, not in a public issue. Use the repository's **Report a vulnerability** button (Security → Advisories).

Please include:

- what an attacker could do;
- the steps, or a file, that show it;
- your Velstave version (Settings → About).

We aim to reply within 7 days. A fix and an advisory follow once the problem is confirmed.

## In scope

- **Opening a file runs code or reaches outside what the person chose.** This covers a project (`.velstave`), a preset, a workspace, a theme or a plugin file that:
  - runs code;
  - reads or writes files outside what the person chose;
  - reaches the network.
- **The desktop app's private address or its preload bridge** exposing more than intended. The address is `app://slatewave`.
- **Anything that sends recordings, projects or personal data off the computer.**

## How Velstave is built

### No network

The app is offline by design and closes the network in three layers:

1. **No name resolution.** Chromium resolves no host names (`host-resolver-rules MAP * ~NOTFOUND`).
2. **No route out.** All traffic goes through a proxy address that doesn't exist (`127.0.0.1:9`). That covers numeric addresses too.
3. **Default-deny requests.** Every request whose scheme isn't `app:`, `data:`, `blob:` or `file:` is cancelled in the main process (`session.webRequest`).

Chromium's own background networking is switched off, and so is multicast DNS. WebRTC may not send UDP outside the (non-existent) proxy. Links the person clicks open in their own browser, outside the app.

`scripts/test-network-app.mjs` checks this on the packaged app:
- From the page, it tries fetch, XMLHttpRequest, WebSocket, an image beacon, `sendBeacon`, EventSource, a worker, a remote module import, plugin-style code and WebRTC. All of them must fail.
- It then runs the main features and requires zero refused requests.

`scripts/network-monitor.ps1` records every connection the app's processes make.

### The window

The studio page runs with `contextIsolation`, `sandbox` and no Node.js integration. Its permissions are limited to the microphone, MIDI, audio output selection, clipboard writing and full screen. It can't create embedded web views or extra windows, and it can't navigate away from `app://slatewave/`.

### Files

The page has no general file access. Through the preload bridge it can:

- save or open files only through native dialogs the person sees;
- open a project Windows passed to the app (a double-click or Open With);
- open a project the person dropped on the window;
- save again only to project files the person opened or saved in Velstave.

Moving a project to the Recycle Bin asks first, in a native dialog.

### The program

The Electron fuses are set to their hardened values:

- `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect` are ignored;
- `app.asar` is integrity-checked and is the only place code loads from;
- `file://` pages get no extra privileges;
- cookies are encrypted.

### Projects

Project files are validated when they open: the header, the format version and every field. Unknown or invalid fields are dropped. A project file contains data only, never code that runs; custom effect code inside a project is handled as described below.

## Plugins: what they can and can't do

**Custom effects (JavaScript you write or import)** are compiled into an AudioWorklet. AudioWorklet code has no network or file APIs.

**Plugin files you load** (Web Audio Modules, JavaScript plugin modules, `.wasm`) run inside the studio page with the page's own rights. A plugin you load can:

- read and change your songs inside Velstave;
- read your recordings;
- use the save dialogs.

It **cannot** reach the network: every request is refused, as tested above. It can't read files outside those described under "Files". Load only plugin files you trust. Plugins can no longer be loaded from web addresses; a project that refers to one opens with that plugin missing.

## Not claimed

- **No penetration test.** No independent security review has been done.
- **No formal plugin containment.** Plugin files share the studio page; they are not in a separate sandbox.
- **Only what the app's own processes do.** The network checks cover the app's processes. They don't cover Windows, drivers or other programs on the computer.
