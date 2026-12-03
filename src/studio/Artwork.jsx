// Showing and editing a song's artwork. An animated GIF plays only while it is
// on screen: paused, set to "still", or with the window minimized, it is drawn
// once on a canvas and nothing keeps decoding frames.
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2, X, Play, Pause, Image as ImageIcon, Music } from 'lucide-react';
import { onWindowHiddenChange, windowHidden } from '../audio/AudioEngine.js';
import { ARTWORK_ACCEPT, artworkFromBytes, imageStyle, sanitizeView, DEFAULT_VIEW } from './artwork.js';

/** Draw the first frame of an image (a GIF's first frame, not whatever it shows now). */
async function drawFirstFrame(canvas, data, kind) {
  const ctx = canvas.getContext('2d');
  if (kind === 'gif' && typeof ImageDecoder !== 'undefined') {
    const bytes = await (await fetch(data)).arrayBuffer();
    const dec = new ImageDecoder({ data: bytes, type: 'image/gif' });
    const { image } = await dec.decode({ frameIndex: 0 });
    canvas.width = image.displayWidth; canvas.height = image.displayHeight;
    ctx.drawImage(image, 0, 0);
    image.close(); dec.close();
    return;
  }
  const img = new Image();
  img.src = data;
  await img.decode();
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  ctx.drawImage(img, 0, 0);
}

/** The artwork in a frame of the given height; falls back to a colour field with a note icon. */
export function ArtworkView({ artwork, height = 112, hue = 200, children, className = '', placeholder = true }) {
  const img = useRef(null);
  const canvas = useRef(null);
  const [hidden, setHidden] = useState(windowHidden);
  const [frozen, setFrozen] = useState(false);
  const v = sanitizeView(artwork?.view);
  const moving = !!artwork?.animated && v.motion === 'play' && !hidden;
  useEffect(() => onWindowHiddenChange(() => setHidden(windowHidden())), []);
  // freeze the GIF on its current frame (pause, minimize) or its first frame (still)
  useEffect(() => {
    if (!artwork?.animated) { setFrozen(false); return; }
    if (moving) { setFrozen(false); return; }
    const c = canvas.current;
    if (!c) return;
    if (v.motion === 'static' || !img.current?.complete) {
      drawFirstFrame(c, artwork.data, artwork.kind).then(() => setFrozen(true), () => setFrozen(true));
    } else {
      c.width = img.current.naturalWidth; c.height = img.current.naturalHeight;
      c.getContext('2d').drawImage(img.current, 0, 0);
      setFrozen(true);
    }
  }, [moving, v.motion, artwork?.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = imageStyle(v);
  return (
    <div data-artwork={artwork ? (artwork.animated ? (frozen ? 'frozen' : 'moving') : 'still') : 'none'} className={`relative overflow-hidden ${className}`} style={{ height, borderRadius: v.radius, background: artwork ? v.background : `linear-gradient(135deg, hsl(${hue} 45% 32%), hsl(${(hue + 50) % 360} 40% 18%))` }}>
      {artwork ? (
        <>
          {!(artwork.animated && frozen) && <img ref={img} src={artwork.data} alt="Song artwork" draggable={false} style={style} />}
          {artwork.animated && <canvas ref={canvas} aria-hidden="true" style={{ ...style, display: frozen ? 'block' : 'none' }} />}
          {v.dim > 0 && <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${v.dim})` }} />}
        </>
      ) : placeholder && <div className="absolute inset-0 grid place-items-center text-white/80" data-artwork-placeholder=""><Music size={36} /></div>}
      {children}
    </div>
  );
}

const field = 'flex items-center justify-between gap-2';
const Slider = ({ label, min, max, step, value, onChange, unit = '' }) => (
  <label className={field}><span className="w-24 shrink-0">{label}</span>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="fader min-w-0 flex-1" />
    <span className="w-10 text-right font-mono text-[10px]">{Math.round(value * 100) / 100}{unit}</span>
  </label>
);

/** Choose, frame and style the song's artwork. Changes apply as you make them. */
export function ArtworkEditor({ project, update, snapshot, notify, onClose }) {
  const fileRef = useRef(null);
  const art = project.artwork || null;
  const v = sanitizeView(art?.view);
  const setView = (patch, record = false) => update((p) => { if (p.artwork) p.artwork = { ...p.artwork, view: sanitizeView({ ...p.artwork.view, ...patch }) }; }, { record });
  const choose = async (file) => {
    if (!file) return;
    const res = artworkFromBytes(new Uint8Array(await file.arrayBuffer()), file.name);
    if (res.error) { notify?.(res.error, 'error'); return; }
    update((p) => { p.artwork = { ...res.artwork, view: p.artwork ? sanitizeView(p.artwork.view) : { ...DEFAULT_VIEW } }; }, { record: true });
    notify?.(`Artwork set: ${file.name}${res.artwork.animated ? ` (animated, ${res.artwork.frames} frames)` : ''}.`);
  };
  // drag the picture to move what is in view
  const onDrag = (e) => {
    if (!art || e.button !== 0) return;
    e.preventDefault();
    snapshot?.();
    const box = e.currentTarget.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY, vx = v.x, vy = v.y;
    const move = (ev) => setView({ x: vx - ((ev.clientX - x0) / box.width) * 100 / v.zoom, y: vy - ((ev.clientY - y0) / box.height) * 100 / v.zoom });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div role="dialog" aria-label="Song artwork" className="fixed inset-0 z-50 grid place-items-center bg-black/50" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-[min(92vw,420px)] space-y-3 rounded-xl border border-line bg-panel p-4 text-xs text-mute shadow-2xl">
        <div className="flex items-center gap-2 text-sm font-semibold text-text"><ImageIcon size={15} /> Song artwork<button type="button" aria-label="Close" onClick={onClose} className="ml-auto rounded p-1 hover:text-text"><X size={14} /></button></div>
        <div onPointerDown={onDrag} className={art ? 'cursor-grab' : ''} title={art ? 'Drag to move the picture' : ''}>
          <ArtworkView artwork={art} height={220} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-text hover:border-teal"><ImagePlus size={12} /> {art ? 'Replace…' : 'Choose an image…'}</button>
          {art && <button type="button" onClick={() => update((p) => { delete p.artwork; }, { record: true })} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-text hover:border-rec"><Trash2 size={12} /> Remove</button>}
          <input ref={fileRef} type="file" accept={ARTWORK_ACCEPT} hidden data-artwork-file="" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {art && (
          <div className="space-y-1.5" data-artwork-controls="" onPointerDown={() => snapshot?.()}>
            <div className="text-[10px] text-dim">{art.name} · {art.kind.toUpperCase()}{art.animated ? ` · ${art.frames} frames` : ''} · {(art.bytes / 1024).toFixed(0)} KB, saved inside the song</div>
            <div className={field}><span className="w-24 shrink-0">Framing</span>
              <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Framing">
                {[['fill', 'Fill'], ['fit', 'Fit']].map(([id, label]) => <button key={id} type="button" aria-pressed={v.fit === id} onClick={() => setView({ fit: id })} className={`px-2 py-0.5 ${v.fit === id ? 'bg-teal/15 text-teal' : ''}`}>{label}</button>)}
              </div>
              <button type="button" onClick={() => setView({ zoom: 1, x: 50, y: 50 })} className="ml-auto rounded border border-line px-1.5 py-0.5 hover:text-text">Reset crop</button>
            </div>
            <Slider label="Zoom" min={1} max={4} step={0.05} value={v.zoom} onChange={(zoom) => setView({ zoom })} unit="×" />
            <Slider label="Left / right" min={0} max={100} step={1} value={v.x} onChange={(x) => setView({ x })} unit="%" />
            <Slider label="Up / down" min={0} max={100} step={1} value={v.y} onChange={(y) => setView({ y })} unit="%" />
            <Slider label="Blur" min={0} max={24} step={1} value={v.blur} onChange={(blur) => setView({ blur })} unit="px" />
            <Slider label="Dim" min={0} max={0.85} step={0.05} value={v.dim} onChange={(dim) => setView({ dim })} />
            <Slider label="Corners" min={0} max={32} step={1} value={v.radius} onChange={(radius) => setView({ radius })} unit="px" />
            <Slider label="Lyrics blur" min={0} max={32} step={1} value={v.lyricsBlur} onChange={(lyricsBlur) => setView({ lyricsBlur })} unit="px" />
            <Slider label="Lyrics dim" min={0} max={0.9} step={0.05} value={v.lyricsDim} onChange={(lyricsDim) => setView({ lyricsDim })} />
            <label className={field}><span className="w-24 shrink-0">Background</span><input type="color" aria-label="Artwork background" value={v.background} onChange={(e) => setView({ background: e.target.value })} className="h-5 w-8 rounded border border-line bg-ink" /><span className="flex-1 text-[10px] text-dim">shows around a fitted picture</span></label>
            {art.animated && (
              <div className={field}><span className="w-24 shrink-0">Animation</span>
                <div className="flex overflow-hidden rounded border border-line" role="group" aria-label="Animation">
                  {[['play', 'Play', Play], ['pause', 'Pause', Pause], ['static', 'Still', ImageIcon]].map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={v.motion === id} onClick={() => setView({ motion: id })} className={`inline-flex items-center gap-1 px-2 py-0.5 ${v.motion === id ? 'bg-teal/15 text-teal' : ''}`}><Icon size={11} /> {label}</button>)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
