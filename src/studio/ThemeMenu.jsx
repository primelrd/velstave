// Top-bar theme picker: a swatch button that opens a list of themes, each with
// its five colours. Choosing one repaints the studio at once and is remembered.
import { useEffect, useRef, useState } from 'react';
import { Palette, Check, ChevronDown } from 'lucide-react';
import { THEMES, themeById } from './themes.js';

function Swatches({ theme, size = 12 }) {
  return (
    <span className="flex overflow-hidden rounded-[4px] ring-1 ring-black/25" aria-hidden="true">
      {[theme.bg, theme.surface, theme.accent, theme.highlight, theme.text].map((c, i) => (
        <span key={i} style={{ background: c, width: size, height: size + 4 }} />
      ))}
    </span>
  );
}

export default function ThemeMenu({ themeId, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const current = themeById(themeId);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={`Theme: ${current.name}`}
        aria-label={`Theme: ${current.name}`}
        onClick={() => setOpen(!open)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 text-xs text-mute hover:border-teal hover:text-text"
      >
        <Palette size={14} />
        <Swatches theme={current} size={6} />
        <ChevronDown size={12} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-[70] mt-1.5 w-64 rounded-xl border border-line bg-panel p-1.5 shadow-2xl">
          <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-dim">Theme</div>
          <div role="listbox" aria-label="Studio theme">
            {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-label={`${t.name}${t.dark ? ' (Dark)' : t.light ? ' (Light)' : ''}`}
                  aria-selected={t.id === current.id}
                  onClick={() => {
                    onChange(t.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs ${t.id === current.id ? 'bg-raised text-text' : 'text-mute hover:bg-panel-2 hover:text-text'}`}
                >
                  <Swatches theme={t} />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {t.name}
                    {t.dark && <span className="ml-1 text-[10px] text-dim">(Dark)</span>}
                    {t.light && <span className="ml-1 text-[10px] text-dim">(Light)</span>}
                  </span>
                  {t.id === current.id && <Check size={14} className="text-teal" />}
                </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
