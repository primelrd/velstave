// The speech model for "Generate lyrics": Whisper tiny.en (ONNX export, Apache-2.0;
// original weights MIT), about 42 MB. It ships inside the app (resources/models, put
// there at build time by scripts/fetch-speech-model.mjs), so nothing is ever
// downloaded: recordings are recognised on this computer and the model never changes.
const fs = require('node:fs');
const path = require('node:path');

const MODEL = 'Xenova/whisper-tiny.en';
const FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];

function createSpeechModelService({ modelsDir }) {
  const dir = path.join(modelsDir, MODEL);
  const status = () => {
    const sizes = FILES.map((f) => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } });
    return { model: MODEL, installed: sizes.every((s) => s > 0), bundled: true, bytes: sizes.reduce((a, b) => a + b, 0), licence: 'Apache-2.0 (ONNX export by Xenova); original Whisper weights MIT (OpenAI)' };
  };
  return { status };
}

/** app://slatewave/user-models/... -> a file inside the models folder (never outside it). */
function resolveModelPath(modelsDir, address) {
  try {
    const url = new URL(address);
    if (url.protocol !== 'app:' || url.hostname !== 'slatewave' || !url.pathname.startsWith('/user-models/')) return null;
    const rel = decodeURIComponent(url.pathname.slice('/user-models/'.length));
    if (rel.includes('\0') || rel.includes('\\')) return null;
    const file = path.resolve(modelsDir, rel);
    const within = path.relative(modelsDir, file);
    if (within.startsWith('..') || path.isAbsolute(within)) return null;
    return file;
  } catch {
    return null;
  }
}

module.exports = { createSpeechModelService, resolveModelPath, SPEECH_MODEL: MODEL };
