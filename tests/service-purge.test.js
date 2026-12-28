// An Admin's purge of a deleted entry (ADR 0078), in the service's role for editors, against a
// stand-in for Forgejo: only an Admin asks for one, of an entry the *Deleted* page lists; others'
// open forms are run over, their tabs told to reload first, or waited for, while no form may be
// opened; the purge's own program is asked once they are; and every tab is told when it is done.
// A form's revisions name who pushed each save as the record of purges carried it over. The
// entry's addresses go from the counts of addresses not found once it is done (ADR 0040). A passage
// is searched for by the purge's program, for an Admin alone, and purged as an entry is, with what
// the purge changed, or the current files that hold it, told, and nothing of the passage kept.

import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { collectionFor, collectionMark } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';
import { coreVersion } from '../src/archive/version.js';
import { purgeOnRequest } from '../src/purge/program.js';
import { recordFile } from '../src/purge/record.js';
import { saveMessage } from '../src/format/version-save.js';
import { deletableIn } from '../src/service/deleted.js';
import { editorsService } from '../src/service/editors.js';
import { LOG_FILE, notFoundLog } from '../src/service/not-found.js';
import { openStore } from '../src/service/store.js';

const PEOPLE = {
  'token anna': { login: 'anna', full_name: 'Anna Admin', push: true },
  'token ebba': { login: 'ebba', full_name: 'Ebba Editor', push: true },
  'token rut': { login: 'rut', full_name: 'Rut Reviewer', push: false },
};
const SITE = {
  languages: [{ locale: 'en_GB', tag: 'en-GB', main: true }],
  types: { article: { collection: 'articles' } },
  taxonomies: { topics: { collection: 'topics' } },
};
const ARTICLE = 'articles/aaaaaaaaaaaa.md';
const KEPT = 'articles/bbbbbbbbbbbb.md';
const KEPT_FORM = 'articles/bbbbbbbbbbbb';
const TAB_A = 'tab-aaaaaaaa';
const TAB_B = 'tab-bbbbbbbb';
const TAB_C = 'tab-cccccccc';

const C1 = 'c1'.padEnd(40, '0');
const C2 = 'c2'.padEnd(40, '0');
const C3 = 'c3'.padEnd(40, '0');
const [C4, C5, C6] = ['c4', 'c5', 'c6'].map((one) => one.padEnd(40, '0'));
const THROWN = 'articles-coming/cccccccccccc.md';
const WENT_OUT = 'articles-coming/dddddddddddd.md';
// The saves C2 and C3 were before a purge gave them new identities.
const O2 = 'a2'.padEnd(40, '0');
const O3 = 'a3'.padEnd(40, '0');
const push = (id, login, name, at, after, before) => ({ id, op_type: 'commit_repo', act_user: { login, full_name: name }, created: at, content: JSON.stringify({ HeadCommit: { Sha1: after }, CompareURL: `org/source/compare/${before}...${after}` }) });

describe('an Admin\'s purge', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-purge-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), arrayBuffer: async () => new ArrayBuffer(0) });

  // The source: KEPT and ARTICLE made, ARTICLE changed by ebba, then deleted by ebba; or, with
  // `record`, as a purge left it, its record naming who pushed C3 before. With `notFound`, a log of
  // addresses not found, and its counts; with `ended`, how the purge's program said a purge stands
  // before the service started, and with `progress`, how far it had come; with `forget`, how the small pictures are forgotten.
  // With `before`, the saves after the first have the identities they had before a purge, O2 and
  // O3. With `storeFile`, the service's data is kept in that file, as across a restart.
  // With `later`, { commits, feed }, saves after those, as of coming versions. With `shares`, the
  // service keeps share links, in its data, and knows a post's file from a coming version's. `built`:
  // whether the site has been built, by a builder of this version where `builtByThis`. `after`: a service that ran before, as running() gave it, whose
  // folders this one takes over, as where the service starts again.
  const running = async ({ record = null, before: unpurged = false, storeFile = null, clock = { at: Date.parse('2026-11-26T10:00:00Z') }, notFound = false, ended = null, progress = null, forget = null, later = null, shares = false, built = true, builtByThis = true, after: earlier = null } = {}) => {
    const [s2, s3] = unpurged ? [O2, O3] : [C2, C3];
    const commits = [
      { sha: C1, date: '2026-11-01T08:00:00Z', files: { [ARTICLE]: '---\ntitle: The meadow\n---\n', [KEPT]: '---\ntitle: Kept\n---\n' } },
      { sha: s2, date: '2026-11-02T08:00:00Z', files: { [KEPT]: '---\ntitle: Kept, changed\n---\n' } },
      { sha: s3, date: '2026-11-03T08:00:00Z', files: { [ARTICLE]: undefined } },
      ...(later?.commits ?? []),
    ];
    // After a purge, the instance's account pushed every rewritten save anew.
    const feed = record
      ? [push(1, 'konzilo', '', '2026-11-01T09:00:00Z', C1, '0'.repeat(40)), push(4, 'konzilo', '', '2026-11-26T09:00:00Z', C3, 'f'.repeat(40))]
      : [push(1, 'konzilo', '', '2026-11-01T09:00:00Z', C1, '0'.repeat(40)), push(2, 'ebba', 'Ebba Editor', '2026-11-02T08:00:05Z', s2, C1), push(3, 'ebba', 'Ebba Editor', '2026-11-03T08:00:05Z', s3, s2), ...(later?.feed ?? [])];
    const upTo = (sha) => commits.slice(0, commits.findIndex((one) => one.sha === sha) + 1);
    const fileAt = (sha, path) => [...upTo(sha)].reverse().find((one) => Object.hasOwn(one.files, path))?.files[path];
    const head = commits.at(-1).sha;
    const get = async (url, { headers }) => {
      const address = new URL(url);
      const { pathname, searchParams } = address;
      const person = PEOPLE[headers.authorization];
      if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 404);
      if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 1, name: 'admins' }]);
      if (pathname === '/api/v1/teams/1/members') return answerOf([{ login: 'anna' }]);
      if (pathname === '/api/v1/repos/org/source/activities/feeds') return answerOf(Number(searchParams.get('page')) === 1 ? [...feed].reverse() : []);
      if (pathname === '/api/v1/repos/org/source/branches/main') return answerOf({ name: 'main', commit: { id: head } });
      if (pathname === '/api/v1/repos/org/source/branches/konzilo-purges') return record ? answerOf({ name: 'konzilo-purges', commit: { id: 'r1'.padEnd(40, '0') } }) : answerOf({}, 404);
      if (pathname === '/api/v1/repos/org/source/raw/purges.json') return record ? answerOf(recordFile(record)) : answerOf({}, 404);
      if (pathname === '/api/v1/repos/org/source/commits') {
        // The purge's push named a head that is no more, which Forgejo cannot list from.
        if (searchParams.get('not') === 'f'.repeat(40)) return answerOf({ message: 'object not found' }, 500);
        let list = commits.map((one, at) => ({ ...one, parent: commits[at - 1]?.sha })).reverse();
        if (searchParams.has('sha')) list = list.slice(list.findIndex((one) => one.sha === searchParams.get('sha')));
        if (searchParams.has('not')) {
          const until = list.findIndex((one) => one.sha === searchParams.get('not'));
          if (until !== -1) list = list.slice(0, until);
        }
        const path = searchParams.get('path');
        if (path) list = list.filter((one) => Object.hasOwn(one.files, path));
        // Forgejo answers so for a file no commit holds.
        if (path && list.length === 0) return answerOf({ message: 'not found' }, 404);
        if (Number(searchParams.get('page')) > 1) list = [];
        return answerOf(list.map((one) => ({
          sha: one.sha,
          commit: { message: one.message ?? 'A save', committer: { date: one.date } },
          parents: one.parent ? [{ sha: one.parent }] : [],
          files: Object.keys(one.files).map((filename) => ({ filename })),
        })));
      }
      if (pathname.startsWith('/api/v1/repos/org/source/git/commits/')) {
        return commits.some(({ sha }) => sha === pathname.split('/').at(-1)) ? answerOf({}) : answerOf({ message: 'object does not exist' }, 404);
      }
      if (pathname.startsWith('/api/v1/repos/org/source/git/trees/')) {
        const files = {};
        for (const one of upTo(head)) Object.assign(files, one.files);
        return answerOf({ tree: Object.entries(files).filter(([, text]) => text !== undefined).map(([path]) => ({ path, type: 'blob' })), truncated: false });
      }
      if (pathname.startsWith('/api/v1/repos/org/source/raw/')) {
        const text = fileAt(searchParams.get('ref'), decodeURIComponent(pathname.slice('/api/v1/repos/org/source/raw/'.length)));
        return text === undefined ? answerOf({}, 404) : answerOf(text);
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    // What the service shares with the purge's program, which the tests stand in for.
    const control = earlier?.control ?? purgeControl(join(folder, `purge-control-${(count += 1)}`));
    // What it shares with the builder.
    const builds = earlier?.builds ?? buildControl(join(folder, `control-${count}`));
    if (built && !earlier) builds.writeRecord({ at: '2026-11-26T09:00:00Z', outcome: 'published', posts: {} });
    const builderStarted = (at) => {
      builds.noteStart(90_000, coreVersion());
      utimesSync(join(folder, `control-${count}`, 'builder-started'), new Date(at), new Date(at));
    };
    if (!earlier) builderStarted(builtByThis ? '2026-11-26T08:59:00Z' : '2026-11-26T09:59:00Z');
    if (ended) control.writePurgeState(ended);
    if (progress) control.writeProgress(progress);
    let notFoundShown = null;
    if (notFound) {
      const place = join(folder, `not-found-${count}`);
      mkdirSync(join(place, 'log'), { recursive: true });
      mkdirSync(join(place, 'public/current/pages'), { recursive: true });
      const log = notFoundLog({ log: join(place, 'log'), counts: join(place, 'counts.json'), release: join(place, 'public/current'), now: () => Math.floor(clock.at / 1000) });
      notFoundShown = {
        log,
        // A line as the web server writes it.
        asked: (path) => appendFileSync(join(place, 'log', LOG_FILE), `${JSON.stringify({ ts: clock.at / 1000, path })}\n`),
        counts: () => JSON.parse(readFileSync(join(place, 'counts.json'), 'utf8')).addresses,
      };
    }
    const forgotten = [];
    const store = storeFile === null && !shares ? null : openStore(storeFile ?? join(folder, `service-${count}.sqlite`));
    const requests = join(folder, `share-requests-${count}.json`);
    const service = editorsService({
      ...(shares ? { isPost: (path) => /^articles\/.+\.md$/.test(path), site: () => SITE, shares: { previewOrigin: 'http://localhost:4004', siteOrigin: 'http://localhost:4001', releases: join(folder, `share-releases-${count}`), requests } } : {}),
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      rolesToken: 'roles-token',
      pushesToken: 'pushes-token',
      control: builds,
      purgeControl: control,
      store,
      get,
      now: () => new Date(clock.at),
      deletable: () => deletableIn(SITE),
      pictures: { of: async () => ({ status: 404 }), forget: forget ?? (() => forgotten.push(true)) },
      warn: () => {},
      locks: { waitAtMost: 200 },
      revisions: { now: () => new Date(clock.at), sleep: async () => {} },
      purge: { reloadWithin: 20_000, searchWithin: 500, lookEvery: 5 },
      notFound: notFoundShown?.log ?? null,
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, who, { query = {}, body } = {}) => {
      const address = new URL(`${origin}${path}`);
      for (const [name, value] of Object.entries(query)) address.searchParams.set(name, value);
      const answer = await fetch(address, { method, headers: { ...(who ? { authorization: `token ${who}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null };
    };
    return {
      service,
      control,
      builds,
      clock,
      store,
      // The open share links the builder is told of, by their IDs.
      sharesOpen: () => JSON.parse(readFileSync(requests, 'utf8')).map(({ id }) => id),
      forgotten,
      notFound: notFoundShown,
      call,
      purge: (who, body) => call('POST', '/_konzilo/purge', who, { body }),
      search: (who, body) => call('POST', '/_konzilo/purge/search', who, { body }),
      shown: (who) => call('GET', '/_konzilo/purge', who),
      cancel: (who) => call('DELETE', '/_konzilo/purge', who),
      hold: (form, who, tab) => call('PUT', `/_konzilo/locks/${encodeURIComponent(form)}`, who, { query: { tab } }),
      release: (form, who, tab) => call('DELETE', `/_konzilo/locks/${encodeURIComponent(form)}`, who, { query: { tab } }),
      end: (who, tab) => call('DELETE', '/_konzilo/locks', who, { query: { tab } }),
      locks: (who, tab) => call('GET', '/_konzilo/locks', who, { query: { tab } }),
      step: () => service.purgeStep(),
      close: async () => {
        await new Promise((go) => {
          server.closeAllConnections();
          server.close(go);
        });
        store?.close();
      },
    };
  };
  const withService = (options, work) => async () => {
    const one = await running(options);
    try {
      await work(one);
    } finally {
      await one.close();
    }
  };

  test('is for an Admin alone', withService({}, async ({ purge, shown, cancel }) => {
    assert.equal((await shown('ebba')).status, 403);
    assert.equal((await shown('rut')).status, 401);
    assert.equal((await shown(null)).status, 401);
    assert.equal((await purge('ebba', { path: ARTICLE, course: 'anyway' })).status, 403);
    assert.equal((await cancel('ebba')).status, 403);
    const own = await shown('anna');
    assert.equal(own.status, 200);
    assert.deepEqual(own.body, { purge: null, purges: [], open: [], ended: [] });
  }));

  test('purges an entry the Deleted page lists, and no other', withService({}, async ({ purge }) => {
    assert.equal((await purge('anna', { path: KEPT, course: 'anyway' })).status, 404, 'one that is not deleted');
    assert.equal((await purge('anna', { path: 'articles/cccccccccccc.md', course: 'anyway' })).status, 404, 'one the history never held');
    assert.equal((await purge('anna', { path: ARTICLE, course: 'now' })).status, 400);
  }));

  // An update's new version is up once it has built the site, which a purge holds back (ADR 0013).
  test('waits, once the forms it waited for have closed, for an update that has a claim on the builds, tells an Admin and every tab so, and is not given up on meanwhile', withService({}, async ({ purge, shown, hold, release, locks, step, control, builds, clock }) => {
    await hold(KEPT, 'ebba', TAB_B);
    assert.equal((await purge('anna', { path: ARTICLE, course: 'wait' })).body.purge.state, 'waiting');
    const claim = builds.beginUpdate();
    await release(KEPT, 'ebba', TAB_B);
    step();
    const made = [];
    // The purge's program, for as many looks as given.
    const program = async (looks) => {
      let left = looks;
      await purgeOnRequest({ control: builds, purgeControl: control, purge: async ({ path }) => made.push(path), sleep: async () => {
        left -= 1;
      }, going: () => left > 0 });
    };
    await program(3);
    clock.at += 45 * 60_000;
    step();
    const { purge: waits } = (await shown('anna')).body;
    assert.deepEqual([made, waits.state, waits.waitsFor, waits.forms], [[], 'waiting', 'update', []]);
    const told = (await locks('ebba', TAB_B)).body;
    assert.deepEqual(told.purge, { id: waits.id, state: 'waiting', waitsFor: 'update', reload: false });
    assert.deepEqual((await hold(KEPT, 'ebba', TAB_B)).body, { purge: told.purge }, 'and so is one that opens a form');
    claim.release();
    step();
    const goesOn = (await locks('ebba', TAB_B)).body;
    assert.deepEqual([goesOn.purge, goesOn.version > told.version], [{ id: waits.id, state: 'running', reload: false }, true], 'a tab is told as soon as it waits no more');
    await program(1);
    assert.deepEqual(made, [ARTICLE]);
    clock.at += 1000;
    assert.equal('waitsFor' in (await shown('anna')).body.purge, false);
    step();
    assert.equal((await shown('anna')).body.purge.state, 'done');
  }));

  test('is stopped by an Admin while it waits for an update, its request taken back and the forms open, and is then never made', withService({}, async ({ purge, shown, hold, cancel, step, control, builds, service }) => {
    const claim = builds.beginUpdate();
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    step();
    assert.equal((await hold(KEPT, 'ebba', TAB_B)).status, 423);
    assert.deepEqual([(await cancel('ebba')).status, (await cancel('anna')).status], [403, 200]);
    assert.deepEqual([control.purgeRequest(), (await shown('anna')).body.purge.state, service.purging()], [null, 'stopped', false]);
    assert.equal((await hold(KEPT, 'ebba', TAB_B)).status, 200);
    claim.release();
    let left = 2;
    await purgeOnRequest({ control: builds, purgeControl: control, purge: async () => assert.fail('a purge that was stopped'), sleep: async () => {
      left -= 1;
    }, going: () => left > 0 });
    assert.equal((await cancel('anna')).status, 409, 'nothing is left to stop');
  }));

  for (const by of ['backup', 'export']) {
    test(`says that it waits for ${by === 'export' ? 'an export' : 'a backup'} that collects the site's parts, is not given up on meanwhile, and can be stopped`, withService({}, async ({ purge, shown, hold, locks, cancel, step, control, builds, clock }) => {
      const collection = collectionFor(by);
      builds.takeBuilds(collectionMark(collection, clock.at));
      await locks('ebba', TAB_B);
      await purge('anna', { path: ARTICLE, course: 'anyway' });
      let looks = 0;
      const program = () => purgeOnRequest({ control: builds, purgeControl: control, purge: async () => assert.fail('a purge while a collection runs'), now: () => new Date(clock.at), sleep: async () => {
        looks += 1;
      }, going: () => looks < 3 });
      await program();
      clock.at += 45 * 60_000;
      builds.holdBuilds(collectionMark(collection, clock.at));
      step();
      const { purge: waits } = (await shown('anna')).body;
      assert.deepEqual([waits.state, waits.waitsFor, waits.forms], ['waiting', by, []]);
      const told = (await locks('ebba', TAB_B)).body;
      assert.deepEqual(told.purge, { id: waits.id, state: 'waiting', waitsFor: by, reload: false });
      assert.deepEqual((await hold(KEPT, 'ebba', TAB_B)).body, { purge: told.purge });
      assert.equal((await cancel('anna')).status, 200);
      assert.deepEqual([control.purgeRequest(), (await hold(KEPT, 'ebba', TAB_B)).status], [null, 200]);
      looks = 0;
      await program();
    }));
  }

  // Another Admin's dialog shows the purge until it hears how that one ended, whatever is asked for since.
  test('says of a purge that was stopped that it was, also once another is asked for, after one that was done', withService({}, async ({ purge, shown, cancel, locks, step, control }) => {
    const first = (await purge('anna', { path: ARTICLE, course: 'anyway' })).body.purge.id;
    step();
    control.writePurgeState({ id: first, state: 'done', at: '2026-11-26T10:01:00Z' });
    control.takePurgeRequest(first);
    step();
    const second = (await purge('anna', { path: ARTICLE, course: 'anyway' })).body.purge.id;
    await cancel('anna');
    const { purge: last, ended } = (await shown('anna')).body;
    assert.deepEqual([last, ended], [{ id: second, state: 'stopped' }, [{ id: first, state: 'done' }, { id: second, state: 'stopped' }]]);
    assert.deepEqual((await locks('ebba', TAB_B)).body.purge, { id: second, state: 'stopped' });
    const third = (await purge('anna', { path: ARTICLE, course: 'anyway' })).body.purge.id;
    const now = (await shown('anna')).body;
    assert.deepEqual([now.purge.id, now.ended.at(-1)], [third, { id: second, state: 'stopped' }]);
  }));

  test('is told as running, once a collection it waited for has let the builds go', withService({}, async ({ purge, shown, locks, step, builds, clock }) => {
    builds.takeBuilds(collectionMark(collectionFor('export'), clock.at));
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    step();
    const { version } = (await locks('ebba', TAB_B)).body;
    builds.releaseBuilds();
    step();
    const now = (await locks('ebba', TAB_B)).body;
    assert.deepEqual([(await shown('anna')).body.purge.state, now.purge.state, now.version > version], ['running', 'running', true]);
  }));

  // A collection that was stopped is taken over by the purge's program as soon as it looks.
  test('does not wait for a collection that was stopped, whose mark nothing renews', withService({}, async ({ purge, shown, builds, clock }) => {
    builds.takeBuilds(collectionMark(collectionFor('backup'), clock.at - 5 * 60_000));
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    assert.equal((await shown('anna')).body.purge.state, 'running');
  }));

  // The purge holds the builds then, so that it is the update that waits (ADR 0013).
  test('says that it waits for a build that runs, not for an update that claims the builds after it held them, and can be stopped until the build has ended', withService({}, async ({ purge, shown, cancel, step, control, builds }) => {
    builds.building(true);
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    let looks = 0;
    let claim;
    const seen = [];
    const program = (work) => purgeOnRequest({ control: builds, purgeControl: control, purge: work, going: () => looks < 4, sleep: async () => {
      looks += 1;
      if (looks === 1) claim = builds.beginUpdate();
      if (looks !== 2) return;
      step();
      seen.push((await shown('anna')).body.purge, (await cancel('anna')).status);
    } });
    await program(async () => assert.fail('a purge that was stopped'));
    assert.deepEqual([seen[0].state, seen[0].waitsFor, seen[1]], ['waiting', 'build', 200]);
    assert.equal(builds.buildsHeld(), false, 'the builds go on once it is stopped');
    claim.release();
    builds.building(false);
  }));

  test('says that it waits for a build where the site has not been built yet, and can be stopped', withService({ built: false }, async ({ purge, shown, cancel }) => {
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const { purge: waits } = (await shown('anna')).body;
    assert.deepEqual([waits.state, waits.waitsFor, (await cancel('anna')).status], ['waiting', 'build', 200]);
  }));

  test('is told as running, and is not stopped, once its program has taken it up, whatever then claims the builds', withService({}, async ({ purge, shown, cancel, step, control, builds }) => {
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const seen = [];
    let made = false;
    await purgeOnRequest({ control: builds, purgeControl: control, sleep: async () => {}, going: () => !made, purge: async () => {
      const claim = builds.beginUpdate();
      step();
      seen.push((await shown('anna')).body.purge, (await cancel('anna')).status);
      claim.release();
      made = true;
      return {};
    } });
    assert.deepEqual([seen[0].state, 'waitsFor' in seen[0], seen[1]], ['running', false, 409]);
    step();
    assert.equal((await shown('anna')).body.purge.state, 'done');
  }));

  test('purges a deleted coming version as an entry of its own kind, and by itself none that went out', withService({ later: {
    commits: [
      { sha: C4, date: '2026-11-04T08:00:00Z', files: { [THROWN]: '---\ntitle: Thrown away\nversionOf: bbbbbbbbbbbb\n---\n', [WENT_OUT]: '---\ntitle: Kept, renewed\nversionOf: bbbbbbbbbbbb\nstatus: published\n---\n' } },
      { sha: C5, date: '2026-11-05T08:00:00Z', message: saveMessage({ brought: [{ post: KEPT, version: WENT_OUT, out: '2026-11-05T07:59:00.000Z', by: 'ebba' }] }), files: { [KEPT]: '---\ntitle: Kept, renewed\nstatus: published\n---\n', [WENT_OUT]: undefined } },
      { sha: C6, date: '2026-11-06T08:00:00Z', files: { [THROWN]: undefined } },
    ],
    feed: [push(4, 'ebba', 'Ebba Editor', '2026-11-04T08:00:05Z', C4, C3), push(5, 'version-writer', 'version-writer', '2026-11-05T08:00:05Z', C5, C4), push(6, 'ebba', 'Ebba Editor', '2026-11-06T08:00:05Z', C6, C5)],
  } }, async ({ purge, control }) => {
    assert.equal((await purge('anna', { path: WENT_OUT, course: 'anyway' })).status, 404, 'one that went out is no deleted entry');
    assert.equal((await purge('anna', { path: THROWN, course: 'anyway' })).status, 202);
    const { path, collection, kind } = control.purgeRequest();
    assert.deepEqual({ path, collection, kind }, { path: THROWN, collection: 'articles-coming', kind: 'version' });
  }));

  // A purged post's share links go (ADR 0032), and so do a purged coming version's, and those of a
  // purged post's coming versions, which name it (ADR 0098).
  test('once it is done, deletes the share links of a purged coming version, and with a purged post\'s own those of its coming versions, and no other', withService({ shares: true, later: {
    commits: [
      { sha: C4, date: '2026-11-04T08:00:00Z', files: { [THROWN]: '---\ntitle: Thrown away\nversionOf: bbbbbbbbbbbb\n---\n' } },
      { sha: C5, date: '2026-11-05T08:00:00Z', files: { [THROWN]: undefined } },
    ],
    feed: [push(4, 'ebba', 'Ebba Editor', '2026-11-04T08:00:05Z', C4, C3), push(5, 'ebba', 'Ebba Editor', '2026-11-05T08:00:05Z', C5, C4)],
  } }, async ({ purge, control, step, store, sharesOpen }) => {
    const insert = store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at, version_of) VALUES (?, 'open', ?, ?, ?, 'ebba', '2026-11-25T10:00:00.000Z', ?, ?)");
    const link = (id, post, path, versionOf, ends = '2026-11-28T10:00:00.000Z') => insert.run(id.repeat(22), post, path, Buffer.from(id), ends, versionOf);
    // The deleted coming version's, ended when its file left the source.
    link('A', 'cccccccccccc', THROWN, 'bbbbbbbbbbbb', '2026-11-05T08:01:00.000Z');
    // The deleted post's own, and that of a coming version that went with it.
    link('B', 'aaaaaaaaaaaa', ARTICLE, null, '2026-11-03T08:01:00.000Z');
    link('C', 'eeeeeeeeeeee', 'articles-coming/eeeeeeeeeeee.md', 'aaaaaaaaaaaa', '2026-11-03T08:01:00.000Z');
    // Those of the post that stands, and of another coming version of it.
    link('D', 'bbbbbbbbbbbb', KEPT, null);
    link('E', 'ffffffffffff', 'articles-coming/ffffffffffff.md', 'bbbbbbbbbbbb');
    const kept = () => store.prepare('SELECT id FROM share_link ORDER BY id').all().map(({ id }) => id[0]).join('');
    const purged = async (path) => {
      assert.equal((await purge('anna', { path, course: 'anyway' })).status, 202);
      control.writePurgeState({ id: control.purgeRequest().id, state: 'done', at: '2026-11-26T10:00:30Z' });
      await step();
    };

    await purged(THROWN);
    assert.equal(kept(), 'BCDE', 'a coming version\'s, by its own ID');
    await purged(ARTICLE);
    assert.equal(kept(), 'DE', 'a post\'s, and those of the coming versions that named it');
    assert.deepEqual(sharesOpen(), ['D'.repeat(22), 'E'.repeat(22)], 'and the builder is told which are open still');
  }));

  test('with no form open, asks the purge\'s program at once, keeps every form shut while it runs, and tells every tab once it is done', withService({}, async ({ service, purge, control, step, hold, locks, shown, forgotten }) => {
    assert.equal(service.purging(), false);
    const asked = await purge('anna', { path: ARTICLE, course: 'anyway' });
    assert.equal(asked.status, 202);
    assert.equal(service.purging(), true, 'which the feed reader saves nothing while');
    assert.equal(asked.body.purge.state, 'running');
    const request = control.purgeRequest();
    assert.deepEqual({ ...request, id: undefined }, { id: undefined, path: ARTICLE, collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna Admin' }, at: '2026-11-26T10:00:00.000Z' });
    assert.equal((await purge('anna', { path: ARTICLE, course: 'anyway' })).status, 409, 'one purge at a time');

    const refused = await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B);
    assert.equal(refused.status, 423, 'no form opens while it runs');
    assert.equal(refused.body.purge.state, 'running');
    assert.equal((await locks('ebba', TAB_B)).body.purge.state, 'running');

    control.writePurgeState({ id: request.id, state: 'done', at: '2026-11-26T10:00:30Z' });
    await step();
    const told = await locks('ebba', TAB_B);
    assert.deepEqual(told.body.purge, { id: request.id, state: 'done' }, 'every tab is told, and reloads');
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200, 'forms open again');
    assert.equal(service.purging(), false);
    assert.equal(forgotten.length, 1, 'the small pictures of what may be gone are forgotten');
    assert.deepEqual((await shown('anna')).body.purge, { id: request.id, state: 'done' });
  }));

  test('run anyway: tells each tab with a form open to reload, and purges once they have, or after a while', withService({}, async ({ purge, control, step, hold, locks, end, clock }) => {
    await hold(KEPT.replace(/\.md$/, ''), 'ebba', TAB_B);
    await hold('articles/dddddddddddd', 'anna', TAB_C);
    const asked = await purge('anna', { path: ARTICLE, course: 'anyway' });
    assert.equal(asked.body.purge.state, 'warning');
    assert.equal((await locks('ebba', TAB_B)).body.purge.reload, true, 'the tab with a form open reloads');
    assert.equal((await locks('anna', TAB_A)).body.purge.reload, false, 'a tab with none does not');
    assert.equal((await hold('articles/eeeeeeeeeeee', 'anna', TAB_A)).status, 423);
    await step();
    assert.equal(control.purgeRequest(), null, 'not while a form is open');
    await end('ebba', TAB_B);
    await step();
    assert.equal(control.purgeRequest(), null, 'nor while another is');
    clock.at += 20_000;
    await step();
    assert.equal(control.purgeRequest()?.path, ARTICLE, 'a tab that does not reload is not waited for long');
    assert.deepEqual((await locks('anna', TAB_A)).body.locks, [], 'and its form is let go');
  }));

  test('wait: keeps every form shut until the last one open closes, then purges, and an Admin may stop waiting', withService({}, async ({ purge, control, step, hold, release, locks, cancel, shown }) => {
    await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B);
    assert.deepEqual((await shown('anna')).body.open, [{ form: 'articles/bbbbbbbbbbbb', name: 'Ebba Editor', since: '2026-11-26T10:00:00.000Z' }], 'an Admin sees who has which form open before choosing');
    const asked = await purge('anna', { path: ARTICLE, course: 'wait' });
    assert.equal(asked.body.purge.state, 'waiting');
    assert.deepEqual(asked.body.purge.forms, [{ form: 'articles/bbbbbbbbbbbb', name: 'Ebba Editor', since: '2026-11-26T10:00:00.000Z' }]);
    assert.equal((await locks('ebba', TAB_B)).body.purge.reload, false, 'a tab waited for is not told to reload');
    assert.equal((await hold('articles/cccccccccccc', 'ebba', TAB_C)).status, 423, 'nobody may open a form');
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200, 'the form that is open stays so');
    assert.equal((await cancel('anna')).status, 200);
    assert.equal((await shown('anna')).body.purge.state, 'stopped');
    assert.equal((await hold('articles/cccccccccccc', 'ebba', TAB_C)).status, 200, 'forms open again once it is stopped');
    await release('articles/cccccccccccc', 'ebba', TAB_C);

    await purge('anna', { path: ARTICLE, course: 'wait' });
    await step();
    assert.equal(control.purgeRequest(), null);
    await release('articles/bbbbbbbbbbbb', 'ebba', TAB_B);
    await step();
    assert.equal(control.purgeRequest()?.path, ARTICLE);
    control.takeUpPurge();
    assert.equal((await cancel('anna')).status, 409, 'a purge its program has taken up is not stopped');
    assert.equal((await hold('articles/cccccccccccc', 'ebba', TAB_C)).status, 423);
  }));

  // An update starts the service again, whether it passes or is undone (ADR 0013).
  const startedAgain = async (first, { later = 0 } = {}, work) => {
    await first.close();
    first.clock.at += later;
    const second = await running({ after: first, clock: first.clock });
    try {
      await work(second);
    } finally {
      await second.close();
    }
  };

  test('goes on waiting for the forms it waited for once the service starts again, whose tabs keep them, and then runs', async () => {
    const first = await running();
    await first.hold(KEPT_FORM, 'ebba', TAB_B);
    const { id } = (await first.purge('anna', { path: ARTICLE, course: 'wait' })).body.purge;
    await startedAgain(first, { later: 60_000 }, async ({ shown, hold, release, locks, step, control }) => {
      step();
      const { purge: waits } = (await shown('anna')).body;
      assert.deepEqual(waits, { id, state: 'waiting', path: ARTICLE, forms: [{ form: KEPT_FORM, name: 'Ebba Editor', since: '2026-11-26T10:00:00.000Z' }] });
      assert.deepEqual((await locks('ebba', TAB_B)).body.locks.map(({ form, mine }) => ({ form, mine })), [{ form: KEPT_FORM, mine: true }], 'what is not saved in it can be');
      assert.equal((await hold(KEPT_FORM, 'ebba', TAB_B)).status, 200);
      assert.equal((await hold('articles/cccccccccccc', 'ebba', TAB_C)).status, 423);
      await release(KEPT_FORM, 'ebba', TAB_B);
      step();
      assert.deepEqual(control.purgeRequest(), { id, path: ARTICLE, collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna Admin' }, at: '2026-11-26T10:00:00.000Z' });
      assert.equal(control.waitingPurge(), null);
    });
  });

  // Until then an update may bring back a version that knows of no purge written down, and would leave
  // the passage where nobody looks.
  test('is written down only once a builder of this version has built the site, and waits all the same until then', async () => {
    let id;
    const first = await running({ builtByThis: false });
    const said = {};
    try {
      await first.hold(KEPT_FORM, 'ebba', TAB_B);
      ({ id } = (await first.purge('anna', { passage: 'Ebba Svensson', course: 'wait' })).body.purge);
      first.step();
      said.before = first.control.waitingPurge();
      said.state = (await first.shown('anna')).body.purge.state;
      first.builds.writeRecord({ at: '2026-11-26T10:00:30Z', outcome: 'published', posts: {} });
      first.step();
      said.after = first.control.waitingPurge();
    } finally {
      await startedAgain(first, {}, async ({ shown }) => {
        said.again = (await shown('anna')).body.purge?.id;
      });
    }
    assert.deepEqual([said.before, said.state], [null, 'waiting']);
    const { held, ...rest } = said.after;
    assert.deepEqual(rest, { id, passage: 'Ebba Svensson', by: { login: 'anna', name: 'Anna Admin' }, at: '2026-11-26T10:00:00.000Z', course: 'wait' });
    assert.deepEqual(held.map(({ form }) => form), [KEPT_FORM]);
    assert.equal(said.again, id);
  });

  test('runs once a tab it waited for has not come back after the service started again, and is of a passage as it was asked for', async () => {
    const first = await running();
    await first.hold(KEPT_FORM, 'ebba', TAB_B);
    await first.purge('anna', { passage: 'Ebba Svensson', course: 'wait' });
    await startedAgain(first, {}, async ({ service, step, control, clock }) => {
      service.sweepLocks();
      step();
      assert.equal(control.purgeRequest(), null);
      clock.at += 91_000;
      service.sweepLocks();
      step();
      assert.equal(control.purgeRequest().passage, 'Ebba Svensson');
    });
  });

  test('can be stopped after the service started again, and is then not taken up by a later start', async () => {
    const first = await running();
    await first.hold(KEPT_FORM, 'ebba', TAB_B);
    await first.purge('anna', { path: ARTICLE, course: 'wait' });
    await startedAgain(first, {}, async (second) => {
      assert.equal((await second.cancel('anna')).status, 200);
      assert.equal((await second.hold('articles/cccccccccccc', 'ebba', TAB_C)).status, 200);
      await startedAgain(second, {}, async ({ service }) => assert.equal(service.purging(), false));
    });
  });

  // One an earlier release passed over, which keeps no such purge, is found by a later one.
  test('is not taken up where it was asked for more than a day before the service starts again, and is told as one that never began', async () => {
    const first = await running();
    await first.hold(KEPT_FORM, 'ebba', TAB_B);
    const { id } = (await first.purge('anna', { path: ARTICLE, course: 'wait' })).body.purge;
    await startedAgain(first, { later: 25 * 60 * 60_000 }, async ({ service, control, shown }) => {
      assert.deepEqual([service.purging(), control.waitingPurge()], [false, null]);
      assert.deepEqual((await shown('anna')).body.ended, [{ id, state: 'failed', reason: 'not-begun' }]);
    });
  });

  test('takes the entry\'s addresses out of the counts of addresses not found once it is done, with and without their last slash, and keeps them no longer', withService({ notFound: true }, async ({ purge, control, step, notFound }) => {
    for (const path of ['/the-meadow/', '/the-meadow', '/old-meadow/', '/kept/']) notFound.asked(path);
    notFound.log.fold();
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const { id } = control.purgeRequest();
    notFound.asked('/the-meadow/');
    control.writePurgeState({ id, state: 'done', at: '2026-11-26T10:00:30Z', addresses: ['/the-meadow', '/old-meadow'] });
    await step();
    assert.deepEqual(Object.keys(notFound.counts()), ['/kept/']);
    notFound.log.fold();
    assert.deepEqual(Object.keys(notFound.counts()), ['/kept/'], 'nor is what was asked for before it ended counted at the next fold');
    assert.deepEqual(control.purgeState(), { id, state: 'done', at: '2026-11-26T10:00:30Z', forgotten: true }, 'and what its program said names them no longer');
  }));

  test('takes them out at its first step where the purge ended while the service was stopped', withService({ notFound: true, ended: { id: 'p1', state: 'done', at: '2026-11-26T09:59:00Z', addresses: ['/the-meadow'] } }, async ({ control, step, notFound, shown, locks }) => {
    for (const path of ['/the-meadow/', '/kept/']) notFound.asked(path);
    await step();
    assert.deepEqual(Object.keys(notFound.counts()), ['/kept/']);
    assert.deepEqual(control.purgeState(), { id: 'p1', state: 'done', at: '2026-11-26T09:59:00Z', forgotten: true });
    const { purge, ended } = (await shown('anna')).body;
    assert.deepEqual([purge, ended], [{ id: 'p1', state: 'done' }, [{ id: 'p1', state: 'done' }]], 'the dialog that shows it hears that it is done');
    assert.deepEqual((await locks('ebba', TAB_B)).body.purge, { id: 'p1', state: 'done' }, 'and so does each tab that saw it');
  }));

  test('keeps the forms shut while its program says the purge is unfinished, and asks the program to finish it when an Admin says so', withService({}, async ({ purge, control, step, hold, locks, shown, cancel, forgotten }) => {
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const { id } = control.purgeRequest();
    control.takePurgeRequest(id);
    control.writePurgeState({ id, state: 'unfinished', at: '2026-11-26T10:00:30Z' });
    await step();
    assert.deepEqual((await shown('anna')).body.purge, { id, state: 'unfinished', path: ARTICLE, forms: [] });
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 423, 'no form opens on a history half rewritten');
    assert.equal((await locks('ebba', TAB_B)).body.purge.state, 'unfinished');
    assert.equal((await cancel('anna')).status, 409, 'it cannot be stopped');
    assert.equal((await purge('anna', { path: ARTICLE, course: 'anyway' })).status, 409, 'nor another made');
    assert.equal(forgotten.length, 0);

    assert.equal((await purge('ebba', { finish: true })).status, 403);
    const finishing = await purge('anna', { finish: true });
    assert.equal(finishing.status, 202);
    assert.equal(finishing.body.purge.state, 'running');
    assert.deepEqual(control.purgeRequest(), { id, finish: true }, 'by its name alone');
    control.writeProgress({ id, request: { id, path: ARTICLE, collection: 'articles', kind: 'post' }, steps: ['planned', 'source'] });
    assert.equal((await cancel('anna')).status, 409, 'nor can its finishing be');
    assert.deepEqual(control.purgeRequest(), { id, finish: true });
    control.writePurgeState({ id, state: 'done', at: '2026-11-26T10:01:00Z' });
    await step();
    assert.deepEqual((await locks('ebba', TAB_B)).body.purge, { id, state: 'done' }, 'every tab that saw it reloads');
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);
    assert.equal(forgotten.length, 1);
    assert.equal((await purge('anna', { finish: true })).status, 409, 'nothing is left to finish');
  }));

  test('keeps the forms shut as it starts where it is not known whether a purge had pushed the source', withService({ progress: { id: 'p1', request: { id: 'p1', path: ARTICLE, collection: 'articles', kind: 'post' }, steps: ['planned'], lifting: { rule: null } } }, async ({ shown }) => {
    assert.deepEqual((await shown('anna')).body.purge, { id: 'p1', state: 'unfinished', path: ARTICLE, forms: [] });
  }));

  test('keeps the forms shut as it starts where a purge is unfinished', withService({ progress: { id: 'p1', request: { id: 'p1', path: ARTICLE, collection: 'articles', kind: 'post' }, steps: ['planned', 'source'] } }, async ({ hold, shown }) => {
    assert.deepEqual((await shown('anna')).body.purge, { id: 'p1', state: 'unfinished', path: ARTICLE, forms: [] });
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 423);
  }));

  test('gives up on a purge its program says nothing of in half an hour, taking its request back, and forgets what it took once it is done after all', withService({ notFound: true }, async ({ purge, control, step, hold, shown, clock, notFound, forgotten }) => {
    notFound.asked('/the-meadow/');
    notFound.log.fold();
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const { id } = control.takeUpPurge();
    clock.at += 30 * 60_000;
    await step();
    assert.deepEqual((await shown('anna')).body.purge, { id, state: 'failed', reason: 'unanswered' });
    assert.equal(control.purgeRequest(), null, 'its request goes, so that the program does not make it with the forms open');
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);

    control.writePurgeState({ id, state: 'done', at: '2026-11-26T10:31:00Z', addresses: ['/the-meadow'] });
    await step();
    assert.deepEqual(Object.keys(notFound.counts()), [], 'its addresses go all the same');
    assert.equal(forgotten.length, 1, 'and the small pictures');
    assert.deepEqual((await shown('anna')).body.purge, { id, state: 'done' }, 'and an Admin is told');
  }));

  // A purge given up on, which its program had taken up and goes on with, as on a large site.
  const givenUp = async ({ purge, control, step, clock }) => {
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const request = control.takeUpPurge();
    control.writeProgress({ id: request.id, request, steps: ['planned'] });
    control.writePurgeState({ id: request.id, state: 'running', at: '2026-11-26T10:00:01Z' });
    step();
    clock.at += 30 * 60_000;
    step();
    return request;
  };

  test('tells one it gave up on as it ended after all, refused among them, to every tab too, and asks for no other until then', withService({}, async (one) => {
    const { purge, control, step, shown, locks } = one;
    const { id } = await givenUp(one);
    assert.deepEqual((await locks('ebba', TAB_B)).body.purge, { id, state: 'failed' });
    assert.equal((await purge('anna', { path: ARTICLE, course: 'anyway' })).status, 409, 'its program is still at it');
    const { version } = (await locks('ebba', TAB_B)).body;
    control.writePurgeState({ id, state: 'failed', reason: 'not-deleted', at: '2026-11-26T10:31:00Z' });
    step();
    assert.deepEqual((await shown('anna')).body.ended, [{ id, state: 'failed', reason: 'not-deleted' }]);
    assert.notEqual((await locks('ebba', TAB_B)).body.version, version, 'the tabs that wait for news are told');
    assert.equal((await purge('anna', { path: ARTICLE, course: 'anyway' })).status, 202);
  }));

  test('tells one it gave up on as it ended, by its ID, also once the service has started again and another has been stopped', async () => {
    const first = await running();
    const { id } = await givenUp(first);
    await startedAgain(first, {}, async ({ control, step, shown, purge, cancel }) => {
      step();
      control.writePurgeState({ id, state: 'done', at: '2026-11-26T10:31:00Z' });
      step();
      assert.deepEqual((await shown('anna')).body.ended, [{ id, state: 'done' }]);
      const { id: second } = (await purge('anna', { path: ARTICLE, course: 'anyway' })).body.purge;
      await cancel('anna');
      step();
      assert.deepEqual((await shown('anna')).body.ended, [{ id, state: 'done' }, { id: second, state: 'stopped' }], 'and once');
    });
  });

  test('shuts the forms again, unfinished, where one it gave up on pushed the source since', withService({}, async (one) => {
    const { purge, control, step, hold, shown } = one;
    const request = await givenUp(one);
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);
    control.writeProgress({ id: request.id, request, steps: ['planned', 'source'] });
    control.writePurgeState({ id: request.id, state: 'unfinished', at: '2026-11-26T10:31:00Z' });
    step();
    assert.deepEqual((await shown('anna')).body.purge, { id: request.id, state: 'unfinished', path: ARTICLE, forms: [] });
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 423, 'a form that was open too, as its save would go to a history half rewritten');
    assert.equal((await purge('anna', { finish: true })).status, 202);
    step();
    assert.equal((await shown('anna')).body.purge.state, 'running', 'before its program has taken that up too');
    control.writePurgeState({ id: request.id, state: 'done', at: '2026-11-26T10:32:00Z' });
    control.takeProgress(request.id);
    step();
    assert.deepEqual((await shown('anna')).body.purge, { id: request.id, state: 'done' });
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);
  }));

  test('deletes the share links of a post it gave up on purging, once that is done after all', withService({ shares: true }, async (one) => {
    const { control, step, store } = one;
    store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at) VALUES ('A', 'open', 'aaaaaaaaaaaa', ?, ?, 'ebba', '2026-11-25T10:00:00.000Z', '2026-11-28T10:00:00.000Z')").run(ARTICLE, Buffer.from('A'));
    const { id } = await givenUp(one);
    const links = () => store.prepare('SELECT id FROM share_link').all().length;
    assert.equal(links(), 1);
    control.writePurgeState({ id, state: 'done', at: '2026-11-26T10:31:00Z', entry: { path: ARTICLE, collection: 'articles', kind: 'post' } });
    step();
    assert.equal(links(), 0);
    assert.deepEqual(control.purgeState(), { id, state: 'done', at: '2026-11-26T10:31:00Z', forgotten: true }, 'and what it was is kept no longer');
  }));

  test('says of one its program never took up in half an hour that it never began, and takes its request back', withService({}, async ({ purge, control, step, hold, shown, clock }) => {
    const { id } = (await purge('anna', { path: ARTICLE, course: 'anyway' })).body.purge;
    clock.at += 30 * 60_000;
    step();
    assert.deepEqual((await shown('anna')).body.purge, { id, state: 'failed', reason: 'not-begun' });
    assert.equal(control.purgeRequest(), null);
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);
  }));

  test('keeps the forms shut, unfinished, where its program says nothing in half an hour after it pushed the source', withService({}, async ({ purge, control, step, hold, shown, clock }) => {
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const request = control.purgeRequest();
    control.writeProgress({ id: request.id, request, steps: ['planned', 'source'] });
    clock.at += 30 * 60_000;
    await step();
    assert.equal((await shown('anna')).body.purge.state, 'unfinished');
    assert.equal(control.purgeRequest(), null);
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 423);
  }));

  test('says a purge that failed, and opens the forms again', withService({}, async ({ purge, control, step, hold, shown }) => {
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    const { id } = control.purgeRequest();
    control.writePurgeState({ id, state: 'failed', reason: 'broke', at: '2026-11-26T10:00:30Z' });
    await step();
    assert.deepEqual((await shown('anna')).body.purge, { id, state: 'failed', reason: 'broke' });
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);
  }));

  test('names who pushed each save as the record of purges carried it over, not the purge\'s push', withService({
    record: {
      purges: [{ at: '2026-11-26T09:00:00Z', by: { login: 'anna', name: 'Anna Admin' } }],
      pushes: { [C2]: { login: 'ebba', name: 'Ebba Editor', at: '2026-11-02T08:00:05Z' }, [C3]: null },
    },
  }, async ({ call, shown }) => {
    const { status, body } = await call('GET', '/_konzilo/revisions', 'ebba', { query: { path: KEPT } });
    assert.equal(status, 200);
    assert.deepEqual(body.revisions.map(({ commit, account, moment }) => [commit, account?.login ?? null, moment]), [
      [C2, 'ebba', '2026-11-02T08:00:05Z'],
      [C1, 'konzilo', '2026-11-01T09:00:00Z'],
    ]);
    assert.deepEqual((await call('GET', '/_konzilo/revisions', 'ebba', { query: { path: 'articles/cccccccccccc.md' } })).body, { revisions: [], more: false }, 'a file purged has no revisions');
    const deleted = await call('GET', '/_konzilo/deleted', 'ebba');
    assert.deepEqual(deleted.body.deleted.map(({ path, account, moment }) => [path, account, moment]), [[ARTICLE, null, '2026-11-03T08:00:00Z']], 'a save Forgejo had no record of the account of before');
    assert.deepEqual((await shown('anna')).body.purges, [{ at: '2026-11-26T09:00:00Z', by: { login: 'anna', name: 'Anna Admin' } }], 'an Admin sees who purged and when');
  }));

  test('keeps the account of each save a purge rewrote, from the record of purges and else from what it kept before', async () => {
    const storeFile = join(folder, 'purged.sqlite');
    const before = await running({ before: true, storeFile });
    try {
      const { body } = await before.call('GET', '/_konzilo/revisions', 'ebba', { query: { path: KEPT } });
      assert.deepEqual(body.revisions.map(({ commit, account }) => [commit, account?.login ?? null]), [[O2, 'ebba'], [C1, 'konzilo']]);
      await before.purge('anna', { path: ARTICLE, course: 'anyway' });
      const { id } = before.control.purgeRequest();
      // The purge's program says which saves it gave new identities, and which went.
      before.control.writePurgeState({ id, state: 'done', renamed: { [O2]: C2, [O3]: C3 }, at: '2026-11-26T10:00:30Z' });
      await before.step();
    } finally {
      await before.close();
    }
    // The record of purges names no account of either, as of an account Forgejo no longer had
    // when the purge read its feed.
    const after = await running({ storeFile, record: { purges: [{ at: '2026-11-26T09:00:00Z', by: { login: 'anna', name: 'Anna Admin' } }], pushes: { [C2]: null, [C3]: { login: 'rut', name: 'Rut Reviewer', at: '2026-11-03T08:00:06Z' } } } });
    try {
      const { body } = await after.call('GET', '/_konzilo/revisions', 'ebba', { query: { path: KEPT } });
      assert.deepEqual(body.revisions.map(({ commit, account, moment }) => [commit, account?.login ?? null, moment]), [
        [C2, 'ebba', '2026-11-02T08:00:05Z'],
        [C1, 'konzilo', '2026-11-01T09:00:00Z'],
      ], 'what was kept of a save before stands over a record that names no account');
      const deleted = await after.call('GET', '/_konzilo/deleted', 'ebba');
      assert.deepEqual(deleted.body.deleted.map(({ path, account }) => [path, account?.login ?? null]), [[ARTICLE, 'rut']], 'the record of purges stands over the purge\'s own push');
    } finally {
      await after.close();
    }
  });

  test('carries an Admin\'s yes to a data source\'s run over to the new identity a purge gave its commit, and takes back one whose commit went', withService({}, async ({ purge, control, builds, step }) => {
    const row = { posts: [], rows: { 'share-price': ['k'] } };
    const yesFor = (commit) => {
      const id = builds.grant('exchange', row);
      if (commit !== null) builds.grantCommitted('exchange', id, commit);
      return id;
    };
    const [moved, went, stays, unknown] = [O2, O3, C1, null].map(yesFor);
    await purge('anna', { path: ARTICLE, course: 'anyway' });
    control.writePurgeState({ id: control.purgeRequest().id, state: 'done', renamed: { [O2]: C2, [O3]: null }, at: '2026-11-26T10:00:30Z' });
    await step();
    const held = Object.fromEntries(builds.grants().map(({ id, commit, posts, rows }) => [id, { commit, posts, rows }]));
    assert.deepEqual(held, { [moved]: { commit: C2, ...row }, [stays]: { commit: C1, ...row }, [unknown]: { commit: null, ...row } });
    assert.ok(!Object.hasOwn(held, went));
  }));

  // The purge's program, as it answers the next search the service asks it for.
  const program = (control, answer) => (async () => {
    for (let looked = 0; looked < 400; looked += 1) {
      const request = control.searchRequest();
      if (request) {
        control.takeSearchRequest();
        control.answerSearch({ id: request.id, ...answer });
        return request;
      }
      await new Promise((go) => setTimeout(go, 5));
    }
    return null;
  })();
  const FOUND = { files: [{ path: KEPT, current: true, revisions: [], more: 0 }], messages: [], counted: { files: 1, revisions: 1, messages: 0 } };

  test('searches for a passage by the purge\'s program, for an Admin alone, and keeps nothing of it', withService({}, async ({ search, control }) => {
    assert.equal((await search('ebba', { passage: 'Ebba Svensson' })).status, 403);
    assert.equal((await search(null, { passage: 'Ebba Svensson' })).status, 401);
    assert.equal((await search('anna', { passage: 'ab' })).status, 400, 'too short');
    assert.equal(control.searchRequest(), null, 'nothing is asked of a refused one');

    const asked = program(control, { found: FOUND });
    const answer = await search('anna', { passage: '  Ebba   Svensson ' });
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, { found: FOUND });
    assert.equal((await asked).passage, 'Ebba Svensson');
    assert.equal(control.searchAnswer(), null, 'the answer is taken once read');

    program(control, { failed: true });
    assert.equal((await search('anna', { passage: 'Ebba Svensson' })).status, 502);
    const late = await search('anna', { passage: 'Ebba Svensson' });
    assert.equal(late.status, 503, 'a program that does not answer in time');
    assert.equal(control.searchRequest(), null, 'and its request is taken back');
  }));

  test('purges a passage as it does an entry, and tells an Admin what it changed, with nothing of the passage', withService({}, async ({ purge, control, step, shown, locks }) => {
    assert.equal((await purge('ebba', { passage: 'Ebba Svensson', course: 'anyway' })).status, 403);
    assert.equal((await purge('anna', { passage: 'ab', course: 'anyway' })).status, 400);
    assert.equal((await purge('anna', { passage: 'Ebba Svensson', path: ARTICLE, course: 'anyway' })).status, 400, 'a passage or an entry, not both');
    const asked = await purge('anna', { passage: ' Ebba  Svensson ', course: 'anyway' });
    assert.equal(asked.status, 202);
    assert.deepEqual(asked.body.purge, { id: asked.body.purge.id, state: 'running', passage: true, forms: [] });
    const request = control.purgeRequest();
    assert.deepEqual({ ...request, id: undefined }, { id: undefined, passage: 'Ebba Svensson', by: { login: 'anna', name: 'Anna Admin' }, at: '2026-11-26T10:00:00.000Z' });
    assert.doesNotMatch(JSON.stringify((await shown('anna')).body), /Svensson/);
    assert.doesNotMatch(JSON.stringify((await locks('ebba', TAB_B)).body), /Svensson/);

    control.writePurgeState({ id: request.id, state: 'done', changed: { files: 2, revisions: 5, messages: 1 }, at: '2026-11-26T10:00:30Z' });
    await step();
    assert.deepEqual((await shown('anna')).body.purge, { id: request.id, state: 'done', changed: { files: 2, revisions: 5, messages: 1 } });
    assert.deepEqual((await locks('ebba', TAB_B)).body.purge, { id: request.id, state: 'done' });
  }));

  test('takes no address out of the counts of addresses not found once a passage\'s purge is done, as it changes none', withService({ notFound: true }, async ({ purge, control, step, notFound }) => {
    notFound.asked('/the-meadow/');
    notFound.log.fold();
    await purge('anna', { passage: 'Ebba Svensson', course: 'anyway' });
    const { id } = control.purgeRequest();
    const said = { id, state: 'done', changed: { files: 1, revisions: 2, messages: 0 }, at: '2026-11-26T10:00:30Z' };
    control.writePurgeState(said);
    await step();
    assert.deepEqual(Object.keys(notFound.counts()), ['/the-meadow/']);
    assert.deepEqual(control.purgeState(), { ...said, forgotten: true }, 'and what its program said is left as it was, but that what it leaves to forget is forgotten');
  }));

  test('says which current files hold a passage it was refused for', withService({}, async ({ purge, control, step, shown, hold }) => {
    await purge('anna', { passage: 'Ebba Svensson', course: 'anyway' });
    const { id } = control.purgeRequest();
    control.writePurgeState({ id, state: 'failed', reason: 'current', paths: [KEPT], at: '2026-11-26T10:00:30Z' });
    await step();
    assert.deepEqual((await shown('anna')).body.purge, { id, state: 'failed', reason: 'current', paths: [KEPT] });
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200, 'forms open again');
  }));

  test('says a purge is done, and opens the forms, though forgetting the small pictures breaks', withService({ forget: () => {
    throw new Error('Read-only file system');
  } }, async ({ purge, control, step, shown, hold }) => {
    await purge('anna', { passage: 'Ebba Svensson', course: 'anyway' });
    const { id } = control.purgeRequest();
    control.writePurgeState({ id, state: 'done', changed: { files: 1, revisions: 1, messages: 0 }, at: '2026-11-26T10:00:30Z' });
    await step();
    assert.equal((await shown('anna')).body.purge.state, 'done');
    assert.equal((await hold('articles/bbbbbbbbbbbb', 'ebba', TAB_B)).status, 200);
  }));
});
