// Per-track Lyrics headers in the packaged app: a small bar above each vocal
// track's own controls, each with its own name, singer and look; any colour
// (picker or #hex); the ··· menu opens and closes (button, Close, Escape); the
// track's lyric bubbles take its look; everything survives quitting and
// starting Velstave again.
//   node scripts/test-lyrics-headers-app.mjs [exe]
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const exe = process.argv[2] || defaultExe;
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-headers-'));
function tone(seconds, f) {
  const rate = 16000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * f / rate) * 8000), 44 + i * 2);
  return b.toString('base64');
}
const result = {};
try {
  let trackIds;
  {
    const app = await openApp({ exe, work });
    const { evaluate, until, close, errors } = app;
    try {
      const importWav = async (name, f) => {
        await evaluate(`(() => { const bytes = Uint8Array.from(atob(${JSON.stringify(tone(6, f))}), c => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bytes], ${JSON.stringify(`${name}.wav`)}, { type: 'audio/wav' })); const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await until(`[...document.querySelectorAll('[role="button"]')].some(el => el.getAttribute('aria-label')?.endsWith(' on ${name}'))`, 80);
      };
      await importWav('Lead vocal', 220);
      await importWav('Harmony', 330);
      trackIds = await evaluate(`[...document.querySelectorAll('input[aria-label="Track name"]')].map(i => i.value)`);
      // show a header on both vocal tracks (the hover button in each track's controls)
      const showHeader = (name) => evaluate(`(() => { const head = [...document.querySelectorAll('input[aria-label="Track name"]')].find(i => i.value === ${JSON.stringify(name)}).closest('.group'); head.querySelector('button[title="Show a Lyrics header above this track"]').click(); })()`);
      await showHeader('Lead vocal');
      await showHeader('Harmony');
      await until(`document.querySelectorAll('[data-lyrics-header]').length === 2`, 30);
      // above the track's own controls
      const placement = await evaluate(`[...document.querySelectorAll('[data-lyrics-header]')].map(h => { const name = h.closest('.group').querySelector('input[aria-label="Track name"]'); const a = h.getBoundingClientRect(), b = name.getBoundingClientRect(); return { header: h.textContent.trim(), above: a.bottom <= b.top + 1, height: Math.round(a.height), sameColumn: Math.abs(a.left - b.left) < 40 }; })`);
      result.placement = placement;
      assert.ok(placement.every((p) => p.above && p.height <= 20 && p.sameColumn), `compact, above each track's controls: ${JSON.stringify(placement)}`);
      assert.deepEqual(placement.map((p) => p.header), ['Lyrics 3', 'Lyrics 4'].map((x, i) => placement[i].header), 'default names');
      // customise the first one
      const header = (i) => `document.querySelectorAll('[data-lyrics-header]')[${i}]`;
      const setInput = (sel, v) => evaluate(`(() => { const el = ${sel}; const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(String(v))}); el.dispatchEvent(new Event(el.tagName === 'SELECT' || el.type === 'range' || el.type === 'color' ? 'change' : 'input', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const panel = `document.querySelector('[data-lyrics-header-settings]')`;
      const inPanel = (label) => `${panel}.querySelector('[aria-label="${label}"]')`;
      await evaluate(`${header(0)}.querySelector('button[aria-expanded]').click()`);
      await until(panel, 20);
      await setInput(inPanel('Header name'), 'Ana — lead');
      await setInput(inPanel('Singer name'), 'Ana');
      await setInput(inPanel('Header background hex'), '#7a1f5c');       // typed hex
      await setInput(inPanel('Header text colour'), '#fefae0');          // the colour picker
      await setInput(inPanel('Bubble hex'), '#0b7a75');
      await setInput(inPanel('Bubble text colour'), '#ffe8a3');
      await setInput(inPanel('Font'), 'serif');
      await setInput(inPanel('Font size'), 14);
      await setInput(inPanel('Border'), 'dashed');
      await setInput(inPanel('Opacity'), 0.8);
      await setInput(inPanel('Highlight style'), 'glow');
      await delay(300);
      // a bad hex is shown as wrong and not applied
      await setInput(inPanel('Header background hex'), '#7a1f5');
      await delay(200);
      // closes with its Close button, opens again with ···, and the ··· button toggles it shut
      await evaluate(`${panel}.querySelector('button[aria-label="Close"]').click()`);
      await until(`!${panel}`, 20);
      await evaluate(`${header(0)}.querySelector('button[aria-expanded]').click()`);
      await until(panel, 20);
      await evaluate(`${header(0)}.querySelector('button[aria-expanded]').click()`);
      await until(`!${panel}`, 20);
      await evaluate(`${header(0)}.querySelector('button[aria-expanded]').click()`);
      await until(panel, 20);
      await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await until(`!${panel}`, 20);
      const look = (i) => evaluate(`(() => { const h = ${header(i)}; const cs = getComputedStyle(h); return { text: h.querySelector('[data-lyrics-header-name]').textContent, bg: cs.backgroundColor, color: cs.color, border: cs.borderStyle, opacity: cs.opacity, font: cs.fontFamily }; })()`);
      result.first = await look(0);
      result.second = await look(1);
      assert.equal(result.first.text, 'Ana — lead');
      assert.equal(result.first.bg, 'rgb(122, 31, 92)', 'hex background applied; the invalid hex was not');
      assert.equal(result.first.color, 'rgb(254, 250, 224)', 'picker colour applied');
      assert.equal(result.first.border, 'dashed');
      assert.ok(Math.abs(Number(result.first.opacity) - 0.8) < 0.01);
      assert.ok(/Georgia/.test(result.first.font));
      assert.notEqual(result.second.bg, result.first.bg, 'the other track keeps its own look');
      // the first track's lyric bubbles take its look: a lyric line placed on its clip
      await evaluate(`document.querySelector('button[aria-label="Lyrics Writer"]').click()`);
      await until(`document.querySelector('[data-lyrics-writer]')`, 30);
      await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] button')].find(b => b.textContent.includes('Start writing')).click()`);
      await until(`document.querySelector('[data-lyrics-writer] [aria-label="Lyric line"]')`, 20);
      await setInput(`document.querySelector('[data-lyrics-writer] [aria-label="Lyric line"]')`, 'hello there');
      await evaluate(`(() => { const i = document.querySelector('[data-lyrics-writer] [aria-label="Line time"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '0:01'); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`);
      await delay(300);
      const leadId = await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] select[aria-label="Vocal track for bubbles"] option')].find(o => o.textContent === 'Lead vocal').value`);
      await setInput(`document.querySelector('[data-lyrics-writer] select[aria-label="Vocal track for bubbles"]')`, leadId);
      await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] button')].find(b => b.textContent.includes('Place on clips')).click()`);
      await until(`document.querySelector('[data-lyric]')`, 30);
      result.bubble = await evaluate(`(() => { const b = document.querySelector('[data-lyric]'); const cs = getComputedStyle(b); return { bg: cs.backgroundColor, color: cs.color, border: cs.borderStyle, size: cs.fontSize }; })()`);
      assert.deepEqual([result.bubble.bg, result.bubble.color, result.bubble.border, result.bubble.size], ['rgb(11, 122, 117)', 'rgb(255, 232, 163)', 'dashed', '14px'], `bubble look: ${JSON.stringify(result.bubble)}`);
      await delay(3500); // the autosave
      assert.deepEqual(errors, [], 'no renderer errors');
    } finally { await close(); }
  }
  // quit and start again with the same profile
  {
    const app = await openApp({ exe, work, skipSetup: false });
    const { evaluate, until, close, errors } = app;
    try {
      await until(`document.querySelectorAll('[data-lyrics-header]').length === 2`, 150);
      const look = await evaluate(`(() => { const h = document.querySelectorAll('[data-lyrics-header]')[0]; const cs = getComputedStyle(h); return { text: h.textContent, bg: cs.backgroundColor, border: cs.borderStyle }; })()`);
      result.afterRestart = look;
      assert.ok(look.text.includes('Ana — lead') && look.text.includes('Ana'), `name and singer kept: ${look.text}`);
      assert.equal(look.bg, 'rgb(122, 31, 92)'); assert.equal(look.border, 'dashed');
      assert.deepEqual(errors, [], 'no renderer errors after restart');
    } finally { await close(); }
  }
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
