// User presets for plugins, kept on this computer (not in songs), one list per
// kind of plugin. Built-in presets come from the plugin itself and can't be
// changed; user presets can be saved, renamed, duplicated, deleted, exported
// to a file and imported from one.
import { NATIVE_EFFECTS } from '../audio/nativeEffects.js';
import { templatePresets, templatePresetNotes } from '../audio/factoryPresets.js';

const KEY = 'slatewave:presets';

/** Which preset list an instance uses. */
export function presetKind(inst) {
  if (inst.kind === 'native') return `native:${inst.nativeType}`;
  if (inst.kind === 'custom') return `custom:${inst.def?.name || inst.name}`;
  if (inst.kind === 'external') return `external:${inst.url || inst.assetId || inst.name}`;
  return `other:${inst.name}`;
}

/** The plugin's parameter list (for defaults and import checks). */
export function paramsOf(inst, status) {
  if (inst.kind === 'native') return NATIVE_EFFECTS[inst.nativeType]?.params || [];
  if (inst.kind === 'custom') return inst.def?.params || [];
  if (inst.kind === 'external') return status?.info || inst.info || [];
  return [];
}

export function builtinPresets(inst) {
  if (inst.kind === 'native') return NATIVE_EFFECTS[inst.nativeType]?.presets || {};
  // template effects find theirs by name, so songs from before presets existed get them too
  if (inst.kind === 'custom') return inst.def?.presets || templatePresets(inst.def?.name || inst.name);
  return {};
}
/** One line on what a built-in preset is for (when it has one). */
export function presetNote(inst, name) {
  if (inst.kind === 'native') return NATIVE_EFFECTS[inst.nativeType]?.presetNotes?.[name] || '';
  if (inst.kind === 'custom') return templatePresetNotes(inst.def?.name || inst.name)[name] || '';
  return '';
}

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
function writeAll(all) {
  localStorage.setItem(KEY, JSON.stringify(all));
}

/** User presets for a kind: [{ name, params }]. */
export function userPresets(kind) {
  return readAll()[kind] || [];
}

function uniqueName(list, name) {
  let n = name.trim() || 'My preset';
  if (!list.some((p) => p.name === n)) return n;
  let i = 2;
  while (list.some((p) => p.name === `${n} ${i}`)) i++;
  return `${n} ${i}`;
}

export function savePreset(kind, name, params, { replace = false } = {}) {
  const all = readAll();
  const list = all[kind] || [];
  const at = list.findIndex((p) => p.name === name.trim());
  if (replace && at >= 0) list[at] = { name: list[at].name, params: { ...params } };
  else list.push({ name: uniqueName(list, name), params: { ...params } });
  all[kind] = list;
  writeAll(all);
  return list;
}

export function renamePreset(kind, from, to) {
  const all = readAll();
  const list = all[kind] || [];
  const p = list.find((x) => x.name === from);
  if (p && to.trim() && to.trim() !== from) p.name = uniqueName(list.filter((x) => x !== p), to);
  all[kind] = list;
  writeAll(all);
  return list;
}

export function duplicatePreset(kind, name) {
  const p = userPresets(kind).find((x) => x.name === name);
  return p ? savePreset(kind, `${name} copy`, p.params) : userPresets(kind);
}

export function deletePreset(kind, name) {
  const all = readAll();
  all[kind] = (all[kind] || []).filter((p) => p.name !== name);
  writeAll(all);
  return all[kind];
}

/** A preset as a shareable file's text. */
export function presetFile(kind, name, params) {
  return JSON.stringify({ format: 'slatewave-preset', version: 1, plugin: kind, name, params }, null, 2);
}

/** Read a preset file; only numbers for parameters this plugin has are kept. */
export function parsePresetFile(text, kind, paramList) {
  const data = JSON.parse(text);
  if (data?.format !== 'slatewave-preset' || typeof data.params !== 'object') throw new Error('This file is not a Velstave preset.');
  if (data.plugin && data.plugin !== kind) throw new Error(`This preset is for a different plugin (${String(data.plugin).replace(/^\w+:/, '')}).`);
  const ids = new Map(paramList.map((p) => [p.id, p]));
  const params = {};
  for (const [id, v] of Object.entries(data.params)) {
    const def = ids.get(id);
    if (!def || typeof v !== 'number' || !Number.isFinite(v)) continue;
    params[id] = Math.max(def.min, Math.min(def.max, v));
  }
  if (!Object.keys(params).length) throw new Error('This preset has no settings this plugin understands.');
  return { name: String(data.name || 'Imported preset'), params };
}
