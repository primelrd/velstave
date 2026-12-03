// Which project Windows asks Velstave to open, from its launch arguments: full paths with
// spaces and Unicode, upper-case extensions, quotes left in place, relative paths, Chromium's
// switches, the development launcher's app folder, and arguments that aren't projects.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { projectPathFromArgs } = createRequire(import.meta.url)('../electron/launch-args.cjs');

const exe = 'C:\\Program Files\\Velstave\\Velstave.exe';
const cases = [
  [[exe, 'C:\\My Songs\\Café — Ñandú 東京.velstave'], 'C:\\', 'C:\\My Songs\\Café — Ñandú 東京.velstave'],
  [[exe, '--allow-file-access-from-files', 'D:\\a b\\Song.VELSTAVE'], 'C:\\', 'D:\\a b\\Song.VELSTAVE'],
  [[exe, 'rel\\song.v2.velstave'], 'C:\\Work', 'C:\\Work\\rel\\song.v2.velstave'],
  [[exe, 'C:\\My Songs\\Café — Ñandú 東京.slatewave'], 'C:\\', 'C:\\My Songs\\Café — Ñandú 東京.slatewave'],
  [[exe, '--allow-file-access-from-files', '--user-data-dir=C:\\t', 'D:\\a b\\Song.SLATEWAVE'], 'C:\\', 'D:\\a b\\Song.SLATEWAVE'],
  [[exe, 'rel\\song.slatewave'], 'C:\\Work', 'C:\\Work\\rel\\song.slatewave'],
  [[exe, '"C:\\q d\\s.slatewave"'], 'C:\\', 'C:\\q d\\s.slatewave'],
  [['electron.exe', 'C:\\app', 'C:\\x\\y.slatewave'], 'C:\\', 'C:\\x\\y.slatewave'],
  [[exe, 'C:\\notes.txt'], 'C:\\', null],
  [[exe, 'C:\\notes.velstave.exe'], 'C:\\', null],
  [[exe], 'C:\\', null],
  [[exe, '--slatewave-smoke-test'], 'C:\\', null],
];
for (const [argv, cwd, want] of cases) {
  const got = projectPathFromArgs(argv, cwd);
  assert.equal(got && got.replace(/\//g, '\\'), want, `${JSON.stringify(argv)} -> ${got}`);
}
assert.equal(projectPathFromArgs(null, 'C:\\'), null);
console.log(`Launch arguments: ${cases.length + 1} cases pass (spaces, Unicode, quotes, relative paths, switches, non-projects).`);
