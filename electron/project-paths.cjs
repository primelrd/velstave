// Velstave project paths and display names.
const path = require('node:path');

const PROJECT_EXT = '.velstave';
const PROJECT_EXTENSIONS = [PROJECT_EXT];
const isProjectPath = (file) => typeof file === 'string' && PROJECT_EXTENSIONS.includes(path.extname(file).toLowerCase());
const stripProjectExtension = (name) => String(name || '').replace(/\.velstave$/i, '');
const projectInfo = (file) => ({
  path: path.resolve(file),
  name: stripProjectExtension(path.basename(file)),
  filename: path.basename(file),
  extension: path.extname(file),
});

module.exports = { PROJECT_EXT, PROJECT_EXTENSIONS, isProjectPath, stripProjectExtension, projectInfo };
