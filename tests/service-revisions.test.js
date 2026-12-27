// A form's revisions (ADR 0074), in the service's role for editors, against a stand-in for
// Forgejo: each commit that changed the form's file, newest first, with the moment and the account
// of its push as Forgejo's feed recorded them, not as the commit says, and the file as that
// commit left it. Only someone who may write sees them, and only what the history holds is shown.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { saveMessage } from '../src/format/version-save.js';
import { editorsService } from '../src/service/editors.js';
import { openStore } from '../src/service/store.js';
import { siteSteps } from '../src/service/steps.js';

const PEOPLE = {
  'token anna': { login: 'anna', full_name: 'Anna Admin', push: true },
  'token ebba': { login: 'ebba', full_name: 'Ebba Editor', push: true },
  'token rut': { login: 'rut', full_name: 'Rut Reviewer', push: false },
};

const FILE = 'articles/aaaaaaaaaaaa.md';

// The source as Forgejo holds it: commits oldest first, each with what it says of itself and the
// files it leaves, and the pushes its feed recorded, each by the account that did it.
const history = () => {
  const commits = [
    { sha: 'c1', says: 'Someone Else', date: '2026-11-01T08:00:00Z', files: { [FILE]: 'title: First\n' } },
    { sha: 'c2', says: 'Someone Else', date: '2026-11-02T08:00:00Z', files: { 'articles/bbbbbbbbbbbb.md': 'title: Other\n' } },
    { sha: 'c3', says: 'Anna Admin', date: '2026-11-03T08:00:00Z', files: { [FILE]: 'title: Second\n' } },
    { sha: 'c4', says: 'Anna Admin', date: '2026-11-04T08:00:00Z', files: { [FILE]: 'title: Third\n' } },
  ];
  const feed = [
    { id: 1, op_type: 'commit_repo', act_user: { login: 'konzilo', full_name: '' }, created: '2026-11-02T09:00:00Z', content: JSON.stringify({ HeadCommit: { Sha1: 'c2' }, CompareURL: '' }) },
    { id: 2, op_type: 'commit_repo', act_user: { login: 'ebba', full_name: 'Ebba Editor' }, created: '2026-11-03T08:00:05Z', content: JSON.stringify({ HeadCommit: { Sha1: 'c3' }, CompareURL: 'org/source/compare/c2...c3' }) },
    { id: 3, op_type: 'comment_issue', act_user: { login: 'anna', full_name: 'Anna Admin' }, created: '2026-11-03T09:00:00Z', content: '' },
  ];
  return { commits, feed };
};

describe('a form\'s revisions', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-revisions-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

  // With `versionFails`, Forgejo cannot list a file's commits from a commit just now.
  const running = async ({ source = history(), perPage, now, onSleep, pushFails = 0, storeFile = null, steps = null, versionFails = false } = {}) => {
    const asked = [];
    // A push's commits Forgejo cannot list just now, this many times.
    let failing = pushFails;
    // What a commit's file holds: the last commit at or before it that wrote the file.
    const fileAt = (sha, path) => {
      const upTo = source.commits.slice(0, source.commits.findIndex((one) => one.sha === sha) + 1);
      return upTo.reverse().find((one) => Object.hasOwn(one.files, path))?.files[path];
    };
    const get = async (url, { headers }) => {
      const address = new URL(url);
      const { pathname, searchParams } = address;
      asked.push(`${pathname}${address.search}`);
      const person = PEOPLE[headers.authorization];
      if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 404);
      // A private account's pushes the feed shows only to the instance's account, whose token
      // lists a push's commits too.
      const feedOrPush = pathname.endsWith('/activities/feeds') || (searchParams.has('sha') && !searchParams.has('path'));
      assert.equal(headers.authorization, feedOrPush ? 'token pushes-token' : 'token read-token', `${pathname} is asked with the service's own credential`);
      // No purge was made (ADR 0078).
      if (pathname === '/api/v1/repos/org/source/branches/konzilo-purges') return answerOf({}, 404);
      if (pathname === '/api/v1/repos/org/source/activities/feeds') {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        const newest = [...source.feed].reverse();
        return answerOf(newest.slice((page - 1) * limit, page * limit));
      }
      if (pathname === '/api/v1/repos/org/source/commits') {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        const path = searchParams.get('path');
        if (searchParams.has('sha') && path && versionFails) return answerOf({}, 502);
        if (searchParams.has('sha') && !path && failing > 0) {
          failing -= 1;
          return answerOf({}, 502);
        }
        let list = [...source.commits].reverse();
        if (searchParams.has('sha')) list = list.slice(list.findIndex((one) => one.sha === searchParams.get('sha')));
        if (searchParams.has('not')) list = list.slice(0, list.findIndex((one) => one.sha === searchParams.get('not')));
        if (path) list = list.filter((one) => Object.hasOwn(one.files, path));
        const shown = list.slice((page - 1) * limit, page * limit).map((one) => ({ sha: one.sha, commit: { message: one.message ?? 'A save', author: { name: one.says, date: one.date }, committer: { name: one.says, date: one.date } } }));
        return answerOf(shown);
      }
      if (pathname.startsWith('/api/v1/repos/org/source/git/commits/')) {
        return source.commits.some(({ sha }) => sha === pathname.split('/').at(-1)) ? answerOf({}) : answerOf({}, 404);
      }
      if (pathname.startsWith('/api/v1/repos/org/source/raw/')) {
        const path = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/raw/'.length));
        const text = fileAt(searchParams.get('ref'), path);
        return text === undefined ? answerOf({}, 404) : answerOf(text);
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    // The service's data, where a test keeps it in a file of its own, as across a restart.
    const store = storeFile === null ? null : openStore(storeFile);
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      pushesToken: 'pushes-token',
      control: buildControl(join(folder, `control-${(count += 1)}`)),
      store,
      get,
      steps: steps ? steps() : null,
      revisions: { ...(perPage ? { perPage } : {}), now: now ?? (() => new Date('2026-11-23T10:00:00Z')), sleep: async () => onSleep?.(source) },
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const revisions = async (who, query = {}, method = 'GET') => {
      const address = new URL(`${origin}/_konzilo/revisions`);
      for (const [name, value] of Object.entries(query)) address.searchParams.set(name, value);
      const answer = await fetch(address, { method, headers: who ? { authorization: `token ${who}` } : {} });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
    };
    return {
      source,
      asked,
      revisions,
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

  test('lists each commit that changed the file, newest first, with its text, the account and moment of its push as the feed has them', withService({}, async ({ revisions }) => {
    const answer = await revisions('ebba', { path: FILE });
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.deepEqual(answer.body, {
      revisions: [
        { commit: 'c4', moment: '2026-11-04T08:00:00Z', account: null, text: 'title: Third\n' },
        { commit: 'c3', moment: '2026-11-03T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, text: 'title: Second\n' },
        { commit: 'c1', moment: '2026-11-02T09:00:00Z', account: { login: 'konzilo', name: 'konzilo' }, text: 'title: First\n' },
      ],
      more: false,
    });
  }));

  // A site whose code has one migration step, which renames an article's `summary` `standfirst`
  // (ADR 0091).
  const renaming = () => {
    const siteFolder = join(folder, `steps-${(count += 1)}`);
    mkdirSync(join(siteFolder, 'migrations'), { recursive: true });
    writeFileSync(join(siteFolder, 'migrations', '0001-rename-summary.js'), `export const posts = {
      article: ({ data: { summary, ...data }, body }) => ({ data: summary === undefined ? data : { ...data, standfirst: summary }, body }),
    };`);
    const site = { languages: [{ locale: 'en_GB', tag: 'en-GB', main: true }], types: { article: { collection: 'articles' } }, taxonomies: {}, datasets: {} };
    return siteSteps({ siteFolder, site: () => site });
  };
  const stepped = () => {
    const source = history();
    source.commits = [
      { sha: 'c1', says: 'Someone Else', date: '2026-11-01T08:00:00Z', files: { [FILE]: '---\ntitle: First\nsummary: Old\n---\nText.\n' } },
      { sha: 'c2', says: 'Konzilo', date: '2026-11-02T08:00:00Z', files: { [FILE]: '---\ntitle: First\nstandfirst: Old\n---\nText.\n', 'migrations.json': '{"step":1}\n' } },
      { sha: 'c3', says: 'Anna Admin', date: '2026-11-03T08:00:00Z', files: { [FILE]: '---\ntitle: Second\nstandfirst: New\n---\nText.\n' } },
    ];
    return source;
  };

  test('brings each revision from before a migration step to the shape of the code in use, and leaves those after it as they are', withService({ source: stepped(), steps: renaming }, async ({ revisions }) => {
    const { body } = await revisions('ebba', { path: FILE });
    assert.deepEqual(body.revisions.map(({ commit, text }) => [commit, text]), [
      ['c3', '---\ntitle: Second\nstandfirst: New\n---\nText.\n'],
      ['c2', '---\ntitle: First\nstandfirst: Old\n---\nText.\n'],
      ['c1', '---\ntitle: First\nstandfirst: Old\n---\nText.\n'],
    ]);
  }));

  // The core's own steps (migrations/core-settings.js) need no record and run whatever the site's
  // code holds: a revision of the settings from before the publisher's country was a code shows its
  // code, so that it compares and restores in the code's shape.
  test('brings each revision of the settings through the core\'s steps, on a site with no steps of its own', withService({
    source: (() => {
      const source = history();
      const settings = (country) => `${JSON.stringify({ title: 'The Lantern', search: { publisher: { name: 'The Lantern AB', country, email: 'hello@lantern.example' } } }, null, 2)}\n`;
      source.commits = [
        { sha: 'c1', says: 'Someone Else', date: '2026-11-01T08:00:00Z', files: { 'settings.json': settings({ en_GB: 'Sweden' }) } },
        { sha: 'c2', says: 'Someone Else', date: '2026-11-02T08:00:00Z', files: { 'settings.json': settings('Lantern Bay') } },
        { sha: 'c3', says: 'Anna Admin', date: '2026-11-03T08:00:00Z', files: { 'settings.json': settings('NO') } },
      ];
      return source;
    })(),
    steps: () => {
      const siteFolder = join(folder, `steps-${(count += 1)}`);
      mkdirSync(siteFolder, { recursive: true });
      const site = { languages: [{ locale: 'en_GB', tag: 'en-GB', main: true }], types: {}, taxonomies: {}, datasets: {} };
      return siteSteps({ siteFolder, site: () => site });
    },
  }, async ({ revisions }) => {
    const { body } = await revisions('ebba', { path: 'settings.json' });
    assert.deepEqual(body.revisions.map(({ commit, text }) => [commit, Object.entries(JSON.parse(text).search.publisher)]), [
      ['c3', [['name', 'The Lantern AB'], ['country', 'NO'], ['email', 'hello@lantern.example']]],
      ['c2', [['name', 'The Lantern AB'], ['email', 'hello@lantern.example']]],
      ['c1', [['name', 'The Lantern AB'], ['country', 'SE'], ['email', 'hello@lantern.example']]],
    ]);
  }));

  // The save that brings a coming version into its post's file (ADR 0098) is the version writer's,
  // and its message says which coming version went out, when, and who saved it last.
  const VERSION = 'articles-coming/cccccccccccc.md';
  const pushOf = (id, login, name, at, sha, before) => ({ id, op_type: 'commit_repo', act_user: { login, full_name: name }, created: at, content: JSON.stringify({ HeadCommit: { Sha1: sha }, CompareURL: `org/source/compare/${before}...${sha}` }) });
  const wentOut = ({ writer = 'version-writer', by = 'anna' } = {}) => ({
    commits: [
      { sha: 'c1', says: 'x', date: '2026-11-01T08:00:00Z', files: { [FILE]: 'title: The offer\n' } },
      { sha: 'c2', says: 'x', date: '2026-11-02T08:00:00Z', files: { [VERSION]: 'title: The offer in May\nversionOf: aaaaaaaaaaaa\n' } },
      { sha: 'c3', says: 'x', date: '2026-11-03T08:00:00Z', files: { [VERSION]: 'title: The offer in June\nversionOf: aaaaaaaaaaaa\n' } },
      { sha: 'c4', says: 'x', date: '2026-11-04T08:00:00Z', message: saveMessage({ brought: [{ post: FILE, version: VERSION, out: '2026-11-04T07:59:30.000Z', by }] }), files: { [FILE]: 'title: The offer in June\n', [VERSION]: undefined } },
    ],
    feed: [
      pushOf(1, 'ebba', 'Ebba Editor', '2026-11-01T08:00:05Z', 'c1', '0000000000000000000000000000000000000000'),
      pushOf(2, 'ebba', 'Ebba Editor', '2026-11-02T08:00:05Z', 'c2', 'c1'),
      pushOf(3, 'anna', 'Anna Admin', '2026-11-03T08:00:05Z', 'c3', 'c2'),
      pushOf(4, writer, writer, '2026-11-04T08:00:05Z', 'c4', 'c3'),
    ],
  });

  test('says of the save that brought a coming version into its post when the version went out, and who saved the version last', withService({ source: wentOut() }, async ({ revisions }) => {
    const { body } = await revisions('ebba', { path: FILE });
    assert.deepEqual(body.revisions, [
      { commit: 'c4', moment: '2026-11-04T08:00:05Z', account: { login: 'version-writer', name: 'version-writer' }, text: 'title: The offer in June\n', wentOut: { at: '2026-11-04T07:59:30.000Z', by: { login: 'anna', name: 'Anna Admin' } } },
      { commit: 'c1', moment: '2026-11-01T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, text: 'title: The offer\n' },
    ]);
  }));

  test('names no one where the save\'s message names none, and the login alone where the coming version\'s history has no such account', async () => {
    await withService({ source: wentOut({ by: null }) }, async ({ revisions }) => {
      assert.deepEqual((await revisions('ebba', { path: FILE })).body.revisions[0].wentOut, { at: '2026-11-04T07:59:30.000Z', by: null });
    })();
    await withService({ source: wentOut({ by: 'olle' }) }, async ({ revisions }) => {
      assert.deepEqual((await revisions('ebba', { path: FILE })).body.revisions[0].wentOut, { at: '2026-11-04T07:59:30.000Z', by: { login: 'olle', name: 'olle' } });
    })();
  });

  test('gives the revisions with the login alone where the coming version\'s own history cannot be read', withService({ source: wentOut(), versionFails: true }, async ({ revisions }) => {
    const { status, body } = await revisions('ebba', { path: FILE });
    assert.equal(status, 200);
    assert.deepEqual(body.revisions[0].wentOut, { at: '2026-11-04T07:59:30.000Z', by: { login: 'anna', name: 'anna' } });
  }));

  test('takes a save with the version writer\'s words for the save of whoever pushed it', withService({ source: wentOut({ writer: 'ebba' }) }, async ({ revisions }) => {
    const [latest] = (await revisions('ebba', { path: FILE })).body.revisions;
    assert.deepEqual(latest, { commit: 'c4', moment: '2026-11-04T08:00:05Z', account: { login: 'ebba', name: 'ebba' }, text: 'title: The offer in June\n' });
  }));

  test('says of the version writer\'s removal of a coming version whose post was deleted that it went with its post', withService({ source: {
    commits: [
      { sha: 'c1', says: 'x', date: '2026-11-01T08:00:00Z', files: { [FILE]: 'title: The offer\n', [VERSION]: 'title: The offer in May\nversionOf: aaaaaaaaaaaa\n' } },
      { sha: 'c2', says: 'x', date: '2026-11-02T08:00:00Z', files: { [FILE]: undefined } },
      { sha: 'c3', says: 'x', date: '2026-11-02T08:01:00Z', message: saveMessage({ gone: [VERSION] }), files: { [VERSION]: undefined } },
    ],
    feed: [
      pushOf(1, 'ebba', 'Ebba Editor', '2026-11-01T08:00:05Z', 'c1', '0000000000000000000000000000000000000000'),
      pushOf(2, 'ebba', 'Ebba Editor', '2026-11-02T08:00:05Z', 'c2', 'c1'),
      pushOf(3, 'version-writer', 'version-writer', '2026-11-02T08:01:05Z', 'c3', 'c2'),
    ],
  } }, async ({ revisions }) => {
    const [latest] = (await revisions('ebba', { path: VERSION })).body.revisions;
    assert.deepEqual(latest, { commit: 'c3', moment: '2026-11-02T08:01:05Z', account: { login: 'version-writer', name: 'version-writer' }, text: null, withPost: true });
  }));

  test('learns a push recorded after an earlier answer, and asks the feed only for what is new', withService({}, async ({ revisions, source, asked }) => {
    await revisions('ebba', { path: FILE });
    source.feed.push({ id: 4, op_type: 'commit_repo', act_user: { login: 'anna', full_name: 'Anna Admin' }, created: '2026-11-04T08:00:03Z', content: JSON.stringify({ HeadCommit: { Sha1: 'c4' }, CompareURL: 'org/source/compare/c3...c4' }) });
    asked.length = 0;
    const answer = await revisions('anna', { path: FILE });
    assert.deepEqual(answer.body.revisions[0], { commit: 'c4', moment: '2026-11-04T08:00:03Z', account: { login: 'anna', name: 'Anna Admin' }, text: 'title: Third\n' });
    const commitsAsked = asked.filter((one) => one.startsWith('/api/v1/repos/org/source/commits?') && one.includes('sha='));
    assert.deepEqual(commitsAsked.map((one) => new URL(one, 'http://x').searchParams.get('sha')), ['c4'], 'only the new push\'s commits are asked for');
  }));

  test('learns a push again whose commits Forgejo could not list just now, rather than forget who pushed them', withService({ pushFails: 1 }, async ({ revisions }) => {
    assert.notEqual((await revisions('ebba', { path: FILE })).status, 200, 'not answered as though no one had pushed them');
    const answer = await revisions('ebba', { path: FILE });
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body.revisions.find(({ commit }) => commit === 'c3').account, { login: 'ebba', name: 'Ebba Editor' });
  }));

  test('waits a moment for the push of a commit just made, which the feed records a moment after it', withService({
    now: () => new Date('2026-11-04T08:00:20Z'),
    onSleep: (source) => {
      if (source.feed.length === 3) source.feed.push({ id: 4, op_type: 'commit_repo', act_user: { login: 'anna', full_name: 'Anna Admin' }, created: '2026-11-04T08:00:03Z', content: JSON.stringify({ HeadCommit: { Sha1: 'c4' }, CompareURL: 'org/source/compare/c3...c4' }) });
    },
  }, async ({ revisions }) => {
    const [latest] = (await revisions('ebba', { path: FILE })).body.revisions;
    assert.deepEqual(latest.account, { login: 'anna', name: 'Anna Admin' });
  }));

  test('gives a page at a time, and says where there are more', withService({ perPage: 2 }, async ({ revisions }) => {
    const first = await revisions('ebba', { path: FILE });
    assert.deepEqual(first.body.revisions.map(({ commit }) => commit), ['c4', 'c3']);
    assert.equal(first.body.more, true);
    const second = await revisions('ebba', { path: FILE, page: '2' });
    assert.deepEqual(second.body.revisions.map(({ commit }) => commit), ['c1']);
    assert.equal(second.body.more, false);
  }));

  test('gives a commit that removed the file with no text', withService({}, async ({ revisions, source }) => {
    source.commits.push({ sha: 'c5', says: 'Anna Admin', date: '2026-11-05T08:00:00Z', files: { [FILE]: undefined } });
    const [latest] = (await revisions('ebba', { path: FILE })).body.revisions;
    assert.equal(latest.commit, 'c5');
    assert.equal(latest.text, null);
  }));

  test('shows nothing of a commit the history no longer holds, as after a purge', withService({}, async ({ revisions, source }) => {
    assert.equal((await revisions('ebba', { path: FILE })).body.revisions.length, 3);
    source.commits.splice(0, source.commits.length, ...source.commits.filter((one) => one.sha === 'c2'));
    assert.deepEqual((await revisions('ebba', { path: FILE })).body.revisions, []);
  }));

  test('keeps who pushed each save in the service\'s data, so that a save keeps its name after the feed forgets it, across a restart', async () => {
    const storeFile = join(folder, 'kept.sqlite');
    const source = history();
    const first = await running({ source, storeFile });
    try {
      assert.deepEqual((await first.revisions('ebba', { path: FILE })).body.revisions.find(({ commit }) => commit === 'c3').account, { login: 'ebba', name: 'Ebba Editor' });
      // Forgejo drops a deleted account's pushes from the repository's feed.
      source.feed.splice(source.feed.findIndex(({ id }) => id === 2), 1);
      const again = await first.revisions('ebba', { path: FILE });
      assert.deepEqual(again.body.revisions.find(({ commit }) => commit === 'c3'), { commit: 'c3', moment: '2026-11-03T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, text: 'title: Second\n' });
    } finally {
      await first.close();
    }
    source.feed.push({ id: 4, op_type: 'commit_repo', act_user: { login: 'anna', full_name: 'Anna Admin' }, created: '2026-11-04T08:00:03Z', content: JSON.stringify({ HeadCommit: { Sha1: 'c4' }, CompareURL: 'org/source/compare/c3...c4' }) });
    const second = await running({ source, storeFile });
    try {
      const { revisions } = (await second.revisions('ebba', { path: FILE })).body;
      assert.deepEqual(revisions.map(({ commit, moment, account }) => [commit, moment, account?.login ?? null]), [
        ['c4', '2026-11-04T08:00:03Z', 'anna'],
        ['c3', '2026-11-03T08:00:05Z', 'ebba'],
        ['c1', '2026-11-02T09:00:00Z', 'konzilo'],
      ]);
      const commitsAsked = second.asked.filter((one) => one.startsWith('/api/v1/repos/org/source/commits?') && one.includes('sha='));
      assert.deepEqual(commitsAsked.map((one) => new URL(one, 'http://x').searchParams.get('sha')), ['c4'], 'after a restart, only what is new is learnt from the feed');
    } finally {
      await second.close();
    }
  });

  test('answers only someone who may write, a file in the source alone, and nothing but GET', withService({}, async ({ revisions }) => {
    assert.equal((await revisions(null, { path: FILE })).status, 401);
    assert.equal((await revisions('rut', { path: FILE })).status, 401);
    for (const path of ['', '/etc/passwd', '../secret', 'articles/../../x', 'articles//x.md', 'a\\b']) {
      assert.equal((await revisions('ebba', { path })).status, 400, path);
    }
    assert.equal((await revisions('ebba', { path: FILE, page: '0' })).status, 400);
    assert.equal((await revisions('ebba', { path: FILE }, 'POST')).status, 405);
  }));
});
