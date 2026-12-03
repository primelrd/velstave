import assert from 'node:assert/strict';
import { isProjectFileName, stripProjectExtension, newProjectFileName, projectFileName } from '../src/studio/projectNames.js';

for (const name of ['Song.velstave', 'Song.slatewave', 'Mix.v2.VELSTAVE', 'Café 東京.SLATEWAVE']) {
  assert.ok(isProjectFileName(name));
  assert.ok(!isProjectFileName(`${name}.txt`));
}
assert.equal(stripProjectExtension('Mix.v2.SLATEWAVE'), 'Mix.v2');
assert.equal(newProjectFileName('Mix.v2.slatewave'), 'Mix.v2.velstave');
assert.equal(newProjectFileName('Song.velstave'), 'Song.velstave');
assert.equal(newProjectFileName('A/B'), 'A_B.velstave');
assert.equal(projectFileName({ path: 'C:\\Songs\\Old.SLATEWAVE', name: 'Old' }), 'Old.SLATEWAVE');
assert.equal(projectFileName({ path: '/songs/New.velstave', name: 'New' }), 'New.velstave');
assert.equal(projectFileName({ name: 'New', extension: '.velstave' }), 'New.velstave');
assert.equal(projectFileName({ filename: 'Actual.slatewave', name: 'Song title' }), 'Actual.slatewave');
console.log('Project filenames: new and legacy paths pass');
