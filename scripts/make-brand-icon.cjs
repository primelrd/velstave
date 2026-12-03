// The Windows app icon from a brand SVG, drawn by Chromium at 512 px (the
// installer builder makes the .ico sizes from it). Swap marks by passing another
// SVG from docs/branding/. With a folder (ending in / ) instead of a .png, it writes
// the icon set: velstave-<16..512>.png and velstave.ico (16-256, PNG-compressed).
//   npx electron scripts/make-brand-icon.cjs docs/branding/b-geometric-signal-mark.svg electron/icon.png
//   npx electron scripts/make-brand-icon.cjs docs/branding/b-geometric-signal-mark.svg docs/branding/icons/
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.disableHardwareAcceleration();
const [svgFile, out] = process.argv.slice(-2);
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true } });
    await win.loadURL('about:blank');
    const svg = fs.readFileSync(path.resolve(svgFile)).toString('base64');
    // each size drawn from the vector, not scaled down from a bitmap
    const draw = async (px) => Buffer.from((await win.webContents.executeJavaScript(`new Promise((res, rej) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${px}; c.getContext('2d').drawImage(i, 0, 0, ${px}, ${px}); res(c.toDataURL('image/png')); }; i.onerror = rej; i.src = 'data:image/svg+xml;base64,${svg}'; })`)).split(',')[1], 'base64');
    if (/[\/]$/.test(out)) {
      const dir = path.resolve(out);
      fs.mkdirSync(dir, { recursive: true });
      const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
      const pngs = {};
      for (const px of sizes) { pngs[px] = await draw(px); fs.writeFileSync(path.join(dir, `velstave-${px}.png`), pngs[px]); }
      const ico = [16, 24, 32, 48, 64, 128, 256];
      const head = Buffer.alloc(6 + 16 * ico.length);
      head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(ico.length, 4);
      let offset = head.length;
      ico.forEach((px, k) => {
        const e = 6 + 16 * k;
        head.writeUInt8(px % 256, e); head.writeUInt8(px % 256, e + 1); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
        head.writeUInt32LE(pngs[px].length, e + 8); head.writeUInt32LE(offset, e + 12);
        offset += pngs[px].length;
      });
      fs.writeFileSync(path.join(dir, 'velstave.ico'), Buffer.concat([head, ...ico.map((px) => pngs[px])]));
      console.log(`wrote ${sizes.length} PNGs and velstave.ico to ${out}`);
    } else {
      fs.writeFileSync(path.resolve(out), await draw(512));
      console.log(`wrote ${out}`);
    }
    app.exit(0);
  } catch (e) { console.error(e); app.exit(1); }
});
