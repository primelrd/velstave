// Scrolling the timeline while music plays, in the packaged app. Real mouse
// drags on the scrollbar, Shift + wheel and sideways (trackpad) wheel move the
// view while playback carries on: the view stays where it was put, the song
// position isn't touched, the sound keeps going. Manual scrolling pauses Follow
// Playhead; it comes back by itself after a short pause in the scrolling (never
// while the scrollbar is held), and at once with "Back to playhead", a seek or
// Play; a loop wrap does not yank a held view; with Follow Playhead off the view
// never moves by itself; clips away from the playhead can be selected; the
// setting is kept with the song after a restart. While following, the view moves
// smoothly with the playhead. Pause pressed again while paused goes back to
// 1.1.00 and bar 1 without playing.
// (1.3.4: the playhead loop forced the view back to the playhead every frame.
//  1.3.5: one manual scroll stopped following for the rest of the song.)
//   node scripts/test-timeline-scroll-app.mjs [exe]
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const exe = process.argv[2] || defaultExe;
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-scroll-'));
const result = {};
const SC = `document.querySelector('[data-timeline-scroller]')`;
try {
  {
    const app = await openApp({ exe, work, visible: true });
    const { evaluate, until, command, close, errors } = app;
    try {
      const view = () => evaluate(`(() => { const s = ${SC}; const d = window.slatewaveDiagnostics(); return { left: Math.round(s.scrollLeft), max: s.scrollWidth - s.clientWidth, width: s.clientWidth, playing: d.playing, beat: d.beat, db: d.masterDb }; })()`);
      // a view held for a while: did it stay where it was put?
      const holds = async (left, ms = 1500) => { const seen = []; const t0 = Date.now(); while (Date.now() - t0 < ms) { seen.push((await view()).left); await delay(100); } return { min: Math.min(...seen), max: Math.max(...seen), wanted: left, held: seen.every((x) => Math.abs(x - left) <= 2) }; };
      const play = () => evaluate(`document.querySelector('button[aria-label="Play"]')?.click()`);
      const pause = () => evaluate(`(document.querySelector('button[aria-label="Pause"]') || document.querySelector('button[aria-label="Stop"]'))?.click()`);
      const thumbCentre = () => evaluate(`(() => { const r = document.querySelector('[data-hscrollbar-thumb]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const mouse = (type, x, y, extra = {}) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
      const dragThumb = async (dx) => {
        const c = await thumbCentre();
        await mouse('mousePressed', c.x, c.y);
        for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', c.x + (dx * i) / 8, c.y); await delay(30); }
        await mouse('mouseReleased', c.x + dx, c.y);
        await delay(150);
      };
      // zoom in so the song is several screens wide
      for (let i = 0; i < 3; i++) await evaluate(`document.querySelector('button[title="Zoom in"]').click()`);
      await delay(300);
      const start = await view();
      assert.ok(start.max > start.width, `the timeline is wider than the window (${JSON.stringify(start)})`);

      // 1-4. play, then drag the scrollbar forward and back while it plays
      await play();
      await delay(700);
      const before = await view();
      await dragThumb(260);
      const fwd = await view();
      result.dragForward = { ...(await holds(fwd.left)), playing: fwd.playing };
      assert.ok(fwd.left > before.left + 200, `the drag moved the view (${before.left} -> ${fwd.left})`);
      assert.ok(result.dragForward.held, `the view stays where it was dragged while playing: ${JSON.stringify(result.dragForward)}`);
      await dragThumb(-120);
      const back = await view();
      result.dragBackward = await holds(back.left);
      assert.ok(back.left < fwd.left - 50 && result.dragBackward.held, `dragging back works too: ${JSON.stringify(result.dragBackward)}`);
      const after = await view();
      result.playback = { beforeBeat: before.beat, afterBeat: after.beat, playing: after.playing, masterDb: after.db };
      assert.ok(after.playing && after.beat > before.beat, 'playback carried on, the song position was not moved by scrolling');
      assert.ok(after.db > -60, 'sound kept coming out');
      // Shift + wheel, and a sideways (trackpad) wheel
      const at = await evaluate(`(() => { const r = ${SC}.getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + 60 }; })()`);
      const w0 = (await view()).left;
      await command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: 400, modifiers: 8 });
      await delay(250);
      const w1 = (await view()).left;
      await command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: -250, deltaY: 0 });
      await delay(250);
      const w2 = (await view()).left;
      result.wheel = { start: w0, afterShiftWheel: w1, afterSidewaysWheel: w2, held: (await holds(w2, 1000)).held };
      assert.ok(w1 > w0 + 100 && w2 < w1 - 100 && result.wheel.held, `wheel scrolling works while playing: ${JSON.stringify(result.wheel)}`);

      // "Back to playhead": shown while following is paused; brings the view to the playhead and follows again
      await until(`document.querySelector('[data-back-to-playhead]')`, 30);
      await evaluate(`document.querySelector('[data-back-to-playhead]').click()`);
      await delay(400);
      const followed = await evaluate(`(() => { const s = ${SC}; const x = Math.max(0, window.slatewaveDiagnostics().beat) * Number(s.dataset.zoom); return { left: s.scrollLeft, x, inView: x >= s.scrollLeft - 4 && x <= s.scrollLeft + s.clientWidth }; })()`);
      result.backToPlayhead = followed;
      assert.ok(followed.inView, `the playhead is in view again: ${JSON.stringify(followed)}`);
      assert.equal(await evaluate(`!!document.querySelector('[data-back-to-playhead]')`), false, 'the button goes away while following');

      // 5. select a clip away from the playhead while it plays: send the playhead far right, scroll back to the clips
      await dragThumb(2000);
      const far = await evaluate(`(() => { const r = document.querySelector('[title^="Click or drag to move the playhead"]').getBoundingClientRect(), s = ${SC}.getBoundingClientRect(); return { x: Math.min(r.right, s.right) - 80, y: r.top + r.height / 2 }; })()`);
      await mouse('mousePressed', far.x, far.y); await mouse('mouseReleased', far.x, far.y);
      await delay(300);
      await dragThumb(-3000);
      result.playheadOffScreen = await evaluate(`(() => { const s = ${SC}; return Math.max(0, window.slatewaveDiagnostics().beat) * Number(s.dataset.zoom) > s.scrollLeft + s.clientWidth; })()`);
      assert.ok(result.playheadOffScreen, 'the playhead is off screen while the clips are in view');
      const clip = await evaluate(`(() => { const s = ${SC}.getBoundingClientRect(); const c = [...document.querySelectorAll('[role="button"][aria-label*=" on "]')].map(e => ({ e, r: e.getBoundingClientRect() })).find(o => o.e.getAttribute('aria-pressed') !== 'true' && o.r.right > s.left + 300 && o.r.left < s.right - 40); if (!c) return null; const x = Math.max(c.r.left, s.left + 260) + 30, y = c.r.top + c.r.height / 2; c.e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: x, clientY: y })); return c.e.getAttribute('aria-label'); })()`);
      await delay(200);
      result.selectWhilePlaying = { clip, selected: clip ? await evaluate(`[...document.querySelectorAll('[role="button"][aria-label*=" on "]')].find(e => e.getAttribute('aria-label') === ${'${JSON.stringify(clip)}'})?.getAttribute('aria-pressed') === 'true'`.replace('${JSON.stringify(clip)}', JSON.stringify(clip))) : false, stillPlaying: (await view()).playing };
      assert.ok(clip && result.selectWhilePlaying.selected && result.selectWhilePlaying.stillPlaying, `a clip away from the playhead can be selected while playing: ${JSON.stringify(result.selectWhilePlaying)}`);

      // 6. a seek (clicking the ruler) follows again
      await dragThumb(500);
      const ruler = await evaluate(`(() => { const r = document.querySelector('[title^="Click or drag to move the playhead"]').getBoundingClientRect(), s = ${SC}.getBoundingClientRect(); return { x: Math.max(r.left, s.left + 260) + 120, y: r.top + r.height / 2 }; })()`);
      await mouse('mousePressed', ruler.x, ruler.y); await mouse('mouseReleased', ruler.x, ruler.y);
      await delay(300);
      result.seekFollows = !(await evaluate(`!!document.querySelector('[data-back-to-playhead]')`));
      assert.ok(result.seekFollows, 'a seek brings following back');

      // 7. pause and resume: scrolling while paused, then Play follows again
      await dragThumb(-300);
      await pause();
      const paused = (await view()).left;
      await dragThumb(200);
      const pausedMoved = (await view()).left;
      await play();
      await delay(300);
      result.pauseResume = { pausedScroll: [paused, pausedMoved], followingAfterPlay: !(await evaluate(`!!document.querySelector('[data-back-to-playhead]')`)) };
      assert.ok(pausedMoved > paused && result.pauseResume.followingAfterPlay, JSON.stringify(result.pauseResume));

      // 8. a loop wrap does not yank a view the person moved away
      await pause();
      await evaluate(`(() => { const b = document.querySelector('header button svg.lucide-repeat')?.closest('button'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`);
      await evaluate(`document.querySelector('[data-transport-stop]')?.click()`);
      await delay(200);
      await play();
      await delay(400);
      await dragThumb(400);
      // keep the scrollbar held through the wrap: following never comes back while it is held
      const grip = await thumbCentre();
      await mouse('mousePressed', grip.x, grip.y);
      await mouse('mouseMoved', grip.x + 3, grip.y);
      const loopLeft = (await view()).left;
      const loopBeats = await evaluate(`(async () => { const seen = []; const t0 = performance.now(); while (performance.now() - t0 < 12000) { seen.push(window.slatewaveDiagnostics().beat); await new Promise(r => setTimeout(r, 200)); } return seen; })()`);
      const wrapped = loopBeats.some((b, i) => i && b < loopBeats[i - 1] - 1);
      result.loop = { wrapped, viewHeld: (await holds(loopLeft, 800)).held };
      await mouse('mouseReleased', grip.x + 3, grip.y);
      assert.ok(wrapped, 'the loop wrapped during the check');
      assert.ok(result.loop.viewHeld, `the view stayed where it was put across the loop wrap: ${JSON.stringify(result.loop)}`);
      await pause();
      await evaluate(`(() => { const b = document.querySelector('header button svg.lucide-repeat')?.closest('button'); if (b && b.getAttribute('aria-pressed') === 'true') b.click(); })()`);

      // 11-16. Follow Playhead on, at a tempo where the playhead crosses the window in a few seconds
      const inView = `(() => { const s = ${SC}; const x = Math.max(0, window.slatewaveDiagnostics().beat) * Number(s.dataset.zoom); return x >= s.scrollLeft - 4 && x <= s.scrollLeft + s.clientWidth; })()`;
      const backShown = () => evaluate(`!!document.querySelector('[data-back-to-playhead]')`);
      const setBpm = (v) => evaluate(`(() => { const i = document.querySelector('input[aria-label="BPM"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${v}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`);
      const watch = async (ms) => { const seen = []; const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await view(); seen.push({ t: Date.now() - t0, left: v.left, inView: await evaluate(inView), back: await backShown() }); await delay(120); } return seen; };
      await evaluate(`document.querySelector('[data-transport-stop]')?.click()`);
      await setBpm(240);
      await delay(200);
      // 11. continuous following with no input: the playhead never leaves the view, the view moves in small steps
      await play();
      const auto = await watch(7000);
      const steps = auto.slice(1).map((s, i) => s.left - auto[i].left);
      result.autoFollow = { samples: auto.length, outOfView: auto.filter((s) => !s.inView).length, distinctLefts: new Set(auto.map((s) => s.left)).size, biggestStep: Math.max(...steps), backward: steps.filter((d) => d < -2).length, endLeft: auto.at(-1).left };
      assert.ok(result.autoFollow.outOfView === 0 && result.autoFollow.endLeft > 500, `the view follows the playhead by itself: ${JSON.stringify(result.autoFollow)}`);
      assert.ok(result.autoFollow.distinctLefts >= 20 && result.autoFollow.backward === 0 && result.autoFollow.biggestStep < start.width / 3, `following is smooth, not page jumps: ${JSON.stringify(result.autoFollow)}`);
      // 12. drag away, release: the view holds while the person looks, then following comes back by itself
      await dragThumb(-500);
      const away = await watch(5500);
      const heldFor = away.find((s) => s.inView)?.t ?? Infinity;
      result.autoResume = { heldUntilMs: heldFor, firstLeft: away[0].left, backShownWhileAway: away[0].back, resumed: away.at(-1).inView && !away.at(-1).back };
      assert.ok(away[0].back && heldFor >= 1500, `the view holds after a manual scroll: ${JSON.stringify(result.autoResume)}`);
      assert.ok(result.autoResume.resumed && heldFor <= 4500, `following resumes after a short pause in scrolling: ${JSON.stringify(result.autoResume)}`);
      // 13. while the scrollbar is held (not released), following never comes back
      const g = await thumbCentre();
      await mouse('mousePressed', g.x, g.y);
      for (let i = 1; i <= 6; i++) { await mouse('mouseMoved', g.x - 8 * i, g.y); await delay(30); }
      const heldLeft = (await view()).left;
      result.heldScrollbar = await holds(heldLeft, 4000);
      await mouse('mouseReleased', g.x - 48, g.y);
      assert.ok(result.heldScrollbar.held && heldLeft > 0,`a held scrollbar keeps the view: ${JSON.stringify(result.heldScrollbar)}`);
      // 14. Back to playhead: at once, then keeps following continuously
      await until(`document.querySelector('[data-back-to-playhead]')`, 30);
      await evaluate(`document.querySelector('[data-back-to-playhead]').click()`);
      await delay(150);
      const afterBack = await watch(4000);
      result.backThenFollow = { outOfView: afterBack.filter((s) => !s.inView).length, backShown: afterBack.filter((s) => s.back).length, moved: afterBack.at(-1).left - afterBack[0].left };
      assert.ok(result.backThenFollow.outOfView === 0 && result.backThenFollow.backShown === 0 && result.backThenFollow.moved > 200, `Back to playhead follows continuously: ${JSON.stringify(result.backThenFollow)}`);
      // 15. a mostly vertical trackpad swipe (scrolling the tracks) does not stop following
      const vat = await evaluate(`(() => { const r = ${SC}.getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + 80 }; })()`);
      for (let i = 0; i < 5; i++) { await command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: vat.x, y: vat.y, deltaX: 2, deltaY: 60 }); await delay(40); }
      await delay(200);
      result.verticalSwipe = { backShown: await backShown(), inView: await evaluate(inView) };
      assert.ok(!result.verticalSwipe.backShown && result.verticalSwipe.inView, `vertical scrolling keeps following: ${JSON.stringify(result.verticalSwipe)}`);
      // 15b. zooming in and out while following keeps the playhead in view
      const zooms = [];
      for (const z of ['Zoom in', 'Zoom out', 'Zoom out', 'Zoom in']) {
        await evaluate(`document.querySelector('button[title="${z}"]').click()`);
        await delay(350);
        zooms.push({ z, inView: await evaluate(inView), back: await backShown() });
      }
      result.zoomWhileFollowing = zooms;
      assert.ok(zooms.every((s) => s.inView && !s.back), `zooming keeps following: ${JSON.stringify(zooms)}`);
      // 15c. pressing in the lanes (as when moving a clip) with the view moved away: following never
      // comes back while the button is held, and does after it is released
      await dragThumb(-400);
      const lanePt = await evaluate(`(() => { const s = ${SC}.getBoundingClientRect(); const top = document.querySelector('[data-ruler-lane]').getBoundingClientRect().bottom; const l = [...document.querySelectorAll('[data-lane-track]')].map((e) => e.getBoundingClientRect()).find((r) => r.top >= top && r.bottom <= s.bottom); return { x: s.left + s.width * 0.7, y: l.top + l.height / 2 }; })()`);
      result.lanePressTarget = await evaluate(`(() => { const e = document.elementFromPoint(${lanePt.x}, ${lanePt.y}); return (e?.closest('[data-lanes]') ? 'lanes ' : 'outside ') + e?.tagName + ' ' + (e?.getAttribute('aria-label') || e?.className || '').toString().slice(0, 60); })()`);
      await mouse('mousePressed', lanePt.x, lanePt.y);
      const laneHeld = (await view()).left;
      result.laneHold = await holds(laneHeld, 4000);
      await mouse('mouseReleased', lanePt.x, lanePt.y);
      const afterLane = await watch(4500);
      result.laneHold.resumedAfterRelease = afterLane.at(-1).inView && !afterLane.at(-1).back;
      assert.match(result.lanePressTarget, /^lanes /, 'the press landed in the lanes');
      assert.ok(result.laneHold.held, `the view holds while a lane press is held: ${JSON.stringify(result.laneHold)}`);
      assert.ok(result.laneHold.resumedAfterRelease, `following comes back after the press is released: ${JSON.stringify(result.laneHold)}`);
      // 15d. dragging in the lanes (as when moving a clip or drawing a selection) while following:
      // the view stops moving under the drag, then follows again after release
      assert.ok(!(await backShown()) && (await evaluate(inView)), 'following before the edit');
      const dragPt = await evaluate(`(() => { const s = ${SC}.getBoundingClientRect(); const top = document.querySelector('[data-ruler-lane]').getBoundingClientRect().bottom; const l = [...document.querySelectorAll('[data-lane-track]')].map((e) => e.getBoundingClientRect()).find((r) => r.top >= top && r.bottom <= s.bottom); return { x: s.left + s.width * 0.45, y: l.top + l.height / 2 }; })()`);
      await mouse('mousePressed', dragPt.x, dragPt.y);
      for (let i = 1; i <= 4; i++) { await mouse('mouseMoved', dragPt.x + i * 3, dragPt.y + i * 2); await delay(40); }
      const editLeft = (await view()).left;
      const editHold = await holds(editLeft, 3000);
      await mouse('mouseReleased', dragPt.x + 12, dragPt.y + 8);
      const afterEdit = await watch(4500);
      result.editWhileFollowing = { ...editHold, resumedAfterRelease: afterEdit.at(-1).inView && !afterEdit.at(-1).back };
      assert.ok(editHold.held && result.editWhileFollowing.resumedAfterRelease, `editing during playback holds the view, then following returns: ${JSON.stringify(result.editWhileFollowing)}`);
      // 16. Play/Pause is one button: Pause keeps the position and the button turns back into Play;
      // Stop goes back to 1.1.00 and bar 1; Play then starts from the beginning
      const button = () => evaluate(`(() => { const b = document.querySelector('[data-transport-play]'); return { label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), icon: b.querySelector('svg')?.getAttribute('class') || '' }; })()`);
      const clock = () => evaluate(`document.querySelector('[data-time-display]')?.textContent || ''`);
      const whilePlaying = await button();
      await evaluate(`document.querySelector('[data-transport-play]').click()`);
      await delay(300);
      const p1 = { ...(await view()), time: await clock(), button: await button() };
      await delay(800);
      assert.equal(await clock(), p1.time, 'the position stays put while paused');
      await evaluate(`document.querySelector('[data-transport-stop]').click()`);
      await delay(400);
      const p2 = { ...(await view()), time: await clock(), button: await button() };
      await evaluate(`document.querySelector('[data-transport-play]').click()`);
      await delay(600);
      const p3 = { ...(await view()), inView: await evaluate(inView) };
      result.transport = { whilePlaying, paused: { playing: p1.playing, left: p1.left, time: p1.time, button: p1.button }, stopped: { playing: p2.playing, left: p2.left, time: p2.time, button: p2.button }, playAgain: { playing: p3.playing, beat: p3.beat, inView: p3.inView } };
      assert.equal(await evaluate(`document.querySelectorAll('[data-transport-play], button[aria-label="Play"], button[aria-label="Pause"]').length`), 1, 'one Play/Pause button');
      assert.ok(whilePlaying.label === 'Pause' && whilePlaying.pressed === 'true' && /lucide-pause/.test(whilePlaying.icon), `while playing it shows Pause: ${JSON.stringify(whilePlaying)}`);
      assert.ok(!p1.playing && p1.left > 0 && !/^1\.1\./.test(p1.time) && p1.button.label === 'Play' && /lucide-play/.test(p1.button.icon), `Pause keeps the position and shows Play: ${JSON.stringify(result.transport)}`);
      assert.ok(!p2.playing && p2.left === 0 && p2.time === '1.1.00' && p2.button.label === 'Play', `Stop goes back to 1.1.00 and bar 1: ${JSON.stringify(result.transport)}`);
      assert.ok(p3.playing && p3.beat > 0 && p3.beat < 6 && p3.inView && p3.left === 0, `Play then starts from the beginning: ${JSON.stringify(result.transport)}`);
      await pause();
      await setBpm(120);

      // 9. Follow Playhead off: the view never moves by itself, even when the playhead leaves it
      await evaluate(`document.querySelector('[data-follow-playhead]').click()`);
      await until(`document.querySelector('[data-follow-playhead]').getAttribute('aria-pressed') === 'false'`, 20);
      await evaluate(`document.querySelector('[data-transport-stop]')?.click()`);
      await delay(200);
      const fixed = (await view()).left;
      await play();
      // fast enough that the playhead crosses the window edge in a few seconds
      await evaluate(`(() => { const i = document.querySelector('input[aria-label="BPM"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '240'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`);
      const offHold = await holds(fixed, 6000);
      const crossed = await evaluate(`(() => { const s = ${SC}; return Math.max(0, window.slatewaveDiagnostics().beat) * Number(s.dataset.zoom) > s.scrollLeft + s.clientWidth; })()`);
      await pause();
      result.followOff = { ...offHold, playheadLeftTheView: crossed };
      assert.ok(offHold.held && crossed, `with Follow Playhead off the view stays put: ${JSON.stringify(result.followOff)}`);
      await delay(3500); // the song (with the setting) is saved
      assert.deepEqual(errors, [], 'no renderer errors');
    } finally { await close(); }
  }
  // 10. after reopening: the setting is kept with the song, scrolling still works
  {
    const app = await openApp({ exe, work, visible: true, skipSetup: false });
    const { evaluate, until, close, errors } = app;
    try {
      await until(`document.querySelector('[data-follow-playhead]')`, 150);
      result.afterRestart = { follow: await evaluate(`document.querySelector('[data-follow-playhead]').getAttribute('aria-pressed')`) };
      assert.equal(result.afterRestart.follow, 'false', 'Follow Playhead off is kept with the song');
      await evaluate(`document.querySelector('button[aria-label="Play"]').click()`);
      await delay(400);
      await evaluate(`${SC}.scrollLeft = 900`);
      await delay(1200);
      result.afterRestart.left = await evaluate(`Math.round(${SC}.scrollLeft)`);
      assert.ok(Math.abs(result.afterRestart.left - 900) <= 2, `scrolling while playing after reopening: ${result.afterRestart.left}`);
      assert.deepEqual(errors, [], 'no renderer errors');
    } finally { await close(); }
  }
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ status: 'fail', ...result }, null, 1));
  throw e;
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
