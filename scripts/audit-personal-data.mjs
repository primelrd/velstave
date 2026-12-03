// Scans a folder (a source export, an unpacked app) for personal or secret data before
// anything is published. Generic patterns are built in: e-mail addresses, absolute user
// profile paths, tokens and keys, phone-like numbers, and text chunks inside PNG pictures.
// Names that must never appear (a person's name, account name, Windows user name...) are
// given at run time through PRIVATE_TERMS (comma separated), so they are never written into
// the repository themselves.
//
//   PRIVATE_TERMS="name1,name2" node scripts/audit-personal-data.mjs <folder> [--json out.json]
// Exit code 1 when anything is found.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || '.');
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const terms = (process.env.PRIVATE_TERMS || '').split(',').map((t) => t.trim()).filter(Boolean);
// --all scans everything (for an unpacked app); otherwise build output and dependencies are skipped
const SKIP_DIRS = new Set(process.argv.includes('--all') ? [] : ['node_modules', '.git', 'release', 'dist', 'dist-app', 'vendor-models']);
// third-party licence texts and package metadata legitimately carry their authors' names and
// contact addresses
const LICENCE_FILE = /(^|[\\/])(package-lock\.json|THIRD[-_]PARTY[-_]NOTICES[^\\/]*|LICEN[CS]E[^\\/]*|NOTICE[^\\/]*|COPYING[^\\/]*|SOURCE\.txt)$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL = /@(example\.(com|org|net)|users\.noreply\.github\.com|local\.invalid)$/i;
const PATTERNS = [
  ['windows-profile-path', /[A-Za-z]:[\\/]+Users[\\/]+(?!<|%|\{|\$|Public[\\/]|Default[\\/]|username\b|you\b|name\b)[^\\/\s"'`<>]+/gi],
  ['unix-home-path', /\/(?:home|Users)\/(?!<|\$|runner\b|username\b|you\b|name\b|user\b)[a-z][^/\s"'`<>]*/g],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g],
  ['api-key', /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g],
  ['aws-key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['huggingface-token', /\bhf_[A-Za-z0-9]{30,}\b/g],
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ['phone-number', /(?<![\w.])\+\d{1,3}[ -]?\(?\d{2,4}\)?[ -]?\d{3,4}[ -]?\d{3,4}(?![\w.])/g],
];
const TEXT_EXT = /\.(m?js|cjs|jsx|ts|tsx|json|md|txt|html?|css|svg|ya?ml|nsh|ps1|cmd|bat|sh|py|xml|toml|ini|cfg|env|gitignore|map)$/i;

const findings = [];
const add = (file, kind, match) => findings.push({ file: path.relative(dir, file).split(path.sep).join('/'), kind, match: kind === 'private-term' ? '(private term)' : match.slice(0, 80) });

function pngText(buf) {
  const out = [];
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return out;
  for (let i = 8; i + 8 <= buf.length;) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    if (['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(type)) out.push(`${type}:${buf.toString('latin1', i + 8, i + 8 + Math.min(len, 400))}`);
    i += 12 + len;
  }
  return out;
}

const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termRes = terms.map((t) => [t, new RegExp(`(?<![A-Za-z0-9])${esc(t)}(?![A-Za-z0-9])`, 'i')]);
function scanText(file, text) {
  for (const [t, re] of termRes) if (re.test(text)) add(file, 'private-term', t);
  if (!LICENCE_FILE.test(file)) {
    for (const m of text.match(EMAIL) || []) if (!ALLOWED_EMAIL.test(m) && !/\.(png|svg|jpe?g|js|css|woff2?)$/i.test(m)) add(file, 'email', m);
    for (const [kind, re] of PATTERNS) for (const m of text.match(re) || []) add(file, kind, m);
  }
}

let scanned = 0;
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); continue; }
    scanned++;
    for (const [t, re] of termRes) if (re.test(e.name)) add(p, 'private-term', t);
    const buf = fs.readFileSync(p);
    if (/\.png$/i.test(e.name)) { const chunks = pngText(buf); if (chunks.length) add(p, 'png-metadata', chunks.join(' | ')); scanText(p, chunks.join('\n')); continue; }
    if (TEXT_EXT.test(e.name) || !buf.subarray(0, 8000).includes(0)) scanText(p, buf.toString('utf8'));
    else scanText(p, buf.toString('latin1')); // binaries: names and paths can still be embedded as text
  }
}
walk(dir);
const summary = { folder: path.basename(dir), scannedFiles: scanned, privateTermsChecked: terms.length, findings: findings.length, byKind: findings.reduce((a, f) => ((a[f.kind] = (a[f.kind] || 0) + 1), a), {}) };
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ summary, findings }, null, 1));
console.log(JSON.stringify(summary));
for (const f of findings.slice(0, 200)) console.log(`${f.kind}\t${f.file}\t${f.match}`);
process.exit(findings.length ? 1 : 0);
