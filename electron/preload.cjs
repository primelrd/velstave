const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

// Only these narrowly scoped calls cross the sandbox boundary: the close
// lifecycle and project/export files whose paths the main process chooses.
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('velstaveDesktop', {
  files: {
    saveAs: (kind, suggestedName, bytes) => invoke('velstave:file-save-as', { kind, suggestedName, bytes }),
    save: (path, bytes) => invoke('velstave:file-save', { path, bytes }),
    open: () => invoke('velstave:file-open'),
    openRecent: (path) => invoke('velstave:file-open-recent', path),
    recents: () => invoke('velstave:recent-list'),
    forgetRecent: (path) => invoke('velstave:recent-forget', path),
    /** Projects Windows asks Velstave to open (double-click, Open With, a second launch). */
    onOpenRequest(handler) {
      const listener = (_e, request) => handler(request);
      ipcRenderer.on('velstave:open-request', listener);
      ipcRenderer.send('velstave:open-handler-ready');
      return () => ipcRenderer.removeListener('velstave:open-request', listener);
    },
    openRequested: (id) => invoke('velstave:file-open-requested', id),
    /** A .velstave file dropped on the studio. */
    openDropped: (file) => invoke('velstave:file-open-dropped', webUtils.getPathForFile(file)),
    /** Asks the person first (a native dialog), then moves the file to the Recycle Bin. */
    trash: (path) => invoke('velstave:file-trash', path),
  },
  /** The speech model for lyrics transcription, bundled with the app (nothing is downloaded). */
  speechModel: {
    status: () => invoke('velstave:speech-model-status'),
  },
  /** Automated checks only: how many network requests the app refused. */
  testNetBlocked: () => ipcRenderer.sendSync('velstave:test-net-blocked'),
  /** Minimized / restored (the page itself stays "visible" so its audio is never throttled). */
  onWindowState(handler) {
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('velstave:window-state', listener);
    return () => ipcRenderer.removeListener('velstave:window-state', listener);
  },
  /** Interface size (Settings → Appearance): the page zoom, 1 = 100%. Only 1 to 2 is accepted. */
  setUiScale(scale) { const s = Number(scale); if (Number.isFinite(s) && s >= 1 && s <= 2) webFrame.setZoomFactor(s); },
  uiScale: () => webFrame.getZoomFactor(),
  /** True only in automated test mode (the test-only song fixture may load then). */
  testMode: ipcRenderer.sendSync('velstave:test-mode') === true,
  /** Automated checks only: the main process ignores this outside smoke-test mode. */
  testWindow(what) { ipcRenderer.send('velstave:test-window', what); },
  testWindowInfo() { return ipcRenderer.invoke('velstave:test-window-info'); },
  onBeforeClose(handler) {
    const listener = async () => {
      try {
        await handler();
        ipcRenderer.send('velstave:close-ready');
      } catch (error) {
        ipcRenderer.send('velstave:close-failed', String(error?.message || error));
      }
    };
    ipcRenderer.on('velstave:before-close', listener);
    ipcRenderer.send('velstave:close-handler-ready');
    return () => {
      ipcRenderer.removeListener('velstave:before-close', listener);
      ipcRenderer.send('velstave:close-handler-removed');
    };
  },
});
