// Probe the real audio and MIDI devices through Electron's Chromium (the same
// audio stack the Velstave app uses). Each microphone is opened for a couple
// of seconds and only its level is measured: no audio is stored or sent.
// Run: npm run probe:devices
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PAGE = `
(async () => {
  const out = { inputs: [], outputs: [], midiInputs: [], midiOutputs: [] };
  // ask once so device names are visible
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch (e) { out.permissionError = e.name + ': ' + e.message; }
  const devices = await navigator.mediaDevices.enumerateDevices();
  out.outputs = devices.filter(d => d.kind === 'audiooutput').map(d => d.label || d.deviceId);
  for (const d of devices.filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')) {
    const row = { label: d.label || d.deviceId };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; source.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let peak = 0, sum = 0, n = 0, nonZero = false;
      const end = performance.now() + 2500;
      while (performance.now() < end) {
        await new Promise(r => setTimeout(r, 40));
        analyser.getFloatTimeDomainData(buf);
        for (const v of buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; n++; if (v !== 0) nonZero = true; }
      }
      const settings = stream.getAudioTracks()[0].getSettings();
      row.opened = true;
      row.sampleRate = ctx.sampleRate;
      row.channelCount = settings.channelCount;
      row.receivedSignal = nonZero;
      row.peakDb = peak > 0 ? +(20 * Math.log10(peak)).toFixed(1) : null;
      row.rmsDb = sum > 0 ? +(10 * Math.log10(sum / n)).toFixed(1) : null;
      row.baseLatencyMs = +(ctx.baseLatency * 1000).toFixed(1);
      stream.getTracks().forEach(t => t.stop()); await ctx.close();
    } catch (e) { row.opened = false; row.error = e.name + ': ' + e.message; }
    out.inputs.push(row);
  }
  try {
    const midi = await navigator.requestMIDIAccess();
    midi.inputs.forEach(i => out.midiInputs.push({ name: i.name, manufacturer: i.manufacturer, state: i.state }));
    midi.outputs.forEach(o => out.midiOutputs.push({ name: o.name, state: o.state }));
  } catch (e) { out.midiError = e.name + ': ' + e.message; }
  return out;
})()`;

app.whenReady().then(async () => {
  const allowed = new Set(['media', 'midi', 'midiSysex']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  // a local file page is a secure context, so the microphone API is available
  const page = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slatewave-probe-')), 'probe.html');
  fs.writeFileSync(page, '<title>probe</title>');
  await win.loadFile(page);
  try {
    const result = await win.webContents.executeJavaScript(PAGE, true);
    console.log(JSON.stringify({ probedAt: new Date().toISOString(), chromium: process.versions.chrome, ...result }, null, 2));
    app.exit(0);
  } catch (error) {
    console.error(error.stack || error);
    app.exit(1);
  }
});
