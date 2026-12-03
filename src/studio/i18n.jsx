// Studio translations. t('key', { vars }) looks the key up in the chosen
// language and falls back to English. The choice is kept in localStorage.
import { createContext, useContext } from 'react';
import { STRINGS } from './strings.js';
import { KEYBOARD_STRINGS } from './keyboardStrings.js';
import { DIAGNOSTICS_STRINGS } from './diagnosticsStrings.js';

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'sv', name: 'Svenska' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'ar', name: 'العربية', rtl: true },
  { code: 'ja', name: '日本語' },
];

const KEY = 'slatewave:lang';

export function loadLang() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && STRINGS[saved]) return saved;
  } catch {
    /* storage unavailable */
  }
  const nav = (navigator.language || 'en').slice(0, 2);
  return STRINGS[nav] ? nav : 'en';
}

export function saveLang(code) {
  try {
    localStorage.setItem(KEY, code);
  } catch {
    /* not remembered */
  }
}

export const isRtl = (code) => !!LANGUAGES.find((l) => l.code === code)?.rtl;

export function translate(lang, key, vars) {
  let s = KEYBOARD_STRINGS[lang]?.[key] ?? DIAGNOSTICS_STRINGS[lang]?.[key] ?? STRINGS[lang]?.[key] ?? KEYBOARD_STRINGS.en[key] ?? DIAGNOSTICS_STRINGS.en[key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

const LangContext = createContext('en');
export const LangProvider = LangContext.Provider;
export const useLang = () => useContext(LangContext);
export function useT() {
  const lang = useContext(LangContext);
  return (key, vars) => translate(lang, key, vars);
}
