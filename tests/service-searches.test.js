// The *Searches without results* page's part of the service in its role for editors (ADR 0053):
// the words visitors searched the site for without finding anything, as the log of searches
// without results counts them, folded as the page asks, most searched first; as CSV, the words,
// the count and the last time in UTC; and an entry deleted. On a site in several languages each
// entry has its language, the CSV a column for it, and an entry is deleted by its words and its
// language. Admins' and Editors', as Forgejo says who is asking each time: whoever may not write,
// a Reviewer among them, is told nothing. Against stand-ins for Forgejo and Typesense.

import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { SEARCHES_LOG, searchesWithoutResults } from '../src/service/searches-without-results.js';

const NOW = 1793361600;
const PAGE = '/_konzilo/searches-without-results';

// Who each credential is, to Forgejo: an Admin in the team `admins`, an Editor, the instance
// administrator, and a Reviewer, who may read the repository and not write.
const PEOPLE = {
  'token anna': { login: 'anna', is_admin: false, push: true },
  'token erik': { login: 'erik', is_admin: false, push: true },
  'token instance': { login: 'konzilo', is_admin: true, push: true },
  'token rita': { login: 'rita', is_admin: false, push: false },
};
const ADMIN = { authorization: 'token anna' };
const EDITOR = { authorization: 'token erik' };
const ROLES = 'token roles';

describe('the searches without results, for Admins and Editors', () => {
  let folder;
  let server;
  let origin;
  let log;
  let typesenseDown;
  // The locales of the site's languages.
  let siteLanguages;

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  const reach = async (url, { headers }) => {
    const { pathname } = new URL(url);
    if (pathname.startsWith('/collections/')) {
      if (typesenseDown) throw new TypeError('fetch failed');
      return answerOf({ found: 0, hits: [] });
    }
    const person = PEOPLE[headers.authorization];
    if (pathname === '/api/v1/user') return person ? answerOf(person) : answerOf({}, 401);
    if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 401);
    if (headers.authorization !== ROLES) return answerOf({}, 404);
    if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
    throw new Error(`nothing to say of ${pathname}`);
  };

  const searched = (q, at = NOW, language = '') => appendFileSync(join(log, SEARCHES_LOG), `${JSON.stringify({ ts: at, q, language })}\n`);
  const read = async (headers = ADMIN) => {
    const answer = await fetch(`${origin}${PAGE}`, { headers });
    return { status: answer.status, body: await answer.json() };
  };
  const remove = async (words, headers = ADMIN, language = undefined) => {
    const answer = await fetch(`${origin}${PAGE}/deleted`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ words, language }) });
    return { status: answer.status, body: await answer.json() };
  };
  const entries = (body) => body.searches.map(({ words, count }) => [words, count]);

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-searches-${process.pid}-`));
    log = join(folder, 'log');
    mkdirSync(log);
    mkdirSync(join(folder, 'search'));
    writeFileSync(join(folder, 'search/search.json'), JSON.stringify({ collection: 'a-site', key: 'the-key', index: 'a-site-1' }));
    typesenseDown = false;
    siteLanguages = ['en_GB'];
    const searches = searchesWithoutResults({ log, counts: join(folder, 'counts/counts.json'), search: join(folder, 'search/search.json'), typesense: 'http://typesense:8108', language: () => siteLanguages[0], languages: () => siteLanguages, now: () => NOW, get: reach });
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', rolesToken: 'roles', control: buildControl(join(folder, 'control')), searches, get: reach });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    rmSync(folder, { recursive: true, force: true });
  });

  test('shows an Admin and an Editor the words searched for in vain, most searched first, with when each was last searched, and how many days an entry is kept', async () => {
    for (const [words, times] of [['once', 1], ['most', 3], ['some', 2]]) for (let n = 0; n < times; n++) searched(words, NOW - 60);
    for (const headers of [ADMIN, EDITOR, { authorization: 'token instance' }]) {
      const { status, body } = await read(headers);
      assert.equal(status, 200);
      assert.deepEqual(body, {
        searches: [
          { words: 'most', language: null, count: 3, last: new Date((NOW - 60) * 1000).toISOString() },
          { words: 'some', language: null, count: 2, last: new Date((NOW - 60) * 1000).toISOString() },
          { words: 'once', language: null, count: 1, last: new Date((NOW - 60) * 1000).toISOString() },
        ],
        keptDays: 30,
      });
    }
  });

  test('shows what it holds while the index does not answer, and counts the rest once it does', async () => {
    searched('kept');
    await read();
    searched('waiting');
    typesenseDown = true;
    assert.deepEqual(entries((await read()).body), [['kept', 1]]);
    typesenseDown = false;
    assert.deepEqual(entries((await read()).body), [['kept', 1], ['waiting', 1]]);
  });

  test('deletes an entry an Admin or an Editor asks it to, and leaves the rest', async () => {
    for (const words of ['a name', 'other', 'third']) searched(words);
    const { status, body } = await remove('a name');
    assert.equal(status, 200);
    assert.deepEqual(entries(body), [['other', 1], ['third', 1]]);
    assert.deepEqual(entries((await remove('other', EDITOR)).body), [['third', 1]]);
    assert.ok(!readFileSync(join(folder, 'counts/counts.json'), 'utf8').includes('a name'));
    assert.equal((await remove('never searched')).status, 404);
  });

  test('takes nothing it cannot read as words to delete', async () => {
    for (const body of ['not json', '{"words":12}', '{}', '[]', '{"words":"x","language":12}']) {
      const answer = await fetch(`${origin}${PAGE}/deleted`, { method: 'POST', headers: { ...ADMIN, 'content-type': 'application/json' }, body });
      assert.equal(answer.status, 400, body);
    }
    const plain = await fetch(`${origin}${PAGE}/deleted`, { method: 'POST', headers: { ...ADMIN, 'content-type': 'text/plain' }, body: '{"words":"x"}' });
    assert.equal(plain.status, 415);
    const large = await fetch(`${origin}${PAGE}/deleted`, { method: 'POST', headers: { ...ADMIN, 'content-type': 'application/json' }, body: JSON.stringify({ words: 'x'.repeat(5000) }) });
    assert.equal(large.status, 413);
  });

  test('exports the entries as CSV, the words, the count and the last time in UTC, each value safe to open', async () => {
    searched('=cmd()', NOW - 3600);
    searched('lantern, harbour', NOW);
    searched('lantern, harbour', NOW);
    for (const [headers, separator, language, heading] of [[ADMIN, 'comma', 'en', 'Words,Times searched,Last searched (UTC)'], [EDITOR, 'semicolon', 'sv', 'Ord;Antal sökningar;Senast sökt (UTC)']]) {
      const answer = await fetch(`${origin}${PAGE}.csv?separator=${separator}&language=${language}`, { headers });
      assert.equal(answer.status, 200);
      assert.equal(answer.headers.get('content-type'), 'text/csv; charset=utf-8; header=present');
      assert.equal(answer.headers.get('content-disposition'), 'attachment; filename="searches-without-results.csv"');
      const by = separator === 'comma' ? ',' : ';';
      const lantern = separator === 'comma' ? '"lantern, harbour"' : 'lantern, harbour';
      assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(await answer.arrayBuffer()), `\uFEFF${heading}\r\n${lantern}${by}2${by}2026-10-30 12:00:00\r\n'=cmd()${by}1${by}2026-10-30 11:00:00\r\n`);
    }
    assert.equal((await fetch(`${origin}${PAGE}.csv?separator=tab`, { headers: ADMIN })).status, 400);
  });

  test('on a site in several languages, gives each entry its language, exports it, and deletes an entry by its words and its language', async () => {
    siteLanguages = ['en_GB', 'sv_SE'];
    searched('lantern', NOW - 60, 'sv_SE');
    searched('lantern', NOW - 60, 'sv_SE');
    searched('lantern', NOW - 120, 'en_GB');
    assert.deepEqual((await read()).body.searches.map(({ words, language, count }) => [words, language, count]), [['lantern', 'sv_SE', 2], ['lantern', 'en_GB', 1]]);
    const answer = await fetch(`${origin}${PAGE}.csv?separator=comma&language=sv`, { headers: ADMIN });
    assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(await answer.arrayBuffer()), '\uFEFFOrd,Språk,Antal sökningar,Senast sökt (UTC)\r\nlantern,sv-SE,2,2026-10-30 11:59:00\r\nlantern,en-GB,1,2026-10-30 11:58:00\r\n');
    assert.equal((await remove('lantern')).status, 404, 'the words in no language');
    assert.deepEqual(entries((await remove('lantern', ADMIN, 'sv_SE')).body), [['lantern', 1]]);
    assert.equal((await read()).body.searches[0].language, 'en_GB');
  });

  test('tells a Reviewer, and whoever may not write, nothing', async () => {
    searched('once');
    await read();
    for (const headers of [{}, { authorization: 'token rita' }, { authorization: 'token nobody' }, { authorization: 'not a credential' }]) {
      assert.deepEqual(await read(headers), { status: 401, body: {} }, JSON.stringify(headers));
      assert.equal((await remove('once', headers)).status, 401);
      assert.equal((await fetch(`${origin}${PAGE}.csv?separator=comma`, { headers })).status, 401);
    }
    assert.deepEqual(entries((await read()).body), [['once', 1]]);
  });

  test('answers no other method', async () => {
    for (const [path, method] of [[PAGE, 'POST'], [PAGE, 'DELETE'], [`${PAGE}/deleted`, 'GET'], [`${PAGE}.csv`, 'POST']]) {
      const answer = await fetch(`${origin}${path}`, { method, headers: ADMIN });
      assert.equal(answer.status, 405, `${method} ${path}`);
    }
    assert.equal((await fetch(`${origin}${PAGE}/other`, { headers: ADMIN })).status, 404);
  });
});
