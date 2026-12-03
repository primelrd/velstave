// Reproduce the Pitch Glide freeze: a spoken take on its own track, Pitch Glide
// added from the Plugins tab, its editor opened and closed while playing, key,
// scale and style changed. Every second it measures how long a trivial page
// evaluation takes (a frozen page never answers) and the audio scheduler's gaps.
//   SLATEWAVE_SPEECH=<speech.wav> node scripts/probe-pitch-glide.mjs [exe]
import { readFileSync } from 'node:fs';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
const ping = async () => { const t = Date.now(); await Promise.race([evaluate('1'), delay(8000).then(() => { throw new Error('page did not answer for 8 s: FROZEN'); })]); return Date.now() - t; };
const log = [];
try {
  await evaluate(`window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true })`);
  const b64 = readFileSync(process.env.SLATEWAVE_SPEECH).toString('base64');
  await evaluate(`(() => { const bytes = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bytes], 'voice.wav', { type: 'audio/wav' })); const i = document.querySelector('header input[type="file"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`[...document.querySelectorAll('[role="button"]')].some(el => el.getAttribute('aria-label')?.endsWith(' on voice'))`, 80);
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on voice')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
  await evaluate(`(() => { const el = document.querySelector('aside input[aria-label="Search plugins"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'Pitch Glide'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes('Pitch Glide'))`, 30);
  const t0 = Date.now();
  await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes('Pitch Glide')).querySelector('[data-add-plugin]').click()`);
  log.push({ step: 'added', ms: Date.now() - t0, ping: await ping() });
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Effects'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await evaluate(`(() => { const b = document.querySelector('header button svg.lucide-repeat')?.closest('button'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  for (let round = 0; round < 8; round++) {
    const t1 = Date.now();
    await evaluate(`(() => { const c = document.querySelector('[data-rack-card][data-plugin-type="pitch-glide"]'); c?.click(); })()`);
    log.push({ step: `toggle editor ${round}`, ms: Date.now() - t1, ping: await ping(), open: await evaluate(`!!document.querySelector('[data-native-editor="pitch-glide"]')`) });
    if (await evaluate(`!!document.querySelector('[data-native-editor="pitch-glide"] select[aria-label="Scale"]')`)) {
      await evaluate(`(() => { const s = document.querySelector('[data-native-editor="pitch-glide"] select[aria-label="Scale"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, String(${round % 3})); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await evaluate(`[...document.querySelectorAll('[data-native-editor="pitch-glide"] button')].find(b => b.textContent.trim() === '${round % 2 ? 'Robotic' : 'Natural'}')?.click()`);
    }
    for (let s = 0; s < 2; s++) { await delay(1000); log.push({ step: `play ${round}.${s}`, ping: await ping(), diag: await evaluate(`(() => { const d = window.slatewaveDiagnostics(); return { worst: d.scheduler.worstGapMs, late: d.scheduler.lateWindows, fx: d.tracks.find(t => t.name === 'voice')?.effects, readout: document.querySelector('[data-pitch-readout]')?.textContent }; })()`) }); }
  }
  const long = await evaluate('window.__long');
  console.log(JSON.stringify({ status: 'done', errors, longTasks: long.length, worstLongTask: Math.max(0, ...long), log }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'error', error: String(e), errors, log }, null, 1));
} finally {
  await close();
}
