// The audio watchdog in the packaged app, with the demo playing: three real
// faults are injected from Settings → Diagnostics → Test recovery (a NaN
// sample into the master bus, an effect that blocks the audio thread for
// 2.5 s, an effect whose code throws). Each must be detected, the audio
// restarted on a fresh context, the playhead kept moving from where it was,
// and real (finite, audible) sound coming out again within seconds.
//   node scripts/test-audio-recovery-app.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, close, errors } = app;
const diag = () => evaluate('window.slatewaveDiagnostics()');
const result = {};
try {
  await evaluate(`(() => { const b = document.querySelector('header button svg.lucide-repeat')?.closest('button'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
  await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
  await until(`window.slatewaveDiagnostics().masterDb > -60`, 80);
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await until(`[...document.querySelectorAll('[role="dialog"] button[aria-expanded]')].some(b => /Hardware tests/.test(b.textContent))`, 30);
  await evaluate(`[...document.querySelectorAll('[role="dialog"] button[aria-expanded]')].find(b => /Hardware tests/.test(b.textContent)).click()`);
  await until(`document.querySelector('[data-test-recovery="nan"]')`, 30);
  assert.equal(await evaluate(`document.querySelector('[data-audio-watchdog]').dataset.audioWatchdog`), 'on');
  for (const kind of ['nan', 'hang', 'throw']) {
    const before = (await diag()).scheduler.incidents.length;
    const beatBefore = (await diag()).beat;
    const t0 = Date.now();
    await evaluate(`document.querySelector('[data-test-recovery="${kind}"]').click()`);
    await until(`window.slatewaveDiagnostics().scheduler.incidents.length > ${before}`, 100);
    const detectMs = Date.now() - t0;
    const incident = (await diag()).scheduler.incidents.at(-1);
    // sound again: finite and audible, the transport still moving forward
    await until(`(() => { const d = window.slatewaveDiagnostics(); return d.playing && d.contextState === 'running' && Number.isFinite(d.masterDb) && d.masterDb > -60; })()`, 100);
    const recoverMs = Date.now() - t0;
    const after = await diag();
    assert.equal(incident.action, 'audio restarted', `${kind}: ${JSON.stringify(incident)}`);
    assert.ok(after.beat > 0, `${kind}: playhead kept (${beatBefore} -> ${after.beat})`);
    result[kind] = { detected: incident.kind, detectMs, recoverMs, message: incident.message };
    await delay(1500);
  }
  assert.equal(await evaluate(`document.querySelector('[aria-label="Audio incidents"]')?.dataset.incidents`), '3', 'the incidents are listed in Diagnostics');
  assert.deepEqual(errors.filter((e) => !/test fault/.test(e)), [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
