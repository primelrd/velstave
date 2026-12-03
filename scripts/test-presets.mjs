// Every plugin has factory presets made of real settings: each preset only
// names parameters the plugin has, every value is inside its range, presets of
// one plugin differ from each other, and every effect that processes sound has
// at least three (measuring tools have display presets).
//   node scripts/test-presets.mjs
import assert from 'node:assert/strict';
import { NATIVE_EFFECTS } from '../src/audio/nativeEffects.js';
import { TEMPLATES } from '../src/audio/pluginTemplates.js';

const counts = {};
const check = (name, params, presets) => {
  const byId = new Map(params.map((p) => [p.id, p]));
  const seen = new Set();
  for (const [pn, values] of Object.entries(presets || {})) {
    for (const [k, v] of Object.entries(values)) {
      const p = byId.get(k);
      assert.ok(p, `${name} / ${pn}: unknown parameter ${k}`);
      assert.ok(Number.isFinite(v) && v >= p.min - 1e-9 && v <= p.max + 1e-9, `${name} / ${pn}: ${k}=${v} outside ${p.min}..${p.max}`);
    }
    const full = JSON.stringify(params.map((p) => values[p.id] ?? p.default));
    assert.ok(!seen.has(full), `${name} / ${pn} is the same as another preset`);
    seen.add(full);
  }
  counts[name] = Object.keys(presets || {}).length;
  assert.ok(counts[name] >= (['Stereo Analyzer'].includes(name) ? 2 : 3) || name === 'My plugin', `${name} has ${counts[name]} presets`);
};
for (const d of Object.values(NATIVE_EFFECTS)) check(d.name, d.params, d.presets);
for (const t of TEMPLATES.filter((x) => x.type === 'effect')) check(t.name, t.params, t.presets);
const total = Object.values(counts).reduce((a, b) => a + b, 0);
console.log(`Preset checks passed: ${Object.keys(counts).length} plugins, ${total} factory presets, fewest ${Math.min(...Object.values(counts))}.`);
