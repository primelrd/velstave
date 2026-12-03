// Real Chromium Web Audio / AudioWorklet renders, independent of audio hardware.
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
app.disableHardwareAcceleration();
let vite;
const resultsPath = path.resolve(__dirname, '../test-results/audio-render.json');
const finish = (code) => { vite?.kill(); app.exit(code); };
app.whenReady().then(async () => {
  try {
    vite = spawn(process.execPath, [path.resolve(__dirname, '../node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5191', '--strictPort'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: 'pipe' });
    let serverLog = '';
    vite.stderr.on('data', (s) => { serverLog += s; });
    for (let i = 0; i < 100; i++) {
      if (vite.exitCode != null) throw new Error(`Vite exited: ${serverLog}`);
      try { if ((await fetch('http://127.0.0.1:5191')).ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    win.webContents.on('console-message', (e, level, message) => message.startsWith('audio test:') && console.error(message));
    win.webContents.on('render-process-gone', (e, d) => console.error('renderer gone', JSON.stringify(d)));
    await win.loadURL('http://127.0.0.1:5191');
    const result = await win.webContents.executeJavaScript(`import('/scripts/audio-render-cases.js').then(m => m.runAudioTests(${JSON.stringify(process.env.SLATEWAVE_ONLY || null)}))`);
    fs.mkdirSync(path.dirname(resultsPath), { recursive: true });
    fs.writeFileSync(resultsPath, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    finish(result.failed ? 1 : 0);
  } catch (error) { console.error(error); finish(1); }
});
