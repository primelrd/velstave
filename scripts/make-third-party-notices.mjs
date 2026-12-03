// Third-party notices for what Velstave ships. Walks the dependency tree from
// the packages the app bundles (package-lock.json), reads each one's own licence
// and notice files from node_modules, and writes:
//  - public/licenses/THIRD-PARTY-NOTICES.txt: every licence text, shipped in the
//    app (Settings → Open-source licences) and the installer;
//  - THIRD_PARTY_NOTICES.md: the summary table for the repository.
// Over-inclusive on purpose: packages only used under Node (the bundle leaves them
// out) are listed too. Fails if a package has no licence text or an unexpected licence.
//   node scripts/make-third-party-notices.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
// what the app bundles or ships (build tools are not shipped)
const ROOTS = ['react', 'react-dom', 'lucide-react', '@huggingface/transformers', '@webaudiomodules/sdk', 'lamejs', '@fontsource-variable/inter', 'tailwindcss'];
const ALLOWED = /^(\(?(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|OFL-1\.1|LGPL-3\.0|CC0-1\.0|0BSD)( OR (MIT|CC0-1\.0))?\)?)$/;

const seen = new Map();
const resolvePackage = (name, parent = '') => {
  let base = parent;
  while (base) {
    const key = `${base}/node_modules/${name}`;
    if (lock[key]) return key;
    const cut = base.lastIndexOf('/node_modules/');
    base = cut < 0 ? '' : base.slice(0, cut);
  }
  const key = `node_modules/${name}`;
  return lock[key] ? key : null;
};
const walk = (name, parent = '') => {
  const key = resolvePackage(name, parent);
  if (!key || seen.has(key)) return;
  const p = lock[key];
  seen.set(key, { ...p, name });
  for (const d of Object.keys(p.dependencies || {})) walk(d, key);
  for (const d of Object.keys(p.optionalDependencies || {})) if (!d.startsWith('@img/sharp-')) walk(d, key);
};
ROOTS.forEach((name) => walk(name));

const reviewed = JSON.parse(readFileSync(path.join(root, 'public/licenses/upstream/provenance.json'), 'utf8'));
const digest = (data) => createHash('sha256').update(data).digest('hex');

const rows = [];
let text = `Velstave — software licences\n\nCopyright (c) 2026 Velstave contributors\nVelstave's own code is licensed under GPL-3.0-or-later. This does not license users' music.\n\n${readFileSync(path.join(root, 'LICENSE'), 'utf8').trim()}\n\n${'='.repeat(78)}\nTHIRD-PARTY NOTICES\n${'='.repeat(78)}\n\nEach component below retains its own licence. Electron and Chromium notices ship beside the program as LICENSE.electron.txt and LICENSES.chromium.html.\nPublisher declarations and recovered notices: licenses/upstream/provenance.json.\n\n`;
const problems = [];
for (const [key, p] of [...seen].sort((a, b) => a[0].localeCompare(b[0]))) {
  const name = p.name;
  const dir = path.join(root, key);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|ofl)/i.test(f)) : [];
  if (!ALLOWED.test(p.license || '')) problems.push(`${name}: licence "${p.license}" needs review`);
  rows.push(`| ${name} | ${p.version} | ${p.license} |`);
  text += `${'='.repeat(78)}\n${name} ${p.version} — ${p.license}\n${'='.repeat(78)}\n`;
  for (const f of files) text += `\n--- ${f} ---\n${readFileSync(path.join(dir, f), 'utf8').trim()}\n`;
  if (!files.length) {
    const notice = reviewed.packages.find((item) => item.name === name && item.version === p.version && item.license === p.license);
    if (!notice) problems.push(`${name} ${p.version}: no licence file and no reviewed publisher declaration`);
    else {
      const file = path.join(root, 'public/licenses/upstream', notice.file);
      if (digest(readFileSync(path.join(dir, 'package.json'))) !== notice.packageMetadataSha256) problems.push(`${name}: reviewed package metadata changed`);
      else if (!existsSync(file) || digest(readFileSync(file)) !== notice.sha256) problems.push(`${name}: reviewed licence changed or missing`);
      else text += `\n--- Reviewed notice (${notice.basis}) ---\n${readFileSync(file, 'utf8').trim()}\n`;
    }
  }
  text += '\n';
}
const lgplFile = path.join(root, 'public/licenses/upstream', reviewed.lgpl.file);
if (!existsSync(lgplFile) || digest(readFileSync(lgplFile)) !== reviewed.lgpl.sha256) problems.push('LGPL-3.0 text changed or missing');
else text += `\n${'='.repeat(78)}\nLAME / lamejs — full LGPL-3.0 terms\n${'='.repeat(78)}\n\nThe GNU GPL version 3 incorporated by these terms appears at the start of this file.\n\n${readFileSync(lgplFile, 'utf8').trim()}\n\n`;
// The SDK's nested RingBuffer has its own MPL licence, omitted from its root metadata.
const wam = path.join(root, 'node_modules/@webaudiomodules/sdk/src');
for (const file of ['RingBuffer.js', 'RingBuffer_LICENSE.txt']) {
  const data = readFileSync(path.join(wam, file));
  const expected = reviewed.wamRingBuffer.files[file];
  if (digest(data) !== expected) problems.push(`WAM ${file}: changed since licence review`);
  else writeFileSync(path.join(root, 'public/licenses/upstream', file), data);
}
text += `\n${'='.repeat(78)}\nWeb Audio Modules SDK RingBuffer — MPL-2.0\n${'='.repeat(78)}\n\nUnmodified source ships at licenses/upstream/RingBuffer.js.\nSource: ${reviewed.wamRingBuffer.source}\n\n${readFileSync(path.join(wam, 'RingBuffer_LICENSE.txt'), 'utf8')}\n`;
rows.push('| @webaudiomodules/sdk RingBuffer | 0.0.12 (unmodified source included) | MPL-2.0 |');
// the speech model bundled for "Generate lyrics" (resources/models): not an npm package
const modelLicence = path.join(root, 'vendor-models', 'Xenova', 'whisper-tiny.en', 'MODEL_LICENSE.txt');
if (!existsSync(modelLicence)) problems.push('speech model: vendor-models is missing (run node scripts/fetch-speech-model.mjs)');
else {
  const apache = readFileSync(path.join(root, 'node_modules', '@huggingface', 'transformers', 'LICENSE'), 'utf8').trim();
  text += `${'='.repeat(78)}
Whisper tiny.en speech model (ONNX export by Xenova) — Apache-2.0; original weights by OpenAI — MIT
${'='.repeat(78)}

${readFileSync(modelLicence, 'utf8').trim()}

--- Apache License 2.0 (the export's licence) ---
${apache}

`;
  rows.push('| Whisper tiny.en speech model (Xenova ONNX export of OpenAI Whisper) | revision 79fb389 | Apache-2.0 (export), MIT (original weights) |');
}
mkdirSync(path.join(root, 'public', 'licenses'), { recursive: true });
writeFileSync(path.join(root, 'public', 'licenses', 'THIRD-PARTY-NOTICES.txt'), text);
writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), `# Third-party notices\n\nGenerated by \`node scripts/make-third-party-notices.mjs\` from package-lock.json: every package Velstave bundles, and what those depend on (packages used only under Node are listed too, to be safe). The licence texts and reviewed publisher declarations ship inside the app as \`licenses/THIRD-PARTY-NOTICES.txt\` (Settings → Open-source licences). Electron and Chromium notices ship beside the program (\`LICENSE.electron.txt\`, \`LICENSES.chromium.html\`).\n\n| Package | Version | Licence |\n| --- | --- | --- |\n${rows.join('\n')}\n\nNotice provenance: \`public/licenses/upstream/provenance.json\` records exact package versions, notice checksums and publisher declarations where npm omits a root licence file. These declarations are identified as metadata; npm authors are never inferred to be copyright holders. The SDK RingBuffer retains MPL-2.0, with its exact unmodified source and licence shipped in \`public/licenses/upstream/\`.\n\nOther shipped material: the sound library (\`public/library\`) is synthesised by \`scripts/make-sample-library.mjs\` (provenance and checksums in \`library.json\`); the speech model for \`Generate lyrics\` ships inside the app (\`resources/models\`, SHA-256 pinned by \`scripts/fetch-speech-model.mjs\`; Apache-2.0 export of MIT-licensed OpenAI Whisper weights); LAME (LGPL-3.0) ships as its own unmodified, replaceable file \`vendor/lamejs/lame.min.js\` with its licence.\n`);
console.log(`${seen.size} packages; ${problems.length ? `problems:\n${problems.join('\n')}` : 'licence files or explicitly reviewed publisher declarations verified'}`);
if (problems.length) process.exit(1);
