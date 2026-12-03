// Every plugin's editor, opened in the effects rack, at two window sizes and two
// interface sizes. For each one: nothing is cut off or pushes the editor
// sideways, the card has a sensible maximum width and no wide empty band,
// sliders are neither stubs nor screen-wide, text is readable (at least 10 px),
// no control is shown twice, and the card's actions (presets, save, reset,
// bypass, remove) sit together in its sticky header.
//   node scripts/test-plugin-editors-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const MAX_CARD = 980; // CSS px
const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors, command } = app;
const result = { runs: [] };
const problems = [];
const selectTrack = (name) => evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on ${name}')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
const setScale = async (label) => {
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`document.querySelector('[role="radiogroup"][aria-label="Interface size"]')`, 30);
  await evaluate(`[...document.querySelectorAll('[aria-label="Interface size"] [role="radio"]')].find(b => b.textContent === '${label}').click()`);
  await delay(400);
  await evaluate(`document.querySelector('[role="dialog"] button[aria-label="Close"]')?.click()`);
  await delay(300);
};
const measure = () => evaluate(`(() => {
  const card = document.querySelector('[data-rack-editor] [data-plugin-card]');
  const editor = document.querySelector('[data-rack-editor]');
  if (!card) return { missing: true };
  const c = card.getBoundingClientRect();
  const out = [];
  if (editor.scrollWidth > editor.clientWidth + 1) out.push('the editor scrolls sideways by ' + (editor.scrollWidth - editor.clientWidth) + ' px');
  if (c.width > ${MAX_CARD}) out.push('card ' + Math.round(c.width) + ' px wide');
  let right = c.left;
  const seen = (e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && e.getClientRects().length; };
  for (const e of card.querySelectorAll('button, input, select, label, svg, canvas, [role="slider"]')) {
    if (!seen(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0) continue;
    right = Math.max(right, r.right);
    if (r.right > c.right + 1 || r.left < c.left - 1) out.push('cut off: ' + (e.getAttribute('aria-label') || e.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + Math.round(c.left) + '..' + Math.round(c.right));
  }
  for (const e of card.querySelectorAll('input[type="range"]')) {
    if (!seen(e)) continue;
    const w = e.getBoundingClientRect().width;
    if (w < 64 || w > 420) out.push('slider ' + (e.getAttribute('aria-label') || '') + ' is ' + Math.round(w) + ' px');
  }
  for (const e of card.querySelectorAll('*')) {
    if (!seen(e) || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const f = parseFloat(getComputedStyle(e).fontSize);
    // SVG text is drawn at the SVG's scale
    const svg = e.closest('svg'); const vb = svg?.viewBox?.baseVal;
    const k = svg && vb && vb.width ? svg.getBoundingClientRect().width / vb.width : 1;
    if (f * k < 9.5) { out.push('text ' + (f * k).toFixed(1) + ' px: ' + e.textContent.trim().slice(0, 30)); break; }
  }
  // the content uses the card: no wide empty band at the right
  const used = right - c.left;
  if (c.width > 360 && used < c.width * 0.6) out.push('card ' + Math.round(c.width) + ' px wide but content only ' + Math.round(used) + ' px');
  // every action sits together in the card's header: presets, save, reset, bypass, remove
  const acts = card.querySelector('[data-plugin-actions]');
  const off = card.querySelector('button[aria-label^="Turn off"], button[aria-label^="Turn on"]');
  const rm = card.querySelector('button[aria-label^="Remove"]');
  const preset = card.querySelector('select[aria-label="Preset"]');
  const reset = [...card.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Reset');
  for (const [n, e] of [['bypass', off], ['remove', rm], ['presets', preset], ['reset', reset]]) if (e && !acts?.contains(e)) out.push(n + ' is not with the other actions in the header');
  if (!acts || !off || !rm) out.push('the header actions are missing');
  // the same control shown twice
  const names = [...card.querySelectorAll('input[type="range"], [role="slider"]')].filter(seen).map((e) => (e.getAttribute('aria-label') || '').toLowerCase().trim()).filter(Boolean);
  const twice = names.filter((n, i) => names.indexOf(n) !== i);
  if (twice.length) out.push('shown twice: ' + [...new Set(twice)].join(', '));
  return { width: Math.round(c.width), out: [...new Set(out)] };
})()`);
try {
  await selectTrack('Keys');
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await until(`document.querySelector('[data-rack-strip]')`, 30);
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => /^(Expand|Collapse)$/.test(b.textContent.trim()) && b.closest('[data-effects-rack]')); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await evaluate(`[...document.querySelectorAll('button')].find(b => /^Add plugin/i.test(b.textContent.trim()) && b.closest('[data-rack-strip]')).click()`);
  await until(`document.querySelectorAll('[data-library-plugin]').length > 10`, 30);
  const names = await evaluate(`[...document.querySelectorAll('[data-library-plugin]')].filter(e => e.querySelector('[data-add-plugin]')).map(e => e.dataset.libraryPlugin)`);
  result.plugins = names.length;
  for (const [w, h, scale] of [[1280, 720, '100%'], [1920, 1080, '100%'], [1280, 720, '150%'], [1920, 1080, '125%']]) {
    await command('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await setScale(scale);
    const run = { size: `${w}x${h}@${scale}`, checked: 0, widest: 0 };
    for (const name of names) {
      await evaluate(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const before = await evaluate(`document.querySelectorAll('[data-rack-strip] [data-rack-card]').length`);
      const added = await evaluate(`(() => { const b = document.querySelector('[data-library-plugin=${JSON.stringify(name)}] [data-add-plugin]'); if (!b) return false; b.click(); return true; })()`);
      if (!added) { problems.push(`${run.size} ${name}: not in the library list`); continue; }
      await until(`document.querySelectorAll('[data-rack-strip] [data-rack-card]').length > ${before} && document.querySelector('[data-rack-editor] [data-plugin-card]')`, 30);
      await delay(250);
      const m = await measure();
      run.checked++;
      run.widest = Math.max(run.widest, m.width || 0);
      for (const o of m.out || ['the editor did not open']) problems.push(`${run.size} ${name}: ${o}`);
      await evaluate(`document.querySelector('[data-rack-editor] [data-plugin-card] button[aria-label^="Remove"]').click()`);
      await until(`document.querySelectorAll('[data-rack-strip] [data-rack-card]').length === ${before}`, 20);
    }
    result.runs.push(run);
  }
  result.problems = problems;
  assert.ok(result.plugins >= 40, `every plugin was found: ${result.plugins}`);
  assert.deepEqual(problems, [], `editor layout problems:\n${problems.join('\n')}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', ...result, problems: problems.slice(0, 80), problemCount: problems.length }, null, 1));
  throw e;
} finally { await close(); }
