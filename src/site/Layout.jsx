import { useEffect, useRef, useState } from 'react';
import { Menu, X, Download, Languages, ChevronDown, Check } from 'lucide-react';
import { LOCALES, getLocaleSetting, setLocaleSetting } from './locale.js';
import { Link, useRouter } from '../router.jsx';
import Logo from './Logo.jsx';

const NAV = [
  ['/#how', 'Features'],
  ['/features', 'Free for all'],
  ['/mastering', 'Mastering'],
  ['/download#help', 'Help'],
];

export function Header({ dark = true }) {
  const { path } = useRouter();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef(null);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const solid = scrolled || open || !dark;
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition-colors ${solid ? 'border-b border-white/10 bg-ink/95 backdrop-blur' : 'bg-transparent'}`}>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-[1312px] items-center gap-6 px-4 md:h-[72px] md:px-8 xl:px-0">
        <Link to="/" className="flex items-center gap-2.5 text-white" aria-label="Velstave home">
          <Logo size={30} tile="#13203a" />
          <span className="text-lg font-bold tracking-tight">Velstave</span>
        </Link>
        <div className="ml-auto hidden items-center gap-8 md:flex">
          {NAV.map(([to, label]) => (
            <Link key={to} to={to} aria-current={path === to ? 'page' : undefined} className={`text-[15px] font-semibold transition-colors ${path === to ? 'text-teal' : 'text-white/85 hover:text-white'}`}>
              {label}
            </Link>
          ))}
          <Link to="/download" className="inline-flex items-center gap-1.5 rounded-full bg-teal px-5 py-2.5 text-[15px] font-bold text-ink hover:bg-teal-strong">
            <Download size={16} /> Download Velstave
          </Link>
        </div>
        <button
          type="button"
          ref={menuButton}
          className="ml-auto rounded-lg p-2 text-white md:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="site-mobile-navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={24} /> : <Menu size={24} />}
        </button>
      </nav>
      {open && (
        <div id="site-mobile-navigation" className="border-t border-white/10 bg-ink px-4 pb-6 pt-2 md:hidden">
          {NAV.map(([to, label]) => (
            <Link key={to} to={to} onClick={() => setOpen(false)} aria-current={path === to ? 'page' : undefined} className="block border-b border-white/5 py-3.5 text-base font-semibold text-white/90">
              {label}
            </Link>
          ))}
          <Link to="/download" onClick={() => setOpen(false)} className="mt-4 flex items-center justify-center gap-2 rounded-full bg-teal py-3 text-base font-bold text-ink">
            <Download size={18} /> Download Velstave
          </Link>
        </div>
      )}
    </header>
  );
}

export function Footer() {
  const cols = [
    ['Get Velstave', [['/download', 'Download for Windows'], ['/download#install', 'Installation'], ['/download#requirements', 'System requirements']]],
    ['Help', [['/download#help', 'Getting started'], ['/#sounds', 'Built-in sounds'], ['/#shortcuts', 'Keyboard shortcuts']]],
    ['About', [['/features', 'Free for all'], ['/#how', 'How it works'], ['/#shortcuts', 'Keyboard shortcuts']]],
  ];
  return (
    <footer className="bg-paper text-slate-ink">
      <div className="mx-auto grid max-w-[1312px] gap-10 px-4 py-16 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-8 xl:px-0">
        <div>
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size={30} />
            <span className="text-lg font-bold">Velstave</span>
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#4a5568]">
            A free, private music studio for your computer. It works offline, and your songs and recordings stay with you.
          </p>
        </div>
        {cols.map(([title, links]) => (
          <div key={title}>
            <h3 className="text-base font-bold">{title}</h3>
            <ul className="mt-4 space-y-3">
              {links.map(([to, label]) => (
                <li key={label}>
                  <Link to={to} className="text-[15px] text-[#4a5568] hover:text-slate-ink">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-[1312px] flex-col gap-2 border-t border-[#dbe3ea] px-4 py-6 text-[13px] text-[#64748b] md:flex-row md:items-center md:justify-between md:px-8 xl:px-0">
        <span>© {new Date().getFullYear()} Velstave. Made with the Web Audio API.</span>
        <div className="flex flex-wrap items-center gap-4">
          <span>No accounts · No uploads · No paywalls · Icons by Lucide</span>
          <LanguageMenu />
        </div>
      </div>
    </footer>
  );
}

function LanguageMenu() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(getLocaleSetting);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const label = LOCALES.find(([c]) => c === value)?.[1] || 'Browser language';
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-2 rounded-lg bg-[#40668014] px-3 py-2 text-[15px] font-medium text-slate-ink hover:bg-[#4066801f]"
      >
        <Languages size={18} /> {label} <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="absolute bottom-full right-0 z-20 mb-2 w-64 rounded-xl border border-[#dbe3ea] bg-white p-1.5 shadow-[0_0_4px_#0000000f,0_4px_8px_#0000000f]">
          <div className="px-3 pb-1 pt-2 text-xs text-[#64748b]">Format for dates and numbers</div>
          <ul role="listbox" aria-label="Language and region">
            {LOCALES.map(([code, name]) => (
              <li key={code || 'browser'}>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === code}
                  onClick={() => {
                    setLocaleSetting(code);
                    setValue(code);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-slate-ink hover:bg-paper"
                >
                  {name}
                  {value === code && <Check size={16} className="text-teal-deep" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function SiteLayout({ children, darkHeader = true }) {
  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-slate-ink">
      <Header dark={darkHeader} />
      <main>{children}</main>
      <Footer />
    </div>
  );
}
