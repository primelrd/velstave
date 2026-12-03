// Clips, waveforms, lyric bubbles and the playhead never show under the pinned
// track headers (or under the pinned ruler when the tracks are scrolled down),
// at several timeline zoom levels and interface sizes, in the packaged app.
// Every point over the header column and the ruler's corner is hit-tested with
// elementsFromPoint, which lists everything at a point, covered or not: nothing
// from the lanes or the ruler's lane may be there. The lanes' clip must also
// follow the scroll position exactly.
// (1.3.5: lane content was only covered by the headers, and with a studio
//  background the headers are see-through, so clips showed through them; the
//  playhead and the marquee were drawn above them.)
//   node scripts/test-track-headers-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe, visible: true });
const { evaluate, until, close, errors } = app;
const result = { cases: [] };
const check = () => evaluate(`(async () => {
  const sc = document.querySelector('[data-timeline-scroller]');
  sc.scrollLeft = Math.round((sc.scrollWidth - sc.clientWidth) * 0.4);
  sc.scrollTop = Math.min(60, sc.scrollHeight - sc.clientHeight);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // (found the way 1.3.5 can be found too, so the test reproduces the old behaviour)
  const lanes = document.querySelector('[data-lane-track]').parentElement.parentElement;
  const ruler = document.querySelector('[title^="Click or drag to move the playhead"]').parentElement;
  const head = lanes.previousElementSibling.getBoundingClientRect();
  const view = sc.getBoundingClientRect();
  const rulerRow = ruler.getBoundingClientRect();
  const leaks = [];
  // the header column, below the ruler; and the ruler's corner
  const areas = [[head.left + 2, Math.max(head.top, rulerRow.bottom) + 2, head.right - 2, Math.min(head.bottom, view.bottom) - 2], [view.left + 2, rulerRow.top + 2, head.right - 2, rulerRow.bottom - 2]];
  for (const [x0, y0, x1, y1] of areas) for (let x = x0; x <= x1; x += 12) for (let y = y0; y <= y1; y += 8) {
    for (const e of document.elementsFromPoint(x, y)) if ((lanes.contains(e) && e !== lanes) || (ruler.contains(e) && e !== ruler)) { leaks.push([Math.round(x), Math.round(y), e.tagName + (e.getAttribute('aria-label') ? ' ' + e.getAttribute('aria-label') : '')]); break; }
  }
  // the lanes' own content below the ruler, with the tracks scrolled down
  const top = rulerRow.bottom - 1;
  for (let x = head.right + 20; x < view.right - 20; x += 40) for (const e of document.elementsFromPoint(x, top - 4)) if (lanes.contains(e) && e !== lanes) { leaks.push([Math.round(x), Math.round(top - 4), 'under the ruler ' + e.tagName]); break; }
  const clip = getComputedStyle(lanes).clipPath;
  const nums = (clip.match(/-?[\\d.]+px/g) || []).map(parseFloat);
  const regions = document.querySelectorAll('[role="button"][aria-label*=" on "]').length;
  return { zoom: Number(sc.dataset.zoom), scrollLeft: sc.scrollLeft, scrollTop: sc.scrollTop, clip, clipOk: nums.length === 4 && Math.abs(nums[3] - sc.scrollLeft) < 1 && Math.abs(nums[0] - sc.scrollTop) < 1, regions, leaks: leaks.slice(0, 5), leakCount: leaks.length };
})()`);
try {
  // songs with clips spread over several screens: the starter's clips, zoomed in or out
  const scales = await (async () => {
    await evaluate(`document.querySelector('button[title="Settings"]').click()`);
    await until(`document.querySelector('[role="radiogroup"][aria-label="Interface size"]')`, 30);
    const s = await evaluate(`[...document.querySelectorAll('[aria-label="Interface size"] [role="radio"]')].map(b => b.textContent)`);
    await evaluate(`document.querySelector('[role="dialog"] button[aria-label="Close"]')?.click()`);
    return s.filter((t) => ['100%', '125%', '150%'].includes(t));
  })();
  for (const scale of scales) {
    await evaluate(`document.querySelector('button[title="Settings"]').click()`);
    await until(`document.querySelector('[role="radiogroup"][aria-label="Interface size"]')`, 30);
    await evaluate(`[...document.querySelectorAll('[aria-label="Interface size"] [role="radio"]')].find(b => b.textContent === '${scale}').click()`);
    await delay(400);
    await evaluate(`document.querySelector('[role="dialog"] button[aria-label="Close"]')?.click()`);
    await delay(300);
    for (const [name, clicks] of [['zoomed out', ['Zoom out', 'Zoom out']], ['default', ['Zoom in', 'Zoom in']], ['zoomed in', ['Zoom in', 'Zoom in', 'Zoom in']]]) {
      for (const c of clicks) await evaluate(`document.querySelector('button[title="${c}"]').click()`);
      await delay(250);
      const r = await check();
      result.cases.push({ scale, zoom: name, ...r });
      assert.equal(r.leakCount, 0, `nothing from the lanes under the headers or the ruler (${scale}, ${name}): ${JSON.stringify(r.leaks)}`);
      assert.ok(r.clipOk, `the lanes are clipped at the view's edge (${scale}, ${name}): ${JSON.stringify(r)}`);
    }
    for (let i = 0; i < 3; i++) await evaluate(`document.querySelector('button[title="Zoom out"]').click()`);
  }
  // while playing and following, too
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await delay(1500);
  const playing = await check();
  await evaluate(`document.querySelector('button[aria-label="Pause"]').click()`);
  result.playing = playing;
  assert.ok(playing.clipOk && playing.leakCount === 0, `while playing: ${JSON.stringify(playing)}`);
  assert.ok(result.cases.some((c) => c.regions > 0), 'there were clips to check');
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', cases: result.cases.map(({ scale, zoom, scrollLeft, regions, leakCount }) => ({ scale, zoom, scrollLeft, regions, leakCount })), playing: { leakCount: playing.leakCount } }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', ...result }, null, 1));
  throw e;
} finally { await close(); }
