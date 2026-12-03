// The Lyrics Writer: write or paste the song's words, organise them into
// sections, give lines times and singers, follow along while the song plays
// (the current line lights up) and click a time to jump there. Timed lines can
// be placed on a vocal track's clips as bubbles.
import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Timer, Upload, Download, Merge, MapPin, Wand2, Hand, ChevronLeft, ChevronRight } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { downloadBlob } from '../audio/wav.js';
import { useMeterLoop } from './meterLoop.js';
import { speakerNames } from './Lyrics.jsx';
import GenerateLyrics from './GenerateLyrics.jsx';
import { SECTION_KINDS, lyricsOf, newLine, newSection, fmtTime, parseTime, importText, exportText, exportLrc, placeOnClips, splitLineWords, mergeLineWords } from './lyricsDoc.js';
import { resolveLine, resolvedLines, activeLine, setLineTime, shiftLines, syncBubbles } from './lyricsTiming.js';

const btn = 'inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-text hover:border-teal disabled:opacity-40';
const speakerColor = (i) => `var(--color-lyric-${(i % 2) + 1})`;

export default function LyricsWriter({ project, update, snapshot, notify, selectedRegion = null, generateRequest = 0 }) {
  const [showGen, setShowGen] = useState(generateRequest > 0);
  // the player's "Generate from audio" opens the Writer with the generator showing
  useEffect(() => { if (generateRequest > 0) setShowGen(true); }, [generateRequest]);
  const onGenerate = () => setShowGen(true);
  const doc = lyricsOf(project);
  const spb = 60 / project.bpm;
  const names = speakerNames(project);
  const [current, setCurrent] = useState(null);
  const [placeTrack, setPlaceTrack] = useState(() => project.tracks.find((t) => t.type === 'audio')?.id || '');
  // Tap to sync: hold T while the singer sings the selected line (press = start, release = end)
  const [tap, setTap] = useState(false);
  const [tapLine, setTapLine] = useState(null);
  const tapDown = useRef(null);
  const inputs = useRef(new Map());
  const fileRef = useRef(null);
  const list = useRef(null);
  const focusNext = useRef(null);
  // every edit keeps the clip bubbles of anchored lines in step (one source of truth)
  const edit = (fn, opts = { record: true }) => update((p) => { p.lyrics = { ...lyricsOf(p) }; p.lyrics.sections = p.lyrics.sections.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, ...(l.anchor ? { anchor: { ...l.anchor, words: (l.anchor.words || []).map((w) => ({ ...w })) } } : {}), ...(l.words ? { words: l.words.map((w) => ({ ...w })) } : {}) })) })); fn(p.lyrics, p); syncBubbles(p, p.lyrics); }, opts);
  const editLine = (id, patch, opts) => edit((d) => { for (const s of d.sections) { const l = s.lines.find((x) => x.id === id); if (l) Object.assign(l, patch); } }, opts);
  const timeLine = (id, which, t) => edit((d, p) => { for (const s of d.sections) { const l = s.lines.find((x) => x.id === id); if (l) setLineTime(p, l, which, t, { trackId: placeTrack || null }); } });
  // the position you hear (the render clock minus output latency): what you see and what you tap match the sound
  const now = () => (engine.playing ? engine.heardBeat() : engine.position || 0) * spb;
  const lines = resolvedLines(project, doc);
  const atOf = new Map(lines.map((l) => [l.id, l.at]));

  // follow playback: light up the line being sung (only while it is sung), keep it in view
  useMeterLoop(() => {
    const id = activeLine(lines, now())?.id || null;
    if (id !== current) {
      setCurrent(id);
      if (id && doc.follow && engine.playing) inputs.current.get(id)?.closest('[data-lyric-line]')?.scrollIntoView({ block: 'nearest' });
    }
  }, [JSON.stringify(lines.map((l) => [l.at.start, l.at.end])), doc.follow, current, spb]);

  // Tap to sync: T down marks the selected line's start, T up its end, then the next line is selected
  const order = lines.map((l) => l.id);
  useEffect(() => {
    if (!tap) return undefined;
    const down = (e) => {
      if (e.key !== 't' && e.key !== 'T') return;
      if (e.repeat || e.target?.tagName === 'TEXTAREA' || e.target?.tagName === 'INPUT') return;
      e.preventDefault();
      const id = tapLine || order[0];
      if (!id) return;
      tapDown.current = { id, t: now() };
      timeLine(id, 'start', Math.round(tapDown.current.t * 1000) / 1000);
    };
    const up = (e) => {
      if ((e.key !== 't' && e.key !== 'T') || !tapDown.current) return;
      const { id, t } = tapDown.current;
      tapDown.current = null;
      const end = now();
      // a quick tap marks only the start; holding marks the whole line
      if (end - t > 0.25) timeLine(id, 'end', Math.round(end * 1000) / 1000);
      setTapLine(order[order.indexOf(id) + 1] || null);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [tap, tapLine, order.join(), placeTrack, spb]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focusNext.current) { const [id, at] = focusNext.current; const el = inputs.current.get(id); if (el) { el.focus(); el.setSelectionRange(at, at); } focusNext.current = null; }
  });

  const onKey = (sec, line, idx) => (e) => {
    const el = e.currentTarget;
    if (e.key === 'Enter') {
      // split the line at the caret into a new line below
      e.preventDefault();
      const at = el.selectionStart ?? line.text.length;
      const nl = newLine(line.text.slice(at).trimStart(), { speaker: line.speaker });
      edit((d) => { const s = d.sections.find((x) => x.id === sec.id); const [a, b] = splitLineWords(s.lines[idx], line.text.slice(0, at).trimEnd(), nl); s.lines[idx] = a; s.lines.splice(idx + 1, 0, b); });
      focusNext.current = [nl.id, 0];
    } else if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0 && idx > 0) {
      // merge with the line above
      e.preventDefault();
      const prev = sec.lines[idx - 1];
      const gap = prev.text && line.text && !prev.text.endsWith(' ') && !line.text.startsWith(' ') ? ' ' : '';
      edit((d) => { const s = d.sections.find((x) => x.id === sec.id); s.lines[idx - 1] = mergeLineWords(s.lines[idx - 1], s.lines[idx], `${prev.text}${gap}${line.text}`); s.lines.splice(idx, 1); });
      focusNext.current = [prev.id, prev.text.length + gap.length];
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const ids = doc.sections.flatMap((s) => s.lines.map((l) => l.id));
      const next = ids[ids.indexOf(line.id) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) { e.preventDefault(); inputs.current.get(next)?.focus(); }
    }
  };

  const timed = lines.some((l) => l.at.start != null);
  const audioTracks = project.tracks.filter((t) => t.type === 'audio');
  return (
    <div className="flex h-full min-h-0 flex-col bg-deck" data-lyrics-writer="">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-1.5 text-xs text-mute">
        <span className="font-semibold text-text">Lyrics</span>
        <select aria-label="Timestamps" value={doc.display} onChange={(e) => edit((d) => { d.display = e.target.value; })} className="rounded border border-line bg-ink px-1 py-0.5 text-text">
          <option value="hidden">Hide timestamps</option><option value="phrase">Phrase timestamps</option><option value="word">Word timestamps</option>
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" className="accent-teal" checked={doc.follow} onChange={(e) => edit((d) => { d.follow = e.target.checked; })} /> Follow</label>
        <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload size={11} /> Import text</button>
        <input ref={fileRef} type="file" accept=".txt,.lrc,text/plain" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const d = importText(await f.text());
          edit((cur) => { cur.sections = [...cur.sections, ...d.sections]; });
          notify?.(`Imported ${d.sections.reduce((n, s) => n + s.lines.length, 0)} lines.`);
        }} />
        <button type="button" className={btn} onClick={() => downloadBlob(new Blob([exportText(doc)], { type: 'text/plain' }), `${project.name || 'lyrics'}.txt`)}><Download size={11} /> .txt</button>
        <button type="button" className={btn} disabled={!timed} onClick={() => downloadBlob(new Blob([exportLrc(doc, project.name, project)], { type: 'text/plain' }), `${project.name || 'lyrics'}.lrc`)}><Download size={11} /> .lrc</button>
        <button type="button" className={`${btn} ${tap ? 'border-teal text-teal' : ''}`} aria-pressed={tap} data-tap-sync="" title="Tap to sync: select a line, play the song and hold T while it is sung (press = start, release = end). A quick tap marks only the start." onClick={() => { setTap(!tap); if (!tap && !tapLine) setTapLine(order[0] || null); }}><Hand size={11} /> Tap to sync</button>
        <span className="inline-flex items-center gap-0.5" title="Move every timed line earlier or later">
          <button type="button" className={btn} disabled={!timed} aria-label="All lines 0.1 s earlier" onClick={() => edit((d, p) => shiftLines(p, d, -0.1))}><ChevronLeft size={11} />0.1 s</button>
          <button type="button" className={btn} disabled={!timed} aria-label="All lines 0.1 s later" onClick={() => edit((d, p) => shiftLines(p, d, 0.1))}>0.1 s<ChevronRight size={11} /></button>
        </span>
        {onGenerate && <button type="button" className={btn} onClick={onGenerate}><Wand2 size={11} /> Generate from audio</button>}
        <span className="ml-auto flex items-center gap-1">
          <select aria-label="Vocal track for bubbles" value={placeTrack} onChange={(e) => setPlaceTrack(e.target.value)} className="max-w-[120px] rounded border border-line bg-ink px-1 py-0.5 text-text">
            {audioTracks.length === 0 && <option value="">No audio track</option>}
            {audioTracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button type="button" className={btn} disabled={!timed || !placeTrack} title="Show the timed lines as bubbles on this track's clips, and tie them to the recording" onClick={() => { let n = 0; update((p) => { p.lyrics = lyricsOf(p); n = placeOnClips(p, placeTrack, p.lyrics); }); setTimeout(() => notify?.(n ? `Placed ${n} lines on the clips.` : 'No timed line falls on a clip of that track.'), 0); }}><MapPin size={11} /> Place on clips</button>
        </span>
      </div>
      {tap && (
        <div className="border-b border-teal/40 bg-teal/10 px-3 py-1 text-[11px] text-text" data-tap-help="">
          Tap to sync: play the song, then <b>hold T</b> while the highlighted line is sung (press at its first word, release after its last). Click a line to choose it. {tapLine ? '' : 'All lines done.'}
        </div>
      )}
      <div ref={list} className="studio-scroll min-h-0 flex-1 overflow-auto px-3 py-2">
        {showGen && <GenerateLyrics project={project} region={selectedRegion} update={update} notify={notify} onClose={() => setShowGen(false)} />}
        {doc.sections.length === 0 && (
          <div className="space-y-2 py-4 text-xs text-mute">
            <p>No lyrics yet. Write them here, import a text or .lrc file{onGenerate ? ', or generate them from a vocal recording' : ''}.</p>
            <button type="button" className={btn} onClick={() => { const s = newSection('Verse'); edit((d) => { d.sections.push(s); }); focusNext.current = [s.lines[0].id, 0]; }}><Plus size={11} /> Start writing</button>
          </div>
        )}
        {doc.sections.map((sec) => (
          <section key={sec.id} className="mb-3" data-lyric-section={sec.kind}>
            <div className="mb-1 flex items-center gap-1.5">
              <select aria-label="Section type" value={sec.kind} onChange={(e) => edit((d) => { d.sections.find((x) => x.id === sec.id).kind = e.target.value; })} className="rounded border border-line bg-ink px-1 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-text">
                {SECTION_KINDS.map((k) => <option key={k}>{k}</option>)}
              </select>
              <input aria-label="Section name" value={sec.name} placeholder="name (optional)" onFocus={snapshot} onChange={(e) => edit((d) => { d.sections.find((x) => x.id === sec.id).name = e.target.value; }, { record: false })} className="w-32 rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] text-mute hover:border-line focus:border-line" />
              <button type="button" aria-label="Delete section" onClick={() => edit((d) => { d.sections = d.sections.filter((x) => x.id !== sec.id); })} className="ml-auto rounded p-1 text-dim hover:text-rec"><Trash2 size={12} /></button>
            </div>
            <ol className="space-y-0.5">
              {sec.lines.map((line, idx) => (
                <li key={line.id} data-lyric-line={line.id} data-current={current === line.id ? '1' : undefined} data-tap-target={tap && tapLine === line.id ? '1' : undefined} onMouseDown={() => tap && setTapLine(line.id)} className={`flex items-center gap-1.5 rounded px-1 ${current === line.id ? 'bg-teal/15' : ''} ${tap && tapLine === line.id ? 'ring-1 ring-teal' : ''}`}>
                  {doc.display !== 'hidden' && (() => {
                    const at = atOf.get(line.id) || resolveLine(project, line);
                    return (
                      <>
                        <button type="button" title={at.start != null ? `Jump here${at.anchored ? ' (follows its clip)' : ''}${at.uncertain ? ' — time estimated, check it' : ''}` : 'No time yet'} disabled={at.start == null} onClick={() => engine.seek(at.start / spb)} className={`w-14 shrink-0 text-right font-mono text-[10px] hover:text-teal disabled:opacity-40 ${at.uncertain ? 'text-amber-300' : 'text-mute'}`} data-line-time="" data-anchored={at.anchored ? '1' : undefined}>{at.start != null ? fmtTime(at.start) : '—'}</button>
                        <input aria-label="Line time" key={`${line.id}-s-${at.start}`} defaultValue={at.start != null ? fmtTime(at.start) : ''} placeholder="m:ss" onBlur={(e) => { const v = e.target.value.trim(); const t = v ? parseTime(v) : null; if (t !== at.start) timeLine(line.id, 'start', t); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="w-16 shrink-0 rounded border border-line bg-ink px-1 py-0.5 font-mono text-[10px] text-text" />
                        <input aria-label="Line end" title="When the line ends (it stops lighting up after this)" key={`${line.id}-e-${at.end}`} defaultValue={at.end != null ? fmtTime(at.end) : ''} placeholder="end" onBlur={(e) => { const v = e.target.value.trim(); const t = v ? parseTime(v) : null; if (t !== at.end) timeLine(line.id, 'end', t); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="w-16 shrink-0 rounded border border-line bg-ink px-1 py-0.5 font-mono text-[10px] text-text" />
                        <button type="button" aria-label="Set to playhead" title="Set this line's start to what you hear now (tap while the song plays)" onClick={() => timeLine(line.id, 'start', Math.round(now() * 1000) / 1000)} className="rounded p-0.5 text-dim hover:text-teal"><Timer size={12} /></button>
                      </>
                    );
                  })()}
                  <select aria-label="Singer" value={line.speaker || 0} onChange={(e) => editLine(line.id, { speaker: Number(e.target.value) })} className="w-20 shrink-0 rounded px-1 py-0.5 text-[10px] text-white" style={{ background: speakerColor(line.speaker || 0) }}>
                    {names.slice(0, 2).map((n, i) => <option key={i} value={i}>{n}</option>)}
                  </select>
                  <div className="min-w-0 flex-1">
                    {/* long lines wrap (a textarea that grows with its text); Enter still splits the line */}
                    <textarea
                      ref={(el) => { if (el) { inputs.current.set(line.id, el); el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } else inputs.current.delete(line.id); }}
                      aria-label="Lyric line"
                      rows={1}
                      value={line.text}
                      placeholder="Words…"
                      onFocus={snapshot}
                      onKeyDown={onKey(sec, line, idx)}
                      onChange={(e) => { e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; editLine(line.id, { text: e.target.value }, { record: false }); }}
                      className="block w-full resize-none overflow-hidden whitespace-pre-wrap break-words rounded border border-transparent bg-transparent px-1 py-0.5 text-sm leading-snug text-text hover:border-line focus:border-line"
                    />
                    {doc.display === 'word' && (atOf.get(line.id)?.words.length || 0) > 0 && (
                      <div className="flex flex-wrap gap-x-1.5 px-1 font-mono text-[9px] text-dim" data-word-times="">{atOf.get(line.id).words.map((w, i) => <span key={i}>{w.w}<span className="text-mute">@{w.t != null ? fmtTime(w.t) : '—'}</span></span>)}</div>
                    )}
                  </div>
                  {idx < sec.lines.length - 1 && <button type="button" aria-label="Merge with next line" title="Merge with the next line" onClick={() => edit((d) => { const s = d.sections.find((x) => x.id === sec.id); s.lines[idx] = mergeLineWords(s.lines[idx], s.lines[idx + 1], `${s.lines[idx].text} ${s.lines[idx + 1].text}`.trim()); s.lines.splice(idx + 1, 1); })} className="rounded p-0.5 text-dim hover:text-text"><Merge size={12} /></button>}
                  <button type="button" aria-label="Delete line" onClick={() => edit((d) => { const s = d.sections.find((x) => x.id === sec.id); s.lines.splice(idx, 1); })} className="rounded p-0.5 text-dim hover:text-rec"><Trash2 size={12} /></button>
                </li>
              ))}
            </ol>
            <button type="button" onClick={() => { const l = newLine(); edit((d) => { d.sections.find((x) => x.id === sec.id).lines.push(l); }); focusNext.current = [l.id, 0]; }} className="ml-1 mt-0.5 text-[11px] text-dim hover:text-text">+ line</button>
          </section>
        ))}
        {doc.sections.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {SECTION_KINDS.slice(0, 6).map((k) => <button key={k} type="button" className={btn} onClick={() => { const s = newSection(k); edit((d) => { d.sections.push(s); }); focusNext.current = [s.lines[0].id, 0]; }}><Plus size={10} /> {k}</button>)}
          </div>
        )}
        <p className="mt-3 text-[10px] text-dim">Enter splits a line at the cursor (each word keeps its time); Backspace at the start joins it to the line above. Times follow what you hear. A line timed from a recording (generated, placed on clips, or set while a clip of the vocal track plays) follows that clip when you move, trim or re-pitch it. Lines light up only between their start and end. Ctrl+Z undoes timing changes.</p>
      </div>
    </div>
  );
}
