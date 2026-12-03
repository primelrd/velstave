// Workspace customization in the packaged app with real mouse drags: layout
// presets, Customize mode (drag a panel tab to the side dock, to a floating
// window, to Hide), resizing the side dock, moving/resizing a floating panel,
// saving a layout, surviving a restart, importing a layout file (junk is
// dropped) and Reset to default.
//   node scripts/test-workspace.mjs [exe]
import assert from 'node:assert/strict';
import { openApp, delay, defaultExe } from './lib/desktop-harness.mjs';

const app = await openApp({ exe: process.argv[2] || defaultExe });
const { evaluate, until, command, close, errors } = app;
const mouse = (type, x, y) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' ? 1 : 0 });
const rect = (sel) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top, bottom: r.bottom, right: r.right }; })()`);
const drag = async (from, to, steps = 10) => {
  await mouse('mousePressed', from.x, from.y);
  for (let i = 1; i <= steps; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  await mouse('mouseReleased', to.x, to.y);
  await delay(250);
};
const menu = async (open = true) => {
  const isOpen = await evaluate(`!!document.querySelector('[role="dialog"][aria-label="Workspace menu"]')`);
  if (isOpen !== open) await evaluate(`document.querySelector('button[aria-label="Workspace"]').click()`);
  await until(`${open ? '' : '!'}document.querySelector('[role="dialog"][aria-label="Workspace menu"]')`, 30);
};
const select = (label, value) => evaluate(`(() => { const s = document.querySelector('select[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const docks = () => evaluate(`({ bottom: [...document.querySelectorAll('[data-dock="bottom"] [data-panel-tab]')].map(b => b.dataset.panelTab), side: [...document.querySelectorAll('[data-dock="side"] [data-panel-tab]')].map(b => b.dataset.panelTab), floats: [...document.querySelectorAll('[data-float-panel]')].map(f => f.dataset.floatPanel), sidebar: (() => { const a = document.querySelector('aside[aria-label="Sidebar"]'); if (!a) return 'hidden'; return a.getBoundingClientRect().left < innerWidth / 2 ? 'left' : 'right'; })() })`);
const result = {};
try {
  await command('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await delay(300);
  const start = await docks();
  assert.deepEqual(start, { bottom: ['editor', 'mixer', 'fx', 'keys'], side: [], floats: [], sidebar: 'right' }, `default workspace: ${JSON.stringify(start)}`);

  // a preset
  await menu();
  await select('Workspace layout', 'Beat Production');
  await until(`document.querySelector('[data-dock="side"] [data-panel-tab="editor"]')`, 30);
  const beat = await docks();
  assert.ok(beat.sidebar === 'hidden' && beat.side.includes('editor'), `Beat Production: ${JSON.stringify(beat)}`);
  await select('Workspace layout', 'Standard');
  await until(`!document.querySelector('[data-dock="side"]')`, 30);
  result.presets = { beatProduction: beat };

  // Customize: drag Mixer to the left side dock, Keys to floating, Effects to Hide
  await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Workspace menu"] button')].find(b => b.textContent.includes('Customize workspace')).click()`);
  await until(`document.querySelector('[data-customizing]')`, 30);
  const dragTabTo = async (id, target) => {
    const from = await rect(`[data-panel-tab="${id}"]`);
    await mouse('mousePressed', from.x, from.y);
    await mouse('mouseMoved', from.x + 12, from.y - 12);
    await until(`document.querySelector('[data-drop-target="${target}"]')`, 30);
    const to = await rect(`[data-drop-target="${target}"]`);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
    const lit = await evaluate(`document.querySelector('[data-drop-target="${target}"]').className.includes('border-teal')`);
    await mouse('mouseReleased', to.x, to.y);
    await delay(300);
    return lit;
  };
  const lit = await dragTabTo('mixer', 'side-left');
  await until(`document.querySelector('[data-dock="side"] [data-panel-tab="mixer"]')`, 30);
  assert.ok(lit, 'the drop target lit up under the pointer');
  const side = await rect('[data-dock="side"]');
  assert.ok(side.left < 400, `side dock on the left (${side.left})`);
  await dragTabTo('keys', 'float');
  await until(`document.querySelector('[data-float-panel="keys"]')`, 30);
  await dragTabTo('fx', 'hidden');
  await until(`!document.querySelector('[data-panel-tab="fx"]')`, 30);
  const custom = await docks();
  assert.deepEqual(custom, { bottom: ['editor'], side: ['mixer'], floats: ['keys'], sidebar: 'right' }, `after dragging: ${JSON.stringify(custom)}`);
  result.dragged = custom;

  // resize the side dock and move + resize the floating panel
  const sep = await rect('[aria-label="Resize side dock"]');
  await drag(sep, { x: sep.x + 120, y: sep.y });
  const side2 = await rect('[data-dock="side"]');
  assert.ok(side2.w > side.w + 80, `side dock widened (${side.w} -> ${side2.w})`);
  const title = await rect('[data-float-panel="keys"] [data-float-title]');
  await drag({ x: title.x - 100, y: title.y }, { x: title.x - 100 - 60, y: title.y + 50 });
  const moved = await rect('[data-float-panel="keys"]');
  const corner = await rect('[data-float-panel="keys"] [aria-label^="Resize"]');
  await drag(corner, { x: corner.x + 80, y: corner.y + 40 });
  const sized = await rect('[data-float-panel="keys"]');
  assert.ok(Math.abs(moved.top - (title.top - 0) - 50) < 30 && sized.w > moved.w + 50, `floating panel moved and resized: ${JSON.stringify({ moved, sized })}`);
  assert.ok(sized.right <= 1366 && sized.bottom <= 768, 'floating panel stays inside the window');
  result.resized = { sideDock: [side.w, side2.w], float: { w: sized.w, h: sized.h } };

  // Effects comes back when asked for (a track's FX button)
  await evaluate(`document.querySelector('[data-customizing] button').click()`);
  await menu();
  await select('Effects position', 'bottom');
  await until(`document.querySelector('[data-dock="bottom"] [data-panel-tab="fx"]')`, 30);

  // save as a named layout; it survives a restart
  await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Workspace menu"] button')].find(b => b.textContent.trim() === 'Save as…').click()`);
  await evaluate(`(() => { const i = document.querySelector('input[aria-label="Workspace name"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'My Beats'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Workspace menu"] button')].find(b => b.textContent.trim() === 'Save').click()`);
  await until(`[...document.querySelectorAll('select[aria-label="Workspace layout"] option')].some(o => o.value === 'My Beats')`, 30);
  const beforeReload = await docks();
  await command('Page.reload', { ignoreCache: true });
  await until(`document.querySelector('button[aria-label="Play"]')`);
  await delay(800);
  const afterReload = await docks();
  assert.deepEqual(afterReload, beforeReload, 'the workspace comes back after a restart');
  result.persisted = afterReload;

  // import a layout file: unknown fields and scripts are dropped
  await menu();
  await evaluate(`(() => {
    const data = { format: 'slatewave-workspace', version: 1, name: 'Shared', layout: { sidebar: 'left', panels: { editor: { dock: 'side' }, mixer: { dock: '<script>alert(1)</script>' } }, sideDock: { side: 'right', width: 99999 }, onload: 'alert(2)' }, theme: { themeId: 'deep-ocean', colors: { accent: '#3fa9cc', panel: 'javascript:alert(3)' } } };
    const dt = new DataTransfer(); dt.items.add(new File([JSON.stringify(data)], 'shared.slatewave-workspace.json', { type: 'application/json' }));
    const input = [...document.querySelectorAll('[role="dialog"][aria-label="Workspace menu"] input[type="file"]')][0]; input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(`[...document.querySelectorAll('select[aria-label="Workspace layout"] option')].some(o => o.value === 'Shared')`, 30);
  const shared = await docks();
  const stored = await evaluate(`JSON.parse(localStorage.getItem('slatewave:workspace'))`);
  assert.equal(shared.sidebar, 'left', 'imported layout applied');
  assert.equal(stored.panels.mixer.dock, 'bottom', 'an invalid dock value fell back to the bottom');
  assert.ok(stored.sideDock.width <= 1400 && !('onload' in stored), 'sizes clamped, unknown fields dropped');
  assert.equal(await evaluate(`localStorage.getItem('slatewave:theme')`), 'deep-ocean', 'theme came with it');
  assert.ok(!JSON.stringify(await evaluate(`localStorage.getItem('slatewave:theme-custom')`)).includes('javascript'), 'a non-colour value was rejected');
  result.import = { sidebar: shared.sidebar, mixerDock: stored.panels.mixer.dock, sideWidth: stored.sideDock.width };

  // reset to default
  await evaluate(`[...document.querySelectorAll('[role="dialog"][aria-label="Workspace menu"] button')].find(b => b.textContent.includes('Reset to default')).click()`);
  await until(`!document.querySelector('[data-dock="side"]')`, 30);
  assert.deepEqual(await docks(), start, 'reset restores the default');
  const bottom = await rect('[data-dock="bottom"]');
  assert.ok(bottom.bottom <= 768 + 1, 'the bottom dock fits the 1366x768 window');
  assert.deepEqual(errors, [], 'no renderer errors');
  console.log(JSON.stringify({ status: 'pass', ...result }, null, 2));
} finally {
  await close();
}
