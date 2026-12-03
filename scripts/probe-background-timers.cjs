// Evidence for the background-stutter root cause: how often a 25 ms page
// timer (Velstave's old scheduler) and a Worker timer (the new one) really
// fire in a window that is hidden, with Chromium's background throttling on
// (as in Velstave 1.0.0) and off (as since 1.1).
//   npx electron scripts/probe-background-timers.cjs
const { app, BrowserWindow } = require('electron');

const PAGE = `
const gaps = { page: [], worker: [] };
let last = performance.now();
setInterval(() => { const n = performance.now(); gaps.page.push(n - last); last = n; }, 25);
const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25)'], { type: 'text/javascript' })));
let wl = performance.now();
w.onmessage = () => { const n = performance.now(); gaps.worker.push(n - wl); wl = n; };
window.report = () => {
  const s = (a) => { const t = a.slice(20).sort((x, y) => x - y); return { ticks: t.length, medianMs: +t[Math.floor(t.length / 2)].toFixed(1), worstMs: +t[t.length - 1].toFixed(1), over120ms: t.filter((g) => g > 120).length }; };
  return { page: s(gaps.page), worker: s(gaps.worker) };
};
`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  // both windows run at the same time, hidden, for 40 s
  const wins = await Promise.all([true, false].map(async (throttled) => {
    const win = new BrowserWindow({ show: true, width: 300, height: 200, webPreferences: { backgroundThrottling: throttled } });
    await win.loadURL('about:blank');
    await win.webContents.executeJavaScript(`${PAGE}; 0`);
    win.minimize(); // a minimized window is what Chromium treats as background
    return [throttled, win];
  }));
  await new Promise((r) => setTimeout(r, 40000));
  const results = {};
  for (const [throttled, win] of wins) results[throttled ? 'hiddenWithThrottling (1.0.0)' : 'hiddenNoThrottling (1.1+)'] = await win.webContents.executeJavaScript('report()');
  console.log(JSON.stringify(results, null, 2));
  app.exit(0);
});
