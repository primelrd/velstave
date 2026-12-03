// The studio background in the packaged app (Settings → Appearance → Studio
// background): a bright, detailed PNG and an animated GIF are accepted, a file
// that isn't a picture is refused; it sits behind everything (clicks go to the
// studio, panels let it through); fit/fill, crop, blur, brightness, dimming and
// opacity do what they say; text keeps 4.5:1 contrast over the panels even over
// a white picture at the lowest settings; a GIF can be held still; playing music
// over a moving GIF schedules nothing late; it survives a restart; Remove puts
// the studio back exactly as before.
//   node scripts/test-studio-background-app.mjs [exe]
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { gif } from './test-artwork.mjs';

const exe = process.argv[2] || defaultExe;
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-bg-'));
const result = {};
const openSettings = async (app) => { await app.evaluate(`document.querySelector('button[title="Settings"]').click()`); await app.until(`document.querySelector('[data-background-settings]')`, 30); };
const closeSettings = (app) => app.evaluate(`document.querySelector('[role="dialog"] button[aria-label="Close"]')?.click()`);
// put a file (made in the page) into the background picture input
const choose = (app, makeFile) => app.evaluate(`(async () => { const f = await (${makeFile})(); const dt = new DataTransfer(); dt.items.add(f); const i = document.querySelector('input[aria-label="Studio background picture"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const brightPng = `async () => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1600, 900); for (let i = 0; i < 4000; i++) { g.fillStyle = 'hsl(' + (i * 37 % 360) + ',90%,' + (55 + i % 40) + '%)'; g.fillRect((i * 97) % 1600, (i * 53) % 900, 6, 6); } const b = await new Promise((r) => c.toBlob(r, 'image/png')); return new File([b], 'bright-detail.png', { type: 'image/png' }); }`;
const slide = (app, label, v) => app.evaluate(`(() => { const el = document.querySelector('input[aria-label="Background ${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '${v}'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const layer = (app) => app.evaluate(`(() => { const L = document.querySelector('[data-studio-background]'); if (!L) return null; const img = L.querySelector('img'), canvas = L.querySelector('canvas'), dim = L.lastElementChild; const s = getComputedStyle(img); return { kind: L.dataset.studioBackground, fit: s.objectFit, position: s.objectPosition, filter: s.filter, opacity: s.opacity, dim: getComputedStyle(dim).backgroundColor, still: !!canvas, z: getComputedStyle(L).zIndex, events: getComputedStyle(L).pointerEvents }; })()`);
// contrast of the theme's text over a panel, where the picture under it is white (worst case)
const panelContrast = (app) => app.evaluate(`(() => {
  const root = document.querySelector('[data-studio]');
  const cs = getComputedStyle(root);
  const parse = (v) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = '#000'; c.fillStyle = v; const d = document.createElement('div'); d.style.color = v; document.body.appendChild(d); const m = getComputedStyle(d).color.match(/[\\d.]+/g).map(Number); d.remove(); return m; };
  const panelVar = cs.getPropertyValue('--color-panel').trim();
  const alpha = Number((panelVar.match(/(\\d+)%/) || [0, 100])[1]) / 100;
  const base = parse(panelVar.replace(/color-mix\\(in srgb, (#[0-9a-f]+) .*/i, '$1'));
  const text = parse(cs.getPropertyValue('--color-text').trim());
  const L = document.querySelector('[data-studio-background]');
  const dim = L ? Number(getComputedStyle(L.lastElementChild).backgroundColor.match(/[\\d.]+/g)[3] ?? 0) : 1;
  const op = L ? Number(getComputedStyle(L.querySelector('img')).opacity) : 0;
  const shown = op * (1 - dim);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (r) => 0.2126 * lin(r[0]) + 0.7152 * lin(r[1]) + 0.0722 * lin(r[2]);
  const over = base.slice(0, 3).map((c) => c * alpha + 255 * shown * (1 - alpha));
  const a = lum(text), b = lum(over);
  return { alpha, contrast: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) };
})()`);
try {
  {
    const app = await openApp({ exe, work });
    const { evaluate, until, close, errors } = app;
    try {
      const before = await evaluate(`getComputedStyle(document.querySelector('[data-studio]')).getPropertyValue('--color-panel').trim()`);
      await openSettings(app);
      // not a picture: refused, plainly
      await choose(app, `async () => new File([new TextEncoder().encode('not an image')], 'notes.png', { type: 'image/png' })`);
      await until(`document.querySelector('[data-background-settings] [role="alert"]')`, 30);
      result.refused = await evaluate(`document.querySelector('[data-background-settings] [role="alert"]').textContent`);
      assert.equal(await evaluate(`!!document.querySelector('[data-studio-background]')`), false);
      // a bright, detailed PNG
      await choose(app, brightPng);
      await until(`document.querySelector('[data-studio-background="image"] img')?.complete`, 60);
      result.png = await layer(app);
      assert.equal(result.png.fit, 'cover'); assert.equal(result.png.events, 'none', 'never catches clicks');
      // controls
      await slide(app, 'blur', 12); await slide(app, 'brightness', 0.8); await slide(app, 'dimming', 0.6); await slide(app, 'opacity', 0.9); await slide(app, 'crop: left–right', 20); await slide(app, 'crop: top–bottom', 80);
      await evaluate(`[...document.querySelectorAll('[aria-label="Background fit"] button')].find(b => b.textContent.startsWith('Fit')).click()`);
      await delay(300);
      result.adjusted = await layer(app);
      assert.equal(result.adjusted.fit, 'contain');
      assert.match(result.adjusted.filter, /blur\(12px\) brightness\(0\.8\)/);
      assert.equal(result.adjusted.position, '20% 80%');
      assert.equal(result.adjusted.dim, 'rgba(0, 0, 0, 0.6)');
      assert.ok(Math.abs(Number(result.adjusted.opacity) - 0.9) < 0.01);
      // readable at the most see-through settings over a white picture
      await slide(app, 'panel opacity', 0.55); await slide(app, 'dimming', 0); await slide(app, 'opacity', 1);
      await delay(300);
      result.worstCase = await panelContrast(app);
      assert.ok(result.worstCase.contrast >= 4.5, `text stays readable: ${JSON.stringify(result.worstCase)}`);
      await slide(app, 'dimming', 0.6); await slide(app, 'panel opacity', 0.8);
      await closeSettings(app);
      // behind everything: a click on the Play button still reaches it
      const hit = await evaluate(`(() => { const r = document.querySelector('button[aria-label="Play"]').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button')?.getAttribute('aria-label'); })()`);
      assert.equal(hit, 'Play');
      const during = await evaluate(`getComputedStyle(document.querySelector('[data-studio]')).getPropertyValue('--color-panel').trim()`);
      result.surfaces = { before, during };
      assert.match(during, /color-mix/, 'panels let the picture through');
      // an animated GIF; music over it schedules nothing late
      await openSettings(app);
      const gifB64 = Buffer.from(gif(6)).toString('base64');
      await choose(app, `async () => new File([Uint8Array.from(atob('${gifB64}'), c => c.charCodeAt(0))], 'loop.gif', { type: 'image/gif' })`);
      await until(`document.querySelector('[data-studio-background="gif"]')`, 60);
      await closeSettings(app);
      await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
      await delay(5000);
      result.playingOverGif = await evaluate(`(() => { const d = window.slatewaveDiagnostics(); return { lateWindows: d.scheduler.lateWindows, worstGapMs: Math.round(d.scheduler.worstGapMs), masterDb: d.masterDb }; })()`);
      await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
      assert.equal(result.playingOverGif.lateWindows, 0);
      await openSettings(app);
      await evaluate(`document.querySelector('[aria-label="Hold an animated background still"]').click()`);
      await until(`document.querySelector('[data-studio-background="gif-still"] canvas')`, 30);
      await closeSettings(app);
      await delay(3500);
      assert.deepEqual(errors, [], 'no renderer errors');
    } finally { await close(); }
  }
  // after a restart: the same picture and look
  {
    const app = await openApp({ exe, work, skipSetup: false });
    const { evaluate, until, close, errors } = app;
    try {
      await until(`document.querySelector('button[aria-label="Play"]')`, 150);
      await delay(1500);
      // (the settings come back from IndexedDB even though the app was stopped hard)
      await until(`document.querySelector('[data-studio-background="gif-still"]')`, 150);
      result.afterRestart = await layer(app);
      assert.equal(result.afterRestart.dim, 'rgba(0, 0, 0, 0.6)');
      // Remove: the studio is back as it was
      await openSettings(app);
      await evaluate(`[...document.querySelectorAll('[data-background-settings] button')].find(b => b.textContent === 'Remove').click()`);
      await until(`!document.querySelector('[data-studio-background]')`, 30);
      result.removedPanel = await evaluate(`getComputedStyle(document.querySelector('[data-studio]')).getPropertyValue('--color-panel').trim()`);
      assert.doesNotMatch(result.removedPanel, /color-mix/);
      assert.deepEqual(errors, [], 'no renderer errors');
    } finally { await close(); }
  }
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
