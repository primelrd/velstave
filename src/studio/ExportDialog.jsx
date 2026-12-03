import { useEffect, useState } from 'react';
import { X, Download, Loader2 } from 'lucide-react';
import { projectEndBeat } from '../audio/schedule.js';
import { formatTime } from './model.js';
import { MP3_BITRATES } from '../audio/mp3.js';

export default function ExportDialog({ project, onClose, onExport, busy }) {
  const end = projectEndBeat(project);
  const hasLoop = project.loop.end > project.loop.start;
  const [range, setRange] = useState('song');
  const [rate, setRate] = useState(44100);
  const [tail, setTail] = useState(2.5);
  const [name, setName] = useState(project.name || 'mixdown');
  const [format, setFormat] = useState(() => (localStorage.getItem('slatewave:export-format') === 'mp3' ? 'mp3' : 'wav'));
  const [kbps, setKbps] = useState(() => Number(localStorage.getItem('slatewave:export-kbps')) || 320);
  useEffect(() => { localStorage.setItem('slatewave:export-format', format); localStorage.setItem('slatewave:export-kbps', String(kbps)); }, [format, kbps]);
  const spb = 60 / project.bpm;
  const seconds = range === 'song' ? end * spb : (project.loop.end - project.loop.start) * spb;
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Export audio" className="w-full max-w-md rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-base font-semibold text-text">Export the song</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-md p-1.5 text-mute hover:bg-raised hover:text-text"><X size={18} /></button>
        </div>
        <div className="space-y-4 px-5 py-4 text-sm">
          <label className="block">
            <span className="mb-1 block text-xs text-mute">File name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-line bg-ink px-3 py-2 text-text outline-none focus:border-teal" />
          </label>
          <div className="flex gap-3">
            <label className="flex-1">
              <span className="mb-1 block text-xs text-mute">Format</span>
              <select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value)} className="w-full rounded-md border border-line bg-ink px-2 py-2 text-text outline-none focus:border-teal">
                <option value="wav">WAV (lossless)</option>
                <option value="mp3">MP3</option>
              </select>
            </label>
            {format === 'mp3' && (
              <label className="flex-1">
                <span className="mb-1 block text-xs text-mute">Quality</span>
                <select aria-label="MP3 bit rate" value={kbps} onChange={(e) => setKbps(Number(e.target.value))} className="w-full rounded-md border border-line bg-ink px-2 py-2 text-text outline-none focus:border-teal">
                  {MP3_BITRATES.map((k) => <option key={k} value={k}>{k} kbps{k === 320 ? ' (best)' : k === 128 ? ' (smallest)' : ''}</option>)}
                </select>
              </label>
            )}
          </div>
          <fieldset>
            <legend className="mb-1 text-xs text-mute">What to export</legend>
            <label className="flex items-center gap-2 py-1 text-text">
              <input type="radio" name="range" checked={range === 'song'} onChange={() => setRange('song')} className="accent-teal" /> The whole song ({formatTime(end * spb)})
            </label>
            <label className={`flex items-center gap-2 py-1 ${hasLoop ? 'text-text' : 'text-dim'}`}>
              <input type="radio" name="range" disabled={!hasLoop} checked={range === 'loop'} onChange={() => setRange('loop')} className="accent-teal" /> Only the cycle range
            </label>
          </fieldset>
          <div className="flex gap-3">
            <label className="flex-1">
              <span className="mb-1 block text-xs text-mute">Sample rate</span>
              <select aria-label="Sample rate" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="w-full rounded-md border border-line bg-ink px-2 py-2 text-text outline-none focus:border-teal">
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48 kHz</option>
              </select>
            </label>
            <label className="flex-1">
              <span className="mb-1 block text-xs text-mute">Tail after the end</span>
              <select aria-label="Tail after the end" value={tail} onChange={(e) => setTail(Number(e.target.value))} className="w-full rounded-md border border-line bg-ink px-2 py-2 text-text outline-none focus:border-teal">
                <option value={0.5}>0.5 s</option>
                <option value={2.5}>2.5 s</option>
                <option value={5}>5 s</option>
              </select>
            </label>
          </div>
          <p className="text-xs text-mute">{format === 'mp3' ? `Stereo MP3 at ${kbps} kbps, tagged with the song's title and artwork. About ${((seconds + tail) * kbps / 8 / 1024).toFixed(1)} MB. MP3 encoding by LAME (lame.sourceforge.net) through lamejs, LGPL.` : `16-bit stereo WAV. About ${((seconds + tail) * rate * 4 / 1048576).toFixed(1)} MB.`} Built-in and supported custom effects, clip edits and automation are included. Hardware send/return and MIDI devices are live only; external plugins must support offline rendering.</p>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose} className="rounded-md px-3 py-2 text-sm text-mute hover:text-text">Cancel</button>
          <button
            type="button"
            disabled={busy || seconds <= 0}
            onClick={() => onExport({ range: range === 'loop' ? { start: project.loop.start, end: project.loop.end } : null, sampleRate: rate, tailSeconds: tail, name, format, kbps })}
            className="inline-flex items-center gap-2 rounded-md bg-teal px-4 py-2 text-sm font-semibold text-ink hover:bg-teal-strong disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {busy ? 'Rendering…' : seconds <= 0 ? 'Nothing to export yet' : window.slatewaveDesktop?.files ? 'Render and save…' : 'Render and download'}
          </button>
        </div>
      </div>
    </div>
  );
}
