// What the service answers of coming versions (ADR 0098), in its role for editors, against a
// stand-in for Forgejo: each coming version's publish status under its own path, apart from the
// posts', and a post's coming versions, each with its languages, its status, its moment, whether
// it dates the post, and who saved it last, with when, read from the source as its branch stands
// and from the last build's record, to whoever may write.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { siteDescription } from '../src/site-description.js';

const PEOPLE = {
  'token anna': { login: 'anna', full_name: 'Anna Admin', push: true },
  'token ebba': { login: 'ebba', full_name: 'Ebba Editor', push: true },
  'token rut': { login: 'rut', full_name: 'Rut Reviewer', push: false },
};

const IMAGES = { smallestWidth: 400, displayWidth: 1280 };
const TYPES = { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] }, page: { collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'] } };
const SITE = siteDescription({ language: 'en_GB', images: IMAGES, types: TYPES });
const TWO = siteDescription({ languages: ['en_GB', 'sv_SE'], images: IMAGES, types: TYPES });

const post = (fields, body = 'Text.\n') => `---\n${Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join('\n')}\n---\n${body}`;

const OFFER = 'articles/aaaaaaaaaaaa.md';
const DRAFT = 'articles-coming/cccccccccccc.md';
const SCHEDULED = 'articles-coming/dddddddddddd.md';
const LATER = 'articles-coming/eeeeeeeeeeee.md';

// The source as Forgejo holds it: its saves, oldest first, each with the account that pushed it,
// its moment and the files it wrote, a file it removed undefined.
const saves = () => [
  { sha: 'c1', by: 'anna', at: '2026-12-01T08:00:00Z', files: { [OFFER]: post({ title: 'The offer', status: 'published' }), 'articles/bbbbbbbbbbbb.md': post({ title: 'Another', status: 'published' }) } },
  { sha: 'c2', by: 'ebba', at: '2026-12-02T08:00:00Z', files: { [DRAFT]: post({ title: 'The offer, reworked', status: 'draft', versionOf: 'aaaaaaaaaaaa' }) } },
  { sha: 'c3', by: 'anna', at: '2026-12-03T08:00:00Z', files: { [LATER]: post({ title: 'The offer, closed', status: 'scheduled', moment: '2027-03-01T08:00:00Z', versionOf: 'aaaaaaaaaaaa', dateByMoment: true }) } },
  { sha: 'c4', by: 'ebba', at: '2026-12-04T08:00:00Z', files: { [SCHEDULED]: post({ title: 'The offer, open', status: 'scheduled', moment: '2027-01-01T08:00:00Z', versionOf: 'aaaaaaaaaaaa' }) } },
];

describe('the service\'s answers of coming versions', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-coming-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  const blobOf = (text) => `blob-${createHash('sha1').update(text).digest('hex')}`;

  const running = async ({ site = SITE, source = saves(), now = () => new Date('2026-12-15T10:00:00Z'), feedLate = false } = {}) => {
    const asked = [];
    // Whether the feed still lacks the latest push, as Forgejo writes it a moment after.
    const late = { is: feedLate };
    // What Forgejo cannot give just now, by the path below the repository's that it fails at.
    const down = new Set();
    const head = () => source.at(-1).sha;
    const files = () => {
      const held = {};
      for (const save of source) for (const [path, text] of Object.entries(save.files)) {
        if (text === undefined) delete held[path];
        else held[path] = text;
      }
      return held;
    };
    const get = async (url, { headers }) => {
      const address = new URL(url);
      const { pathname, searchParams } = address;
      asked.push(`${pathname}${address.search}`);
      const person = PEOPLE[headers.authorization];
      if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 404);
      if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 1, name: 'admins' }]);
      if (pathname === '/api/v1/teams/1/members') return answerOf([{ login: 'anna' }]);
      const below = pathname.slice('/api/v1/repos/org/source'.length);
      if (down.has(below)) return answerOf({ message: 'down' }, 500);
      if (below.startsWith('/contents/')) {
        const text = files()[decodeURIComponent(below.slice('/contents/'.length))];
        return text === undefined ? answerOf({}, 404) : answerOf({ type: 'file', content: Buffer.from(text).toString('base64') });
      }
      if (below === '/branches/main') return answerOf({ name: 'main', commit: { id: head() } });
      if (below === '/branches/konzilo-purges') return answerOf({}, 404);
      if (below === '/git/trees/main' || below === `/git/trees/${head()}`) return answerOf({ tree: Object.entries(files()).map(([path, text]) => ({ path, type: 'blob', sha: blobOf(text) })), truncated: false });
      if (below === '/git/blobs') {
        const texts = new Map(source.flatMap((save) => Object.values(save.files)).filter(Boolean).map((text) => [blobOf(text), text]));
        return answerOf(searchParams.get('shas').split(',').map((sha) => ({ sha, content: Buffer.from(texts.get(sha)).toString('base64'), encoding: 'base64' })));
      }
      if (below === '/activities/feeds') {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        const recorded = late.is ? source.slice(0, -1) : source;
        const feed = recorded.map((save, at) => ({ id: at + 1, op_type: 'commit_repo', act_user: { login: save.by, full_name: PEOPLE[`token ${save.by}`]?.full_name ?? '' }, created: save.at, content: JSON.stringify({ HeadCommit: { Sha1: save.sha }, CompareURL: at > 0 ? `org/source/compare/${source[at - 1].sha}...${save.sha}` : '' }) }));
        return answerOf(feed.reverse().slice((page - 1) * limit, page * limit));
      }
      if (below === '/commits') {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        const path = searchParams.get('path');
        let list = [...source].reverse();
        if (searchParams.has('sha')) list = list.slice(list.findIndex((one) => one.sha === searchParams.get('sha')));
        if (searchParams.has('not')) list = list.slice(0, list.findIndex((one) => one.sha === searchParams.get('not')));
        if (path) list = list.filter((one) => Object.hasOwn(one.files, path));
        return answerOf(list.slice((page - 1) * limit, page * limit).map((one) => ({ sha: one.sha, commit: { author: { name: 'Someone Else', date: one.at }, committer: { name: 'Someone Else', date: one.at } } })));
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    const control = buildControl(join(folder, `control-${(count += 1)}`));
    const collections = Object.values(site.types).map(({ collection }) => collection);
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      rolesToken: 'roles-token',
      control,
      site: () => site,
      isPost: (file) => file.endsWith('.md') && collections.includes(file.split('/')[0]),
      get,
      now,
      revisions: { now, sleep: async () => assert.fail('a save made lately is not waited for') },
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const answered = async (path, who, method = 'GET') => {
      const answer = await fetch(`${origin}${path}`, { method, headers: who ? { authorization: `token ${who}` } : {} });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
    };
    // What the last build read of each file, at the version the source holds of it now unless
    // another is given.
    const built = (posts, more = {}) => {
      const held = files();
      control.writeRecord({ source: head(), reason: null, at: '2026-12-14T10:00:00.000Z', posts: Object.fromEntries(Object.entries(posts).map(([file, about]) => [file, { version: held[file] === undefined ? 'gone' : blobOf(held[file]), refusals: [], warnings: [], address: null, shown: false, at: null, ...about }])), release: { held: {} }, refusals: [], warnings: [], ...more });
    };
    return {
      source,
      asked,
      late,
      down,
      built,
      status: (who = 'ebba') => answered('/_konzilo/status', who),
      versionsOf: (query, who = 'ebba', method = 'GET') => answered(`/_konzilo/coming-versions${query}`, who, method),
      save: (one) => source.push(one),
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

  const OFFER_BUILT = { id: 'aaaaaaaaaaaa', type: 'article', title: 'The offer', state: 'live', address: '/the-offer/', shown: true };
  const versionBuilt = (id, title, about) => ({ id, type: 'article', title, versionOf: 'aaaaaaaaaaaa', ...about });

  describe('of how publishing stands', () => {
    test('give each coming version\'s status under its own path, apart from the posts, named by its post\'s title', withService({}, async ({ built, status }) => {
      const foreseen = [{ field: 'slug', name: 'refusal.address-held', values: { address: '/another/', holder: 'Another' }, reason: 'held', foreseen: true, at: '2027-01-01T08:00:00Z' }];
      built({
        [OFFER]: OFFER_BUILT,
        [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }),
        [SCHEDULED]: versionBuilt('dddddddddddd', 'The offer, open', { state: 'waiting', at: '2027-01-01T08:00:00Z', foreseen }),
        [LATER]: versionBuilt('eeeeeeeeeeee', 'The offer, closed', { state: 'held-back', at: null, heldBy: { file: 'articles/bbbbbbbbbbbb.md', id: 'bbbbbbbbbbbb', type: 'article', title: 'Another', why: 'draft', at: null } }),
      });
      const { body } = await status();
      assert.deepEqual(body.posts.map(({ file }) => file), [OFFER, 'articles/bbbbbbbbbbbb.md'], 'no coming version among the posts');
      assert.deepEqual(body.coming.map(({ file, status: one, title, id, versionOf }) => ({ file, status: one, title, id, versionOf })), [
        { file: DRAFT, status: 'draft', title: 'The offer', id: 'cccccccccccc', versionOf: 'aaaaaaaaaaaa' },
        { file: SCHEDULED, status: 'scheduled', title: 'The offer', id: 'dddddddddddd', versionOf: 'aaaaaaaaaaaa' },
        { file: LATER, status: 'held-back', title: 'The offer', id: 'eeeeeeeeeeee', versionOf: 'aaaaaaaaaaaa' },
      ]);
      const [, scheduled, held] = body.coming;
      assert.deepEqual({ at: scheduled.at, foreseen: scheduled.foreseen }, { at: '2027-01-01T08:00:00Z', foreseen });
      assert.equal(held.heldBy.title, 'Another');
      assert.deepEqual(body.wentOut, [], 'none has gone out');
    }));

    test('give a failed one with each refusal, one of an unpublished post as waiting for its post, and none that has gone out', withService({}, async ({ built, status }) => {
      const refusals = [{ field: 'title', block: null, line: null, name: 'refusal.title-markup', values: {}, reason: 'markup', message: 'markup' }];
      built({
        [OFFER]: { ...OFFER_BUILT, state: 'off', shown: false },
        [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'refused', refusals }),
        [SCHEDULED]: versionBuilt('dddddddddddd', 'The offer, open', { state: 'waiting', why: 'post-unpublished', at: '2027-01-01T08:00:00Z' }),
        [LATER]: versionBuilt('eeeeeeeeeeee', 'The offer, closed', { state: 'live', out: '2026-12-10T08:00:00Z', wentOut: true }),
      }, { release: { held: { [LATER]: blobOf(saves()[2].files[LATER]) } } });
      const { body } = await status();
      assert.deepEqual(body.coming.map(({ file, status: one, at }) => ({ file, status: one, at })), [
        { file: DRAFT, status: 'failed', at: undefined },
        { file: SCHEDULED, status: 'waiting-for-post', at: '2027-01-01T08:00:00Z' },
      ]);
      assert.deepEqual(body.coming[0].refusals, refusals);
      // The one that has gone out is its post, and is told apart, by its file while that stands.
      assert.deepEqual(body.wentOut, [{ file: LATER, status: 'went-out', post: OFFER }]);
    }));

    test('give one that has gone out as its post also where its file has been saved since, and none a failed build took out', withService({}, async ({ built, status, save }) => {
      const out = { [OFFER]: OFFER_BUILT, [LATER]: versionBuilt('eeeeeeeeeeee', 'The offer, closed', { state: 'live', out: '2026-12-10T08:00:00Z', wentOut: true }) };
      built(out, { release: { held: { [LATER]: blobOf(saves()[2].files[LATER]) } } });
      save({ sha: 'c5', by: 'ebba', at: '2026-12-11T08:00:00Z', files: { [LATER]: post({ title: 'The offer, closed for good', status: 'published', versionOf: 'aaaaaaaaaaaa' }) } });
      const saved = (await status()).body;
      assert.deepEqual(saved.wentOut, [{ file: LATER, status: 'went-out', post: OFFER }]);
      assert.equal(saved.coming.some(({ file }) => file === LATER), false, 'and stands among the coming versions no more');
      built(out, { reason: 'the site could not be built' });
      const failed = (await status()).body;
      assert.deepEqual(failed.wentOut, []);
      assert.equal(failed.coming.find(({ file }) => file === LATER).status, 'failed');
    }));

    test('give one no build has read as being published, naming the post its file names, and one whose file cannot be read by what the last build read', withService({}, async ({ built, status, save }) => {
      built({ [OFFER]: OFFER_BUILT, [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }) });
      save({ sha: 'c5', by: 'ebba', at: '2026-12-05T08:00:00Z', files: { 'articles-coming/ffffffffffff.md': post({ title: 'A new one', status: 'published', versionOf: 'aaaaaaaaaaaa' }), 'articles-coming/gggggggggggg.md': post({ title: 'Of no post', versionOf: 'gone00000000' }), [DRAFT]: '---\ntitle: [broken\n---\nText.\n' } });
      const { body } = await status();
      const shown = body.coming.map(({ file, status: one, title, versionOf }) => ({ file, status: one, title, versionOf }));
      assert.deepEqual(shown.find(({ file }) => file === 'articles-coming/ffffffffffff.md'), { file: 'articles-coming/ffffffffffff.md', status: 'being-published', title: 'The offer', versionOf: 'aaaaaaaaaaaa' });
      assert.deepEqual(shown.find(({ file }) => file === 'articles-coming/gggggggggggg.md'), { file: 'articles-coming/gggggggggggg.md', status: 'being-published', title: 'Of no post', versionOf: 'gone00000000' }, 'by its own title where the last build read no such post');
      assert.deepEqual(shown.find(({ file }) => file === DRAFT), { file: DRAFT, status: 'being-published', title: 'The offer', versionOf: 'aaaaaaaaaaaa' });
    }));

    test('mark a coming version of a legal page as an Admin\'s alone to an Editor, and to an Admin not at all', withService({}, async ({ built, status, save }) => {
      built({ [OFFER]: OFFER_BUILT });
      const marks = async (who) => (await status(who)).body.coming.map(({ file, adminOnly = false }) => [file, adminOnly]);
      assert.deepEqual(await marks('ebba'), [[DRAFT, false], [SCHEDULED, false], [LATER, false]], 'on a site with no legal page');
      save({ sha: 'c5', by: 'anna', at: '2026-12-05T08:00:00Z', files: { 'settings.json': JSON.stringify({ legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }), 'articles-coming/ffffffffffff.md': post({ title: 'Another, reworked', status: 'draft', versionOf: 'bbbbbbbbbbbb' }) } });
      assert.deepEqual(await marks('ebba'), [[DRAFT, true], [SCHEDULED, true], [LATER, true], ['articles-coming/ffffffffffff.md', false]]);
      assert.deepEqual(await marks('anna'), [[DRAFT, false], [SCHEDULED, false], [LATER, false], ['articles-coming/ffffffffffff.md', false]]);
    }));

    test('say who saved each coming version last, and when, by the account of its push', withService({}, async ({ built, status }) => {
      built({ [OFFER]: OFFER_BUILT });
      const { body } = await status();
      assert.deepEqual(body.coming.map(({ file, saved, dateByMoment }) => ({ file, saved, dateByMoment })), [
        { file: DRAFT, saved: { moment: '2026-12-02T08:00:00Z', account: { login: 'ebba', name: 'Ebba Editor' } }, dateByMoment: false },
        { file: SCHEDULED, saved: { moment: '2026-12-04T08:00:00Z', account: { login: 'ebba', name: 'Ebba Editor' } }, dateByMoment: false },
        { file: LATER, saved: { moment: '2026-12-03T08:00:00Z', account: { login: 'anna', name: 'Anna Admin' } }, dateByMoment: true },
      ]);
    }));

    test('ask who saved a coming version last once while the source stands, and again after a save', withService({}, async ({ built, status, save, asked }) => {
      built({ [OFFER]: OFFER_BUILT });
      const lastAsked = () => asked.filter((one) => one.startsWith('/api/v1/repos/org/source/commits?path=')).length;
      await status();
      await status();
      assert.equal(lastAsked(), 3, 'once for each coming version');
      save({ sha: 'c5', by: 'anna', at: '2026-12-05T08:00:00Z', files: { [DRAFT]: post({ title: 'The offer, reworked again', status: 'draft', versionOf: 'aaaaaaaaaaaa' }) } });
      const { body } = await status();
      assert.deepEqual(body.coming[0].saved, { moment: '2026-12-05T08:00:00Z', account: { login: 'anna', name: 'Anna Admin' } });
      assert.equal(lastAsked(), 6);
    }));

    test('do not wait for the account of a save made lately, and ask again until Forgejo has recorded it', withService({ now: () => new Date('2026-12-04T08:00:30Z'), feedLate: true }, async ({ built, status, late }) => {
      built({ [OFFER]: OFFER_BUILT });
      const first = (await status()).body.coming.find(({ file }) => file === SCHEDULED);
      assert.deepEqual(first.saved, { moment: '2026-12-04T08:00:00Z', account: null }, 'the commit\'s own moment, and no account yet');
      late.is = false;
      const second = (await status()).body.coming.find(({ file }) => file === SCHEDULED);
      assert.deepEqual(second.saved, { moment: '2026-12-04T08:00:00Z', account: { login: 'ebba', name: 'Ebba Editor' } });
    }));

    // A coming version whose file Forgejo cannot give is answered by what the last build read of
    // it, and the posts' status, and every other coming version's, stands.
    test('give a coming version Forgejo cannot give by the last build\'s record, with the rest of how publishing stands', withService({}, async ({ built, status, versionsOf, down }) => {
      built({
        [OFFER]: OFFER_BUILT,
        [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }),
        [SCHEDULED]: versionBuilt('dddddddddddd', 'The offer, open', { state: 'waiting', at: '2027-01-01T08:00:00Z' }),
        [LATER]: versionBuilt('eeeeeeeeeeee', 'The offer, closed', { state: 'waiting', at: '2027-03-01T08:00:00Z' }),
      });
      down.add('/git/blobs');
      const files = await status();
      assert.equal(files.status, 200);
      assert.deepEqual(files.body.posts.map(({ file, status: one }) => [file, one]), [[OFFER, 'being-published'], ['articles/bbbbbbbbbbbb.md', 'being-published']]);
      assert.deepEqual(files.body.coming.map(({ file, status: one, title, versionOf, at }) => ({ file, status: one, title, versionOf, at })), [
        { file: DRAFT, status: 'draft', title: 'The offer', versionOf: 'aaaaaaaaaaaa', at: undefined },
        { file: SCHEDULED, status: 'scheduled', title: 'The offer', versionOf: 'aaaaaaaaaaaa', at: '2027-01-01T08:00:00Z' },
        { file: LATER, status: 'scheduled', title: 'The offer', versionOf: 'aaaaaaaaaaaa', at: '2027-03-01T08:00:00Z' },
      ]);
      const listed = await versionsOf('?collection=articles&post=aaaaaaaaaaaa');
      assert.equal(listed.status, 200);
      assert.deepEqual(listed.body.versions.map(({ id, languages }) => [id, languages[0].status, languages[0].moment]), [['dddddddddddd', 'scheduled', '2027-01-01T08:00:00Z'], ['eeeeeeeeeeee', 'scheduled', '2027-03-01T08:00:00Z'], ['cccccccccccc', 'draft', null]]);
      // Once Forgejo gives them, each is read, as one it left out of an answer is.
      down.clear();
      assert.equal((await status()).body.coming.find(({ file }) => file === LATER).dateByMoment, true);
    }));

    test('give every coming version, with no account of who saved it last, where Forgejo cannot tell where the branch stands', withService({}, async ({ built, status, down }) => {
      built({ [OFFER]: OFFER_BUILT, [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }) });
      down.add('/branches/main');
      const { status: code, body } = await status();
      assert.equal(code, 200);
      assert.deepEqual(body.coming.map(({ file, saved }) => [file, saved]), [[DRAFT, null], [SCHEDULED, null], [LATER, null]]);
      assert.equal(body.coming[0].status, 'draft');
    }));

    test('hold no coming version where the site has none, and ask Forgejo nothing more for it', withService({ source: saves().slice(0, 1) }, async ({ built, status, asked }) => {
      built({ [OFFER]: OFFER_BUILT });
      assert.deepEqual((await status()).body.coming, []);
      assert.deepEqual(asked.filter((one) => one.startsWith('/api/v1/repos/org/source/')), ['/api/v1/repos/org/source/git/trees/main?recursive=true&per_page=1000&page=1']);
    }));

    test('read what a coming version\'s file says once for each version of it', withService({}, async ({ built, status, save, asked }) => {
      built({ [OFFER]: OFFER_BUILT });
      const blobsAsked = () => asked.filter((one) => one.startsWith('/api/v1/repos/org/source/git/blobs')).flatMap((one) => new URL(one, 'http://x').searchParams.get('shas').split(','));
      await status();
      await status();
      assert.equal(blobsAsked().length, 3);
      save({ sha: 'c5', by: 'anna', at: '2026-12-05T08:00:00Z', files: { [DRAFT]: post({ title: 'The offer, reworked again', status: 'draft', versionOf: 'aaaaaaaaaaaa' }) } });
      await status();
      assert.equal(blobsAsked().length, 4, 'the one that changed alone');
    }));
  });

  describe('of a post\'s coming versions', () => {
    test('are for whoever may write alone, by GET, of a post of a type the site has', withService({}, async ({ versionsOf }) => {
      const query = '?collection=articles&post=aaaaaaaaaaaa';
      assert.equal((await versionsOf(query, null)).status, 401);
      assert.equal((await versionsOf(query, 'rut')).status, 401, 'a Reviewer reads coming versions in the live preview');
      assert.equal((await versionsOf(query, 'ebba')).status, 200);
      assert.equal((await versionsOf(query, 'ebba')).headers.get('cache-control'), 'no-store');
      assert.equal((await versionsOf(query, 'ebba', 'POST')).status, 405);
      assert.equal((await versionsOf('?collection=articles', 'ebba')).status, 400);
      assert.equal((await versionsOf('?post=aaaaaaaaaaaa', 'ebba')).status, 400);
      assert.equal((await versionsOf('?collection=articles&post=../x', 'ebba')).status, 400);
      assert.equal((await versionsOf('?collection=notes&post=aaaaaaaaaaaa', 'ebba')).status, 404);
    }));

    test('give those that name the post, in the order of their moments, drafts last, each with its status, its moment, whether it dates the post, and its last save', withService({}, async ({ built, versionsOf, save }) => {
      save({ sha: 'c5', by: 'anna', at: '2026-12-05T08:00:00Z', files: {
        'articles-coming/ffffffffffff.md': post({ title: 'Of another post', status: 'scheduled', moment: '2026-12-24T08:00:00Z', versionOf: 'bbbbbbbbbbbb' }),
        'pages-coming/hhhhhhhhhhhh.md': post({ title: 'Of another type', status: 'scheduled', moment: '2026-12-24T08:00:00Z', versionOf: 'aaaaaaaaaaaa' }),
        'articles-coming/bbbbbbbbbbbb.md': post({ title: 'By its triggers', status: 'scheduled', versionOf: 'aaaaaaaaaaaa' }),
      } });
      const triggers = [[{ published: [[{ words: 'launch' }]], since: '2026-01-01T00:00:00Z', happened: false }]];
      built({
        [OFFER]: OFFER_BUILT,
        [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }),
        [SCHEDULED]: versionBuilt('dddddddddddd', 'The offer, open', { state: 'waiting', at: '2027-01-01T08:00:00.000Z' }),
        'articles-coming/bbbbbbbbbbbb.md': versionBuilt('bbbbbbbbbbbb', 'By its triggers', { state: 'waiting', at: null, triggers, terms: [] }),
      });
      const { body } = await versionsOf('?collection=articles&post=aaaaaaaaaaaa');
      assert.deepEqual(body.versions.map(({ id, collection, languages }) => ({ id, collection, languages: languages.map(({ language, file, status, moment, dateByMoment, saved }) => ({ language, file, status, moment, dateByMoment, saved })) })), [
        { id: 'dddddddddddd', collection: 'articles-coming', languages: [{ language: null, file: SCHEDULED, status: 'scheduled', moment: '2027-01-01T08:00:00Z', dateByMoment: false, saved: { moment: '2026-12-04T08:00:00Z', account: { login: 'ebba', name: 'Ebba Editor' } } }] },
        { id: 'eeeeeeeeeeee', collection: 'articles-coming', languages: [{ language: null, file: LATER, status: 'being-published', moment: '2027-03-01T08:00:00Z', dateByMoment: true, saved: { moment: '2026-12-03T08:00:00Z', account: { login: 'anna', name: 'Anna Admin' } } }] },
        { id: 'bbbbbbbbbbbb', collection: 'articles-coming', languages: [{ language: null, file: 'articles-coming/bbbbbbbbbbbb.md', status: 'scheduled', moment: null, dateByMoment: false, saved: { moment: '2026-12-05T08:00:00Z', account: { login: 'anna', name: 'Anna Admin' } } }] },
        { id: 'cccccccccccc', collection: 'articles-coming', languages: [{ language: null, file: DRAFT, status: 'draft', moment: null, dateByMoment: false, saved: { moment: '2026-12-02T08:00:00Z', account: { login: 'ebba', name: 'Ebba Editor' } } }] },
      ]);
      assert.deepEqual(body.versions[2].languages[0].triggers, triggers, 'with what its status has');
      assert.deepEqual((await versionsOf('?collection=articles&post=cccccccccccc')).body, { versions: [] }, 'none for a post that has none');
    }));

    test('tell of each language whether its file says it is a draft, so that one saved since the last build is told by what it is saved as', withService({}, async ({ built, versionsOf, save }) => {
      save({ sha: 'c5', by: 'anna', at: '2026-12-05T08:00:00Z', files: { 'articles-coming/ffffffffffff.md': post({ title: 'Just begun', status: 'draft', versionOf: 'aaaaaaaaaaaa' }) } });
      built({
        [OFFER]: OFFER_BUILT,
        [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }),
        [SCHEDULED]: versionBuilt('dddddddddddd', 'The offer, open', { state: 'waiting', at: '2027-01-01T08:00:00.000Z' }),
      });
      const { body } = await versionsOf('?collection=articles&post=aaaaaaaaaaaa');
      assert.deepEqual(Object.fromEntries(body.versions.map(({ id, languages: [one] }) => [id, [one.status, one.draft]])), {
        dddddddddddd: ['scheduled', false],
        eeeeeeeeeeee: ['being-published', false],
        cccccccccccc: ['draft', true],
        ffffffffffff: ['being-published', true],
      });
    }));

    test('give each language its own title, as its file holds it, apart from its post\'s, which names it elsewhere', withService({}, async ({ built, versionsOf }) => {
      built({ [OFFER]: OFFER_BUILT, [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }) });
      const { body } = await versionsOf('?collection=articles&post=aaaaaaaaaaaa');
      assert.deepEqual(Object.fromEntries(body.versions.map(({ id, languages: [one] }) => [id, [one.ownTitle, one.title]])), {
        dddddddddddd: ['The offer, open', 'The offer'],
        eeeeeeeeeeee: ['The offer, closed', 'The offer'],
        cccccccccccc: ['The offer, reworked', 'The offer'],
      });
    }));

    test('give a draft of a post that is not published as waiting for its post, by its own title', withService({}, async ({ built, versionsOf }) => {
      built({ [OFFER]: { ...OFFER_BUILT, state: 'off', shown: false }, [DRAFT]: versionBuilt('cccccccccccc', 'The offer, reworked', { state: 'off' }) });
      const { body } = await versionsOf('?collection=articles&post=aaaaaaaaaaaa');
      const [draft] = body.versions.find(({ id }) => id === 'cccccccccccc').languages;
      assert.deepEqual({ status: draft.status, draft: draft.draft, waitsForPost: draft.waitsForPost, ownTitle: draft.ownTitle, title: draft.title }, { status: 'draft', draft: true, waitsForPost: true, ownTitle: 'The offer, reworked', title: 'The offer' });
    }));

    test('give each coming version its languages, in the site\'s order, each with its own status, and place it by the earliest of their moments', withService({
      site: TWO,
      source: [
        { sha: 'c1', by: 'anna', at: '2026-12-01T08:00:00Z', files: { 'articles/en-GB/aaaaaaaaaaaa.md': post({ title: 'The offer', status: 'published' }), 'articles/sv-SE/aaaaaaaaaaaa.md': post({ title: 'Erbjudandet', status: 'published' }) } },
        { sha: 'c2', by: 'ebba', at: '2026-12-02T08:00:00Z', files: {
          'articles-coming/sv-SE/cccccccccccc.md': post({ title: 'Erbjudandet, nytt', status: 'scheduled', moment: '2027-02-01T08:00:00Z', versionOf: 'aaaaaaaaaaaa', translationsTogether: false }),
          'articles-coming/en-GB/cccccccccccc.md': post({ title: 'The offer, new', status: 'draft', versionOf: 'aaaaaaaaaaaa', translationsTogether: false }),
          'articles-coming/en-GB/dddddddddddd.md': post({ title: 'The offer, later', status: 'scheduled', moment: '2027-03-01T08:00:00Z', versionOf: 'aaaaaaaaaaaa' }),
        } },
      ],
    }, async ({ built, versionsOf, status }) => {
      built({ 'articles/en-GB/aaaaaaaaaaaa.md': OFFER_BUILT, 'articles/sv-SE/aaaaaaaaaaaa.md': { ...OFFER_BUILT, title: 'Erbjudandet' } });
      const { body } = await versionsOf('?collection=articles&post=aaaaaaaaaaaa');
      assert.deepEqual(body.versions.map(({ id, languages }) => ({ id, languages: languages.map(({ language, moment }) => ({ language, moment })) })), [
        { id: 'cccccccccccc', languages: [{ language: 'en-GB', moment: null }, { language: 'sv-SE', moment: '2027-02-01T08:00:00Z' }] },
        { id: 'dddddddddddd', languages: [{ language: 'en-GB', moment: '2027-03-01T08:00:00Z' }] },
      ]);
      assert.deepEqual((await status()).body.coming.map(({ file, title }) => ({ file, title })), [
        { file: 'articles-coming/en-GB/cccccccccccc.md', title: 'The offer' },
        { file: 'articles-coming/en-GB/dddddddddddd.md', title: 'The offer' },
        { file: 'articles-coming/sv-SE/cccccccccccc.md', title: 'Erbjudandet' },
      ], 'each by its post\'s title in its language');
    }));
  });
});
