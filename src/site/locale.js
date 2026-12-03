// The region format used for dates and numbers across the site and studio
// (saved-song dates, storage sizes). "Browser language" follows the browser.
const KEY = 'slatewave:locale';

export const LOCALES = [
  ['', 'Browser language'],
  ['en-US', 'English (US)'],
  ['en-GB', 'English (UK)'],
  ['de-DE', 'Deutsch'],
  ['es-ES', 'Español'],
  ['fr-FR', 'Français'],
  ['pt-BR', 'Português (Brasil)'],
  ['ja-JP', '日本語'],
];

export function getLocaleSetting() {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

export function getLocale() {
  return getLocaleSetting() || navigator.language || 'en-US';
}

export function setLocaleSetting(code) {
  localStorage.setItem(KEY, code);
  document.documentElement.lang = (code || navigator.language || 'en').split('-')[0];
  window.dispatchEvent(new Event('slatewave:locale'));
}

export const formatDate = (ts, withTime = false) =>
  withTime ? new Date(ts).toLocaleString(getLocale()) : new Date(ts).toLocaleDateString(getLocale());
