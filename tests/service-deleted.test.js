// The *Deleted* page's list (ADR 0077), in the service's role for editors, against a stand-in for
// Forgejo: each post, term and image library entry whose source file a save removed, newest
// deletion first, with the moment and the account of the push that removed it as Forgejo's feed
// recorded them, and the file as its last revision left it. Only someone who may write sees it, and
// only what the history holds is listed: nothing is stored beside it.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { saveMessage } from '../src/format/version-save.js';
import { deletableIn } from '../src/service/deleted.js';
import { editorsService } from '../src/service/editors.js';
import { siteSteps } from '../src/service/steps.js';

const PEOPLE = {
  'token anna': { login: 'anna', full_name: 'Anna Admin', push: true },
  'token ebba': { login: 'ebba', full_name: 'Ebba Editor', push: true },
  'token rut': { login: 'rut', full_name: 'Rut Reviewer', push: false },
};

// A site in one language, with articles, the article's taxonomies and the image library.
const SITE = {
  languages: [{ locale: 'en_GB', tag: 'en-GB', main: true }],
  types: { article: { collection: 'articles' }, page: { collection: 'pages' } },
  taxonomies: { authors: { collection: 'authors' }, topics: { collection: 'topics' } },
};

const ARTICLE = 'articles/aaaaaaaaaaaa.md';
const KEPT = 'articles/bbbbbbbbbbbb.md';
const AGAIN = 'articles/cccccccccccc.md';
const TOPIC = 'topics/dddddddddddd.json';
const IMAGE = 'image-library/eeeeeeeeeeee.json';
const PICTURE = 'media/meadow.jpg';
const SHARED = 'image-library/ffffffffffff.json';
const DOCUMENT = 'document-library/gggggggggggg.json';
const PDF = 'documents/report-0123456789.pdf';
const COVER = 'media/report-cover.webp';
const OTHER_DOCUMENT = 'document-library/hhhhhhhhhhhh.json';

const push = (id, login, name, at, after, before) => ({ id, op_type: 'commit_repo', act_user: { login, full_name: name }, created: at, content: JSON.stringify({ HeadCommit: { Sha1: after }, CompareURL: `org/source/compare/${before}...${after}` }) });

// The source as Forgejo holds it: commits oldest first, each with the files it wrote, a file it
// removed as undefined, and the pushes its feed recorded, each by the account that did it.
const history = () => {
  const commits = [
    { sha: 'c1', date: '2026-11-01T08:00:00Z', files: { [ARTICLE]: '---\ntitle: The meadow\nstatus: published\n---\nGrass.\n', [KEPT]: '---\ntitle: Kept\n---\n', [AGAIN]: '---\ntitle: Again\n---\n', [TOPIC]: '{ "name": "Meadows" }', 'settings.json': '{}', 'menus/main.json': '{ "items": [] }' } },
    { sha: 'c2', date: '2026-11-02T08:00:00Z', files: { [IMAGE]: '{ "src": "/media/meadow.jpg", "alt": "A meadow" }', [PICTURE]: 'version https://git-lfs.github.com/spec/v1\n', [SHARED]: '{ "src": "/media/shared.jpg", "alt": "Shared" }', 'media/shared.jpg': 'lfs' } },
    { sha: 'c3', date: '2026-11-03T08:00:00Z', files: { [ARTICLE]: '---\ntitle: The meadow in May\nstatus: published\n---\nGrass.\n' } },
    { sha: 'c4', date: '2026-11-04T08:00:00Z', files: { [ARTICLE]: undefined, 'menus/main.json': undefined } },
    { sha: 'c5', date: '2026-11-05T08:00:00Z', files: { [TOPIC]: undefined, [AGAIN]: undefined } },
    { sha: 'c6', date: '2026-11-06T08:00:00Z', files: { [AGAIN]: '---\ntitle: Again, restored\n---\n' } },
    { sha: 'c7', date: '2026-11-07T08:00:00Z', files: { [IMAGE]: undefined, [PICTURE]: undefined, [SHARED]: undefined } },
    { sha: 'c8', date: '2026-11-08T08:00:00Z', files: { [AGAIN]: undefined } },
  ];
  const feed = [
    push(1, 'konzilo', '', '2026-11-02T09:00:00Z', 'c2', '0000000000000000000000000000000000000000'),
    push(2, 'ebba', 'Ebba Editor', '2026-11-04T08:00:05Z', 'c4', 'c2'),
    push(3, 'anna', 'Anna Admin', '2026-11-07T08:00:05Z', 'c7', 'c6'),
  ];
  return { commits, feed };
};

describe('the deleted posts, terms and image library entries', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-deleted-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

  const running = async ({ source = history(), perPage, now, site = null, steps = null } = {}) => {
    const asked = [];
    const upTo = (sha) => source.commits.slice(0, source.commits.findIndex((one) => one.sha === sha) + 1);
    // What a commit leaves of a file: the last commit at or before it that wrote or removed it.
    const fileAt = (sha, path) => [...upTo(sha)].reverse().find((one) => Object.hasOwn(one.files, path))?.files[path];
    const treeAt = (sha) => {
      const files = {};
      for (const one of upTo(sha)) for (const [path, text] of Object.entries(one.files)) files[path] = text;
      return Object.entries(files).filter(([, text]) => text !== undefined).map(([path]) => ({ path, type: 'blob', sha: `blob-${path}` }));
    };
    const head = () => source.commits.at(-1).sha;
    const get = async (url, { headers }) => {
      const address = new URL(url);
      const { pathname, searchParams } = address;
      asked.push(`${pathname}${address.search}`);
      const person = PEOPLE[headers.authorization];
      if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 404);
      assert.ok(['token read-token', 'token pushes-token', 'token roles-token'].includes(headers.authorization), `${pathname} is asked with the service's own credential`);
      if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 1, name: 'admins' }]);
      if (pathname === '/api/v1/teams/1/members') return answerOf([{ login: 'anna' }]);
      if (pathname.startsWith('/api/v1/repos/org/source/contents/')) {
        const text = fileAt(head(), decodeURIComponent(pathname.slice('/api/v1/repos/org/source/contents/'.length)));
        return text === undefined ? answerOf({}, 404) : answerOf({ type: 'file', content: Buffer.from(text).toString('base64') });
      }
      if (pathname === '/api/v1/repos/org/source/activities/feeds') {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        return answerOf([...source.feed].reverse().slice((page - 1) * limit, page * limit));
      }
      // No purge was made (ADR 0078).
      if (pathname === '/api/v1/repos/org/source/branches/konzilo-purges') return answerOf({}, 404);
      if (pathname === '/api/v1/repos/org/source/branches/main') return answerOf({ name: 'main', commit: { id: head() } });
      if (pathname === '/api/v1/repos/org/source/commits') {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        const path = searchParams.get('path');
        let list = source.commits.map((one, at) => ({ ...one, parent: source.commits[at - 1]?.sha })).reverse();
        if (searchParams.has('sha')) {
          const from = list.findIndex((one) => one.sha === searchParams.get('sha'));
          if (from === -1) return answerOf({}, 404);
          list = list.slice(from);
        }
        if (searchParams.has('not')) {
          const until = list.findIndex((one) => one.sha === searchParams.get('not'));
          if (until !== -1) list = list.slice(0, until);
        }
        if (path) list = list.filter((one) => Object.hasOwn(one.files, path));
        const withFiles = searchParams.get('files') !== 'false';
        const shown = list.slice((page - 1) * limit, page * limit).map((one) => ({
          sha: one.sha,
          commit: { message: one.message ?? 'A save', author: { name: 'Someone Else', date: one.date }, committer: { name: 'Someone Else', date: one.date } },
          parents: one.parent ? [{ sha: one.parent }] : [],
          ...(withFiles ? { files: Object.entries(one.files).map(([filename, text]) => ({ filename, status: text === undefined ? 'removed' : 'modified' })) } : {}),
        }));
        return answerOf(shown);
      }
      if (pathname.startsWith('/api/v1/repos/org/source/git/trees/')) {
        const ref = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/git/trees/'.length));
        return answerOf({ tree: treeAt(ref === 'main' ? head() : ref), truncated: false });
      }
      if (pathname.startsWith('/api/v1/repos/org/source/raw/')) {
        const path = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/raw/'.length));
        const text = fileAt(searchParams.get('ref'), path);
        return text === undefined ? answerOf({}, 404) : answerOf(text);
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      pushesToken: 'pushes-token',
      rolesToken: 'roles-token',
      control: buildControl(join(folder, `control-${(count += 1)}`)),
      get,
      deletable: () => deletableIn(SITE),
      site: () => site,
      steps: steps ? steps(folder) : null,
      revisions: { ...(perPage ? { perPage } : {}), now: now ?? (() => new Date('2026-11-23T10:00:00Z')), sleep: async () => {} },
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const deleted = async (who, query = {}, method = 'GET') => {
      const address = new URL(`${origin}/_konzilo/deleted`);
      for (const [name, value] of Object.entries(query)) address.searchParams.set(name, value);
      const answer = await fetch(address, { method, headers: who ? { authorization: `token ${who}` } : {} });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
    };
    return {
      source,
      asked,
      deleted,
      close: () => new Promise((go) => {
        server.closeAllConnections();
        server.close(go);
      }),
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

  test('lists each deleted post, term and image library entry, newest deletion first, with the push that deleted it and its last revision', withService({}, async ({ deleted }) => {
    const answer = await deleted('ebba');
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.deepEqual(answer.body, {
      deleted: [
        { path: AGAIN, kind: 'post', collection: 'articles', commit: 'c8', moment: '2026-11-08T08:00:00Z', account: null, last: { commit: 'c7', text: '---\ntitle: Again, restored\n---\n' }, along: [] },
        { path: IMAGE, kind: 'image', collection: 'image-library', commit: 'c7', moment: '2026-11-07T08:00:05Z', account: { login: 'anna', name: 'Anna Admin' }, last: { commit: 'c6', text: '{ "src": "/media/meadow.jpg", "alt": "A meadow" }' }, along: [PICTURE] },
        { path: SHARED, kind: 'image', collection: 'image-library', commit: 'c7', moment: '2026-11-07T08:00:05Z', account: { login: 'anna', name: 'Anna Admin' }, last: { commit: 'c6', text: '{ "src": "/media/shared.jpg", "alt": "Shared" }' }, along: [] },
        { path: TOPIC, kind: 'term', collection: 'topics', commit: 'c5', moment: '2026-11-05T08:00:00Z', account: null, last: { commit: 'c4', text: '{ "name": "Meadows" }' }, along: [] },
        { path: ARTICLE, kind: 'post', collection: 'articles', commit: 'c4', moment: '2026-11-04T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, last: { commit: 'c3', text: '---\ntitle: The meadow in May\nstatus: published\n---\nGrass.\n' }, along: [] },
      ],
      more: false,
    });
  }));

  test('lists a deleted document library entry with its PDF and its cover, where the deletion took them', withService({ source: {
    commits: [
      { sha: 'c1', date: '2026-11-01T08:00:00Z', files: { [DOCUMENT]: JSON.stringify({ title: 'The report', slug: 'report', file: '/documents/report-0123456789.pdf', pages: 2, cover: { src: '/media/report-cover.webp', alt: '' } }), [PDF]: 'lfs', [COVER]: 'lfs', 'media/kept-cover.webp': 'lfs', [OTHER_DOCUMENT]: JSON.stringify({ title: 'Kept', slug: 'kept', file: '/documents/kept-9876543210.pdf', cover: { src: '/media/kept-cover.webp', alt: '', own: true } }), 'documents/kept-9876543210.pdf': 'lfs' } },
      { sha: 'c2', date: '2026-11-02T08:00:00Z', files: { [DOCUMENT]: undefined, [PDF]: undefined, [COVER]: undefined } },
      { sha: 'c3', date: '2026-11-03T08:00:00Z', files: { [OTHER_DOCUMENT]: undefined, 'documents/kept-9876543210.pdf': undefined } },
    ],
    feed: [],
  } }, async ({ deleted }) => {
    const { status, body } = await deleted('ebba');
    assert.equal(status, 200);
    assert.deepEqual(body.deleted.map(({ path, collection, along }) => ({ path, collection, along })), [
      { path: OTHER_DOCUMENT, collection: 'document-library', along: ['documents/kept-9876543210.pdf'] },
      { path: DOCUMENT, collection: 'document-library', along: [PDF, COVER] },
    ], 'each file the deletion took comes back with it, and a cover it left stays where it is');
  }));

  test('says which data source a deleted post was made from, which alone brings it back, while the site declares it', withService({ site: { sources: { exchange: { label: 'Stock exchange' } } }, source: {
    commits: [
      { sha: 'c1', date: '2026-11-01T08:00:00Z', files: { [ARTICLE]: '---\ntitle: Year-end report\nstatus: published\nsource: {"name":"exchange","item":"r1","version":"v1"}\n---\n', [KEPT]: '---\ntitle: Old\nsource: {"name":"gone","item":"r2","version":"v1"}\n---\n', [AGAIN]: '---\ntitle: An Editor\'s\n---\n' } },
      { sha: 'c2', date: '2026-11-02T08:00:00Z', files: { [ARTICLE]: undefined, [KEPT]: undefined, [AGAIN]: undefined } },
    ],
    feed: [],
  } }, async ({ deleted }) => {
    const { body } = await deleted('ebba');
    assert.deepEqual(Object.fromEntries(body.deleted.map(({ path, fromSource }) => [path, fromSource ?? null])), {
      [ARTICLE]: { label: 'Stock exchange' },
      [KEPT]: null,
      [AGAIN]: null,
    }, 'a post of a source the site no longer declares is restored as any other');
  }));

  // A deleted post whose last revision is from before a migration step comes back in the shape of
  // the code in use (ADR 0091).
  test('gives a deleted entry\'s last revision from before a migration step in the shape of the code in use', withService({
    steps: (into) => {
      const siteFolder = join(into, 'steps-site');
      mkdirSync(join(siteFolder, 'migrations'), { recursive: true });
      writeFileSync(join(siteFolder, 'migrations', '0001-meadows.js'), 'export const posts = { article: ({ data, body }) => ({ data: { ...data, title: data.title.toUpperCase() }, body }) };');
      return siteSteps({ siteFolder, site: () => ({ ...SITE, datasets: {} }) });
    },
    source: {
      commits: [
        { sha: 'c1', date: '2026-11-01T08:00:00Z', files: { [ARTICLE]: '---\ntitle: The meadow\n---\nGrass.\n', [KEPT]: '---\ntitle: Kept\n---\n' } },
        { sha: 'c2', date: '2026-11-02T08:00:00Z', files: { [ARTICLE]: undefined } },
        { sha: 'c3', date: '2026-11-03T08:00:00Z', files: { [KEPT]: '---\ntitle: KEPT\n---\n', 'migrations.json': '{"step":1}\n' } },
      ],
      feed: [],
    },
  }, async ({ deleted }) => {
    const { body } = await deleted('ebba');
    assert.deepEqual(body.deleted.map(({ path, last }) => [path, last.text]), [[ARTICLE, '---\ntitle: THE MEADOW\n---\nGrass.\n']]);
  }));

  // Coming versions (ADR 0098): one an editor deleted is listed, named by its post, and so is one
  // the version writer removed since its post was deleted; one whose file went because it went
  // out, into its post's own file, was never deleted, and is in no list.
  const OFFER = 'articles/aaaaaaaaaaaa.md';
  const CLOSED = 'articles/bbbbbbbbbbbb.md';
  const version = (id) => `articles-coming/${id.repeat(12)}.md`;
  const comingVersion = (post, title, status = 'draft') => `---\ntitle: ${title}\nversionOf: ${post}\nstatus: ${status}\n---\n`;
  const coming = () => ({
    commits: [
      { sha: 'c1', date: '2026-12-01T08:00:00Z', files: {
        [OFFER]: '---\ntitle: The offer\nstatus: published\n---\n',
        [CLOSED]: '---\ntitle: The issue\nstatus: published\n---\n',
        [version('1')]: comingVersion('aaaaaaaaaaaa', 'The offer, thrown away'),
        [version('2')]: comingVersion('aaaaaaaaaaaa', 'The offer in May', 'published'),
        [version('3')]: comingVersion('aaaaaaaaaaaa', 'The offer in April', 'published'),
        [version('4')]: comingVersion('bbbbbbbbbbbb', 'The issue, closed', 'scheduled'),
        [version('5')]: comingVersion('aaaaaaaaaaaa', 'The offer, by hand'),
        [version('6')]: comingVersion('zzzzzzzzzzzz', 'Of no post'),
      } },
      { sha: 'c2', date: '2026-12-02T08:00:00Z', files: { [version('1')]: undefined } },
      { sha: 'c3', date: '2026-12-03T08:00:00Z', message: saveMessage({ brought: [{ post: OFFER, version: version('2'), out: '2026-12-03T07:59:00.000Z', by: 'ebba' }], replaced: [{ post: OFFER, version: version('3') }] }), files: { [OFFER]: '---\ntitle: The offer in May\nstatus: published\n---\n', [version('2')]: undefined, [version('3')]: undefined } },
      { sha: 'c4', date: '2026-12-04T08:00:00Z', files: { [CLOSED]: undefined } },
      { sha: 'c5', date: '2026-12-04T08:01:00Z', message: saveMessage({ gone: [version('4')] }), files: { [version('4')]: undefined } },
      // Anyone may write the version writer's words: a save of an editor's own is a deletion.
      { sha: 'c6', date: '2026-12-05T08:00:00Z', message: saveMessage({ brought: [{ post: OFFER, version: version('5'), out: '2026-12-05T07:59:00.000Z', by: 'anna' }] }), files: { [version('5')]: undefined } },
      { sha: 'c7', date: '2026-12-06T08:00:00Z', files: { [version('6')]: undefined } },
    ],
    feed: [
      push(1, 'konzilo', '', '2026-12-01T08:00:05Z', 'c1', '0000000000000000000000000000000000000000'),
      push(2, 'ebba', 'Ebba Editor', '2026-12-02T08:00:05Z', 'c2', 'c1'),
      push(3, 'version-writer', 'version-writer', '2026-12-03T08:00:05Z', 'c3', 'c2'),
      push(4, 'anna', 'Anna Admin', '2026-12-04T08:00:05Z', 'c4', 'c3'),
      push(5, 'version-writer', 'version-writer', '2026-12-04T08:01:05Z', 'c5', 'c4'),
      push(6, 'ebba', 'Ebba Editor', '2026-12-05T08:00:05Z', 'c6', 'c5'),
      push(7, 'ebba', 'Ebba Editor', '2026-12-06T08:00:05Z', 'c7', 'c6'),
    ],
  });

  test('lists a coming version an editor deleted and one removed with its post, each named by its post, and none that went out', withService({ source: coming() }, async ({ deleted }) => {
    const { status, body } = await deleted('ebba');
    assert.equal(status, 200);
    assert.deepEqual(body.deleted.map(({ path, kind, collection, account, versionOf = null, withPost = false }) => ({ path, kind, collection, by: account?.login ?? null, versionOf, withPost })), [
      { path: version('6'), kind: 'version', collection: 'articles-coming', by: 'ebba', versionOf: { id: 'zzzzzzzzzzzz', title: null, post: 'gone' }, withPost: false },
      { path: version('5'), kind: 'version', collection: 'articles-coming', by: 'ebba', versionOf: { id: 'aaaaaaaaaaaa', title: 'The offer in May', post: 'there' }, withPost: false },
      { path: version('4'), kind: 'version', collection: 'articles-coming', by: 'version-writer', versionOf: { id: 'bbbbbbbbbbbb', title: 'The issue', post: 'deleted' }, withPost: true },
      { path: CLOSED, kind: 'post', collection: 'articles', by: 'anna', versionOf: null, withPost: false },
      { path: version('1'), kind: 'version', collection: 'articles-coming', by: 'ebba', versionOf: { id: 'aaaaaaaaaaaa', title: 'The offer in May', post: 'there' }, withPost: false },
    ], 'the two that went out, the one that is the post and the one before it, are in no row');
    assert.equal(body.more, false);
  }));

  // Forgejo records who pushed a save a moment after it, and of some saves never. Until it has,
  // a coming version whose file went in a save that reads as the version writer's is in no row,
  // since it would stand there as an editor's deletion of what went out.
  test('holds back a coming version that reads as gone out until Forgejo has recorded who pushed the save, and lists it only where that was not the version writer', withService({ source: (() => {
    const source = coming();
    source.feed = source.feed.filter(({ id }) => id !== 3 && id !== 6);
    return source;
  })() }, async ({ deleted, source }) => {
    const listed = async () => (await deleted('ebba', { collection: 'articles-coming' })).body.deleted.map(({ path }) => path);
    assert.deepEqual(await listed(), [version('6'), version('4'), version('1')], 'neither the two that went out nor the one an editor removed in the version writer\'s words');
    // The feed records the two pushes late, under events newer than any it held.
    const late = coming().feed;
    source.feed.push({ ...late.find(({ id }) => id === 3), id: 8 }, { ...late.find(({ id }) => id === 6), id: 9 });
    assert.deepEqual(await listed(), [version('6'), version('5'), version('4'), version('1')], 'the editor\'s own deletion, once its push is known');
  }));

  // A legal page's coming version is an Admin's alone (ADR 0098), deleted too: an Editor is told
  // so of its row, by the mark the lock of its form carries.
  test('marks a deleted coming version of a legal page as an Admin\'s alone to an Editor, and to an Admin not at all', withService({ source: (() => {
    const source = coming();
    source.commits.push({ sha: 'c8', date: '2026-12-07T08:00:00Z', files: { 'settings.json': JSON.stringify({ legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }) } });
    return source;
  })() }, async ({ deleted }) => {
    const marks = async (who) => Object.fromEntries((await deleted(who)).body.deleted.map(({ path, adminOnly = false }) => [path, adminOnly]));
    assert.deepEqual(await marks('ebba'), { [version('6')]: false, [version('5')]: true, [version('4')]: false, [CLOSED]: false, [version('1')]: true });
    assert.deepEqual(Object.values(await marks('anna')), [false, false, false, false, false]);
  }));

  test('lists a type\'s coming versions alone where they are chosen, a page at a time, counting none that went out', withService({ source: coming(), perPage: 2 }, async ({ deleted }) => {
    const first = await deleted('ebba', { collection: 'articles-coming' });
    assert.deepEqual(first.body.deleted.map(({ path }) => path), [version('6'), version('5')]);
    assert.equal(first.body.more, true);
    const second = await deleted('ebba', { collection: 'articles-coming', page: '2' });
    assert.deepEqual(second.body.deleted.map(({ path }) => path), [version('4'), version('1')]);
    assert.equal(second.body.more, false, 'the two that went out make no third page');
    assert.deepEqual((await deleted('ebba', { collection: 'articles' })).body.deleted.map(({ path }) => path), [CLOSED]);
  }));

  test('lists one type at a time, and a page at a time', withService({ perPage: 2 }, async ({ deleted }) => {
    assert.deepEqual((await deleted('anna', { collection: 'articles' })).body.deleted.map(({ path }) => path), [AGAIN, ARTICLE]);
    assert.deepEqual((await deleted('anna', { collection: 'authors' })).body, { deleted: [], more: false });
    const first = await deleted('anna');
    assert.deepEqual(first.body.deleted.map(({ path }) => path), [AGAIN, IMAGE]);
    assert.equal(first.body.more, true);
    const third = await deleted('anna', { page: '3' });
    assert.deepEqual(third.body.deleted.map(({ path }) => path), [ARTICLE]);
    assert.equal(third.body.more, false);
  }));

  test('learns the history once, and after that only what is new', withService({}, async ({ deleted, source, asked }) => {
    await deleted('ebba');
    asked.length = 0;
    await deleted('ebba');
    assert.deepEqual(asked.filter((one) => one.startsWith('/api/v1/repos/org/source/commits?') && one.includes('files=true')), [], 'nothing new, nothing walked');

    source.commits.push({ sha: 'c9', date: '2026-11-09T08:00:00Z', files: { [KEPT]: undefined } });
    asked.length = 0;
    const answer = await deleted('ebba');
    const walked = asked.filter((one) => one.startsWith('/api/v1/repos/org/source/commits?') && one.includes('files=true')).map((one) => new URL(one, 'http://x').searchParams);
    assert.deepEqual(walked.map((one) => [one.get('sha'), one.get('not')]), [['c9', 'c8']], 'only the commits after the last one learned');
    assert.equal(answer.body.deleted[0].path, KEPT);
  }));

  test('lists nothing the history no longer holds, as after a purge', withService({}, async ({ deleted, source }) => {
    assert.ok((await deleted('ebba')).body.deleted.some(({ path }) => path === ARTICLE));
    // The history written anew without the article, every commit after its first a new one.
    const purged = history().commits.map((one) => ({ ...one, sha: `p${one.sha}`, files: Object.fromEntries(Object.entries(one.files).filter(([path]) => path !== ARTICLE)) }));
    source.commits.splice(0, source.commits.length, ...purged);
    const answer = await deleted('ebba');
    assert.deepEqual(answer.body.deleted.map(({ path }) => path), [AGAIN, IMAGE, SHARED, TOPIC]);
    assert.equal(answer.body.deleted[0].commit, 'pc8');
  }));

  test('answers only someone who may write, and nothing but GET', withService({}, async ({ deleted }) => {
    assert.equal((await deleted(null)).status, 401);
    assert.equal((await deleted('rut')).status, 401);
    assert.equal((await deleted('ebba', { page: '0' })).status, 400);
    assert.equal((await deleted('ebba', { page: 'x' })).status, 400);
    assert.equal((await deleted('ebba', { collection: '../x' })).status, 400);
    assert.equal((await deleted('ebba', {}, 'POST')).status, 405);
  }));
});

describe('which source files are posts, terms and image library entries', () => {
  test('on a site in one language: a post, a term or a library entry in its collection\'s folder', () => {
    const deletable = deletableIn(SITE);
    assert.deepEqual(deletable('articles/aaaaaaaaaaaa.md'), { collection: 'articles', kind: 'post' });
    assert.deepEqual(deletable('topics/aaaaaaaaaaaa.json'), { collection: 'topics', kind: 'term' });
    assert.deepEqual(deletable('image-library/aaaaaaaaaaaa.json'), { collection: 'image-library', kind: 'image' });
    assert.deepEqual(deletable('document-library/aaaaaaaaaaaa.json'), { collection: 'document-library', kind: 'document' });
    assert.deepEqual(deletable('articles-coming/aaaaaaaaaaaa.md'), { collection: 'articles-coming', kind: 'version' }, 'a coming version, in the folder beside its type\'s');
    for (const path of ['articles-coming/aaaaaaaaaaaa.json', 'topics-coming/aaaaaaaaaaaa.json', 'articles-coming/en-GB/aaaaaaaaaaaa.md', 'articles/aaaaaaaaaaaa.json', 'topics/aaaaaaaaaaaa.md', 'articles/.gitkeep', 'articles/en-GB/aaaaaaaaaaaa.md', 'menus/main.json', 'settings.json', 'media/meadow.jpg', 'redirects.json', 'start.page.md', 'other/aaaaaaaaaaaa.md']) {
      assert.equal(deletable(path), null, path);
    }
  });

  test('on a site in several languages: each translation in its language\'s folder', () => {
    const deletable = deletableIn({ ...SITE, languages: [{ tag: 'sv-SE', main: true }, { tag: 'en-GB', main: false }] });
    assert.deepEqual(deletable('articles/en-GB/aaaaaaaaaaaa.md'), { collection: 'articles', kind: 'post' });
    assert.deepEqual(deletable('topics/sv-SE/aaaaaaaaaaaa.json'), { collection: 'topics', kind: 'term' });
    assert.deepEqual(deletable('image-library/aaaaaaaaaaaa.json'), { collection: 'image-library', kind: 'image' }, 'the library is in one language');
    assert.deepEqual(deletable('document-library/aaaaaaaaaaaa.json'), { collection: 'document-library', kind: 'document' }, 'so is the document library');
    assert.deepEqual(deletable('pages-coming/sv-SE/aaaaaaaaaaaa.md'), { collection: 'pages-coming', kind: 'version' });
    for (const path of ['pages-coming/aaaaaaaaaaaa.md', 'articles/aaaaaaaaaaaa.md', 'articles/de-DE/aaaaaaaaaaaa.md', 'image-library/sv-SE/aaaaaaaaaaaa.json', 'document-library/sv-SE/aaaaaaaaaaaa.json', 'documents/report-0123456789.pdf']) assert.equal(deletable(path), null, path);
  });
});
