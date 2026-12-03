const path = require('node:path');

// Keep app:// requests inside the packaged studio, including malformed URLs.
function resolveAppPath(root, address) {
  try {
    const url = new URL(address);
    if (url.protocol !== 'app:' || url.hostname !== 'slatewave') return null;
    let relative = decodeURIComponent(url.pathname);
    if (relative.includes('\0') || relative.includes('\\')) return null;
    if (relative === '/' || !path.extname(relative)) relative = '/index.html';
    const file = path.resolve(root, `.${relative}`);
    const within = path.relative(root, file);
    if (within.startsWith('..') || path.isAbsolute(within)) return null;
    return file;
  } catch {
    return null;
  }
}

// The LGPL encoder is intentionally outside integrity-checked app.asar so a
// musician can replace it. Only this local subtree is exposed by the app scheme.
function resolveLamePath(root, address) {
  try {
    const url = new URL(address);
    if (url.protocol !== 'app:' || url.hostname !== 'slatewave') return null;
    const pathname = decodeURIComponent(url.pathname);
    const prefix = '/vendor/lamejs/';
    if (!pathname.startsWith(prefix) || pathname.includes('\\') || pathname.includes('\0')) return null;
    const file = path.resolve(root, pathname.slice(prefix.length));
    const within = path.relative(root, file);
    if (!within || within.startsWith('..') || path.isAbsolute(within)) return null;
    return file;
  } catch {
    return null;
  }
}

module.exports = { resolveAppPath, resolveLamePath };
