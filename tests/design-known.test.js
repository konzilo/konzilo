// Which saves of a site's design its store counts (ADR 0100), as the command learns it in the project:
// who the Admins are, from the organisation's teams, what the last build took, from its record, and who
// pushed what, from what the builder has learnt and from Forgejo's feed after that.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { knownSaves, learntFrom } from '../src/design/known.js';

const SITE = { forgejo: 'http://forgejo', repository: 'harbour/source' };
const COMMITS = ['c1', 'c2', 'c3', 'c4'].map((sha) => sha.repeat(20));
const OLD = '2026-01-01T08:00:00Z';

let folder;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-design-known-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

// Forgejo as it is asked: the feed's pushes, newest first, each of one commit made on the one before it,
// the teams, and what was asked.
function forgejoOf({ feed = [], teams = {}, purges = null }) {
  const asked = [];
  const answer = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  const names = Object.keys(teams);
  const get = async (address, { headers }) => {
    const { pathname, searchParams } = new URL(address);
    assert.equal(headers.authorization, 'token secret');
    const path = pathname.replace('/api/v1', '').replace('/repos/harbour/source', '');
    asked.push(path);
    if (path === '/orgs/harbour/teams') return answer(searchParams.get('page') > 1 ? [] : names.map((name, id) => ({ id, name })));
    const member = /^\/teams\/(\d+)\/members$/.exec(path);
    if (member) return answer(searchParams.get('page') > 1 ? [] : teams[names[member[1]]].map((login) => ({ login })));
    if (path === '/activities/feeds') return answer(searchParams.get('page') > 1 ? [] : feed.map(([id, login, at]) => ({ id, op_type: 'commit_repo', act_user: { login }, created: OLD, content: JSON.stringify({ HeadCommit: { Sha1: COMMITS[at] }, CompareURL: `x/compare/${COMMITS[at - 1]}...${COMMITS[at]}` }) })).sort((a, b) => b.id - a.id));
    if (path === '/commits') return answer(searchParams.get('page') > 1 ? [] : [{ sha: searchParams.get('sha') }]);
    if (path === '/branches/konzilo-purges') return purges === null ? answer({}, 404) : answer({ commit: { id: 'p1' } });
    if (path === '/raw/purges.json') return answer({ purges: [], pushes: purges });
    return answer({}, 404);
  };
  return { asked, get };
}

test('goes on from what the builder has learnt of who pushed what, and asks the feed for what came after', async () => {
  writeFileSync(join(folder, 'pushers-known.json'), JSON.stringify({ last: 7, commits: { [COMMITS[0]]: 'ada', [COMMITS[1]]: 'ebba' } }));
  const { get, asked } = forgejoOf({ feed: [[6, 'ada', 1], [7, 'ada', 1], [8, 'bo', 2]] });
  const { accountsOf } = learntFrom(folder, { ...SITE, token: 'secret', get, sleep: async () => {} });
  const known = knownSaves({ ...SITE, rolesToken: 'secret', accountsOf, record: () => null, get });
  assert.deepEqual(await known.pushersOf(COMMITS.map((sha) => ({ sha, date: OLD }))), Object.fromEntries(COMMITS.map((sha, at) => [sha, ['ada', 'ebba', 'bo', null][at]])));
  assert.equal(asked.filter((path) => path === '/commits').length, 1, 'the one push the builder had not read');
});

test('reads the whole feed on a site that has made no build, and takes the record of purges\' word over it', async () => {
  const { get } = forgejoOf({ feed: [[1, 'ada', 1], [2, 'konzilo', 2]], purges: { [COMMITS[2]]: { login: 'ebba', name: 'Ebba', at: OLD } } });
  const { accountsOf } = learntFrom(join(folder, 'none'), { ...SITE, token: 'secret', get, sleep: async () => {} });
  const known = knownSaves({ ...SITE, rolesToken: 'secret', accountsOf, record: () => null, get });
  assert.deepEqual(await known.pushersOf([COMMITS[1], COMMITS[2]].map((sha) => ({ sha, date: OLD }))), { [COMMITS[1]]: 'ada', [COMMITS[2]]: 'ebba' });
});

test('counts the instance\'s account and the Admins, and no Reviewer among them, and knows what the last build took', async () => {
  const { get } = forgejoOf({ teams: { admins: ['ada', 'rut'], editors: ['ebba'], reviewers: ['rut'] } });
  const design = { taken: ['a'], settings: 'b' };
  const known = (record, rolesToken = 'secret') => knownSaves({ ...SITE, rolesToken, accountsOf: async () => ({}), record: () => record, get });
  assert.deepEqual(await known(null).admins(), ['konzilo', 'ada']);
  assert.deepEqual(await known(null, null).admins(), ['konzilo']);
  assert.deepEqual([known(null).built(), known({ design }).built(), known({}).built()], [null, design, null]);
});

test('knows a save made here before the feed does', async () => {
  const known = knownSaves({ ...SITE, rolesToken: null, record: () => null, savedBy: (sha) => (sha === COMMITS[0] ? 'ada' : null), accountsOf: async (saves, options) => {
    assert.deepEqual([saves.map(({ sha }) => sha), options], [[COMMITS[1]], { wait: true }]);
    return { [COMMITS[1]]: { account: null } };
  } });
  assert.deepEqual(await known.pushersOf([COMMITS[0], COMMITS[1]].map((sha) => ({ sha, date: OLD }))), { [COMMITS[0]]: 'ada', [COMMITS[1]]: null });
});
