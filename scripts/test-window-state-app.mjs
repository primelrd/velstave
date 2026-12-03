// Where the studio window opens, in the packaged app: maximised for a new user
// (not fullscreen); as it was left after that (a chosen size and place, or
// maximised); and back on a screen when the saved place is off every screen.
// The window is really shown and moved; quitting is a hard stop, so this also
// proves the state is saved while the app runs, not only on a clean close.
//   node scripts/test-window-state-app.mjs [exe]
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const exe = process.argv[2] || defaultExe;
const work = mkdtempSync(path.join(tmpdir(), 'slatewave-window-'));
const stateFile = path.join(work, 'profile', 'window-state.json');
const launch = () => openApp({ exe, work, visible: true, extraArgs: ['--slatewave-test-window-state'] });
const info = (app) => app.evaluate('window.slatewaveDesktop.testWindowInfo()');
const result = {};
try {
  // 1. a new user: maximised
  {
    const app = await launch();
    try {
      await delay(1200);
      const i = await info(app);
      result.newUser = { maximized: i.maximized, bounds: i.bounds, work: i.work, log: app.logs.filter((l) => l.includes('window-open')) };
      assert.equal(i.maximized, true, 'a new user gets a maximised window');
      assert.ok(result.newUser.log.some((l) => l.includes('window-open:new:maximized')), 'logged as new');
      // the person picks a smaller window somewhere
      await app.evaluate(`window.slatewaveDesktop.testWindow('unmaximize')`);
      await delay(500);
      await app.evaluate(`window.slatewaveDesktop.testWindow({ bounds: { x: ${i.work.x + 120}, y: ${i.work.y + 80}, width: 1100, height: 720 } })`);
      await delay(1200); // saved while running (debounced)
    } finally { await app.close(); }
  }
  // 2. it opens as left: that size and place, not maximised
  {
    const app = await launch();
    try {
      await delay(1200);
      const i = await info(app);
      result.reopenedSmall = { maximized: i.maximized, bounds: i.bounds };
      assert.equal(i.maximized, false, 'the chosen smaller window is kept');
      assert.ok(Math.abs(i.bounds.width - 1100) <= 16 && Math.abs(i.bounds.height - 720) <= 16, `size kept: ${JSON.stringify(i.bounds)}`);
      assert.ok(Math.abs(i.bounds.x - (i.work.x + 120)) <= 16 && Math.abs(i.bounds.y - (i.work.y + 80)) <= 16, `place kept: ${JSON.stringify(i.bounds)}`);
      await app.evaluate(`window.slatewaveDesktop.testWindow('maximize')`);
      await delay(1200);
    } finally { await app.close(); }
  }
  // 3. closed maximised: opens maximised, and un-maximising goes back to the chosen size
  {
    const app = await launch();
    try {
      await delay(1200);
      const i = await info(app);
      result.reopenedMaximized = { maximized: i.maximized, normal: i.normal };
      assert.equal(i.maximized, true, 'closed maximised, opens maximised');
      assert.ok(Math.abs(i.normal.width - 1100) <= 16, `restore size remembered: ${JSON.stringify(i.normal)}`);
    } finally { await app.close(); }
  }
  // 4. a saved place on a monitor that is gone: back on the main screen
  {
    const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
    writeFileSync(stateFile, JSON.stringify({ ...saved, x: -20000, y: -20000, maximized: false }));
    const app = await launch();
    try {
      await delay(1200);
      const i = await info(app);
      result.offScreen = { bounds: i.bounds, work: i.work, log: app.logs.filter((l) => l.includes('window-open')) };
      const b = i.bounds, w = i.work;
      assert.ok(b.x >= w.x - 8 && b.y >= w.y - 8 && b.x + b.width <= w.x + w.width + 8 && b.y + b.height <= w.y + w.height + 8, `on screen: ${JSON.stringify(result.offScreen)}`);
      assert.ok(result.offScreen.log.some((l) => l.includes('moved-on-screen')));
    } finally { await app.close(); }
  }
  // 5. a damaged state file: treated as new (maximised), no crash
  {
    writeFileSync(stateFile, '{ not json');
    const app = await launch();
    try {
      await delay(1200);
      const i = await info(app);
      result.damagedFile = { maximized: i.maximized };
      assert.equal(i.maximized, true);
      assert.deepEqual(app.errors, [], 'no renderer errors');
    } finally { await app.close(); }
  }
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 1));
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
