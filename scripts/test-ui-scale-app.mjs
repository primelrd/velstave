// Interface size in the packaged app (Settings → Appearance), at 1366×768 by
// default: every size from 110% to 200% is offered and enlarges the whole page
// (text and controls together); nothing spills out of the studio (sidebar,
// transport, open panels); where the window is smaller than the studio's room
// (640 CSS px wide, tall enough for its bars, a usable timeline and the open panel) the studio scrolls and every part can be scrolled into view;
// dialogs fit; a click on the timeline ruler still lands on the beat under the
// mouse; the size is kept after a restart; Reset UI scale goes back to 100%.
//   UI_W=1920 UI_H=1080 node scripts/test-ui-scale-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const W = Number(process.env.UI_W || 1366), H = Number(process.env.UI_H || 768);
const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors, command } = app;
await command('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const openSettings = async () => {
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`document.querySelector('[role="radiogroup"][aria-label="Interface size"]')`, 30);
};
const closeSettings = () => evaluate(`document.querySelector('[role="dialog"] button[aria-label="Close"]')?.click()`);
const PARTS = ['button[aria-label="Play"]', '[aria-label="Sidebar"]', '[role="tablist"][aria-label="Sidebar sections"]', '[aria-label="Music player"]', '[data-dock="bottom"]', '[data-timeline-scroller]'];
const fits = () => evaluate(`(async () => {
  const vw = innerWidth, vh = innerHeight, out = [];
  const frame = document.querySelector('[data-studio]').getBoundingClientRect();
  const scroller = document.querySelector('[data-studio-scroll]');
  const parts = ${JSON.stringify(PARTS)};
  // inside the studio, never cut by it
  for (const sel of parts) {
    const el = document.querySelector(sel); if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.right > frame.right + 1 || r.bottom > frame.bottom + 1 || r.left < frame.left - 1 || r.width < 20) out.push(sel + ' ' + JSON.stringify([Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]));
  }
  if (document.documentElement.scrollWidth > vw + 1) out.push('the page itself scrolls sideways ' + document.documentElement.scrollWidth);
  const fitsWindow = frame.width <= vw + 1 && frame.height <= vh + 1;
  // the studio keeps its room; where the window is smaller, scrolling brings every part into view
  if (frame.width < 639 || frame.height < 479) out.push('studio squashed ' + Math.round(frame.width) + 'x' + Math.round(frame.height));
  const tlr = document.querySelector('[data-timeline-scroller]').getBoundingClientRect();
  if (tlr.height < 100) out.push('timeline squashed to ' + Math.round(tlr.height) + ' px');
  const reach = {};
  for (const sel of parts) {
    const el = document.querySelector(sel); if (!el) continue;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await new Promise((res) => requestAnimationFrame(() => setTimeout(res, 30)));
    const r = el.getBoundingClientRect();
    const shown = r.top < vh - 1 && r.bottom > 1 && r.left < vw - 1 && r.right > 1;
    if (!shown) out.push(sel + ' cannot be scrolled into view');
    reach[sel] = shown;
  }
  scroller.scrollTo(0, 0);
  await new Promise((res) => requestAnimationFrame(() => setTimeout(res, 30)));
  return { vw, vh, out, fitsWindow, scrolls: scroller.scrollHeight > scroller.clientHeight + 1 || scroller.scrollWidth > scroller.clientWidth + 1, font: parseFloat(getComputedStyle(document.querySelector('button[aria-label="Play"]')).fontSize) };
})()`);
// click the ruler at a known x and check the playhead lands there
const rulerAccuracy = () => evaluate(`(async () => {
  const ruler = document.querySelector('[title^="Click or drag to move the playhead"]');
  const r = ruler.getBoundingClientRect();
  const x = r.left + 150; // the same CSS distance at every size
  ruler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: r.top + r.height / 2, button: 0 }));
  window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: r.top + r.height / 2, button: 0 }));
  await new Promise((res) => setTimeout(res, 200));
  return { beat: window.slatewaveDiagnostics().position };
})()`);
const result = {};
try {
  const base = await fits();
  result.at100 = { ...base, ruler: await rulerAccuracy() };
  assert.deepEqual(base.out, [], `at 100%: ${base.out}`);
  assert.equal(base.scrolls, false, 'at 100% the studio fits the window without scrolling');
  // every size is offered, whatever the window (none greyed out)
  await openSettings();
  const offered = await evaluate(`[...document.querySelectorAll('[aria-label="Interface size"] [role="radio"]')].map(b => [b.textContent, b.disabled])`);
  await closeSettings();
  assert.ok(offered.length === 6 && offered.every(([, d]) => !d), `every size offered: ${JSON.stringify(offered)}`);
  const usable = offered.map(([t]) => Number(t.replace('%', '')) / 100);
  result.offered = offered.map(([t]) => t);
  for (const s of usable.filter((v) => v > 1)) {
    await openSettings();
    await evaluate(`[...document.querySelectorAll('[aria-label="Interface size"] [role="radio"]')].find(b => b.textContent === '${Math.round(s * 100)}%').click()`);
    await until(`document.documentElement.dataset.uiScale === '${s}'`, 20);
    await delay(400);
    const zoom = await evaluate(`window.slatewaveDesktop?.uiScale?.() ?? null`);
    // the dialog itself must fit
    const dialog = await evaluate(`(() => { const r = document.querySelector('[role="dialog"]').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.top >= -1; })()`);
    await closeSettings();
    await delay(300);
    // let the layout settle (the bottom panel re-measures after the resize)
    // (a hidden test window draws about once a second, so the re-measured layout can take a few seconds to show)
    await until(`(document.querySelector('[data-dock="bottom"]') ? document.querySelector('[data-dock="bottom"]').getBoundingClientRect().bottom <= document.querySelector('[data-studio]').getBoundingClientRect().bottom + 1 : true) && document.querySelector('[data-timeline-scroller]').getBoundingClientRect().height >= 100`, 80).catch(() => {});
    const f = await fits();
    const ruler = await rulerAccuracy();
    result[`at${Math.round(s * 100)}`] = { zoom, ...f, dialogFits: dialog, ruler };
    assert.ok(Math.abs(zoom - s) < 0.01, `zoom ${zoom} for ${s}`);
    assert.ok(f.vw < base.vw / s + 2, `layout reflows into a narrower CSS width (${f.vw})`);
    assert.equal(dialog, true, `Settings fits at ${s * 100}%`);
    assert.deepEqual(f.out, [], `nothing spills out and everything is reachable at ${s * 100}%: ${f.out}`);
    // the studio scrolls exactly when it needs more room than the window has
    assert.equal(f.scrolls, !f.fitsWindow, `scrolls at ${s * 100}% only where the window is too small (${f.vw}x${f.vh})`);
    assert.ok(Math.abs(ruler.beat - result.at100.ruler.beat) < 0.01, `a ruler click lands on the same beat at ${s * 100}%: ${ruler.beat} vs ${result.at100.ruler.beat}`);
  }
  // kept after a restart
  await evaluate('location.reload()');
  await until(`document.querySelector('button[aria-label="Play"]')`, 60);
  await delay(500);
  const last = usable.at(-1);
  assert.ok(Math.abs((await evaluate(`window.slatewaveDesktop.uiScale()`)) - last) < 0.01, 'size kept after restart');
  await openSettings();
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === 'Reset UI scale').click()`);
  await until(`document.documentElement.dataset.uiScale === '1'`, 20);
  assert.ok(Math.abs((await evaluate(`window.slatewaveDesktop.uiScale()`)) - 1) < 0.01, 'reset to 100%');
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', window: `${W}x${H}`, ...result }, null, 1));
} finally {
  await close();
}
