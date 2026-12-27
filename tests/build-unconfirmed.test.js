// A change only an Admin may make, or only the feed reader or a data source, whose pusher Forgejo's
// feed names late (ADR 0008), built with real Git repositories, the real intake command and the real
// lookup of who pushed what, with only Forgejo's feed and teams, Git LFS, Astro and the clock
// standing in: while the feed has not named the push, the rest of the build goes live and the change
// waits at the version last accepted, on its way; once the feed names an Admin, 40 seconds on, one
// build takes the settings live with no new save, and none for the push named again; a non-Admin
// named late is refused; a newer save supersedes an older one; a restart goes on waiting; and a push
// still unnamed after ten minutes is refused in words of its own. A feed's post, a data source's and
// a source's dataset wait in the same way for their own account, a document a source added stays
// the source's, and an Admin's yes to what a source removes holds until it is removed.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { buildOnRequest } from '../src/build/requests.js';
import { forgejoRoles, UNCONFIRMED_FOR } from '../src/build/roles.js';
import { publishStatus } from '../src/build/status.js';
import { feedPostFile, releasedFile } from '../src/feeds/post.js';
import { rowKey } from '../src/format/datasets.js';
import { refusedOf } from '../src/service/source-records.js';
import { sourcePostFile } from '../src/service/source-writes.js';
import { siteDescription } from '../src/site-description.js';
import { SOURCE_SUCCESSES } from '../src/source-successes.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { sourcePost } from './lib/intake.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const description = {
  language: 'en_GB',
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } },
};
const POST = 'articles/aaaaaaaaaaaa.md';
const START = Date.parse('2026-12-20T12:00:00Z');
const article = (body) => sourcePost({ title: 'The offer', slug: 'offer', status: 'published', date: '2026-10-01T08:00:00Z' }, body);
const settings = (title) => `${JSON.stringify({ title })}\n`;
const run = promisify(execFile);

describe('a change whose pusher the feed names late', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-build-unconfirmed-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site, as `described` declares it, whose source an Admin, `ada`, made, which the feed names at
  // once; `edith` is an Editor.
  const newSite = (described = description) => {
    const root = join(folder, `site-${(count += 1)}`);
    mkdirSync(root);
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: ENV });
    const bare = (name) => {
      const path = join(root, `${name}.git`);
      mkdirSync(path);
      git(path, 'init', '--quiet', '--bare', '--initial-branch=main');
      return path;
    };
    const remote = { source: bare('source'), content: bare('content') };
    const writing = join(root, 'writing');
    mkdirSync(writing);
    git(writing, 'init', '--quiet', '--initial-branch=main');
    git(writing, 'remote', 'add', 'origin', remote.source);
    const clock = { now: START };
    const moment = () => new Date(clock.now).toISOString();

    // Forgejo's feed, newest last, and each push's commit and the one it went from.
    const feed = [];
    const pushes = new Map();
    // Names who pushed `sha`, as the feed writes a push down.
    const name = (sha, login) => {
      const { before: from } = pushes.get(sha);
      feed.push({ id: feed.length + 1, op_type: 'commit_repo', ref_name: 'refs/heads/main', created: moment(), act_user: { login }, content: JSON.stringify({ HeadCommit: { Sha1: sha }, CompareURL: from ? `org/source/compare/${from}...${sha}` : '' }) });
    };
    // The bytes Git LFS holds, by their hash, which a checkout is given as it fetches them.
    const stored = new Map();
    const lfs = async (program, args, options) => {
      if (args[0] !== 'lfs') return run(program, args, options);
      if (args[1] === 'fetch') {
        for (const [oid, bytes] of stored) {
          const object = join(options.cwd, '.git', 'lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4), oid);
          mkdirSync(dirname(object), { recursive: true });
          writeFileSync(object, bytes);
        }
      }
      return { stdout: '' };
    };

    // One save of `changes`, a file's text by its path, null for one it deletes and bytes for one
    // Git LFS holds, which the feed names at once where `by` says who pushed it.
    const commit = (changes, by = null) => {
      for (const [path, contents] of Object.entries(changes)) {
        if (contents === null) {
          rmSync(join(writing, path));
          continue;
        }
        if (Buffer.isBuffer(contents)) {
          const oid = createHash('sha256').update(contents).digest('hex');
          stored.set(oid, contents);
          mkdirSync(dirname(join(writing, path)), { recursive: true });
          writeFileSync(join(writing, path), `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${contents.length}\n`);
          continue;
        }
        mkdirSync(dirname(join(writing, path)), { recursive: true });
        writeFileSync(join(writing, path), contents);
      }
      let from = null;
      try {
        from = git(writing, 'rev-parse', 'HEAD').trim();
      } catch {
        // The first save.
      }
      git(writing, 'add', '--all');
      git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', '--message=A save');
      git(writing, 'push', '--quiet', 'origin', 'main');
      const sha = git(writing, 'rev-parse', 'HEAD').trim();
      pushes.set(sha, { before: from });
      if (by) name(sha, by);
      return sha;
    };
    const respond = (body) => ({ ok: true, json: async () => body });
    const get = async (url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.includes('/orgs/')) return respond(searchParams.get('page') === '1' || !searchParams.get('page') ? [{ id: 7, name: 'admins' }, { id: 8, name: 'editors' }] : []);
      if (pathname.includes('/teams/7/members')) return respond(searchParams.get('page') === '1' || !searchParams.get('page') ? [{ login: 'ada' }] : []);
      if (pathname.includes('/activities/feeds')) {
        const page = Number(searchParams.get('page'));
        const limit = Number(searchParams.get('limit'));
        return respond([...feed].reverse().slice((page - 1) * limit, page * limit));
      }
      throw new Error(`nothing to say of ${url}`);
    };

    const siteFolder = join(root, 'site');
    mkdirSync(siteFolder);
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(described));
    const access = { user: 'builder', token: 'a-token', home: root };
    const source = sourceRepository({ remote: `file://${remote.source}`, folder: join(root, 'source'), access, command: lfs });
    const content = contentRepository({ remote: `file://${remote.content}`, folder: join(siteFolder, 'content'), access, command: lfs });
    const control = buildControl(join(root, 'control'));
    mkdirSync(join(root, 'public'));
    const live = releases(join(root, 'public'));
    // What the site's build was last told of when each data source last succeeded, which the
    // release's pages say.
    let told = null;
    const astro = async ({ environment }) => {
      told = JSON.parse(environment[SOURCE_SUCCESSES]);
      const into = join(root, 'dist');
      rmSync(into, { recursive: true, force: true });
      mkdirSync(into);
      writeFileSync(join(into, 'index.html'), 'built');
      return into;
    };
    const intake = intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder, contentFolder: content.folder, environment: { PATH: process.env.PATH, HOME: root, KONZILO_VIDEO_SERVICES: 'off' }, limit: ENDS_WITHIN });

    // The builder, as its program makes it, on this site's folders: a new one is the builder
    // after a restart.
    const builder = () => {
      const roles = forgejoRoles({ forgejo: 'http://forgejo', repository: 'org/source', token: 'a-token', instance: 'konzilo', folder: join(root, 'roles'), get, now: () => new Date(clock.now), sleep: async (ms) => { clock.now += ms; } });
      const build = siteBuild({ site: 'a-site', origin: 'http://localhost:1', code: 'the code', source, content, roles, control, live, astro, intake, now: () => new Date(clock.now), warn: () => {} });
      return { roles, build, recheck: roles.recheck({ source, request: () => control.request(), warn: () => {} }) };
    };
    let running = builder();
    // The builder's life until `ms` after the start, each second it sleeps a second of the clock:
    // how many builds it made.
    const until = async (ms) => {
      let builds = 0;
      await buildOnRequest({
        control,
        build: async () => {
          builds += 1;
          await running.build();
        },
        recheck: running.recheck,
        sleep: async (pause) => {
          clock.now += pause;
        },
        going: () => clock.now < START + ms || control.requested(),
      });
      return builds;
    };
    commit({ 'settings.json': settings('First'), [POST]: article('No offer is open.') }, 'ada');
    return {
      clock,
      commit,
      name,
      until,
      control,
      restart: () => {
        running = builder();
      },
      shown: (path) => readFileSync(join(content.folder, path), 'utf8'),
      told: () => told,
      // The publish status of a post, at the version the branch holds.
      postStatus: (path = POST) => publishStatus(control.record(), path, git(remote.source, 'rev-parse', `main:${path}`).trim()),
      refusals: () => (control.record()?.refusals ?? []).map(({ file, name: refusal, values }) => ({ file, name: refusal, ...(values?.by ? { by: values.by } : {}) })),
      log: () => readFileSync(join(root, 'control', 'build-log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)),
    };
  };

  // The first build, of the Admin's site, and the Admin's change of the settings, unnamed, with an
  // Editor's post saved after it, named at once, which one build reads.
  const waiting = async (site) => {
    site.control.request();
    assert.equal(await site.until(0), 1);
    const settled = site.commit({ 'settings.json': settings('Second') });
    site.commit({ [POST]: article('The offer is open.') }, 'edith');
    site.control.request();
    return settled;
  };

  test('goes live once the feed names the Admin, 40 seconds on, with no new save, while the rest of its build went live at once', async () => {
    const site = newSite();
    const settled = await waiting(site);
    assert.equal(await site.until(15_000), 1);
    assert.match(site.shown('articles/offer.md'), /The offer is open\./, 'the Editor\'s post goes live at once');
    assert.equal(site.postStatus().status, 'live');
    assert.match(site.shown('settings.json'), /"First"/, 'the site keeps the settings last accepted');
    const record = site.control.record();
    assert.deepEqual(record.refusals, [], 'nothing says the settings failed');
    assert.deepEqual(record.unconfirmed, [{ file: 'settings.json', commit: settled }], 'they are on their way');
    assert.equal(record.outcome, 'live');

    site.clock.now = START + 40_000;
    site.name(settled, 'ada');
    assert.equal(await site.until(60_000), 1, 'one build once the feed names the Admin');
    assert.match(site.shown('settings.json'), /"Second"/);
    assert.deepEqual(site.control.record().unconfirmed, []);
    assert.deepEqual(site.refusals(), []);
    // The time from the push to its pusher named, in the build's record and its line in the log.
    const late = site.control.record().pushes.find(({ commit }) => commit === settled);
    assert.equal(late.late, true);
    assert.equal(late.seen, new Date(START).toISOString(), 'seen as the build that first read it began');
    const took = Date.parse(late.named) - Date.parse(late.seen);
    assert.ok(took >= 40_000 && took < 55_000, `named within one look of the feed after it named the push, ${took} ms`);
    assert.deepEqual(site.log().at(-1).pushes.find(({ commit }) => commit === settled), late);

    site.name(settled, 'ada');
    assert.equal(await site.until(120_000), 0, 'the push named again builds nothing more');
  });

  test('is refused where the feed names a non-Admin late, naming them', async () => {
    const site = newSite();
    const settled = await waiting(site);
    await site.until(15_000);
    site.clock.now = START + 40_000;
    site.name(settled, 'edith');
    assert.equal(await site.until(60_000), 1);
    assert.match(site.shown('settings.json'), /"First"/);
    assert.deepEqual(site.refusals(), [{ file: 'settings.json', name: 'refusal.admin-file', by: 'edith' }]);
  });

  test('is superseded by a newer save of the same file, and the older push named builds nothing', async () => {
    const site = newSite();
    const older = await waiting(site);
    await site.until(15_000);
    const newer = site.commit({ 'settings.json': settings('Third') });
    site.control.request();
    assert.equal(await site.until(31_000), 1);
    assert.deepEqual(site.control.record().unconfirmed, [{ file: 'settings.json', commit: newer }]);
    site.name(older, 'ada');
    assert.equal(await site.until(60_000), 0, 'the older push named asks for no build');
    assert.match(site.shown('settings.json'), /"First"/, 'never the older save alone');
    site.name(newer, 'ada');
    assert.equal(await site.until(90_000), 1);
    assert.match(site.shown('settings.json'), /"Third"/);
  });

  test('goes on waiting across a restart of the builder', async () => {
    const site = newSite();
    const settled = await waiting(site);
    await site.until(15_000);
    site.restart();
    site.clock.now = START + 50_000;
    site.name(settled, 'ada');
    assert.equal(await site.until(70_000), 1);
    assert.match(site.shown('settings.json'), /"Second"/);
  });

  test('is refused in words of its own where the feed has not named the push in ten minutes, and nothing builds after', async () => {
    const site = newSite();
    await waiting(site);
    assert.equal(await site.until(UNCONFIRMED_FOR - 1_000), 1, 'no build while it waits');
    assert.equal(await site.until(UNCONFIRMED_FOR + 30_000), 1, 'one build once it has waited its time');
    assert.match(site.shown('settings.json'), /"First"/);
    assert.deepEqual(site.refusals(), [{ file: 'settings.json', name: 'refusal.pusher-unconfirmed' }]);
    assert.deepEqual(site.control.record().unconfirmed, []);
    assert.equal(site.control.record().pushes.find(({ over }) => over)?.named, null);
    assert.equal(await site.until(UNCONFIRMED_FOR + 120_000), 0);
  });

  test('to a legal page in a publishing set holds the set as one that waits, not as one refused, and the set goes out together once the feed names the Admin', async () => {
    const site = newSite();
    const PRIVACY = 'articles/bbbbbbbbbbbb.md';
    site.commit({ 'settings.json': `${JSON.stringify({ title: 'First', legalPages: { privacyPolicy: 'bbbbbbbbbbbb' } })}\n` }, 'ada');
    site.control.request();
    assert.equal(await site.until(0), 1);
    const LAUNCH = 'articles/cccccccccccc.md';
    site.commit({
      [LAUNCH]: sourcePost({ title: 'The launch', slug: 'launch', status: 'published', date: '2026-12-01T08:00:00Z' }, 'It opens.'),
      'publishing-sets.json': `${JSON.stringify({ sets: [{ members: [{ post: 'bbbbbbbbbbbb' }, { post: 'cccccccccccc' }] }] })}\n`,
    }, 'edith');
    const late = site.commit({ [PRIVACY]: sourcePost({ title: 'Privacy', slug: 'privacy', status: 'published', date: '2026-12-02T08:00:00Z' }, 'We keep nothing.') });
    site.control.request();
    assert.equal(await site.until(15_000), 1);
    assert.equal(site.postStatus(PRIVACY).waitsForFeed, true);
    const { status, heldBy } = site.postStatus(LAUNCH);
    assert.deepEqual({ status, why: heldBy.why, title: heldBy.title }, { status: 'held-back', why: 'unconfirmed', title: 'Privacy' });
    site.clock.now = START + 40_000;
    site.name(late, 'ada');
    assert.equal(await site.until(60_000), 1);
    assert.deepEqual([site.postStatus(PRIVACY).status, site.postStatus(LAUNCH).status], ['live', 'live']);
    assert.match(site.shown('articles/launch.md'), /It opens\./);
  });

  // What a feed's item and a data source's run make, which the feed reader's account and the
  // source's alone may change, each pushed as they push it.
  describe('of the feed reader\'s or of a data source\'s', () => {
    const machines = {
      language: 'en_GB',
      types: {
        ...description.types,
        release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } },
      },
      datasets: { 'share-price': { label: 'Share price', columns: [{ name: 'day', type: 'date', required: true, label: 'Day' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'day', source: 'exchange' } },
      sources: { exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['release'], datasets: ['share-price'], every: 15, staleAfter: 60 } },
    };
    const checked = siteDescription(machines);
    const FEED = 'feed-reader';
    const EXCHANGE = 'source-exchange';
    const fromFeed = { feed: true };
    const fromExchange = { source: { field: 'Stock exchange' } };

    const itemPost = (text) => feedPostFile({ id: 'item-1', title: 'Harbour opens', text: { html: `<p>${text}</p>` }, date: '2026-12-19T09:00:00Z', link: 'https://news.example.com/harbour' }, { site: checked, type: checked.types.story, seen: '2026-12-19T09:01:00Z', now: '2026-12-19T09:01:00Z' }).text;
    const releasePost = (body, { slug = 'year-end-report', documents = {} } = {}) => sourcePostFile({ type: 'release', key: slug, title: 'Year-end report', date: '2026-12-19T07:00:00Z', fields: Object.keys(documents).length > 0 ? { file: [] } : {}, body }, { source: 'exchange', type: checked.types.release, slug, version: body, documents });
    const DOCUMENT = 'd0c000000001';
    const ORIGINAL = 'documents/report-0123456789.pdf';
    const entry = (title) => ({ [`document-library/${DOCUMENT}.json`]: `${JSON.stringify({ title, slug: 'report', file: `/${ORIGINAL}` }, null, 2)}\n` });
    const prices = (...closes) => `day,close\n${closes.map((close, at) => `2026-12-${String(at + 1).padStart(2, '0')},${close}\n`).join('')}`;

    // Each kind of file they write: its source file, its text at each of two versions, what shows
    // the second on the site, whose it is, and the refusals of a change that is not theirs.
    const KINDS = [
      { what: 'a feed\'s post', file: 'articles/f00d00000001.md', shows: 'articles/harbour-opens.md', versions: ['At dawn.', 'At noon.'], text: itemPost, login: FEED, of: { post: true, from: fromFeed }, refused: 'refusal.feed-post', unnamed: 'refusal.feed-post-unconfirmed' },
      { what: 'a data source\'s post', file: 'releases/f00d00000002.md', shows: 'releases/year-end-report.md', versions: ['Net sales rose.', 'Net sales fell.'], text: releasePost, login: EXCHANGE, of: { post: true, from: fromExchange }, refused: 'refusal.source-post', unnamed: 'refusal.source-post-unconfirmed' },
      { what: 'a data source\'s dataset', file: 'datasets/share-price.csv', shows: 'datasets/share-price.csv', versions: ['118.25', '99.5'], text: prices, login: EXCHANGE, of: { dataset: { name: 'share-price', label: 'Share price' }, from: fromExchange }, refused: 'refusal.source-dataset', unnamed: 'refusal.source-dataset-unconfirmed' },
    ];

    // Every refusal of the last build, a post's of its own among them: each { file, name, by }.
    const refused = (site) => {
      const { refusals, posts } = site.control.record();
      return [...refusals, ...Object.entries(posts).flatMap(([file, post]) => post.refusals.map((refusal) => ({ ...refusal, file })))].map(({ file, name, values }) => ({ file, name, ...(values.by ? { by: values.by } : {}) }));
    };
    // A site a build has read, `before` pushed and named at once by `login`, and then `changes`
    // pushed, which the feed does not name in the 15 seconds the next build waits: gives its commit.
    const pushedLate = async (site, changes, { before: earlier = null, login = null } = {}) => {
      if (earlier) site.commit(earlier, login);
      site.control.request();
      assert.equal(await site.until(0), 1);
      const late = site.commit(changes);
      site.control.request();
      assert.equal(await site.until(15_000), 1);
      return late;
    };

    for (const { what, file, shows, versions: [first, second], text, login, of, refused: refusal, unnamed } of KINDS) {
      test(`${what} goes live once the feed names its account, by one build, and is told as on its way meanwhile`, async () => {
        const site = newSite(machines);
        const late = await pushedLate(site, { [file]: text(second), [POST]: article('The offer is open.') }, { before: { [file]: text(first) }, login });
        assert.ok(site.shown(shows).includes(first), 'the site keeps the version last accepted');
        assert.match(site.shown('articles/offer.md'), /The offer is open\./, 'the rest of the build goes live at once');
        assert.deepEqual(refused(site), [], 'nothing says it failed');
        assert.equal(site.control.record().outcome, 'live');
        assert.deepEqual(site.control.record().unconfirmed, [{ file, commit: late, ...of }]);
        if (of.post) {
          const { status, waitsForFeed, from, stillShown } = site.postStatus(file);
          assert.deepEqual({ status, waitsForFeed, from, stillShown }, { status: 'being-published', waitsForFeed: true, from: of.from, stillShown: true });
        }

        site.clock.now = START + 40_000;
        site.name(late, login);
        assert.equal(await site.until(60_000), 1, 'one build once the feed names the account');
        assert.ok(site.shown(shows).includes(second));
        assert.deepEqual(site.control.record().unconfirmed, []);
        assert.deepEqual(refused(site), []);
        if (of.post) assert.equal(site.postStatus(file).status, 'live');
        site.name(late, login);
        assert.equal(await site.until(120_000), 0, 'the push named again builds nothing more');
      });

      test(`${what} an Editor changed is refused once the feed names them, late as it is`, async () => {
        const site = newSite(machines);
        const late = await pushedLate(site, { [file]: text(second) }, { before: { [file]: text(first) }, login });
        site.clock.now = START + 40_000;
        site.name(late, 'edith');
        assert.equal(await site.until(60_000), 1);
        assert.ok(site.shown(shows).includes(first));
        assert.deepEqual(refused(site), [{ file, name: refusal, by: 'edith' }]);
        assert.deepEqual(site.control.record().unconfirmed, []);
      });

      test(`${what} no one is known to have pushed in ten minutes is refused in words of its own, and goes live at a build after the feed names its account`, async () => {
        const site = newSite(machines);
        const late = await pushedLate(site, { [file]: text(second) }, { before: { [file]: text(first) }, login });
        assert.equal(await site.until(UNCONFIRMED_FOR + 30_000), 1, 'one build once it has waited its time');
        assert.ok(site.shown(shows).includes(first));
        assert.deepEqual(refused(site), [{ file, name: unnamed }]);
        assert.deepEqual(site.control.record().unconfirmed, []);
        assert.equal(await site.until(UNCONFIRMED_FOR + 120_000), 0);
        site.name(late, login);
        site.commit({ [POST]: article('Another save.') }, 'edith');
        site.control.request();
        await site.until(UNCONFIRMED_FOR + 130_000);
        assert.ok(site.shown(shows).includes(second));
        assert.deepEqual(refused(site), []);
      });
    }

    const [{ file: ITEM, shows: ITEM_SHOWN }, { file: RELEASE, shows: RELEASE_SHOWN }, { file: PRICES }] = KINDS;

    test('a feed\'s post the feed reader deleted, or released as its feed was removed, waits as it was, and then leaves the site or is a post like any other', async () => {
      const deleted = newSite(machines);
      const late = await pushedLate(deleted, { [ITEM]: null }, { before: { [ITEM]: itemPost('At dawn.') }, login: FEED });
      assert.match(deleted.shown(ITEM_SHOWN), /At dawn\./);
      assert.deepEqual(refused(deleted), []);
      deleted.clock.now = START + 40_000;
      deleted.name(late, FEED);
      assert.equal(await deleted.until(60_000), 1);
      assert.throws(() => deleted.shown(ITEM_SHOWN), { code: 'ENOENT' });

      const released = newSite(machines);
      const release = await pushedLate(released, { [ITEM]: releasedFile(itemPost('At dawn.')) }, { before: { [ITEM]: itemPost('At dawn.') }, login: FEED });
      assert.deepEqual(refused(released), []);
      released.clock.now = START + 40_000;
      released.name(release, FEED);
      assert.equal(await released.until(60_000), 1);
      released.commit({ [ITEM]: releasedFile(itemPost('At noon, says an Editor.')) }, 'edith');
      released.control.request();
      await released.until(70_000);
      assert.match(released.shown(ITEM_SHOWN), /says an Editor/);
      assert.deepEqual(refused(released), []);
    });

    test('an Editor\'s save of a post, or its deletion, waits while its release from the feed does, and is taken by itself once the feed names the release', async () => {
      for (const save of [releasedFile(itemPost('At noon, says an Editor.')), null]) {
        const site = newSite(machines);
        const release = await pushedLate(site, { [ITEM]: releasedFile(itemPost('At dawn.')) }, { before: { [ITEM]: itemPost('At dawn.') }, login: FEED });
        site.commit({ [ITEM]: save }, 'edith');
        site.control.request();
        await site.until(30_000);
        assert.deepEqual(refused(site), [], 'nothing says it failed');
        assert.deepEqual(site.control.record().unconfirmed.map(({ file, commit, from }) => ({ file, commit, from })), [{ file: ITEM, commit: release, from: { feed: true, released: true } }]);
        assert.match(site.shown(ITEM_SHOWN), /At dawn\./);
        site.clock.now = START + 40_000;
        site.name(release, FEED);
        assert.equal(await site.until(60_000), 1, 'one build once the feed names the release');
        if (save === null) assert.throws(() => site.shown(ITEM_SHOWN), { code: 'ENOENT' });
        else assert.match(site.shown(ITEM_SHOWN), /says an Editor/);
      }
      // One whose release turns out to be someone else's is refused, naming who saved it last.
      const site = newSite(machines);
      const taken = await pushedLate(site, { [ITEM]: releasedFile(itemPost('At dawn.')) }, { before: { [ITEM]: itemPost('At dawn.') }, login: FEED });
      site.commit({ [ITEM]: releasedFile(itemPost('At noon, says an Editor.')) }, 'edith');
      site.control.request();
      await site.until(30_000);
      site.clock.now = START + 40_000;
      site.name(taken, 'someone');
      assert.equal(await site.until(60_000), 1);
      assert.deepEqual(refused(site), [{ file: ITEM, name: 'refusal.feed-post', by: 'edith' }]);
    });

    test('a deletion that waits is told on its own, by the post it takes, and one the feed never names is told as refused', async () => {
      const site = newSite(machines);
      const late = await pushedLate(site, { [ITEM]: null }, { before: { [ITEM]: itemPost('At dawn.') }, login: FEED });
      const [told] = site.control.record().unconfirmed;
      assert.deepEqual({ ...told, gone: { ...told.gone, title: undefined } }, { file: ITEM, commit: late, post: true, gone: { id: 'f00d00000001', type: 'story', title: undefined }, from: { feed: true } });
      assert.equal(typeof told.gone.title, 'string');
      assert.deepEqual(site.control.record().refusals, []);
      await site.until(UNCONFIRMED_FOR + 30_000);
      assert.deepEqual(site.control.record().unconfirmed, []);
      assert.deepEqual(site.control.record().refusals.map(({ file, name, gone }) => ({ file, name, gone })), [{ file: ITEM, name: 'refusal.feed-post-gone-unconfirmed', gone: true }]);
      assert.match(site.shown(ITEM_SHOWN), /At dawn\./);
    });

    test('an Editor\'s save after a release the feed never names is told that the release could not be confirmed', async () => {
      const site = newSite(machines);
      const release = await pushedLate(site, { [ITEM]: releasedFile(itemPost('At dawn.')) }, { before: { [ITEM]: itemPost('At dawn.') }, login: FEED });
      site.commit({ [ITEM]: releasedFile(itemPost('At noon, says an Editor.')) }, 'edith');
      site.control.request();
      await site.until(UNCONFIRMED_FOR + 30_000);
      assert.deepEqual(refused(site), [{ file: ITEM, name: 'refusal.feed-post-release-unconfirmed' }]);
      site.name(release, FEED);
      site.commit({ [POST]: article('Another save.') }, 'edith');
      site.control.request();
      await site.until(UNCONFIRMED_FOR + 60_000);
      assert.deepEqual(refused(site), []);
      assert.match(site.shown(ITEM_SHOWN), /says an Editor/);
    });

    test('what the build refuses of a source\'s is told by who changed it: the source, someone else, or no one known', async () => {
      const site = newSite(machines);
      const told = () => refusedOf({ record: site.control.record(), site: checked }).get('exchange') ?? null;
      const build = async (ms, changes, by) => {
        site.commit(changes, by);
        site.control.request();
        await site.until(ms);
      };
      await build(0, { [RELEASE]: releasePost('Net sales rose.'), [PRICES]: prices('118.25') }, EXCHANGE);
      await build(15_000, { [RELEASE]: releasePost('Net sales fell.'), [PRICES]: prices('99.5') }, 'edith');
      assert.deepEqual(refused(site).map(({ name }) => name).sort(), ['refusal.source-dataset', 'refusal.source-post']);
      assert.equal(told(), null, 'an Editor\'s change is no failure of the source\'s');
      await build(UNCONFIRMED_FOR + 60_000, { [RELEASE]: releasePost('Net sales sank.'), [PRICES]: prices('98.5') });
      const unconfirmed = { unconfirmed: true };
      assert.deepEqual(told(), { posts: [{ path: RELEASE, title: 'Year-end report', ...unconfirmed }], datasets: [{ name: 'share-price', label: checked.datasets['share-price'].label, ...unconfirmed }] });
      await build(UNCONFIRMED_FOR + 75_000, { [PRICES]: 'day,close\n2026-12-01,much\n', [RELEASE]: releasePost('Net sales rose.') }, EXCHANGE);
      assert.deepEqual(told(), { posts: [], datasets: [{ name: 'share-price', label: checked.datasets['share-price'].label }] });
    });

    test('an Admin\'s own save or deletion of a post stands once the feed has not named who released or deleted it in time, and anyone else\'s is refused', async () => {
      const sites = {
        released: { file: ITEM, shows: ITEM_SHOWN, text: itemPost, login: FEED, lost: releasedFile(itemPost('At dawn.')), refusal: 'refusal.feed-post-release-unconfirmed', others: 'refusal.feed-post-release-unconfirmed' },
        withdrawn: { file: ITEM, shows: ITEM_SHOWN, text: itemPost, login: FEED, lost: null, refusal: 'refusal.feed-post-gone-unconfirmed', others: 'refusal.feed-post' },
        'withdrawn by a data source': { file: RELEASE, shows: RELEASE_SHOWN, text: releasePost, login: EXCHANGE, lost: null, refusal: 'refusal.source-post-gone-unconfirmed', others: 'refusal.source-post' },
      };
      for (const [what, { file, shows, text, login, lost, refusal, others }] of Object.entries(sites)) {
        const site = newSite(machines);
        const last = lost ?? text('At dawn.');
        const after = (body) => last.replaceAll('At dawn.', body);
        await pushedLate(site, { [file]: lost }, { before: { [file]: text('At dawn.') }, login });
        let ms = UNCONFIRMED_FOR + 30_000;
        const saved = async (changes, by) => {
          site.commit(changes, by);
          site.control.request();
          await site.until((ms += 15_000));
        };
        await site.until(ms);
        assert.deepEqual(refused(site), [{ file, name: refusal }], what);
        await saved({ [file]: after('At noon, says an Editor.') }, 'edith');
        assert.deepEqual(refused(site).map(({ name }) => name), [others], what);
        assert.match(site.shown(shows), /At dawn\./, what);
        await saved({ [file]: after('At noon, says an Admin.') }, 'ada');
        assert.deepEqual(refused(site), [], what);
        assert.match(site.shown(shows), /At noon, says an Admin\./, what);
        await saved({ [file]: null }, 'ada');
        assert.deepEqual(refused(site), [], what);
        assert.throws(() => site.shown(shows), { code: 'ENOENT' }, what);
      }
    });

    test('an Admin\'s change to a post its feed or its source withdrew and then brought back is refused, since the post is still theirs, where neither push is ever named, or the return may be yet', async () => {
      const posts = [
        { what: 'a feed\'s', file: ITEM, shows: ITEM_SHOWN, text: itemPost, login: FEED, held: 'refusal.feed-post' },
        { what: 'a data source\'s', file: RELEASE, shows: RELEASE_SHOWN, text: releasePost, login: EXCHANGE, held: 'refusal.source-post' },
      ];
      for (const { what, file, shows, text, login, held } of posts) {
        for (const waited of [false, true]) {
          const site = newSite(machines);
          await pushedLate(site, { [file]: null }, { before: { [file]: text('At dawn.') }, login });
          let ms = UNCONFIRMED_FOR + 30_000;
          await site.until(ms);
          site.commit({ [file]: text('Back at noon.') });
          site.control.request();
          await site.until((ms += waited ? 15_000 : UNCONFIRMED_FOR + 30_000));
          site.commit({ [file]: text('At night, says an Admin.') }, 'ada');
          site.control.request();
          await site.until(ms + 15_000);
          assert.deepEqual(refused(site), [{ file, name: held, by: 'ada' }], `${what}, ${waited ? 'waited for' : 'never named'}`);
          assert.match(site.shown(shows), /At dawn\./);
        }
      }
    });

    test('a data source\'s new post with a document goes live once the feed names the source, and the source may correct the document later', async () => {
      const site = newSite(machines);
      const pdf = Buffer.from('%PDF-1.7\nthe report\n%%EOF\n');
      const late = await pushedLate(site, { [ORIGINAL]: pdf, ...entry('The report'), [RELEASE]: releasePost('Net sales rose.', { documents: { file: [DOCUMENT] } }) });
      assert.throws(() => site.shown(RELEASE_SHOWN), { code: 'ENOENT' });
      assert.deepEqual(refused(site), []);
      assert.equal(site.postStatus(RELEASE).stillShown, false);
      site.clock.now = START + 40_000;
      site.name(late, EXCHANGE);
      assert.equal(await site.until(60_000), 1);
      assert.deepEqual(refused(site), []);
      assert.match(site.shown(RELEASE_SHOWN), /Net sales rose\./);
      const corrected = site.commit(entry('The report, corrected'));
      site.control.request();
      await site.until(80_000);
      site.name(corrected, EXCHANGE);
      site.commit({ [RELEASE]: releasePost('Net sales rose again.', { documents: { file: [DOCUMENT] } }) }, EXCHANGE);
      site.control.request();
      await site.until(90_000);
      assert.deepEqual(refused(site), [], 'a document whose push was named late stays the source\'s own');
      assert.match(site.shown('documents/report.json'), /corrected/);
      assert.match(site.shown(RELEASE_SHOWN), /rose again/);
    });

    test('a document the site holds as no source\'s, which keeps its source\'s post out, is the source\'s once an Admin has deleted its entry and the source writes it again', async () => {
      const site = newSite(machines);
      const pdf = Buffer.from('%PDF-1.7\nthe report\n%%EOF\n');
      site.commit(entry('The report'), 'ada');
      site.control.request();
      assert.equal(await site.until(0), 1);
      const post = { [ORIGINAL]: pdf, [RELEASE]: releasePost('Net sales rose.', { documents: { file: [DOCUMENT] } }) };
      site.commit(post, EXCHANGE);
      site.control.request();
      await site.until(15_000);
      assert.deepEqual(refused(site), [{ file: RELEASE, name: 'refusal.source-account', by: EXCHANGE }]);
      // The Admin deletes the document's entry, and the post's source file, which its source then
      // writes again at its next run, its document with it.
      site.commit({ ...Object.fromEntries(Object.keys(entry('')).map((path) => [path, null])), [RELEASE]: null }, 'ada');
      site.control.request();
      await site.until(30_000);
      site.commit({ ...entry('The report'), ...post }, EXCHANGE);
      site.control.request();
      await site.until(45_000);
      assert.deepEqual(refused(site), []);
      assert.match(site.shown(RELEASE_SHOWN), /Net sales rose\./);
      site.commit(entry('The report, corrected'), EXCHANGE);
      site.control.request();
      await site.until(60_000);
      assert.deepEqual(refused(site), []);
      assert.match(site.shown('documents/report.json'), /corrected/);
    });

    test('an Admin\'s yes to what a data source removes holds until the removal the feed names late is made', async () => {
      const site = newSite(machines);
      const releases = ['one', 'two', 'three'].map((slug, at) => ({ slug, file: `releases/f00d0000001${at}.md`, shows: `releases/${slug}.md` }));
      const [kept, ...gone] = releases;
      site.commit({ ...Object.fromEntries(releases.map(({ slug, file }) => [file, releasePost('A release.', { slug })])), [PRICES]: prices('1', '2', '3') }, EXCHANGE);
      site.control.request();
      assert.equal(await site.until(0), 1);
      const yes = site.control.grant('exchange', { posts: gone.map(({ file }) => file.slice('releases/'.length, -'.md'.length)), rows: { 'share-price': ['2026-12-02', '2026-12-03'].map((day) => rowKey(checked.datasets['share-price'], { day })) } });
      const late = site.commit({ ...Object.fromEntries(gone.map(({ file }) => [file, null])), [PRICES]: prices('1') });
      site.control.grantCommitted('exchange', yes, late);
      site.control.request();
      assert.equal(await site.until(15_000), 1);
      for (const { shows } of releases) assert.match(site.shown(shows), /A release\./, 'nothing leaves the site while it waits');
      site.clock.now = START + 40_000;
      site.name(late, EXCHANGE);
      assert.equal(await site.until(60_000), 1);
      assert.equal(site.control.record().stopped, null, 'the deletion guard does not stop what the Admin said yes to');
      assert.match(site.shown(kept.shows), /A release\./);
      for (const { shows } of gone) assert.throws(() => site.shown(shows), { code: 'ENOENT' });
      assert.equal(site.shown(PRICES), prices('1'));
      assert.deepEqual(site.control.grants(), [], 'and the yes is spent');
    });

    // A site with three days' prices, and an Admin's yes to the run that takes the last two away,
    // pushed at a time the feed does not name it.
    const withYes = async () => {
      const site = newSite(machines);
      site.commit({ [PRICES]: prices('1', '2', '3') }, EXCHANGE);
      site.control.request();
      assert.equal(await site.until(0), 1);
      const yes = site.control.grant('exchange', { posts: [], rows: { 'share-price': ['2026-12-02', '2026-12-03'].map((day) => rowKey(checked.datasets['share-price'], { day })) } });
      const run = site.commit({ [PRICES]: prices('1') });
      site.control.grantCommitted('exchange', yes, run);
      return { site, run };
    };

    test('an Admin\'s yes covers the one removal it was given for, and is no yes to a later one of the same rows, where the feed never names its push', async () => {
      const { site } = await withYes();
      site.control.request();
      await site.until(15_000);
      assert.equal(site.control.grants().length, 1, 'the removal waits, and its yes with it');
      // The source's next run, named, holds the removal too, which its build makes by the yes.
      site.commit({ [PRICES]: prices('1.5') }, EXCHANGE);
      site.control.request();
      await site.until(30_000);
      assert.equal(site.control.record().stopped, null);
      assert.equal(site.shown(PRICES), prices('1.5'));
      assert.deepEqual(site.control.grants(), [], 'the removal is made, and the yes spent');
      site.commit({ [PRICES]: prices('1.5', '2', '3') }, EXCHANGE);
      site.control.request();
      await site.until(45_000);
      site.commit({ [PRICES]: prices('1.5') }, EXCHANGE);
      site.control.request();
      await site.until(60_000);
      assert.equal(site.control.record().stopped?.datasets[0].count, 2, 'the same rows removed again are asked about');
    });

    test('an Admin\'s yes ends where the rows it names are back before its removal was made', async () => {
      const { site } = await withYes();
      site.control.request();
      await site.until(15_000);
      site.commit({ [PRICES]: prices('1', '2', '3.5') }, EXCHANGE);
      site.control.request();
      await site.until(30_000);
      assert.deepEqual(site.control.grants(), []);
      site.commit({ [PRICES]: prices('1') }, EXCHANGE);
      site.control.request();
      await site.until(45_000);
      assert.equal(site.control.record().stopped?.datasets[0].count, 2);
    });

    test('an Admin\'s yes names only what is left of its removal, once a run after it has put one of its rows back', async () => {
      const { site } = await withYes();
      site.control.request();
      await site.until(15_000);
      const later = site.commit({ [PRICES]: prices('1', '2.5') });
      site.control.request();
      await site.until(30_000);
      assert.deepEqual(site.control.grants().map(({ commit, rows }) => ({ commit, rows })), [{ commit: later, rows: { 'share-price': [rowKey(checked.datasets['share-price'], { day: '2026-12-03' })] } }], 'as of the source that build read');
      site.clock.now = START + 40_000;
      site.name(later, EXCHANGE);
      await site.until(60_000);
      assert.equal(site.shown(PRICES), prices('1', '2.5'));
      assert.deepEqual(site.control.grants(), []);
    });

    test('an Admin\'s yes holds while a later change to its dataset waits past ten minutes, and the removal is made once the feed names it', async () => {
      const { site, run } = await withYes();
      site.name(run, EXCHANGE);
      const late = site.commit({ [PRICES]: prices('1.5') });
      site.control.request();
      await site.until(15_000);
      await site.until(UNCONFIRMED_FOR + 30_000);
      assert.deepEqual(refused(site), [{ file: PRICES, name: 'refusal.source-dataset-unconfirmed' }]);
      assert.equal(site.control.grants().length, 1);
      site.name(late, EXCHANGE);
      site.commit({ [POST]: article('Another save.') }, 'edith');
      site.control.request();
      await site.until(UNCONFIRMED_FOR + 60_000);
      assert.equal(site.control.record().stopped, null, 'an Editor\'s save is not stopped by it');
      assert.equal(site.shown(PRICES), prices('1.5'));
      assert.deepEqual(site.control.grants(), []);
    });

    // When a run succeeded, as the service tells the build once the run is pushed.
    const [EARLIER, LATER] = ['2026-12-20T11:45:00.000Z', '2026-12-20T12:00:00.000Z'];

    test('the site says of a data source the last success whose rows it shows, while a later run waits, also once that is refused as unconfirmed', async () => {
      const site = newSite(machines);
      site.commit({ [PRICES]: prices('118.25') }, EXCHANGE);
      site.control.writeSuccesses({ exchange: EARLIER });
      site.control.request();
      assert.equal(await site.until(0), 1);
      assert.deepEqual(site.told(), { exchange: EARLIER });
      const late = site.commit({ [PRICES]: prices('99.5'), [POST]: article('The offer is open.') });
      site.control.writeSuccesses({ exchange: LATER });
      site.control.request();
      assert.equal(await site.until(15_000), 1);
      assert.equal(site.shown(PRICES), prices('118.25'));
      assert.deepEqual(site.told(), { exchange: EARLIER }, 'the rows shown are the earlier run\'s');
      assert.equal(await site.until(UNCONFIRMED_FOR + 30_000), 1);
      assert.deepEqual(site.told(), { exchange: EARLIER });
      site.name(late, EXCHANGE);
      site.commit({ [POST]: article('Another save.') }, 'edith');
      site.control.request();
      await site.until(UNCONFIRMED_FOR + 60_000);
      assert.equal(site.shown(PRICES), prices('99.5'));
      assert.deepEqual(site.told(), { exchange: LATER });
    });

    test('the site says of a data source its last success whose rows it shows, also while the feed never names who pushed an earlier run\'s withdrawal of a post', async () => {
      const site = newSite(machines);
      const at = (minutes) => new Date(START + minutes * 60_000).toISOString();
      const run = async (minutes, changes, by) => {
        site.commit(changes, by);
        site.control.writeSuccesses({ exchange: at(minutes) });
        site.control.request();
        await site.until(minutes * 60_000 + 15_000);
      };
      await run(0, { [PRICES]: prices('1'), [RELEASE]: releasePost('Net sales rose.') }, EXCHANGE);
      await run(5, { [RELEASE]: null });
      assert.deepEqual(site.told(), { exchange: at(0) }, 'the withdrawal waits, and it is the last run');
      await run(20, { [PRICES]: prices('1', '2') }, EXCHANGE);
      assert.deepEqual(refused(site), [{ file: RELEASE, name: 'refusal.source-post-gone-unconfirmed' }]);
      assert.equal(site.shown(PRICES), prices('1', '2'));
      assert.deepEqual(site.told(), { exchange: at(20) });
      await run(35, { [PRICES]: prices('1', '2', '3') }, EXCHANGE);
      assert.deepEqual(site.told(), { exchange: at(35) });
    });

    test('the site says nothing of a data source\'s success while its first run waits, its posts\' too, and says it once the feed names the source', async () => {
      for (const changes of [{ [PRICES]: prices('118.25') }, { [RELEASE]: releasePost('Net sales rose.') }]) {
        const site = newSite(machines);
        site.control.request();
        assert.equal(await site.until(0), 1);
        const late = site.commit({ ...changes, [POST]: article('The offer is open.') });
        site.control.writeSuccesses({ exchange: LATER });
        site.control.request();
        assert.equal(await site.until(15_000), 1);
        assert.deepEqual(site.told(), {});
        site.clock.now = START + 40_000;
        site.name(late, EXCHANGE);
        assert.equal(await site.until(60_000), 1);
        assert.deepEqual(site.told(), { exchange: LATER });
      }
    });

    test('the site says of a data source the last success whose rows it shows, where a later run gave rows the build refuses', async () => {
      const site = newSite(machines);
      site.commit({ [PRICES]: prices('118.25') }, EXCHANGE);
      site.control.writeSuccesses({ exchange: EARLIER });
      site.control.request();
      assert.equal(await site.until(0), 1);
      site.commit({ [PRICES]: prices('dear'), [POST]: article('The offer is open.') }, EXCHANGE);
      site.control.writeSuccesses({ exchange: LATER });
      site.control.request();
      assert.equal(await site.until(15_000), 1);
      assert.equal(site.shown(PRICES), prices('118.25'));
      assert.deepEqual(site.told(), { exchange: EARLIER });
      // One an Editor changed shows the rows the source last left, which its last success still says.
      site.commit({ [PRICES]: prices('1') }, 'edith');
      site.control.request();
      assert.equal(await site.until(30_000), 1);
      assert.deepEqual(site.told(), { exchange: LATER });
    });

    test('an Admin\'s yes to the rows a data source removes holds while its next change to the dataset waits', async () => {
      const site = newSite(machines);
      site.commit({ [PRICES]: prices('1', '2', '3') }, EXCHANGE);
      site.control.request();
      assert.equal(await site.until(0), 1);
      const yes = site.control.grant('exchange', { posts: [], rows: { 'share-price': ['2026-12-02', '2026-12-03'].map((day) => rowKey(checked.datasets['share-price'], { day })) } });
      site.control.grantCommitted('exchange', yes, site.commit({ [PRICES]: prices('1') }, EXCHANGE));
      const late = site.commit({ [PRICES]: prices('1.5') });
      site.control.request();
      assert.equal(await site.until(15_000), 1);
      assert.equal(site.shown(PRICES), prices('1', '2', '3'));
      site.clock.now = START + 40_000;
      site.name(late, EXCHANGE);
      assert.equal(await site.until(60_000), 1);
      assert.equal(site.control.record().stopped, null);
      assert.equal(site.shown(PRICES), prices('1.5'));
      assert.deepEqual(site.control.grants(), []);
    });
  });
});
