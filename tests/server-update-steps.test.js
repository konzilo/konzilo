// How long each step of an update took, read from what `konzilo update` says of it, into the server
// test's record (server/lib/update-steps.js).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { noteUpdate, updateSteps } from '../server/lib/update-steps.js';

const SAID = 'konzilo: updated the site from Konzilo 0.42.0, at aaaaaaaa, to Konzilo 0.42.1, at bbbbbbbb\nkonzilo: the update\'s steps took, in seconds: room 0.9, data 2.1, trial 48.0, trial: copy 1.2, switch 31.4\nupdated\n';

test('reads the seconds of each step, those of the trial\'s own among them', () => {
  assert.deepEqual(updateSteps(SAID), { room: 0.9, data: 2.1, trial: 48, 'trial: copy': 1.2, switch: 31.4 });
  assert.equal(updateSteps('konzilo: nothing\n'), null);
});

test('marks them in the run\'s record, with the content they were measured with', () => {
  const marks = [];
  const line = noteUpdate({ mark: (one) => marks.push(one) }, { file: 'budgets', version: '0.42.1', content: 'the demo content', said: SAID });
  assert.deepEqual(marks, [{ mark: 'update', file: 'budgets', version: '0.42.1', content: 'the demo content', seconds: updateSteps(SAID) }]);
  assert.equal(line, 'the update to 0.42.1, with the demo content, took room 0.9 s, data 2.1 s, trial 48 s, trial: copy 1.2 s, switch 31.4 s');
  assert.match(noteUpdate(null, { file: 'budgets', version: '0.42.1', content: 'the demo content', said: SAID, most: { disk: 1_234_000_000, memory: 560_000_000 } }), /; its trial took 1\.23 GB of the disk and 0\.56 GB of memory at most$/);
  assert.match(noteUpdate(null, { file: 'site', version: '0.42.1', content: 'no content', said: '' }), /says nothing/);
});
