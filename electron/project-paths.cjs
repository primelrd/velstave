// New files use the current extension. The earlier extension and file header remain readable.
const path = require('node:path');

const PROJECT_EXT = '.velstave';
const LEGACY_PROJECT_EXT = '.slatewave';
const PROJECT_EXTENSIONS = [PROJECT_EXT, LEGACY_PROJECT_EXT];
const isProjectPath = (file) => typeof file === 'string' && PROJECT_EXTENSIONS.includes(path.extname(file).toLowerCase());
const stripProjectExtension = (name) => String(name || '').replace(/\.(velstave|slatewave)$/i, '');
const projectInfo = (file) => ({
  path: path.resolve(file),
  name: stripProjectExtension(path.basename(file)),
  filename: path.basename(file),
  extension: path.extname(file),
});

module.exports = { PROJECT_EXT, LEGACY_PROJECT_EXT, PROJECT_EXTENSIONS, isProjectPath, stripProjectExtension, projectInfo };
