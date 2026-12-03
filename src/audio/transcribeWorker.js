// Speech recognition off the main thread: Whisper (tiny.en) through
// transformers.js and the ONNX runtime, both bundled with Velstave. The model
// is read from the user's data folder (app://slatewave/user-models/), never
// from the internet: remote models are switched off here.
import { pipeline, env } from '@huggingface/transformers';

const origin = self.location.origin;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = `${origin}/user-models/`;
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = { wasm: `${origin}/ort/ort-wasm-simd-threaded.wasm`, mjs: `${origin}/ort/ort-wasm-simd-threaded.mjs` };
env.backends.onnx.wasm.numThreads = 1;

let asr = null;
self.onmessage = async ({ data }) => {
  const { id, audio, model } = data;
  try {
    if (!asr) asr = await pipeline('automatic-speech-recognition', model, { dtype: 'q8', device: 'wasm' });
    // Whisper hears 30 s at a time; only longer takes are cut into overlapping windows
    // (windowing a short take makes the overlap merge repeat or drop words)
    const long = audio.length > 30 * 16000;
    const out = await asr(audio, long ? { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 } : { return_timestamps: 'word' });
    self.postMessage({ id, ok: true, text: out.text, chunks: out.chunks || [] });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String(e?.message || e) });
  }
};
