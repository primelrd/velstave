// "Generate lyrics": listen to a vocal clip (or an audio file) on this computer
// and write timed lines into the Lyrics Writer, plus bubbles on the clip. The
// speech model ships with the app, so nothing is downloaded and recordings never
// leave the computer. Results are shown honestly: no voice, no lyrics.
import { useEffect, useState } from 'react';
import { Wand2, X, Loader2 } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { transcribe, speechModel } from '../audio/transcribe.js';
import { clipPlaybackRate } from './audioClipEditing.js';
import { applyTranscription, applyAlignment, lyricsOf, allLines } from './lyricsDoc.js';
import { alignLyrics } from './lyricsAlign.js';

const btn = 'inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal disabled:opacity-40';

// moved to lyricsDoc.js (plain JS, so tests run the real thing); kept here for existing imports
export { applyTranscription };

export default function GenerateLyrics({ project, region, update, notify, onClose }) {
  const [model, setModel] = useState(null);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const [aligned, setAligned] = useState(null);
  const written = allLines(lyricsOf(project)).filter((l) => l.text.trim());
  // the song's own words, timed from the selected clip: nothing is re-transcribed into the text
  const align = async () => {
    setResult(null); setAligned(null);
    try {
      const buffer = engine.buffers.get(region.bufferId);
      const spb = 60 / project.bpm;
      const from = region.offset || 0;
      const to = Math.min(buffer.duration, from + region.length * spb * clipPlaybackRate(region));
      setBusy('Listening for your lyrics… (runs on this computer)');
      const res = await transcribe(buffer, { from, to });
      const heard = res.empty ? [] : res.phrases.flatMap((ph) => ph.words.map((w) => ({ w: w.w, t: w.t, e: w.e })));
      const a = alignLyrics(written.map((l) => ({ id: l.id, text: l.text })), heard, { onsets: res.onsets || [], offsets: res.offsets || [] });
      let n = 0;
      update((p) => { n = applyAlignment(p, region.id, a, from); });
      setAligned({ ...a.coverage, timed: n, differences: a.differences, extra: a.extraHeard.length, estimated: res.lag == null });
      notify?.(n ? `Timed ${n} of ${written.length} lines from the recording. Your words were kept; check the lines marked as estimates.` : 'None of your lines could be found in this recording.');
    } catch (e) {
      notify?.(`Lyrics could not be aligned: ${e.message}`, 'error');
    } finally {
      setBusy('');
    }
  };
  useEffect(() => { speechModel?.status().then(setModel, () => setModel({ installed: false })); }, []);
  const run = async (source) => {
    setResult(null);
    try {
      let buffer, from = 0, to, title, target = null;
      if (source === 'clip') {
        buffer = engine.buffers.get(region.bufferId);
        const spb = 60 / project.bpm;
        from = region.offset || 0;
        to = Math.min(buffer.duration, from + region.length * spb * clipPlaybackRate(region));
        title = `Transcribed: ${region.name || 'clip'}`;
        target = region;
      } else {
        const file = await new Promise((resolve) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a'; i.onchange = () => resolve(i.files?.[0] || null); i.click(); });
        if (!file) return;
        engine.ensure();
        buffer = await engine.decode(await file.arrayBuffer());
        to = buffer.duration;
        title = `Transcribed: ${file.name.replace(/\.[^.]+$/, '')}`;
      }
      setBusy('Listening… (runs on this computer)');
      const res = await transcribe(buffer, { from, to });
      let n = 0;
      if (!res.empty) update((p) => { n = applyTranscription(p, res.phrases, { region: target, title }); });
      setResult({ ...res, lines: res.empty ? 0 : res.phrases.length });
      notify?.(res.empty ? res.reason : `Wrote ${res.phrases.length} timed lines. Check the words: singing is harder to recognise than speech.`);
      void n;
    } catch (e) {
      notify?.(`Lyrics could not be generated: ${e.message}`, 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="mb-2 space-y-2 rounded-lg border border-line bg-panel p-3 text-xs text-mute" data-generate-lyrics="">
      <div className="flex items-center gap-2 font-semibold text-text"><Wand2 size={13} /> Generate lyrics from audio<button type="button" aria-label="Close" onClick={onClose} className="ml-auto rounded p-0.5 hover:text-text"><X size={13} /></button></div>
      {!speechModel && <p>Generating lyrics needs the desktop app.</p>}
      {speechModel && model && !model.installed && (
        <div className="space-y-1.5" data-model-missing="">
          <p>The speech model is missing from this installation, so lyrics can&apos;t be generated. Reinstalling the app restores it. Nothing is downloaded.</p>
        </div>
      )}
      {speechModel && model?.installed && (
        <div className="space-y-1.5">
          {written.length > 0 && (
            <div className="space-y-1 rounded border border-teal/40 bg-teal/5 p-2" data-align-lyrics="">
              <p className="text-text">Your song has {written.length} written lines. Time them from a recording, keeping your words:</p>
              <button type="button" className={btn} disabled={!region || !!busy} onClick={align} title={region ? '' : 'Select the vocal clip first'}>Align my lyrics to the selected clip{region ? ` (${region.name || 'clip'})` : ''}</button>
              {aligned && (
                <div data-align-result={aligned.timed} className="space-y-1">
                  <p>{aligned.timed} of {aligned.lines} lines timed. Words heard clearly: {aligned.heard} of {aligned.written}; heard as a different word: {aligned.heardAs}; placed between heard words (estimates): {aligned.spread}; not found: {aligned.untimed}.{aligned.estimated ? ' No clear pause in this recording to measure against, so times are estimates (an isolated vocal gives the best timing).' : ''}</p>
                  {aligned.differences.length > 0 && (
                    <details data-align-differences={aligned.differences.length}>
                      <summary className="cursor-pointer text-text">Where the singing and your text differ ({aligned.differences.length} lines)</summary>
                      <ul className="mt-1 space-y-0.5">{aligned.differences.map((d) => <li key={d.lineId}><span className="text-text">{d.text}</span>{d.heardAs.length ? ` — heard: ${d.heardAs.join(', ')}` : ''}{d.notHeard.length ? ` — not clearly heard: ${d.notHeard.join(' ')}` : ''}</li>)}</ul>
                    </details>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btn} disabled={!region || !!busy} onClick={() => run('clip')} title={region ? '' : 'Select an audio clip first'}>From the selected clip{region ? ` (${region.name || 'clip'})` : ''}</button>
            <button type="button" className={btn} disabled={!!busy} onClick={() => run('file')}>From an audio file…</button>
          </div>
          {busy && <p className="flex items-center gap-1.5 text-text"><Loader2 size={12} className="animate-spin" /> {busy}</p>}
          {result && (
            <p data-generate-result={result.lines}>
              {result.empty ? result.reason : `${result.lines} lines written (voice in ${Math.round(result.voiceShare * 100)}% of the audio${result.dropped ? `, ${result.dropped} words heard over no voice were left out` : ''}).`} Edit anything below; run it again to replace this clip&apos;s generated lines.
            </p>
          )}
          <p className="text-[10px] text-dim">English. Speech is recognised best; sung or heavily mixed vocals may come out wrong. No confidence score is given by this model.</p>
        </div>
      )}
    </div>
  );
}
