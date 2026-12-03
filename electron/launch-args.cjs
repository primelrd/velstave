// The project Windows asks Velstave to open: when a .velstave or legacy .slatewave file is double-clicked or
// opened with Open With, Windows starts Velstave with the file's full path as an argument
// ("C:\My Songs\song.slatewave", quoted when it has spaces, which the argument parser has
// already removed). A second launch while Velstave runs passes its arguments and working
// folder to the running one. Switches (--...), the program itself and Chromium's own
// arguments are skipped; a relative path is resolved against the folder it was launched from.
const path = require('node:path');

const { isProjectPath } = require('./project-paths.cjs');

function projectPathFromArgs(argv, cwd) {
  if (!Array.isArray(argv)) return null;
  for (const raw of argv.slice(1)) {
    if (typeof raw !== 'string') continue;
    const arg = raw.trim().replace(/^"(.*)"$/, '$1');
    if (!arg || arg.startsWith('-')) continue;
    if (!isProjectPath(arg)) continue;
    return path.resolve(cwd || process.cwd(), arg);
  }
  return null;
}

module.exports = { projectPathFromArgs };
