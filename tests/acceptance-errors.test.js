// What a session of the editor's is held to at its end (acceptance/lib/editor.js, ADR 0014): every
// error the editor reported, but a save Forgejo turned away since another came first, where the
// editor then sent it again and it went through, as it is made to (ADR 0073). That one comes by
// chance, whenever a commit of the service's falls in the same moment.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errorsMet, reported } from '../acceptance/lib/editor.js';
import { noteSave } from '../acceptance/lib/turned-away.js';

const COMMITS = 'http://git.cms.localhost:51234/api/v1/repos/site/source/contents';
const REFUSED = `403 ${COMMITS}`;
// The answer's words as the editor logs them.
const TURNED_AWAY = "{status: 403, message: PushRejected Error: exit status 1 - remote: error: cannot lock ref 'refs/heads/main'}";
const NOTHING = { outside: [], refused: [], errors: [] };

const session = (errors = []) => ({ outside: [], refused: [], errors: [...errors], details: [], trail: [], saves: [] });
// A save of the article `name` with `words`, answered with `status`, and `said` where it is a 403;
// `sha` is the version it is of, which is another once the branch has moved.
const save = (seen, name, words, status, { sha = 'a1', said = "PushRejected Error: exit status 1 - remote: error: cannot lock ref 'refs/heads/main'" } = {}) => noteSave(seen, {
  method: 'POST',
  url: COMMITS,
  body: () => JSON.stringify({ branch: 'main', message: 'Update', files: [{ operation: 'update', path: `articles/${name}.md`, content: Buffer.from(words).toString('base64'), sha }] }),
  status,
  answer: async () => JSON.stringify({ message: said, url: 'http://git.cms.localhost:51234/api/swagger' }),
});

test('passes over a save Forgejo turned away for another, once the same save has gone through', async () => {
  const seen = session([REFUSED, TURNED_AWAY]);
  await save(seen, 'one', 'New words', 403);
  await save(seen, 'one', 'New words', 201, { sha: 'b2' });
  assert.deepEqual(reported(seen), NOTHING);
  assert.deepEqual(errorsMet(seen), []);
});

test('tells of the same answer where no save went through after it, or only another did', async () => {
  const alone = session([REFUSED, TURNED_AWAY]);
  await save(alone, 'one', 'New words', 403);
  assert.deepEqual(reported(alone).errors, [REFUSED, TURNED_AWAY]);
  assert.deepEqual(errorsMet(alone), [REFUSED, TURNED_AWAY]);

  for (const [name, words] of [['two', 'New words'], ['one', 'Other words']]) {
    const other = session([REFUSED, TURNED_AWAY]);
    await save(other, 'one', 'New words', 403);
    await save(other, name, words, 201);
    assert.deepEqual(errorsMet(other), [REFUSED, TURNED_AWAY], `after ${name} with ${words}`);
  }
});

test('tells of every other 403, a save Forgejo forbids among them, though the same save went through later', async () => {
  const forbidden = session([REFUSED, '{status: 403, message: forbidden}']);
  await save(forbidden, 'one', 'New words', 403, { said: 'forbidden' });
  await save(forbidden, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(forbidden), [REFUSED, '{status: 403, message: forbidden}']);

  const lock = '403 http://cms.localhost:51234/_konzilo/locks/settings%2Fsettings';
  const beside = session([lock, REFUSED, TURNED_AWAY]);
  await save(beside, 'one', 'New words', 403);
  await save(beside, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(beside), [lock]);
});

test('passes over one try of a save for each time it was turned away, and none left from before the errors were last taken', async () => {
  const seen = session([REFUSED, TURNED_AWAY, TURNED_AWAY, REFUSED]);
  await save(seen, 'one', 'New words', 403);
  await save(seen, 'one', 'New words', 403);
  await save(seen, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(seen), []);
  seen.errors.push(REFUSED, TURNED_AWAY);
  assert.deepEqual(errorsMet(seen), [REFUSED, TURNED_AWAY]);
});

test('tells of a save that never went through, also where a test took the errors of an earlier one by hand', async () => {
  for (const [when, take] of [['before it went through', 1], ['after', 2]]) {
    const seen = session();
    await save(seen, 'one', 'New words', 403);
    // The answer alone, its words not yet logged, where it is taken after the save went through.
    seen.errors.push(...(take === 1 ? [REFUSED, TURNED_AWAY] : [REFUSED]));
    if (take === 1) seen.errors.splice(0);
    await save(seen, 'one', 'New words', 201);
    if (take === 2) seen.errors.length = 0;
    await save(seen, 'two', 'Other words', 403);
    seen.errors.push(REFUSED, TURNED_AWAY);
    assert.deepEqual(reported(seen).errors, [REFUSED, TURNED_AWAY], when);
    await save(seen, 'two', 'Other words', 201);
    assert.deepEqual(reported(seen).errors, [], 'until it has');
  }
});

test('tells of a save turned away for good beside one that was forbidden and then went through', async () => {
  const forbidden = '{status: 403, message: forbidden}';
  const seen = session();
  await save(seen, 'one', 'New words', 403, { said: 'forbidden' });
  seen.errors.push(REFUSED, forbidden);
  await save(seen, 'two', 'Other words', 403);
  seen.errors.push(REFUSED, TURNED_AWAY);
  await save(seen, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(seen), [REFUSED, forbidden, REFUSED, TURNED_AWAY]);
});

test('passes over a save whose words are logged after it went through', async () => {
  const seen = session();
  await save(seen, 'one', 'New words', 403);
  seen.errors.push(REFUSED);
  await save(seen, 'one', 'New words', 201);
  assert.deepEqual(reported(seen).errors, [REFUSED]);
  seen.errors.push(TURNED_AWAY);
  assert.deepEqual(reported(seen).errors, []);
});

test('holds a page with no save of its own to every error', () => {
  assert.deepEqual(errorsMet({ outside: [], refused: [], errors: ['Error: it fell\n    at one (x.js:1:2)'] }), ['Error: it fell']);
});
