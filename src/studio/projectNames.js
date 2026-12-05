// Keep filenames separate from song titles, retaining the actual filename in Recent.
export const isProjectFileName = (name) => /\.velstave$/i.test(name || '');
export const stripProjectExtension = (name) => String(name || '').replace(/\.velstave$/i, '');
export const newProjectFileName = (name) => `${stripProjectExtension(name || 'Untitled song').replace(/[\\/:*?"<>|]+/g, '_')}.velstave`;
export const projectFileName = (info) => {
  if (!info) return '';
  if (info.filename) return info.filename;
  if (info.path) return info.path.split(/[\\/]/).pop();
  return `${info.name || 'Untitled song'}${info.extension || '.velstave'}`;
};
