import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// the speech recogniser's runtime (onnxruntime-web, MIT) ships inside the app
const ortFiles = () => ({
  name: 'slatewave-ort-files',
  apply: 'build',
  closeBundle() {
    const out = resolve('dist-app/ort');
    mkdirSync(out, { recursive: true });
    for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) copyFileSync(resolve('node_modules/onnxruntime-web/dist', f), resolve(out, f));
  },
});

// The MP3 encoder (lamejs, LGPL-3.0) ships as its own unmodified file with its
// licence, loaded by the export worker only when an MP3 is made, so it can be
// swapped for another build of the library without rebuilding Velstave.
const lameFiles = (outDir) => ({
  name: 'slatewave-lame-files',
  apply: 'build',
  closeBundle() {
    const out = resolve(outDir, 'vendor/lamejs');
    mkdirSync(out, { recursive: true });
    copyFileSync(resolve('node_modules/lamejs/lame.min.js'), resolve(out, 'lame.min.js'));
    copyFileSync(resolve('node_modules/lamejs/LICENSE'), resolve(out, 'LICENSE'));
    copyFileSync(resolve('public/licenses/upstream/LGPL-3.0.txt'), resolve(out, 'COPYING.LESSER'));
    copyFileSync(resolve('LICENSE'), resolve(out, 'COPYING'));
    // Include preferred editing source and upstream build scripts, not just generated JS.
    cpSync(resolve('node_modules/lamejs/src/js'), resolve(out, 'src/js'), { recursive: true });
    for (const f of ['makeall.sh', 'minify.sh', 'package.json', 'README.md']) copyFileSync(resolve('node_modules/lamejs', f), resolve(out, f));
    copyFileSync(resolve('node_modules/lamejs/lame.all.js'), resolve(out, 'lame.all.js'));
    writeFileSync(resolve(out, 'SOURCE.txt'), [
      'lamejs 1.2.1 (LGPL-3.0), a JavaScript port of LAME (https://lame.sourceforge.io).',
      'lame.min.js is the unmodified minified build that Velstave loads for MP3 export; lame.all.js is the same library, unminified.',
      'The preferred JavaScript source is included in src/js, with original package.json, README.md, makeall.sh and minify.sh.',
      'Upstream source: https://github.com/zhuker/lamejs (npm version 1.2.1). No library source was modified.',
      'Rebuilding: the upstream makeall.sh uses a Unix shell, browserify, grep, xargs, sed, Java, and Google Closure Compiler.',
      'Install those tools, set the compiler jar path in a working copy of makeall.sh/minify.sh, and run makeall.sh from this directory.',
      'The compiler version used for the upstream prebuilt file is not specified; a replacement need not be byte-identical.',
      'You may replace vendor/lamejs/lame.min.js with another compatible build. The encoder is loaded separately, outside app.asar.',
      'COPYING.LESSER contains LGPL-3.0; COPYING contains its incorporated GPL-3.0 terms. The upstream short LICENSE notice is also retained.',
      '',
    ].join('\n'));
  },
});

// The website's screenshots live in public/ but are not used inside the desktop app.
const dropWebsiteOnly = () => ({
  name: 'slatewave-drop-website-only',
  apply: 'build',
  closeBundle() { rmSync(resolve('dist-app/screenshots'), { recursive: true, force: true }); },
});

// `vite build` makes the website (dist/); `vite build --mode app` makes the
// desktop app's studio-only bundle (dist-app/) with relative asset paths.
export default defineConfig(({ mode }) => ({
  base: mode === 'app' ? './' : '/',
  plugins: [react(), tailwindcss(), lameFiles(mode === 'app' ? 'dist-app' : 'dist'), ...(mode === 'app' ? [ortFiles(), dropWebsiteOnly()] : [])],
  build: {
    outDir: mode === 'app' ? 'dist-app' : 'dist',
  },
}));
