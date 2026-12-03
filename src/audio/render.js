// Offline bounce: rebuilds the same track chains on an OfflineAudioContext,
// schedules the whole song with the same scheduler, and renders it.
import { createTrackChain, createMaster, audibleSet } from './chain.js';
import { scheduleWindow, projectEndBeat } from './schedule.js';
import { syncTrackPlugins, trackLatency } from './pluginHost.js';
import { storage } from './storage.js';

export async function renderProject(project, buffers, { sampleRate = 44100, tailSeconds = 2.5, masterVolume = 1, range = null, onPluginErrors = null } = {}) {
  const spb = 60 / project.bpm;
  const from = range ? range.start : 0;
  const to = range ? range.end : projectEndBeat(project);
  if (to <= from) throw new Error('Nothing to export yet: add some regions first.');
  const audible = audibleSet(project.tracks);
  const requireBuffer = (id, track) => {
    if (id && !buffers.get(id)) throw new Error(`Missing audio sample on “${track.name || 'Untitled track'}”. Reimport the missing audio before exporting.`);
  };
  // A missing file must not produce a successful silent export, a substituted
  // synth voice, or a synthesized drum in place of the user's sample.
  for (const track of project.tracks) {
    if (!audible.has(track.id)) continue;
    const regions = track.regions.filter((r) => r.start < to && r.start + r.length > from);
    if (track.type === 'audio') for (const region of regions) requireBuffer(region.bufferId, track);
    if (track.type === 'midi' && !track.instrument && regions.some((r) => r.notes?.length)) requireBuffer(track.sampler?.bufferId, track);
    if (track.type === 'drums') {
      const anySolo = Object.values(track.kit?.rows || {}).some((row) => row.solo);
      for (const region of regions) for (const [row, cells] of Object.entries(region.pattern?.rows || {})) {
        const settings = track.kit?.rows?.[row] || {};
        if (!settings.mute && (!anySolo || settings.solo) && cells.some(Boolean)) requireBuffer(track.kit?.samples?.[row]?.bufferId, track);
      }
    }
  }
  const seconds = (to - from) * spb + tailSeconds;
  // plugin delay compensation: render a little longer, then cut the shared delay off the front
  const own = new Map(project.tracks.map((t) => [t.id, trackLatency(t, sampleRate)]));
  const pdc = Math.max(0, ...own.values());
  const pdcFrames = Math.round(pdc * sampleRate);
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate) + pdcFrames, sampleRate);

  const master = createMaster(ctx);
  await master.ready; // the glue compressor's worklet
  master.setVolume(masterVolume);
  master.update(project.master); // the same mastering as live playback

  const chains = new Map();
  for (const t of project.tracks) {
    const chain = createTrackChain(ctx, master.input);
    chain.update(t, audible.has(t.id), (t.automation?.pan?.length || 0) > 0);
    if (!(t.automation?.volume?.length > 0)) chain.autoGain.gain.value = 1;
    chain.setCompensation(pdc - own.get(t.id));
    chains.set(t.id, chain);
  }

  // plugins are rebuilt on the offline context; any that fail are left out
  const failed = [];
  await Promise.all(
    project.tracks.map((t) =>
      syncTrackPlugins(ctx, t, chains.get(t.id), {
        getAsset: (id) => storage.getPlugin(id),
        status: (id, state, msg) => state === 'error' && failed.push(msg),
      }),
    ),
  );
  onPluginErrors?.(failed);

  // Schedule the song a window at a time while it renders, as live playback does: the render
  // pauses one second before each window and schedules it. Scheduling the whole song up front
  // left thousands of waiting voices in the graph for the entire render, so a 2.5-minute song
  // with busy drums took over five minutes to export (time grew with the square of its length).
  const WINDOW = 16; // beats
  // (an export never stops voices early, so the lists of what was started are not kept)
  const slice = (a, b, first) => scheduleWindow({ ctx, project, chains, buffers, from: a, to: b, beatToTime: (x) => (x - from) * spb, first, cycleEnd: range ? to : null, sources: [], voices: [] });
  slice(from, Math.min(to, from + WINDOW), true);
  const quantum = 128 / sampleRate;
  let lastPause = -1;
  for (let b = from + WINDOW; b < to; b += WINDOW) {
    const at = Math.floor(Math.max(0, (b - from) * spb - 1) / quantum) * quantum;
    if (at <= lastPause) { slice(b, Math.min(to, b + WINDOW), false); continue; } // windows closer than a second: schedule now
    lastPause = at;
    ctx.suspend(at).then(() => { slice(b, Math.min(to, b + WINDOW), false); ctx.resume(); });
  }

  const rendered = await ctx.startRendering();
  if (!pdcFrames) return rendered;
  const out = new AudioBuffer({ length: rendered.length - pdcFrames, numberOfChannels: rendered.numberOfChannels, sampleRate });
  for (let c = 0; c < rendered.numberOfChannels; c++) out.copyToChannel(rendered.getChannelData(c).subarray(pdcFrames), c);
  return out;
}
