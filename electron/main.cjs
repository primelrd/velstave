// Velstave desktop app. It serves the bundled studio (dist-app/) from a
// private app:// address, so everything works offline: songs, recordings and
// plugins stay on this computer. The window opens straight into the studio.
const { app, BrowserWindow, protocol, session, shell, net, ipcMain, dialog, screen, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { resolveAppPath, resolveLamePath } = require('./protocol-path.cjs');
const { initialWindowState, trackWindowState } = require('./window-state.cjs');
const { createFileService } = require('./files.cjs');
const { projectPathFromArgs } = require('./launch-args.cjs');
const { createSpeechModelService, resolveModelPath } = require('./speech-model.cjs');

// Audio keeps full priority when Velstave is minimized or behind a browser:
// no timer throttling, no lowered renderer priority, no occlusion backgrounding.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// No network, by design: every feature works on this computer. Chromium resolves no host
// names, does none of its own background networking, sends through a proxy that does not
// exist (so even an address typed as numbers goes nowhere), and every request that isn't for
// the app's own files is cancelled (see lockNetwork below). Links the person clicks open in
// their own web browser, outside the app.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('dns-prefetch-disable');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('proxy-server', '127.0.0.1:9');
app.commandLine.appendSwitch('proxy-bypass-list', '<-loopback>');
// ...and no local-network discovery: no multicast DNS (used by WebRTC to hide local addresses,
// and by cast/DIAL device discovery).
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns,MediaRouter,DialMediaRouteProvider,CastMediaRouteProvider');

const ROOT = path.join(__dirname, '..', 'dist-app');
// The studio's private address (app://slatewave/). Saved songs and settings are stored
// per address, so this internal name stays the same across product renames.
const HOST = 'slatewave';
const pkg = require('../package.json');

// Also lets automated package checks use disposable storage, without touching
// the musician's saved projects. Normal launches retain their stable profile.
const userData = app.commandLine.getSwitchValue('user-data-dir');
if (userData) app.setPath('userData', path.resolve(userData));
else if (pkg.legacyDataFolder) {
  // Songs, settings and recent projects made before the product was renamed live in the
  // old data folder (on Windows %APPDATA%\<legacyDataFolder>). Keep using it, so an update
  // loses nothing and leaves no second, orphaned folder behind. Must run before the
  // single-instance lock, which belongs to the data folder.
  const legacy = path.join(app.getPath('appData'), pkg.legacyDataFolder);
  const named = app.getPath('userData');
  if (legacy !== named && fs.existsSync(legacy)) {
    app.setPath('userData', legacy);
    // Electron makes the new name's folder at start-up; it stays empty, so remove it (rmdir
    // refuses a folder with anything in it, so nothing of the person's can be lost)
    const tidy = () => { try { fs.rmdirSync(named); } catch { /* absent or not empty: leave it */ } };
    tidy();
    app.whenReady().then(() => setTimeout(tidy, 3000));
  }
}
const smokeTest = process.argv.includes('--slatewave-smoke-test');
// Automated package checks cannot click native dialogs: in smoke-test mode only,
// a test may name the folder the "chosen" files go to.
const testDialogDir = smokeTest ? app.commandLine.getSwitchValue('slatewave-test-dialog-dir') || null : null;
const testMinimized = smokeTest && app.commandLine.hasSwitch('slatewave-test-minimized');
// a shown test window paints at full rate (a hidden one gets 1 frame a second, so drags crawl)
const testVisible = smokeTest && app.commandLine.hasSwitch('slatewave-test-visible');
// tests of where the window opens (maximised for a new user, then as it was left)
const testWindowState = smokeTest && app.commandLine.hasSwitch('slatewave-test-window-state');
// Automated checks never play through the speakers: the window's sound is muted (Web Audio
// still runs, so level meters and exports are measured as usual). A test that must be heard
// passes --slatewave-test-audible.
const testMuted = smokeTest && !app.commandLine.hasSwitch('slatewave-test-audible');
// the bundled speech model (tests may point at another copy)
const modelsDir = () => (smokeTest && app.commandLine.getSwitchValue('slatewave-test-models')) || (app.isPackaged ? path.join(process.resourcesPath, 'models') : path.join(__dirname, '..', 'vendor-models'));

// One Velstave per profile. Opening a .velstave or legacy .slatewave file while Velstave runs (a double-click,
// Open With, or the installer's file association) reaches the running studio instead of a
// second window: it is brought forward and asked to open the file. Windows passes the file
// as a launch argument (quoted when it has spaces; Unicode is kept as is).
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();
const pendingOpens = []; // { id, path } waiting for the studio to be ready
let openRequestId = 0;
let studioReady = null; // the webContents that registered for open requests
let mainWindow = null;
function requestOpen(file) {
  if (!file) return;
  const request = { id: ++openRequestId, path: file, name: path.basename(file) };
  pendingOpens.push(request);
  if (smokeTest) console.log(`slatewave:open-request:${request.name}`);
  flushOpens();
}
function flushOpens() {
  if (!studioReady || studioReady.isDestroyed()) return;
  for (const r of pendingOpens.filter((x) => !x.sent)) { r.sent = true; studioReady.send('slatewave:open-request', { id: r.id, name: r.name }); }
}
function bringForward() {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible() && !smokeTest) win.show();
  win.focus();
}
if (firstInstance) {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    if (smokeTest) console.log('slatewave:second-instance');
    bringForward();
    requestOpen(projectPathFromArgs(argv, workingDirectory));
  });
  // macOS hands files over with an event instead of arguments
  app.on('open-file', (event, file) => { event.preventDefault(); requestOpen(file); });
  requestOpen(projectPathFromArgs(process.argv, process.cwd()));
}

// a standard, secure scheme behaves like a website: storage, workers,
// AudioWorklets and fetch all work, with a stable origin for saved songs
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// microphone, MIDI keyboards and choosing an audio output are allowed;
// nothing else is
const ALLOWED = new Set(['media', 'midi', 'midiSysex', 'speaker-selection', 'clipboard-sanitized-write', 'fullscreen']);

function serveApp() {
  protocol.handle('app', (request) => {
    const encoderRoot = app.isPackaged ? path.join(process.resourcesPath, 'vendor', 'lamejs') : path.join(ROOT, 'vendor', 'lamejs');
    const encoder = resolveLamePath(encoderRoot, request.url);
    if (encoder) return fs.existsSync(encoder) ? net.fetch(pathToFileURL(encoder).toString()) : new Response('Not found', { status: 404 });
    // the bundled speech model's files
    const model = resolveModelPath(modelsDir(), request.url);
    if (model) return fs.existsSync(model) ? net.fetch(pathToFileURL(model).toString()) : new Response('Not found', { status: 404 });
    const file = resolveAppPath(ROOT, request.url);
    if (!file) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function createWindow() {
  // a new user: maximised; afterwards, as it was closed (tests use a fixed window unless they test this)
  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const useState = !smokeTest || testWindowState;
  const initial = useState ? initialWindowState(stateFile, screen) : { bounds: { width: 1440, height: 900 }, maximize: false };
  const win = new BrowserWindow({
    ...initial.bounds,
    minWidth: 960,
    minHeight: 600,
    title: app.getName(),
    // tests can ask for a real, minimized window (background playback checks)
    show: !smokeTest || testMinimized || testVisible,
    backgroundColor: '#111214',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // a DAW keeps its scheduler, meters and recording display running when
      // minimized or covered (Chromium would otherwise throttle timers/frames)
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  mainWindow = win;
  if (testMuted) win.webContents.setAudioMuted(true);
  let canClose = false;
  let saving = false;
  let saveHandlerReady = false;
  let closeTimer;
  const fromThisWindow = (event) => event.sender === win.webContents;
  const lifecycle = (event) => { if (smokeTest) console.log(`slatewave:lifecycle:${event}`); };
  const ready = (event) => { if (fromThisWindow(event)) { saveHandlerReady = true; lifecycle('handler-ready'); } };
  const removed = (event) => { if (fromThisWindow(event)) { saveHandlerReady = false; lifecycle('handler-removed'); } };
  const saved = (event) => {
    if (!fromThisWindow(event) || !saving) return;
    lifecycle('saved');
    clearTimeout(closeTimer);
    canClose = true;
    win.close();
  };
  const failed = (event, message) => {
    if (!fromThisWindow(event) || !saving) return;
    clearTimeout(closeTimer);
    saving = false;
    dialog.showMessageBox(win, { type: 'error', title: 'Project not saved', message: 'The studio stayed open because the project could not be saved.', detail: message, buttons: ['Keep working'] });
  };
  ipcMain.on('slatewave:close-handler-ready', ready);
  ipcMain.on('slatewave:close-handler-removed', removed);
  ipcMain.on('slatewave:close-ready', saved);
  ipcMain.on('slatewave:close-failed', failed);
  win.on('close', (event) => {
    lifecycle(`close:${canClose}:${saveHandlerReady}`);
    if (canClose || !saveHandlerReady) return;
    event.preventDefault();
    if (saving) return;
    saving = true;
    win.webContents.send('slatewave:before-close');
    closeTimer = setTimeout(async () => {
      saving = false;
      const answer = await dialog.showMessageBox(win, { type: 'warning', title: 'Still saving', message: 'The studio has not finished saving your project.', detail: 'Keep the studio open to avoid losing recent changes.', buttons: ['Keep working', 'Close without saving'], defaultId: 0, cancelId: 0 });
      if (answer.response === 1) { canClose = true; win.close(); }
    }, 15000);
  });
  win.on('closed', () => {
    clearTimeout(closeTimer);
    ipcMain.removeListener('slatewave:close-handler-ready', ready);
    ipcMain.removeListener('slatewave:close-handler-removed', removed);
    ipcMain.removeListener('slatewave:close-ready', saved);
    ipcMain.removeListener('slatewave:close-failed', failed);
  });
  // WebRTC may not send anything outside a proxy (and there is no working proxy)
  win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  // links to websites open in the normal browser, never inside the studio
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`app://${HOST}/`)) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  win.loadURL(`app://${HOST}/index.html`);
  if (testMinimized) win.once('ready-to-show', () => win.minimize());
  if (useState) {
    if (initial.maximize && !testMinimized) win.maximize();
    trackWindowState(win, stateFile);
    lifecycle(`window-open:${initial.isNew ? 'new' : 'saved'}:${initial.maximize ? 'maximized' : 'normal'}${initial.moved ? ':moved-on-screen' : ''}`);
  }
  const sendState = (state, source) => {
    if (win.isDestroyed()) return;
    lifecycle(`window-state:${source}:${state}:minimized=${win.isMinimized()}:visible=${win.isVisible()}`);
    win.webContents.send('slatewave:window-state', state);
  };
  win.on('minimize', () => sendState('hidden', 'minimize'));
  win.on('hide', () => sendState('hidden', 'hide'));
  win.on('restore', () => sendState('visible', 'restore'));
  win.on('show', () => sendState(win.isMinimized() ? 'hidden' : 'visible', 'show'));
  win.webContents.on('did-finish-load', () => sendState(win.isMinimized() || !win.isVisible() ? 'hidden' : 'visible', 'did-finish-load'));
  // automated checks minimize and restore the window; nothing listens outside smoke-test mode
  if (smokeTest) ipcMain.on('slatewave:test-window', (e, what) => { if (e.sender !== win.webContents) return; if (what === 'minimize') win.minimize(); else if (what === 'restore') { win.restore(); sendState('visible', 'test-restore'); } else if (what === 'maximize') win.maximize(); else if (what === 'unmaximize') win.unmaximize(); else if (what && what.bounds) win.setBounds(what.bounds); });
  if (smokeTest) ipcMain.removeHandler('slatewave:test-window-info');
  if (smokeTest) ipcMain.handle('slatewave:test-window-info', (e) => (e.sender === win.webContents ? { maximized: win.isMaximized(), bounds: win.getBounds(), normal: win.getNormalBounds(), work: screen.getDisplayMatching(win.getBounds()).workArea } : null));
}

// Project files and exports: only the studio page may ask, and the main
// process (not the page) decides every path through native dialogs.
function serveFiles() {
  const files = createFileService({ userDataDir: app.getPath('userData'), dialog, testDialogDir: testDialogDir && path.resolve(testDialogDir), trashItem: (f) => shell.trashItem(f) });
  const fromStudio = (event) => event.senderFrame?.url?.startsWith(`app://${HOST}/`);
  const handle = (channel, fn) => ipcMain.handle(channel, async (event, ...args) => {
    if (!fromStudio(event)) throw new Error('Not allowed.');
    return fn(BrowserWindow.fromWebContents(event.sender), ...args);
  });
  handle('slatewave:file-save-as', (win, request) => files.saveAs(win, request || {}));
  handle('slatewave:file-save', (win, request) => files.save(win, request || {}));
  handle('slatewave:file-open', (win) => files.open(win));
  handle('slatewave:file-open-recent', (win, file) => files.openRecent(win, file));
  handle('slatewave:recent-list', () => files.listRecents());
  handle('slatewave:recent-forget', (win, file) => files.forgetRecent(win, file));
  handle('slatewave:file-trash', (win, file) => files.trashFile(win, file));
  // a project Windows asked Velstave to open (only paths that really came from Windows)
  handle('slatewave:file-open-requested', (win, id) => {
    const i = pendingOpens.findIndex((r) => r.id === id);
    if (i < 0) throw new Error('That file request has expired.');
    const [request] = pendingOpens.splice(i, 1);
    return files.openPath(request.path);
  });
  // a file the person dropped on the studio (the page learns its path from the drop)
  handle('slatewave:file-open-dropped', (win, file) => files.openPath(file));
  ipcMain.on('slatewave:open-handler-ready', (event) => {
    if (!fromStudio(event)) return;
    studioReady = event.sender;
    for (const r of pendingOpens) r.sent = false;
    flushOpens();
  });
  ipcMain.on('slatewave:test-mode', (event) => { event.returnValue = smokeTest && fromStudio(event); });
  const speech = createSpeechModelService({ modelsDir: modelsDir() });
  handle('slatewave:speech-model-status', () => speech.status());
}

// Default-deny network: only the app's own files (app:), in-memory data (data:, blob:) and
// the local files the main process reads (file:) load. Anything else (http, https, ws, wss,
// ftp...) from the studio, a worker or a plugin is cancelled. Test runs log what was refused.
const LOCAL_SCHEMES = new Set(['app:', 'data:', 'blob:', 'file:', 'devtools:']);
let blockedRequests = 0;
function lockNetwork(ses) {
  ses.setSpellCheckerEnabled(false);
  ses.webRequest.onBeforeRequest((details, callback) => {
    let url = null;
    try { url = new URL(details.url); } catch { /* unparsable: refuse */ }
    if (url && LOCAL_SCHEMES.has(url.protocol)) return callback({});
    blockedRequests++;
    if (smokeTest) console.log(`slatewave:net-blocked:${url ? `${url.protocol}//${url.host}` : 'invalid'}:${details.resourceType}`);
    callback({ cancel: true });
  });
  ipcMain.on('slatewave:test-net-blocked', (event) => { event.returnValue = smokeTest ? blockedRequests : null; });
}

// No embedded web views and no extra windows: the studio is the only page.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

if (firstInstance) app.whenReady().then(() => {
  // No Electron default menu (Alt used to reveal it, with Help → Learn More pointing at
  // electronjs.org). Windows and Linux need none: copy, paste and undo work in text fields
  // without it. macOS gets the standard app and Edit menus, which its shortcuts need.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  lockNetwork(session.defaultSession);
  serveApp();
  serveFiles();
  const isStudio = (url) => url?.startsWith(`app://${HOST}/`);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => callback(ALLOWED.has(permission) && isStudio(wc?.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => ALLOWED.has(permission) && (origin === `app://${HOST}` || isStudio(origin)));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
