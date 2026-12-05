// The product's public name and version, read from package.json so they are set in one place.
import { productName, version } from '../package.json';

export const PRODUCT = productName;
export const APP_VERSION = version;

/** "0.1.0-beta.1" -> "0.1.0 Beta", "0.1.0-beta.2" -> "0.1.0 Beta 2", "1.0.0" -> "1.0.0". */
export function displayVersion(v = version) {
  const m = /^(\d+\.\d+\.\d+)(?:-(alpha|beta|rc)\.(\d+))?$/.exec(String(v));
  if (!m) return String(v);
  if (!m[2]) return m[1];
  const label = m[2] === 'rc' ? 'RC' : m[2][0].toUpperCase() + m[2].slice(1);
  return `${m[1]} ${label}${m[3] === '1' ? '' : ` ${m[3]}`}`;
}

export const DISPLAY_VERSION = displayVersion();
