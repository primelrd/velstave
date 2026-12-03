// Lyric timing in the packaged app, measured against recordings whose word times
// are known (Windows' speech synthesiser reports them; Windows only).
//  A. Generated lyrics: a voice and text never used to tune the correction, clean
//     and over a song-like music bed. Error of every word and line start against
//     the reference, at the start, middle and end, and the drift per minute.
//     (1.3.2: every word ran about 0.36 s late.)
//  B. Playback: the player lights each line when its voice is heard (the heard
//     clock: the audio clock minus output latency; 1.3.2 ran ahead by it), goes
//     dark in the pause after it, follows forward and backward seeks, pause and
//     resume, and a tempo change (1.3.2: lines stayed at the old times).
//   node scripts/test-lyrics-sync-app.mjs [exe]   (the bundled speech model; SLATEWAVE_MODELS may point at another copy)
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';
import { speechReference, withMusicBed, timingErrors } from './lib/lyric-reference.mjs';

const models = process.env.SLATEWAVE_MODELS;
const modelsOrBundled = models || null;
const here = path.dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-lyricsync-'));
const ref = speechReference(work, 'heldout', { voice: 'Microsoft Zira Desktop', rate: -1, textFile: path.join(here, 'fixtures', 'lyric-reference-heldout.txt') });
const mixed = withMusicBed(ref.wav, path.join(work, 'heldout-mix.wav'));
const result = {};
const exe = process.argv[2] || defaultExe;

async function generate(app, wav, name) {
  const { evaluate, until } = app;
  const b64 = readFileSync(wav).toString('base64');
  await evaluate(`(() => { const bytes = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bytes], ${JSON.stringify(`${name}.wav`)}, { type: 'audio/wav' })); const input = document.querySelector('header input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const clip = `[...document.querySelectorAll('[role="button"]')].find(el => el.getAttribute('aria-label')?.endsWith(' on ${name}'))`;
  await until(clip, 150);
  await evaluate(`(() => { const el = ${clip}; el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); })()`);
  if (!(await evaluate(`!!document.querySelector('[data-lyrics-writer]')`))) await evaluate(`document.querySelector('button[aria-label="Lyrics Writer"]').click()`);
  await until(`document.querySelector('[data-lyrics-writer]')`, 30);
  // a fresh generator each time (closing it clears the last result)
  await evaluate(`[...document.querySelectorAll('[data-generate-lyrics] button')].find(b => b.getAttribute('aria-label') === 'Close')?.click()`);
  await until(`!document.querySelector('[data-generate-lyrics]')`, 30);
  await evaluate(`[...document.querySelectorAll('[data-lyrics-writer] button')].find(b => b.textContent.includes('Generate from audio')).click()`);
  await until(`[...document.querySelectorAll('[data-generate-lyrics] button')].some(b => b.textContent.startsWith('From the selected clip (${name}'))`, 80);
  await evaluate(`[...document.querySelectorAll('[data-generate-lyrics] button')].find(b => b.textContent.startsWith('From the selected clip')).click()`);
  await until(`document.querySelector('[data-generate-result]')`, 3000);
}
// the project as saved (the autosave runs a moment after each change)
const saved = (app) => app.evaluate(`(async () => { await new Promise(r => setTimeout(r, 3500)); const db = await new Promise((res, rej) => { const r = indexedDB.open('slatewave-studio'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); const p = await new Promise((res) => { const r = db.transaction('projects').objectStore('projects').get(localStorage.getItem('slatewave:last-project')); r.onsuccess = () => res(r.result); }); db.close(); return p?.data; })()`);
const measure = (project, name, words) => {
  const region = project.tracks.flatMap((t) => t.regions).find((r) => r.name === name);
  const lines = project.lyrics.sections.find((s) => s.name === `Transcribed: ${name}`).lines;
  const origin = region.start * (60 / project.bpm) - (region.offset || 0);
  return { ...timingErrors(words, lines, origin), lines: lines.length, anchored: lines.filter((l) => l.anchor?.region === region.id).length, uncertain: lines.filter((l) => l.uncertain).length, withEnd: lines.filter((l) => l.end != null).length };
};

try {
  // ---- A. recognition timing
  {
    const app = await openApp({ exe, models: modelsOrBundled });
    try {
      await generate(app, ref.wav, 'heldout');
      await generate(app, mixed, 'heldout-mix');
      const project = await saved(app);
      result.clean = measure(project, 'heldout', ref.words);
      result.musicBed = measure(project, 'heldout-mix', ref.words);
      assert.deepEqual(app.errors, [], 'no renderer errors');
    } finally { await app.close(); }
    const c = result.clean, m = result.musicBed;
    assert.ok(c.matched >= c.refWords * 0.85, `most words recognised (${c.matched}/${c.refWords})`);
    assert.ok(c.lineStarts.medianAbs <= 0.1 && c.lineStarts.p90Abs <= 0.2, `clean: line starts on time ${JSON.stringify(c.lineStarts)}`);
    assert.ok(c.words.medianAbs <= 0.15, `clean: words on time ${JSON.stringify(c.words)}`);
    for (const part of ['begin', 'middle', 'end']) assert.ok(Math.abs(c[part].median) <= 0.15, `clean ${part}: ${JSON.stringify(c[part])}`);
    assert.ok(Math.abs(c.driftSecondsPerMinute) <= 0.05, `no drift (${c.driftSecondsPerMinute} s/min)`);
    assert.equal(c.anchored, c.lines, 'every generated line follows its clip');
    assert.equal(c.withEnd, c.lines, 'every generated line has an end');
    assert.ok(m.words.medianAbs <= 0.2 && Math.abs(m.driftSecondsPerMinute) <= 0.05, `music bed: words ${JSON.stringify(m.words)}, drift ${m.driftSecondsPerMinute}`);
    assert.equal(m.uncertain, m.lines, 'music bed: times are marked as estimates (no clear pause to measure against)');
  }

  // ---- B. playback: the player lights lines when they are heard
  {
    const app = await openApp({ exe, models: modelsOrBundled, visible: true });
    const { evaluate, until, close, errors } = app;
    try {
      await generate(app, ref.wav, 'heldout');
      await delay(500);
      if (!(await evaluate(`!!document.querySelector('[data-player-expanded="lyrics"]')`))) await evaluate(`document.querySelector('[aria-label="Music player"] button[aria-label="Lyrics"]').click()`);
      await until(`document.querySelectorAll('[aria-label="Music player"] [data-player-line]').length > 5`, 50);
      const project = await saved(app);
      const lines = project.lyrics.sections.find((s) => s.name === 'Transcribed: heldout').lines;
      const ids = lines.map((l) => l.id);
      const spb = () => 60 / project.bpm;
      // in the page: wait (frame by frame) for a line to light, and say where the heard clock is then
      const waitLit = (id, ms = 15000) => evaluate(`new Promise((res) => { const t0 = performance.now(); const f = () => { const el = document.querySelector('[aria-label="Music player"] [data-player-line="${id}"]'); if (el && el.hasAttribute('data-current')) { const d = window.slatewaveDiagnostics(); return res({ heard: d.heardBeat, beat: d.beat, behind: d.audio.heardBehindMs }); } if (performance.now() - t0 > ${'${ms}'}) return res(null); requestAnimationFrame(f); }; f(); })`.replace('${ms}', String(ms)));
      const waitDark = (id, ms = 15000) => evaluate(`new Promise((res) => { const t0 = performance.now(); const f = () => { const el = document.querySelector('[aria-label="Music player"] [data-player-line="${id}"]'); if (el && !el.hasAttribute('data-current')) { const d = window.slatewaveDiagnostics(); return res({ heard: d.heardBeat }); } if (performance.now() - t0 > ${'${ms}'}) return res(null); requestAnimationFrame(f); }; f(); })`.replace('${ms}', String(ms)));
      const clickLine = (id) => evaluate(`document.querySelector('[aria-label="Music player"] [data-player-line="${id}"]').click()`);
      const play = () => evaluate(`document.querySelector('button[aria-label="Play"]')?.click()`);
      const pause = () => evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
      const startOf = async (id) => { const p = await saved(app); const l = p.lyrics.sections.flatMap((s) => s.lines).find((x) => x.id === id); return { start: l.time, end: l.end, bpm: p.bpm }; };
      const lightError = async (k) => {
        // start at the line before, play, and catch the moment line k lights
        await clickLine(ids[k - 1]);
        await delay(200);
        await play();
        const hit = await waitLit(ids[k]);
        await pause();
        assert.ok(hit, `line ${k} lit`);
        const { start } = await startOf(ids[k]);
        return { heardAtLight: +(hit.heard * spb()).toFixed(3), lineStart: start, error: +(hit.heard * spb() - start).toFixed(3), renderAheadMs: hit.behind };
      };
      result.playback = {};
      const n = ids.length;
      result.playback.begin = await lightError(1);
      result.playback.end = await lightError(n - 1);
      result.playback.middleAfterBackwardSeek = await lightError(Math.floor(n / 2));
      for (const [k, v] of Object.entries(result.playback)) assert.ok(v.error >= -0.02 && v.error <= 0.1, `${k}: line lit ${v.error} s from when its voice is heard`);
      // the heard clock sits behind the render clock by the output latency
      const behind = result.playback.begin.renderAheadMs;
      assert.ok(behind.used >= 5 && Math.abs(behind.used - (behind.timestamp ?? behind.latencies)) <= 30, `heard clock behind the render clock by the output latency: ${JSON.stringify(behind)}`);
      // dark in the pause after a line (every third line is followed by 5 s of silence)
      {
        const k = 2;
        const { end } = await startOf(ids[k]);
        await clickLine(ids[k]);
        await delay(200);
        await play();
        await waitLit(ids[k]);
        const dark = await waitDark(ids[k], 12000);
        const litAgain = await evaluate(`!!document.querySelector('[aria-label="Music player"] [data-current]')`);
        await pause();
        result.playback.darkAfterLine = { lineEnd: end, wentDarkAt: dark && +(dark.heard * spb()).toFixed(3), anotherLineLit: litAgain };
        assert.ok(dark && dark.heard * spb() - end <= 0.5, `the line went dark at the pause: ${JSON.stringify(result.playback.darkAfterLine)}`);
        assert.equal(litAgain, false, 'nothing lit in the instrumental-break stand-in');
      }
      // pause and resume: the same line stays, and the next one lights on time after resuming
      {
        const k = 4;
        await clickLine(ids[k]);
        await delay(200);
        await play();
        await waitLit(ids[k]);
        await delay(300);
        await pause();
        await delay(800);
        const still = await evaluate(`document.querySelector('[aria-label="Music player"] [data-current]')?.dataset.playerLine`);
        await play();
        const hit = await waitLit(ids[k + 1]);
        await pause();
        const { start } = await startOf(ids[k + 1]);
        result.playback.pauseResume = { stayedOn: still === ids[k], nextError: +(hit.heard * spb() - start).toFixed(3) };
        assert.ok(result.playback.pauseResume.stayedOn, 'paused on the line being sung');
        assert.ok(result.playback.pauseResume.nextError >= -0.02 && result.playback.pauseResume.nextError <= 0.1, `after resuming: ${JSON.stringify(result.playback.pauseResume)}`);
      }
      // a tempo change moves the clip in seconds; the lines move with the voice
      {
        await evaluate(`(() => { const i = document.querySelector('input[aria-label="BPM"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '120'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await delay(150);
        await evaluate(`document.querySelector('input[aria-label="BPM"]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`);
        await until(`Number(document.querySelector('input[aria-label="BPM"]').value) === 120`, 30);
        const p = await saved(app);
        const region = p.tracks.flatMap((t) => t.regions).find((r) => r.name === 'heldout');
        const origin = region.start * (60 / p.bpm) - (region.offset || 0);
        const k = 7;
        const l = p.lyrics.sections.flatMap((s) => s.lines).find((x) => x.id === ids[k]);
        const firstWord = ref.words.find((w) => w.w.toLowerCase().replace(/[^a-z']/g, '') === l.text.split(/\s+/)[0].toLowerCase().replace(/[^a-z']/g, '') && Math.abs(w.t + origin - l.time) < 1);
        project.bpm = 120;
        const lit = await lightError(k);
        result.playback.afterTempoChange = { clipStartsAt: +(region.start * 60 / p.bpm).toFixed(3), lineStart: l.time, referenceWordHeardAt: firstWord ? +(firstWord.t + origin).toFixed(3) : null, ...lit };
        assert.ok(firstWord && Math.abs(l.time - (firstWord.t + origin)) <= 0.12, `after the tempo change the line is still where its first word is heard: ${JSON.stringify(result.playback.afterTempoChange)}`);
        assert.ok(lit.error >= -0.02 && lit.error <= 0.1, `and lights on time: ${lit.error}`);
      }
      assert.deepEqual(errors, [], 'no renderer errors');
    } finally { await close(); }
  }
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', ...result }, null, 1));
  throw e;
} finally {
  rmSync(work, { recursive: true, force: true });
}
