// What a session of the editor's is held to at its end (acceptance/lib/editor.js, ADR 0105): every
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
// A save of the article `name` with `words`, answered with `status`; `sha` is the version it is of,
// which is another once the branch has moved.
const save = (seen, name, words, status, sha = 'a1') => noteSave(seen, {
  method: 'POST',
  url: COMMITS,
  body: () => JSON.stringify({ branch: 'main', message: 'Update', files: [{ operation: 'update', path: `articles/${name}.md`, content: Buffer.from(words).toString('base64'), sha }] }),
  status,
});

test('passes over a save Forgejo turned away for another, once the same save has gone through', () => {
  const seen = session([REFUSED, TURNED_AWAY]);
  save(seen, 'one', 'New words', 403);
  save(seen, 'one', 'New words', 201, 'b2');
  assert.deepEqual(reported(seen), NOTHING);
  assert.deepEqual(errorsMet(seen), []);
});

test('tells of the same answer where no save went through after it, or only another did', () => {
  const alone = session([REFUSED, TURNED_AWAY]);
  save(alone, 'one', 'New words', 403);
  assert.deepEqual(reported(alone).errors, [REFUSED, TURNED_AWAY]);
  assert.deepEqual(errorsMet(alone), [REFUSED, TURNED_AWAY]);

  for (const [name, words] of [['two', 'New words'], ['one', 'Other words']]) {
    const other = session([REFUSED, TURNED_AWAY]);
    save(other, 'one', 'New words', 403);
    save(other, name, words, 201);
    assert.deepEqual(errorsMet(other), [REFUSED, TURNED_AWAY], `after ${name} with ${words}`);
  }
});

test('tells of every other 403, a save Forgejo forbids among them, though the same save went through later', () => {
  const forbidden = session([REFUSED, '{status: 403, message: forbidden}']);
  save(forbidden, 'one', 'New words', 403);
  save(forbidden, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(forbidden), [REFUSED, '{status: 403, message: forbidden}']);

  const lock = '403 http://cms.localhost:51234/_konzilo/locks/settings%2Fsettings';
  const beside = session([lock, REFUSED, TURNED_AWAY]);
  save(beside, 'one', 'New words', 403);
  save(beside, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(beside), [lock]);
});

test('passes over one try of a save for each time it was turned away, and none left from before the errors were last taken', () => {
  const seen = session([REFUSED, TURNED_AWAY, TURNED_AWAY, REFUSED]);
  save(seen, 'one', 'New words', 403);
  save(seen, 'one', 'New words', 403);
  save(seen, 'one', 'New words', 201);
  assert.deepEqual(errorsMet(seen), []);
  seen.errors.push(REFUSED, TURNED_AWAY);
  assert.deepEqual(errorsMet(seen), [REFUSED, TURNED_AWAY]);
});

test('holds a page with no save of its own to every error', () => {
  assert.deepEqual(errorsMet({ outside: [], refused: [], errors: ['Error: it fell\n    at one (x.js:1:2)'] }), ['Error: it fell']);
});
