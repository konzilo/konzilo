// What an answer of Forgejo's to a save says of it (src/forgejo-saves.js): that another save came
// first, that Forgejo could not take one just now, or that it refuses this one; and what each of the
// core's own saves, the build's and the service's for editors, does of it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { forgejoSourceSave } from '../src/build/source-save.js';
import { anotherCameFirst, saveAgain } from '../src/forgejo-saves.js';
import { forgejoWriter } from '../src/service/forgejo-writer.js';

// As Forgejo answers a push that another moved the branch under, and one an account may not make.
const REJECTED = { message: 'PushRejected Error: exit status 1: remote: error: cannot lock ref \'refs/heads/main\': is at b0251a20 but expected 00adff14' };
const FORBIDDEN = { message: 'user should have a permission to write to a branch' };
const answerOf = (status, said = {}) => new Response(typeof said === 'string' ? said : JSON.stringify(said), { status });
const pause = async () => {};

describe('an answer of Forgejo\'s to a save', () => {
  test('says that another save came first where the version is out of date, the file made or gone since, or the branch moved meanwhile', async () => {
    for (const status of [404, 409, 422]) assert.equal(await anotherCameFirst(answerOf(status)), true, String(status));
    assert.equal(await anotherCameFirst(answerOf(403, REJECTED)), true);
  });

  test('is a refusal where the account may not save, whatever the answer holds, and no other save\'s where Forgejo failed', async () => {
    for (const said of [FORBIDDEN, {}, [], 'null', 'not JSON', '', { message: null }, { message: 'The save was PushRejected Error' }]) assert.equal(await anotherCameFirst(answerOf(403, said)), false, JSON.stringify(said));
    for (const status of [400, 401, 423, 500, 503]) assert.equal(await anotherCameFirst(answerOf(status, REJECTED)), false, String(status));
  });

  test('has the save made again, four times at most, where another came first or Forgejo could not take it, and never where it refuses it', async () => {
    const waits = [];
    const waited = async (ms) => { waits.push(ms); };
    for (const [status, said] of [[403, REJECTED], [404], [409], [422], [423], [500], [503]]) {
      for (const tried of [1, 2, 3]) assert.equal(await saveAgain(answerOf(status, said), tried, waited), true, `${status}, try ${tried}`);
      assert.equal(await saveAgain(answerOf(status, said), 4, waited), false, `${status}, the last try`);
    }
    assert.equal(waits.length, 21);
    for (const [status, said] of [[403, FORBIDDEN], [400], [401]]) assert.equal(await saveAgain(answerOf(status, said), 1, waited), false, String(status));
    assert.equal(waits.length, 21, 'nor waits');
  });
});

describe('a save of the build\'s own', () => {
  const saving = (answers) => {
    const get = async () => answers.shift();
    return forgejoSourceSave({ forgejo: 'http://git', repository: 'org/source', token: 't', whose: 'the migrator\'s', get, pause })({ files: [{ path: 'a.md', text: 'a', sha: 'x' }], message: 'm' });
  };

  test('that another reached Forgejo at the same moment as is one that came first', async () => {
    assert.deepEqual(await saving([answerOf(403, REJECTED)]), { conflict: true });
  });

  test('that the account may not make fails, and is made once', async () => {
    const answers = [answerOf(403, FORBIDDEN), answerOf(201)];
    await assert.rejects(saving(answers), /Forgejo answered 403 to the migrator's save of a\.md/);
    assert.equal(answers.length, 1);
  });
});

describe('a save of the service for editors', () => {
  // A branch whose one file another account changes at the same moment as the first `turned` saves.
  const branch = (turned, said) => {
    let text = 'theirs, 0';
    const saves = [];
    const get = async (address, init) => {
      if (init.method !== 'POST') return answerOf(200, { content: Buffer.from(text).toString('base64'), size: text.length, sha: `sha of ${text}` });
      saves.push(JSON.parse(init.body).files[0]);
      if (saves.length > turned) return answerOf(201, { commit: { sha: 'c1' } });
      text = `theirs, ${saves.length}`;
      return answerOf(403, said);
    };
    const { commit } = forgejoWriter({ forgejo: 'http://git', repository: 'org/source', token: 't', who: 'the feed reader', get, pause });
    return { saves, commit: () => commit([{ path: 'a.md', text: 'mine' }], 'm') };
  };

  test('that another reached Forgejo at the same moment as is made again, against the file as it is then', async () => {
    const { saves, commit } = branch(2, REJECTED);
    assert.deepEqual(await commit(), { sha: 'c1' });
    assert.deepEqual(saves.map(({ sha }) => sha), ['sha of theirs, 0', 'sha of theirs, 1', 'sha of theirs, 2']);
  });

  test('that the account may not make fails, and is made once', async () => {
    const { saves, commit } = branch(1, FORBIDDEN);
    await assert.rejects(commit(), /Forgejo answered 403 to the save of the feed reader/);
    assert.equal(saves.length, 1);
  });
});
