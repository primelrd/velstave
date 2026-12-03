const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

// Only these narrowly scoped calls cross the sandbox boundary: the close
// lifecycle and project/export files whose paths the main process chooses.
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('slatewaveDesktop', {
  files: {
    saveAs: (kind, suggestedName, bytes) => invoke('slatewave:file-save-as', { kind, suggestedName, bytes }),
    save: (path, bytes) => invoke('slatewave:file-save', { path, bytes }),
    open: () => invoke('slatewave:file-open'),
    openRecent: (path) => invoke('slatewave:file-open-recent', path),
    recents: () => invoke('slatewave:recent-list'),
    forgetRecent: (path) => invoke('slatewave:recent-forget', path),
    /** Projects Windows asks Velstave to open (double-click, Open With, a second launch). */
    onOpenRequest(handler) {
      const listener = (_e, request) => handler(request);
      ipcRenderer.on('slatewave:open-request', listener);
      ipcRenderer.send('slatewave:open-handler-ready');
      return () => ipcRenderer.removeListener('slatewave:open-request', listener);
    },
    openRequested: (id) => invoke('slatewave:file-open-requested', id),
    /** A .velstave or legacy .slatewave file dropped on the studio. Legacy Save prompts for a new file. */
    openDropped: (file) => invoke('slatewave:file-open-dropped', webUtils.getPathForFile(file)),
    /** Asks the person first (a native dialog), then moves the file to the Recycle Bin. */
    trash: (path) => invoke('slatewave:file-trash', path),
  },
  /** The speech model for lyrics transcription, bundled with the app (nothing is downloaded). */
  speechModel: {
    status: () => invoke('slatewave:speech-model-status'),
  },
  /** Automated checks only: how many network requests the app refused. */
  testNetBlocked: () => ipcRenderer.sendSync('slatewave:test-net-blocked'),
  /** Minimized / restored (the page itself stays "visible" so its audio is never throttled). */
  onWindowState(handler) {
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('slatewave:window-state', listener);
    return () => ipcRenderer.removeListener('slatewave:window-state', listener);
  },
  /** Interface size (Settings → Appearance): the page zoom, 1 = 100%. Only 1 to 2 is accepted. */
  setUiScale(scale) { const s = Number(scale); if (Number.isFinite(s) && s >= 1 && s <= 2) webFrame.setZoomFactor(s); },
  uiScale: () => webFrame.getZoomFactor(),
  /** True only in automated test mode (the test-only song fixture may load then). */
  testMode: ipcRenderer.sendSync('slatewave:test-mode') === true,
  /** Automated checks only: the main process ignores this outside smoke-test mode. */
  testWindow(what) { ipcRenderer.send('slatewave:test-window', what); },
  testWindowInfo() { return ipcRenderer.invoke('slatewave:test-window-info'); },
  onBeforeClose(handler) {
    const listener = async () => {
      try {
        await handler();
        ipcRenderer.send('slatewave:close-ready');
      } catch (error) {
        ipcRenderer.send('slatewave:close-failed', String(error?.message || error));
      }
    };
    ipcRenderer.on('slatewave:before-close', listener);
    ipcRenderer.send('slatewave:close-handler-ready');
    return () => {
      ipcRenderer.removeListener('slatewave:before-close', listener);
      ipcRenderer.send('slatewave:close-handler-removed');
    };
  },
});
