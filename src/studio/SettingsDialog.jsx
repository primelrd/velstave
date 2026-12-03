// Settings: language, theme, audio devices, and re-opening the setup wizard.
import { useEffect, useState } from 'react';
import { X, Wand2, Check, Stethoscope, ChevronDown } from 'lucide-react';
import { LANGUAGES, useT, isRtl } from './i18n.jsx';
import { THEMES } from './themes.js';
import ThemeEditor from './ThemeEditor.jsx';
import DevicePicker from './DevicePicker.jsx';
import DiagnosticsPanel from './DiagnosticsPanel.jsx';
import { engine } from '../audio/AudioEngine.js';
import { useEditPrefs } from './editPrefs.js';
import { UI_SCALES, loadUiScale, applyUiScale, maxUiScale } from './uiScale.js';
import Logo from '../site/Logo.jsx';
import { PRODUCT, APP_VERSION, DISPLAY_VERSION } from '../brand.js';
import { useBackground, saveBackground, setBackgroundFile, removeBackground, resetBackgroundLook, BG_TYPES } from './studioBackground.jsx';

export default function SettingsDialog({ lang, onLang, themeId, onTheme, customColors = {}, onCustomColors = () => {}, devicePrefs, onDevices, onClose, onRerunWizard, initialDiagnostics = false }) {
  const t = useT();
  const [editPrefs, setEditPrefs] = useEditPrefs();
  const [diagnostics, setDiagnostics] = useState(initialDiagnostics);
  const [uiScale, setUiScale] = useState(loadUiScale);
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationMessage, setCalibrationMessage] = useState('');
  const calibrate = async () => {
    setCalibrating(true); setCalibrationMessage(t('mic.listening'));
    try {
      const result = await engine.calibrateMicDelay();
      await onDevices({ ...devicePrefs, micTimingOffsetMs: result.offsetMs });
      setCalibrationMessage(t('mic.measured', { ms: result.roundTripMs }));
    } catch (error) { setCalibrationMessage(error.message); }
    finally { setCalibrating(false); }
  };
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const h = 'mb-2 text-[11px] font-semibold uppercase tracking-wider text-dim';
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()} dir={isRtl(lang) ? 'rtl' : 'ltr'}>
      <div role="dialog" aria-modal="true" aria-label={t('transport.settings')} className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-base font-semibold text-text">{t('transport.settings')}</h2>
          <button type="button" aria-label={t('common.close')} onClick={onClose} className="rounded-md p-1.5 text-mute hover:bg-raised hover:text-text"><X size={18} /></button>
        </div>
        <div className="studio-scroll min-h-0 flex-1 space-y-6 overflow-auto px-5 py-4">
          <section>
            <h3 className={h}>{t('settings.language')}</h3>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGES.map((l) => (
                <button
                  type="button"
                  key={l.code}
                  aria-pressed={lang === l.code}
                  onClick={() => onLang(l.code)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${lang === l.code ? 'border-teal bg-teal/10 text-teal' : 'border-line text-mute hover:text-text'}`}
                >
                  {l.name}
                </button>
              ))}
            </div>
          </section>
          <section>
            <h3 className={h}>Appearance</h3>
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Interface size">
              {UI_SCALES.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={uiScale === s} title={s > maxUiScale() + 1e-6 ? 'This window is small for this size: the studio will scroll' : ''} onClick={() => setUiScale(applyUiScale(s))} className={`rounded-md border px-2.5 py-1 text-sm disabled:opacity-40 ${uiScale === s ? 'border-teal bg-teal/15 text-teal' : 'border-line text-text hover:border-teal'}`}>{Math.round(s * 100)}%</button>
              ))}
              <button type="button" onClick={() => setUiScale(applyUiScale(1))} disabled={uiScale === 1} className="ml-1 rounded-md border border-line px-2.5 py-1 text-sm text-text hover:border-teal disabled:opacity-40">Reset UI scale</button>
            </div>
            <p className="mt-1.5 text-xs text-mute">Makes everything larger: text, buttons, plugin controls, menus and dialogs. Windows display scaling is added on top. Every size works on any screen: where the window is too small for a size, the studio scrolls and its panels scroll inside.</p>
            <StudioBackgroundSettings />
          </section>
          <section>
            <h3 className={h}>{t('theme.title')}</h3>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {THEMES.map((th) => (
                <button
                  type="button"
                  key={th.id}
                  aria-pressed={themeId === th.id}
                  onClick={() => onTheme(th.id)}
                  className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs ${themeId === th.id ? 'border-teal bg-teal/10 text-text' : 'border-line text-mute hover:text-text'}`}
                >
                  <span className="flex overflow-hidden rounded-sm ring-1 ring-black/25">
                    {[th.bg, th.surface, th.accent, th.highlight].map((c, i) => (
                      <span key={i} style={{ background: c, width: 7, height: 14 }} />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{th.name}</span>
                  {themeId === th.id && <Check size={13} className="text-teal" />}
                </button>
              ))}
            </div>
            <ThemeEditor themeId={themeId} onTheme={onTheme} customColors={customColors} onCustomColors={onCustomColors} />
          </section>
          <section>
            <h3 className={h}>Editing</h3>
            <div role="radiogroup" aria-label="Right-click" className="space-y-1.5 text-sm text-text">
              {[
                ['notes', 'Right-click erases notes; clips open their menu'],
                ['all', 'Right-click erases notes and clips (drag to erase several notes)'],
                ['none', 'Right-click always opens a menu'],
              ].map(([id, label]) => (
                <label key={id} className="flex cursor-pointer items-center gap-2">
                  <input type="radio" name="right-click" checked={editPrefs.rightClick === id} onChange={() => setEditPrefs({ rightClick: id })} />
                  {label}
                </label>
              ))}
            </div>
          </section>
          <section>
            <h3 className={h}>{t('settings.audio')}</h3>
            <DevicePicker prefs={devicePrefs} onChange={onDevices} />
            <div className="mt-4 space-y-2 rounded-lg border border-line p-3">
              <label className="flex items-center justify-between gap-3 text-sm text-text">
                {t('mic.offset')}
                <span className="flex items-center gap-1"><input type="number" aria-label={t('mic.offset')} min={-250} max={250} step={1} value={devicePrefs.micTimingOffsetMs || 0}
                  onChange={(e) => onDevices({ ...devicePrefs, micTimingOffsetMs: Math.max(-250, Math.min(250, Number(e.target.value) || 0)) })}
                  className="w-20 rounded border border-line bg-ink px-2 py-1 text-text" /> ms</span>
              </label>
              <input type="range" aria-label={t('mic.offsetSlider')} min={-250} max={250} step={1} value={devicePrefs.micTimingOffsetMs || 0}
                onChange={(e) => onDevices({ ...devicePrefs, micTimingOffsetMs: Number(e.target.value) })} className="fader w-full" />
              <p className="text-xs text-mute">{t('mic.offsetHint')}</p>
              <p className="text-xs text-mute">{t('mic.latency', { ms: Math.round(engine.reportedLatency() * 1000) })}</p>
              <button type="button" disabled={calibrating} onClick={calibrate} className="rounded-md border border-line px-3 py-2 text-sm font-semibold text-text hover:border-teal disabled:opacity-50">
                {calibrating ? t('mic.listening') : t('mic.calibrate')}
              </button>
              <p className="text-xs text-mute">{t('mic.calibrateHint')}</p>
              {calibrationMessage && <p role="status" className="text-sm text-teal">{calibrationMessage}</p>}
            </div>
          </section>
          <section>
            <button type="button" aria-expanded={diagnostics} onClick={() => setDiagnostics((v) => !v)} className="mb-2 flex w-full items-center justify-between rounded-md border border-line px-3 py-2 text-left text-sm font-semibold text-text hover:border-teal">
              <span className="inline-flex items-center gap-2"><Stethoscope size={15} /> {t('settings.diagnostics')}</span>
              <ChevronDown size={15} className={diagnostics ? 'rotate-180' : ''} />
            </button>
            {diagnostics && <DiagnosticsPanel prefs={devicePrefs} />}
          </section>
          <section>
            <button type="button" onClick={onRerunWizard} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-semibold text-text hover:border-teal">
              <Wand2 size={14} /> {t('settings.rerun')}
            </button>
            <OpenSourceLicences />
          </section>
          <AboutVelstave />
        </div>
      </div>
    </div>
  );
}

/** Settings → Appearance → Studio background: the studio's own picture, behind everything. */
function StudioBackgroundSettings() {
  const bg = useBackground();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    setError(''); setBusy(true);
    try { await setBackgroundFile(file); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const btn = 'rounded-md border border-line px-2.5 py-1 text-sm text-text hover:border-teal disabled:opacity-40';
  const slider = (label, key, min, max, step, fmt) => (
    <label className="flex items-center gap-2 text-xs text-mute">
      <span className="w-28 shrink-0">{label}</span>
      <input type="range" aria-label={`Background ${label.toLowerCase()}`} min={min} max={max} step={step} value={bg[key]} disabled={!bg.on} onChange={(e) => saveBackground({ [key]: Number(e.target.value) })} className="fader min-w-0 flex-1" />
      <span className="w-12 text-right text-text">{fmt(bg[key])}</span>
    </label>
  );
  return (
    <div className="mt-4 space-y-2" data-background-settings="">
      <h4 className="text-sm font-semibold text-text">Studio background</h4>
      <p className="text-xs text-mute">Your own picture behind the studio (separate from song artwork): any JPG, PNG, WebP or GIF you have the right to use, up to 25 MB. It stays on this computer.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className={`${btn} cursor-pointer`}>
          {bg.on ? 'Replace picture…' : 'Choose picture…'}
          <input type="file" accept={BG_TYPES.join(',')} aria-label="Studio background picture" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }} />
        </label>
        <button type="button" className={btn} disabled={!bg.on} onClick={() => removeBackground()}>Remove</button>
        <button type="button" className={btn} disabled={!bg.on} onClick={() => resetBackgroundLook()}>Reset look</button>
        {bg.on && <span className="truncate text-xs text-mute" data-background-name="">{bg.name}</span>}
      </div>
      {error && <p role="alert" className="text-xs text-rec">{error}</p>}
      {bg.on && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-mute" role="radiogroup" aria-label="Background fit">
            <span className="w-28 shrink-0">Size</span>
            {[['fill', 'Fill (crop to the window)'], ['fit', 'Fit (whole picture)']].map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={bg.fit === v} onClick={() => saveBackground({ fit: v })} className={`rounded-md border px-2 py-0.5 ${bg.fit === v ? 'border-teal bg-teal/15 text-teal' : 'border-line text-text'}`}>{l}</button>)}
          </div>
          {slider('Crop: left–right', 'focusX', 0, 100, 1, (v) => `${Math.round(v)}%`)}
          {slider('Crop: top–bottom', 'focusY', 0, 100, 1, (v) => `${Math.round(v)}%`)}
          {slider('Blur', 'blur', 0, 40, 1, (v) => `${v}px`)}
          {slider('Brightness', 'brightness', 0.3, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`)}
          {slider('Dimming', 'dim', 0, 0.9, 0.05, (v) => `${Math.round(v * 100)}%`)}
          {slider('Opacity', 'opacity', 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`)}
          {slider('Panel opacity', 'panels', 0.55, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
          <label className="flex items-center gap-2 text-xs text-mute"><input type="checkbox" checked={bg.motion === 'still'} onChange={(e) => saveBackground({ motion: e.target.checked ? 'still' : 'play' })} aria-label="Hold an animated background still" /> Hold an animated (GIF) background still</label>
          <p className="text-[11px] text-dim">Panel opacity sets how much of the picture shows through the studio; Dimming darkens the picture so text stays readable. A GIF also stops moving while the window is minimised.</p>
        </div>
      )}
    </div>
  );
}

/** Settings → About: the mark, the name and version, and what Velstave is. */
function AboutVelstave() {
  return (
    <section data-about="" aria-label="About Velstave" className="flex items-start gap-3 rounded-lg border border-line p-3">
      <Logo size={40} />
      <div className="min-w-0 text-xs text-mute">
        <p className="text-sm font-semibold text-text">{PRODUCT} <span data-about-version={APP_VERSION} className="font-normal text-mute">{DISPLAY_VERSION}</span></p>
        <p className="mt-1">A free, open-source music studio that works entirely on this computer. Developed with assistance from Claude AI under human direction.</p>
        <p className="mt-1">Your songs and recordings stay on this computer and are yours. {PRODUCT} has no accounts and no telemetry, and it makes no network connections.</p>
      </div>
    </section>
  );
}

/** Settings → Open-source licences: the notices of the software Velstave includes (shipped in the app). */
function OpenSourceLicences() {
  const [text, setText] = useState(null);
  const open = async () => {
    if (text != null) { setText(null); return; }
    try { setText(await (await fetch('/licenses/THIRD-PARTY-NOTICES.txt')).text()); } catch { setText('The licence file could not be read.'); }
  };
  return (
    <div className="mt-3" data-licences="">
      <button type="button" aria-expanded={text != null} onClick={open} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-xs font-semibold text-text hover:border-teal">Open-source licences</button>
      {text != null && <pre className="studio-scroll mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-ink p-2 text-[10px] leading-snug text-mute" data-licence-text="">{text}</pre>}
    </div>
  );
}
