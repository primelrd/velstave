// Keep filenames separate from song titles. Old file-map entries only store a path
// and title; deriving their suffix from the path preserves legacy Recent entries.
export const isProjectFileName = (name) => /\.(velstave|slatewave)$/i.test(name || '');
export const stripProjectExtension = (name) => String(name || '').replace(/\.(velstave|slatewave)$/i, '');
export const newProjectFileName = (name) => `${stripProjectExtension(name || 'Untitled song').replace(/[\\/:*?"<>|]+/g, '_')}.velstave`;
export const projectFileName = (info) => {
  if (!info) return '';
  if (info.filename) return info.filename;
  if (info.path) return info.path.split(/[\\/]/).pop();
  return `${info.name || 'Untitled song'}${info.extension || '.velstave'}`;
};
