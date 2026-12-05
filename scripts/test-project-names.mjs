import assert from 'node:assert/strict';
import { isProjectFileName, stripProjectExtension, newProjectFileName, projectFileName } from '../src/studio/projectNames.js';

for (const name of ['Song.velstave', 'Mix.v2.VELSTAVE', 'Café 東京.VeLsTaVe']) {
  assert.ok(isProjectFileName(name));
  assert.ok(!isProjectFileName(`${name}.txt`));
}
assert.ok(!isProjectFileName('Song.other'));
assert.equal(stripProjectExtension('Mix.v2.VELSTAVE'), 'Mix.v2');
assert.equal(newProjectFileName('Mix.v2.velstave'), 'Mix.v2.velstave');
assert.equal(newProjectFileName('Song'), 'Song.velstave');
assert.equal(newProjectFileName('A/B'), 'A_B.velstave');
assert.equal(newProjectFileName(''), 'Untitled song.velstave');
assert.equal(projectFileName({ path: 'C:\\Songs\\Mix.VELSTAVE', name: 'Title' }), 'Mix.VELSTAVE');
assert.equal(projectFileName({ path: '/songs/Session.velstave', name: 'Title' }), 'Session.velstave');
assert.equal(projectFileName({ name: 'Session', extension: '.velstave' }), 'Session.velstave');
assert.equal(projectFileName({ filename: 'Actual.velstave', name: 'Song title' }), 'Actual.velstave');
assert.equal(projectFileName(null), '');
console.log('Project filenames: extension, Unicode, display names and safe new names pass');
