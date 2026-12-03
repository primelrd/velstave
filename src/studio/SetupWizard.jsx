// First-launch setup, eight short steps: welcome, language, look, workspace, sound
// output (with a test sound), microphone (with a level check), an optional MIDI
// keyboard test, and how to start. No account, ever. Choices apply live so the
// person sees them as they pick; it runs once (an upgrade keeps it done) and can
// be opened again from Settings.
import { useState } from 'react';
import { Check, ArrowLeft, ArrowRight, LayoutTemplate, SlidersHorizontal, Volume2 } from 'lucide-react';
import { engine } from '../audio/AudioEngine.js';
import { MicTest, MidiMonitor } from './DiagnosticsPanel.jsx';
import { LANGUAGES, useT, isRtl } from './i18n.jsx';
import { THEMES } from './themes.js';
import { PRESETS, DEFAULT_LAYOUT_NAME } from './workspace.js';
import DevicePicker from './DevicePicker.jsx';
import Logo from '../site/Logo.jsx';

export const WIZARD_KEY = 'slatewave:setup-done';
const WIZARD_THEMES = THEMES.filter((t) => t.curated);
// 1.3.8: no 'how to start' step; the studio opens with its project chooser afterwards
const STEPS = 7;
const PRESET_HINTS = {
  'Standard': 'Timeline, sidebar on the right, editors below.',
  'Beginner Studio': 'Fewer panels: the editor and effects below.',
  'Beat Production': 'The editor beside the timeline, more room for patterns.',
  'Recording & Vocals': 'The mixer beside the timeline for levels while you record.',
  'Mixing & Mastering': 'A tall mixer below, the editor at the side.',
  'Compact Laptop': 'No sidebar, a short panel: the most timeline on a small screen.',
  'Advanced Production': 'Mixer at the side and a floating keyboard.',
};

function ThemePreview({ theme }) {
  // a tiny studio drawn in the theme's own colours
  return (
    <div className="overflow-hidden rounded-md" style={{ background: theme.bg }}>
      <div className="flex items-center gap-1 px-2 py-1.5" style={{ background: theme.surface }}>
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: theme.accent }} />
        <span className="h-1.5 w-10 rounded" style={{ background: theme.text, opacity: 0.6 }} />
        <span className="ml-auto h-1.5 w-5 rounded" style={{ background: theme.highlight }} />
      </div>
      <div className="space-y-1 p-2">
        {[0.7, 0.45, 0.85].map((w, i) => (
          <div key={i} className="h-2.5 rounded-sm" style={{ width: `${w * 100}%`, background: i === 1 ? theme.highlight : theme.accent, opacity: 0.85 }} />
        ))}
      </div>
    </div>
  );
}

export default function SetupWizard({ lang, onLang, themeId, onTheme, devicePrefs, onDevices, onFinish }) {
  const t = useT();
  const [step, setStep] = useState(1);
  const [workspace, setWorkspace] = useState({ mode: 'default', preset: DEFAULT_LAYOUT_NAME, sidebar: 'right' });
  const card = (on) => `rounded-xl border-2 p-3 text-left transition-colors ${on ? 'border-teal bg-teal/10' : 'border-line bg-panel-2 hover:border-dim'}`;
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center bg-ink/90 p-3 backdrop-blur" dir={isRtl(lang) ? 'rtl' : 'ltr'} lang={lang}>
      <div role="dialog" aria-modal="true" aria-label={t('wizard.welcome')} className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-6 py-4">
          <Logo size={34} tile="var(--color-ink)" stroke="var(--color-teal)" />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-text">{t('wizard.welcome')}</h2>
            <p className="text-xs text-mute">{t('wizard.sub')}</p>
          </div>
          <span className="ms-auto shrink-0 rounded-full bg-raised px-3 py-1 text-[11px] font-semibold text-mute">{t('wizard.step', { n: step })}</span>
        </div>
        <div className="flex h-1 bg-line-soft">
          <div className="bg-teal transition-all" style={{ width: `${(step / STEPS) * 100}%` }} />
        </div>

        <div className="studio-scroll min-h-0 flex-1 overflow-auto px-6 py-5">
          {step === 1 && (
            <div data-wizard-step="welcome">
              <h3 className="mb-2 text-base font-semibold text-text">{t('wizard.welcomeTitle')}</h3>
              <p className="max-w-xl text-sm leading-relaxed text-mute">{t('wizard.welcomeBody')}</p>
            </div>
          )}
          {step === 2 && (
            <>
              <h3 className="mb-4 text-base font-semibold text-text" data-wizard-step="language">{t('wizard.langTitle')}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('settings.language')}>
                {LANGUAGES.map((l) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={lang === l.code}
                    key={l.code}
                    onClick={() => onLang(l.code)}
                    dir={l.rtl ? 'rtl' : 'ltr'}
                    className={`${card(lang === l.code)} flex items-center justify-between text-sm font-semibold text-text`}
                  >
                    {l.name}
                    {lang === l.code && <Check size={16} className="text-teal" />}
                  </button>
                ))}
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h3 className="text-base font-semibold text-text" data-wizard-step="theme">{t('wizard.themeTitle')}</h3>
              <p className="mb-4 text-xs text-mute">{t('wizard.themeSub')}</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label={t('theme.title')}>
                {WIZARD_THEMES.map((th) => (
                  <button type="button" role="radio" aria-checked={themeId === th.id} aria-label={th.name} key={th.id} onClick={() => onTheme(th.id)} className={card(themeId === th.id)}>
                    <ThemePreview theme={th} />
                    <div className="mt-2 flex items-center justify-between gap-1 text-xs font-semibold text-text">
                      <span className="truncate">{th.name}</span>
                      {themeId === th.id && <Check size={14} className="shrink-0 text-teal" />}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
          {step === 4 && (
            <>
              <h3 className="mb-1 text-base font-semibold text-text" data-wizard-step="workspace">{t('wizard.workspaceTitle')}</h3>
              <p className="mb-4 text-xs text-mute">{t('wizard.workspaceSub')}</p>
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Workspace">
                {[
                  ['default', LayoutTemplate, t('wizard.useDefault'), t('wizard.useDefaultHint')],
                  ['custom', SlidersHorizontal, t('wizard.customize'), t('wizard.customizeHint')],
                ].map(([id, Icon, title, hint]) => (
                  <button type="button" role="radio" aria-checked={workspace.mode === id} key={id} onClick={() => setWorkspace((w) => ({ ...w, mode: id, ...(id === 'default' ? { preset: DEFAULT_LAYOUT_NAME, sidebar: 'right' } : {}) }))} className={card(workspace.mode === id)}>
                    <Icon size={22} className="text-teal" />
                    <div className="mt-2 text-sm font-bold text-text">{title}</div>
                    <div className="mt-1 text-xs leading-relaxed text-mute">{hint}</div>
                  </button>
                ))}
              </div>
              {workspace.mode === 'custom' && (
                <div className="mt-4 space-y-3" data-wizard-workspace="">
                  <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Workspace layout">
                    {Object.keys(PRESETS).map((name) => (
                      <button type="button" role="radio" aria-checked={workspace.preset === name} key={name} onClick={() => setWorkspace((w) => ({ ...w, preset: name, sidebar: PRESETS[name].sidebar || 'right' }))} className={`${card(workspace.preset === name)} py-2`}>
                        <div className="text-xs font-bold text-text">{name}</div>
                        <div className="text-[11px] text-mute">{PRESET_HINTS[name]}</div>
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-xs text-mute">{t('wizard.sidebar')}
                    <select aria-label="Sidebar position" value={workspace.sidebar} onChange={(e) => setWorkspace((w) => ({ ...w, sidebar: e.target.value }))} className="rounded border border-line bg-ink px-2 py-1 text-text">
                      <option value="right">Right</option><option value="left">Left</option><option value="hidden">Hidden</option>
                    </select>
                  </label>
                </div>
              )}
            </>
          )}
          {step === 5 && (
            <div data-wizard-step="output" className="space-y-3">
              <h3 className="text-base font-semibold text-text">{t('wizard.outputTitle')}</h3>
              <p className="text-xs text-mute">{t('wizard.outputHint')}</p>
              <DevicePicker prefs={devicePrefs} onChange={onDevices} only="output" />
              <button type="button" onClick={() => engine.testSound()} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm text-text hover:border-teal" data-test-sound=""><Volume2 size={14} /> {t('wizard.testSound')}</button>
            </div>
          )}
          {step === 6 && (
            <div data-wizard-step="microphone" className="space-y-3">
              <h3 className="text-base font-semibold text-text">{t('wizard.micTitle')}</h3>
              <p className="text-xs text-mute">{t('wizard.micHint')}</p>
              <DevicePicker prefs={devicePrefs} onChange={onDevices} only="input" />
              <MicTest prefs={devicePrefs} />
            </div>
          )}
          {step === 7 && (
            <div data-wizard-step="midi" className="space-y-3">
              <h3 className="text-base font-semibold text-text">{t('wizard.midiTitle')}</h3>
              <p className="text-xs text-mute">{t('wizard.midiHint')}</p>
              <MidiMonitor />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-6 py-4">
          {step > 1 && (
            <button type="button" onClick={() => setStep(step - 1)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-mute hover:text-text">
              <ArrowLeft size={15} className="rtl:rotate-180" /> {t('common.back')}
            </button>
          )}
          {(step === 6 || step === 7) && (
            <button type="button" onClick={() => (step < STEPS ? setStep(step + 1) : onFinish(workspace))} className="ms-auto rounded-lg px-3 py-2 text-sm text-mute hover:text-text">{t('wizard.skip')}</button>
          )}
          {step < STEPS ? (
            <button type="button" onClick={() => setStep(step + 1)} className="ms-auto inline-flex items-center gap-1.5 rounded-lg bg-teal px-5 py-2 text-sm font-bold text-ink hover:bg-teal-strong">
              {t('common.next')} <ArrowRight size={15} className="rtl:rotate-180" />
            </button>
          ) : (
            <button type="button" onClick={() => onFinish(workspace)} className="ms-auto inline-flex items-center gap-1.5 rounded-lg bg-teal px-5 py-2 text-sm font-bold text-ink hover:bg-teal-strong">
              {t('wizard.finish')} <ArrowRight size={15} className="rtl:rotate-180" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
