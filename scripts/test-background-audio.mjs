// Background playback in the packaged app: the window is really minimized,
// heavy effects run on two tracks and every CPU core is kept busy by other
// processes (standing in for a browser). The scheduler must keep up: no
// window of notes scheduled late, no long gaps, and sound all the way through.
//   node scripts/test-background-audio.mjs [exe]
//   BG_SIMULATE_RESTORE=1 node scripts/test-background-audio.mjs   (an outside restore mid-run: measured again)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe, minimized: true });
const { evaluate, until, close, errors, logs, mark } = app;
const setValue = (sel, value) => evaluate(`(() => { const el = ${sel}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const stress = [];
const result = {};
try {
  await delay(1500);
  result.pageVisibility = await evaluate('document.visibilityState'); // stays "visible": nothing gets throttled
  // heavy effects on Keys and Sub Bass
  for (const track of ['Keys', 'Sub Bass']) {
    await evaluate(`(() => { const el = [...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on ${track}')); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
    await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.trim() === 'Plugins').click()`);
    for (const n of ['Hall Reverb', 'Plate Reverb', 'Pitch Shifter', 'Band Control', 'Tape Echo', 'Noise Reduction']) {
      await setValue(`document.querySelector('aside input[aria-label="Search plugins"]')`, n);
      await until(`[...document.querySelectorAll('aside li')].some(li => li.textContent.includes(${JSON.stringify(n)}))`, 30);
      await evaluate(`[...document.querySelectorAll('aside li')].find(li => li.textContent.includes(${JSON.stringify(n)})).querySelector('[data-add-plugin]').click()`);
      await delay(100);
      mark(`added ${n} on ${track}`);
    }
  }
  // loop the song so it keeps playing for the whole measurement
  await evaluate(`(() => { const b = document.querySelector('header button svg.lucide-repeat')?.closest('button'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  // Windows itself sometimes restores the minimized window mid-test (a real 'restore' event the app
  // never asks for: its only restore is the test's own, logged as test-restore). That run didn't
  // measure the hidden case, so the window is minimized again and the measurement repeated.
  const restoredSince = (n) => logs.slice(n).some((l) => l.includes('window-state:restore:'));
  let d, levels;
  result.externalRestores = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) {
      await evaluate(`window.slatewaveDesktop.testWindow('minimize')`);
      await until(`window.slatewaveDiagnostics().scheduler.visibility === 'hidden'`, 50);
      await delay(1000);
    }
    const from = logs.length;
    // every core busy, like a browser loading heavy pages
    mark('stress starts');
    for (let i = 0; i < cpus().length; i++) stress.push(spawn(process.execPath, ['-e', 'const end = Date.now() + 40000; while (Date.now() < end) Math.sqrt(Math.random());'], { stdio: 'ignore' }));
    await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
    mark('play');
    // BG_SIMULATE_RESTORE=1 restores the window once mid-measurement, to prove the repeat works
    if (process.env.BG_SIMULATE_RESTORE && !attempt) setTimeout(() => evaluate(`window.slatewaveDesktop.testWindow('restore')`).catch(() => {}), 5000);
    levels = [];
    for (let s = 0; s < 20; s++) {
      await delay(1000);
      levels.push(await evaluate(`window.slatewaveDiagnostics().masterDb`));
    }
    d = await evaluate(`window.slatewaveDiagnostics()`);
    await evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
    for (const p of stress.splice(0)) p.kill();
    if (!restoredSince(from)) break;
    result.externalRestores++;
    mark('restored from outside: measuring again');
  }
  result.scheduler = d.scheduler;
  result.audio = d.audio;
  result.effectsReady = d.tracks.filter((t) => t.effects.length).map((t) => `${t.name}: ${t.effects.filter((e) => e.endsWith('ready')).length}/${t.effects.length}`);
  result.masterDbEachSecond = levels.map((v) => (v == null ? null : Math.round(v)));
  // every window-state message the app sent, with what caused it (minimize, show, page load...)
  result.windowStates = logs.filter((l) => l.includes('window-state'));
  assert.equal(d.scheduler.visibility, 'hidden', `measured while hidden: ${result.windowStates.join(' | ')}`);
  assert.ok(d.scheduler.ticks > 500, `scheduler kept ticking (${d.scheduler.ticks})`);
  assert.equal(d.scheduler.lateWindows, 0, 'no notes were scheduled too late');
  assert.ok(d.scheduler.worstGapMs < 400, `worst scheduler gap ${d.scheduler.worstGapMs} ms is inside the hidden look-ahead (500 ms)`);
  assert.ok(levels.filter((v) => v != null && v > -60).length >= 15, `sound kept coming out: ${result.masterDbEachSecond}`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', cores: cpus().length, ...result }, null, 2));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', logs, ...result }, null, 2));
  throw e;
} finally {
  for (const p of stress) p.kill();
  await close();
}
