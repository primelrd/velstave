// Puts the speech model used by "Generate lyrics" (Whisper tiny.en, ONNX export by
// Xenova, Apache-2.0) into vendor-models/, where the desktop build bundles it. The app
// itself never downloads anything: this runs once on the developer's computer, before
// packaging. Every file is checked against the SHA-256 pinned below.
//
//   node scripts/fetch-speech-model.mjs                 download from Hugging Face
//   node scripts/fetch-speech-model.mjs --from <folder> copy from a folder already holding it
//   node scripts/fetch-speech-model.mjs --check         only verify what is there (exit 1 if not)
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODEL = 'Xenova/whisper-tiny.en';
export const REVISION = '79fb389fc764e7c395bd330e9531d9d32ada7049';
export const FILES = {
  'config.json': '37a1073be00d19118c06557896c7c148598f4d8277edc0f5bc07c9f5554839f1',
  'generation_config.json': '132c95ba9db45f4498f2eab3fea7c1d6a174005010f8f6b7d20cfd5e9795996b',
  'preprocessor_config.json': 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
  'tokenizer.json': 'c6ee8f089220a5b1188f6426456772572671c6141ae007eecb83c6a8349f5deb',
  'tokenizer_config.json': 'e082c1ad251541bf277967a703252cddd4bb37a71a43737e03d050c22ec08238',
  'onnx/encoder_model_quantized.onnx': '8cc3c6f8563d1b3fbd2c5af9f64c2bed8b020bc593c402d1ef53b9f08fbf1b90',
  'onnx/decoder_model_merged_quantized.onnx': 'dbb2e063b7fbc41d9803b9698f93ecb035c50cbb3fb87b56cb131e4a5eb99059',
};
const target = path.join(root, 'vendor-models', ...MODEL.split('/'));
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const valid = (file) => fs.existsSync(file) && sha(file) === FILES[path.relative(target, file).split(path.sep).join('/')];

const args = process.argv.slice(2);
const from = args.includes('--from') ? path.resolve(args[args.indexOf('--from') + 1]) : null;
const missing = () => Object.keys(FILES).filter((f) => !valid(path.join(target, f)));

if (args.includes('--check')) {
  const m = missing();
  if (m.length) { console.error(`Speech model incomplete in vendor-models/ (${m.join(', ')}). Run: node scripts/fetch-speech-model.mjs`); process.exit(1); }
  console.log('Speech model present and verified.');
  process.exit(0);
}

for (const f of Object.keys(FILES)) {
  const dest = path.join(target, f);
  if (valid(dest)) continue;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (from) {
    fs.copyFileSync(path.join(from, f), dest);
  } else {
    const res = await fetch(`https://huggingface.co/${MODEL}/resolve/${REVISION}/${f}`);
    if (!res.ok) throw new Error(`${f}: download failed (${res.status})`);
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  }
  if (!valid(dest)) { fs.rmSync(dest); throw new Error(`${f}: SHA-256 does not match the pinned value`); }
  console.log(`ok ${f}`);
}
fs.writeFileSync(path.join(target, 'MODEL_LICENSE.txt'), `Whisper tiny.en speech-recognition model (ONNX export).

Source: https://huggingface.co/${MODEL} (revision ${REVISION})
Export licence: Apache License 2.0 (see licenses/THIRD-PARTY-NOTICES.txt for the full text).
Original model: OpenAI Whisper (https://github.com/openai/whisper), released under the MIT License:

Copyright (c) 2022 OpenAI

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`);
console.log(`Speech model ready in ${path.relative(root, target)}`);
