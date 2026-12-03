// While recording is still running, the timeline must already show what is
// being captured: the audio waveform behind the playhead, and MIDI notes
// (held ones growing). A generated tone stands in for the microphone.
//   node scripts/test-live-recording.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, key, close, errors } = app;
const result = {};
try {
  // a pulsing 440 Hz tone as the "microphone"
  await evaluate(`(() => {
    const ctx = new AudioContext(); const osc = ctx.createOscillator(); osc.frequency.value = 440;
    const amp = ctx.createGain(); amp.gain.value = 0.1; const lfo = ctx.createOscillator(); lfo.frequency.value = 2;
    const depth = ctx.createGain(); depth.gain.value = 0.35; lfo.connect(depth).connect(amp.gain);
    const dest = ctx.createMediaStreamDestination(); osc.connect(amp).connect(dest); osc.start(); lfo.start();
    window.__tone = { ctx, osc, lfo };
    navigator.mediaDevices.getUserMedia = async () => dest.stream.clone();
  })()`);
  await evaluate(`(() => { const c = document.querySelector('button[title="Count in one bar before recording"]'); if (c?.getAttribute('aria-pressed') === 'true') c.click(); })()`);
  const lane = (name) => `[...document.querySelectorAll('[data-lane-track]')].find(l => l.parentElement && document.querySelector('[data-lane-track="' + l.dataset.laneTrack + '"]') && l.closest('.relative.flex').firstElementChild.textContent && true && [...document.querySelectorAll('input[aria-label="Track name"]')].some(i => i.value === ${JSON.stringify(name)}))`;
  const trackId = (name) => evaluate(`(() => { const names = [...document.querySelectorAll('input[aria-label="Track name"]')].map(i => i.value); const lanes = [...document.querySelectorAll('[data-lane-track]')]; return lanes[names.indexOf(${JSON.stringify(name)})]?.dataset.laneTrack; })()`);

  // ---- audio ----
  const vocals = await trackId('Vocals');
  assert.ok(vocals, 'starter song has a Vocals track');
  await evaluate(`document.querySelector('[data-lane-track="${vocals}"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await evaluate(`document.querySelector('button[aria-label="Record"]').click()`);
  await until(`window.slatewaveDiagnostics().recording`);
  await delay(2500);
  const during = await evaluate(`(() => {
    const box = document.querySelector('[data-live-take="${vocals}"]'); const cv = box?.querySelector('canvas');
    const g = cv.getContext('2d'); const img = g.getImageData(0, 0, Math.min(cv.width, 4000), cv.height).data;
    let lit = 0; for (let i = 3; i < img.length; i += 4) if (img[i] > 0) lit++;
    return { recording: window.slatewaveDiagnostics().recording, visible: getComputedStyle(box).display !== 'none', widthPx: box.getBoundingClientRect().width, bars: Number(cv.dataset.bars || 0), litPixels: lit };
  })()`);
  assert.ok(during.recording, 'still recording while we look');
  assert.ok(during.visible && during.widthPx > 20, `live take box grows behind the playhead (${during.widthPx}px)`);
  assert.ok(during.bars > 100, `peaks arrive while recording (${during.bars} buckets)`);
  assert.ok(during.litPixels > 200, `the waveform is drawn while recording (${during.litPixels} pixels)`);
  await delay(800);
  const later = await evaluate(`Number(document.querySelector('[data-live-take="${vocals}"] canvas').dataset.bars)`);
  assert.ok(later > during.bars, 'the waveform keeps growing');
  await evaluate(`document.querySelector('button[aria-label="Stop"]').click()`);
  await until(`document.querySelector('[role="button"][aria-label^="Take"][aria-label$=" on Vocals"]')`);
  await until(`getComputedStyle(document.querySelector('[data-live-take="${vocals}"]')).display === 'none'`);
  result.audio = { ...during, laterBars: later, finalClip: true };

  // ---- MIDI ----
  await evaluate(`document.querySelector('[data-lane-track="${vocals}"]').closest('.relative.flex').querySelectorAll('button[title="Arm for microphone recording"]').forEach(b => b.getAttribute('aria-pressed') === 'true' && b.click())`);
  await evaluate(`[...document.querySelectorAll('button[title="Arm for microphone recording"]')].forEach(b => { if (b.getAttribute('aria-pressed') === 'true') b.click(); })`);
  const keys = await trackId('Keys');
  await evaluate(`document.querySelector('[data-lane-track="${keys}"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await delay(200);
  await evaluate(`document.querySelector('button[aria-label="Record"]').click()`);
  await until(`window.slatewaveDiagnostics().recording`);
  await delay(600);
  await evaluate(`document.activeElement?.blur()`);
  await key('a', 'KeyA', 'keyDown');
  await delay(900);
  const held = await evaluate(`(() => { const cv = document.querySelector('[data-live-take="${keys}"] canvas'); return { notes: Number(cv?.dataset.notes || 0), held: Number(cv?.dataset.held || 0), w: document.querySelector('[data-live-take="${keys}"]').getBoundingClientRect().width }; })()`);
  assert.ok(held.held === 1 && held.notes >= 1, `a held note shows while it is held (${JSON.stringify(held)})`);
  await key('a', 'KeyA', 'keyUp');
  await delay(300);
  await key('d', 'KeyD', 'keyDown');
  await delay(200);
  result.secondNoteHeld = await evaluate('window.slatewaveDiagnostics().heldNotes');
  await key('d', 'KeyD', 'keyUp');
  await until(`Number(document.querySelector('[data-live-take="${keys}"] canvas').dataset.held) === 0 && Number(document.querySelector('[data-live-take="${keys}"] canvas').dataset.notes) >= 2`, 30).catch(() => {});
  const released = await evaluate(`(() => { const cv = document.querySelector('[data-live-take="${keys}"] canvas'); return { notes: Number(cv.dataset.notes), held: Number(cv.dataset.held), engineHeld: window.slatewaveDiagnostics().heldNotes, engineNotes: window.slatewaveDiagnostics().recordedNotes, active: document.activeElement?.tagName + '.' + (document.activeElement?.getAttribute('aria-label') || '') }; })()`);
  assert.ok(released.notes >= 2 && released.held === 0, `released notes stay drawn (${JSON.stringify({ ...released, secondNoteHeld: result.secondNoteHeld })})`);
  await evaluate(`document.querySelector('button[aria-label="Stop"]').click()`);
  await until(`document.querySelector('[role="button"][aria-label="Recorded notes on Keys"]')`);
  result.midi = { whileHeld: held, afterRelease: released, finalClip: true };
  await evaluate(`window.__tone.osc.stop(); window.__tone.lfo.stop(); window.__tone.ctx.close()`);
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
