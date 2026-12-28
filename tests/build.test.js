// One build, with real Git repositories and the real intake command, and only Astro and who
// pushed what standing in: what a save becomes, and what it does not (ADR 0031).

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { documentList, writeDocuments } from '../src/astro/document-files.js';
import { headersFile } from '../src/astro/security-headers.js';
import { CHECK_BROKE, intakeCommand, NOT_BUILT, NOT_READ, NOT_RELEASED, shareBuild, siteBuild, TOOK_TOO_LONG } from '../src/build/build.js';
import { TookTooLong } from '../src/build/command.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { DOCUMENT_HEADERS, documentTypeHeaders } from '../src/format/documents.js';
import { publishStatus } from '../src/build/status.js';
import { STAND_IN } from '../src/preview/refused-draft.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { statusWords } from '../src/cms/publishing/status.js';
import { publishingPage } from '../src/cms/publishing/view.js';
import { stopReason } from '../src/intake/guard.js';
import { wordsIn } from '../src/refusals.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { sourcePost } from './lib/intake.js';
import { aReact, find, textOf } from './lib/react.js';

const run = promisify(execFile);
const core = fileURLToPath(new URL('../', import.meta.url));
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const description = {
  language: 'en_GB',
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: {} } },
};
// What gives an intake's command the clock a test names (lib/intake-clock.js).
const intakeClock = new URL('./lib/intake-clock.js', import.meta.url).href;
// Git LFS is the builder's, and no file here needs it.
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));
// A document's original as the source repository holds it, its pointer, and its object, which
// withObjects() fetches into the checkout's own store.
const oidOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pointerOf = (bytes) => `version https://git-lfs.github.com/spec/v1\noid sha256:${oidOf(bytes)}\nsize ${Buffer.byteLength(bytes)}\n`;
const withObjects = (objects) => async (program, args, options) => {
  if (args[0] === 'lfs' && args[1] === 'fetch') {
    for (const bytes of objects) {
      const oid = oidOf(bytes);
      const object = join(options.cwd, '.git/lfs/objects', oid.slice(0, 2), oid.slice(2, 4), oid);
      mkdirSync(dirname(object), { recursive: true });
      writeFileSync(object, bytes);
    }
  }
  return noLfs(program, args, options);
};
const post = (slug, fields = {}, body = 'Text.') => sourcePost({ title: slug, slug, status: 'published', ...fields }, body);

describe('a build', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-build-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site: a source repository with these files, an empty content repository, and a build.
  // `objects`: the bytes of the LFS objects the source repository's documents name.
  const newSite = (files, { astro: givenAstro, roles: givenRoles, described = description, objects = [] } = {}) => {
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
    const save = (changes) => {
      for (const [path, contents] of Object.entries(changes)) {
        if (contents === null) {
          rmSync(join(writing, path));
          continue;
        }
        mkdirSync(dirname(join(writing, path)), { recursive: true });
        writeFileSync(join(writing, path), contents);
      }
      git(writing, 'add', '--all');
      git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', '--message=A save');
      git(writing, 'push', '--quiet', 'origin', 'main');
      return git(writing, 'rev-parse', 'HEAD').trim();
    };
    const version = (path) => git(writing, 'rev-parse', `HEAD:${path}`).trim();
    save(files);

    const siteFolder = join(root, 'site');
    mkdirSync(siteFolder);
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(described));
    const access = { user: 'builder', token: 'a-token', home: root };
    const source = sourceRepository({ remote: `file://${remote.source}`, folder: join(root, 'source'), access, command: withObjects(objects) });
    const content = contentRepository({ remote: `file://${remote.content}`, folder: join(siteFolder, 'content'), access, command: noLfs });
    const control = buildControl(join(root, 'control'));
    const live = releases(join(root, 'public'));
    mkdirSync(join(root, 'public'));
    const seen = { astro: 0, warned: [] };
    const astro = givenAstro ?? (async () => {
      seen.astro += 1;
      const built = join(root, 'dist');
      rmSync(built, { recursive: true, force: true });
      mkdirSync(built);
      writeFileSync(join(built, 'index.html'), `built ${seen.astro}`);
      return built;
    });
    const rolesFile = join(root, 'roles');
    mkdirSync(rolesFile);
    const roles = givenRoles ?? {
      read: async () => {
        writeFileSync(join(rolesFile, 'admins.json'), '[]');
        writeFileSync(join(rolesFile, 'reviewers.json'), '[]');
        writeFileSync(join(rolesFile, 'pushers.json'), '{}');
        return { admins: join(rolesFile, 'admins.json'), reviewers: join(rolesFile, 'reviewers.json'), pushers: join(rolesFile, 'pushers.json') };
      },
    };
    const intake = intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder, contentFolder: content.folder, environment: { PATH: process.env.PATH, HOME: root }, limit: ENDS_WITHIN });
    const build = (options = {}) => siteBuild({
      site: 'a-site',
      origin: 'http://localhost:1',
      code: 'the code',
      source,
      content,
      roles,
      control,
      live,
      astro,
      intake,
      warn: (words) => seen.warned.push(words),
      ...options,
    });
    const logged = () => readFileSync(join(root, 'control/build-log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    const pushed = () => git(remote.content, 'ls-tree', '-r', '--name-only', 'main').trim().split('\n');
    return { root, save, version, build, control, live, seen, siteFolder, remote, logged, pushed, content, astro, intake, source, roles };
  };

  // A command of the build that has not ended within its time limit the first `times` it runs,
  // having done `first` the while, and then does as `command` does.
  const tooLong = (command, times, first = () => {}) => {
    let runs = 0;
    const stand = async (...args) => {
      runs += 1;
      if (runs > times) return command(...args);
      first(...args);
      throw new TookTooLong('the command', 600_000);
    };
    stand.runs = () => runs;
    return stand;
  };
  const STOPPED_WORDS = 'the command had not ended after 10 minutes, and was stopped with every process it started';

  const statusOf = (site, path) => publishStatus(site.control.record(), path, site.version(path));

  test('makes what was saved what visitors get, and only then says so', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const commit = site.version('articles/aaaaaaaaaaaa.md') && execFileSync('git', ['rev-parse', 'main'], { cwd: site.remote.source, encoding: 'utf8', env: ENV }).trim();
    const record = await site.build()();
    assert.equal(record.source, commit);
    assert.equal(record.outcome, 'live');
    assert.equal(record.reason, null);
    assert.match(readlinkSync(join(site.root, 'public/current')), /^releases\/\d{8}T\d{6}\.\d{3}Z-[0-9a-f]{12}$/);
    assert.equal(readFileSync(join(site.root, 'public/current/pages/index.html'), 'utf8'), 'built 1');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').address, '/first/');
    assert.ok(existsSync(join(site.siteFolder, 'content/articles/first.md')));
    assert.ok(site.pushed().includes('articles/first.md'), 'the content repository has it');
    assert.ok(site.pushed().includes('.post-ids.json'), 'and its ledger');
    const [line] = site.logged();
    assert.deepEqual(Object.keys(line), ['at', 'site', 'outcome', 'failures']);
    assert.equal(line.site, 'a-site');
    assert.equal(line.outcome, 'live');
    assert.deepEqual(line.failures, []);
  });

  test('records each term\'s page, by the term\'s source file, which the list of titles shows (ADR 0035)', async () => {
    const described = {
      ...description,
      types: { story: { ...description.types.story, fields: { topics: { taxonomy: 'topics' } } } },
      taxonomies: { topics: { label: 'Topic', plural: 'Topics', collection: 'topics', address: '/topics/{slug}/' }, tags: { label: 'Tag', plural: 'Tags', collection: 'tags' } },
    };
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first', { topics: ['tttttttttttt'] }),
      'topics/tttttttttttt.json': '{ "name": "Harbours", "slug": "harbours" }',
      'topics/uuuuuuuuuuuu.json': '{ "name": "Unused", "slug": "unused" }',
      'tags/vvvvvvvvvvvv.json': '{ "name": "A tag" }',
    }, { described });
    const record = await site.build()();
    assert.deepEqual(record.terms, { 'topics/tttttttttttt.json': '/topics/harbours/' });
  });

  test('records the automatic old addresses of each post and each term\'s page, which the Redirects page lists (ADR 0036)', async () => {
    const described = {
      ...description,
      types: { story: { ...description.types.story, fields: { topics: { taxonomy: 'topics' } } } },
      taxonomies: { topics: { label: 'Topic', plural: 'Topics', collection: 'topics', address: '/topics/{slug}/' } },
    };
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first', { topics: ['tttttttttttt'] }),
      'topics/tttttttttttt.json': '{ "name": "Harbours", "slug": "harbours" }',
    }, { described });
    const first = await site.build()();
    assert.equal(first.posts['articles/aaaaaaaaaaaa.md'].oldAddresses, undefined);
    assert.deepEqual(first.termOldAddresses, {});
    site.save({ 'articles/aaaaaaaaaaaa.md': post('second', { topics: ['tttttttttttt'] }), 'topics/tttttttttttt.json': '{ "name": "Harbours", "slug": "ports" }' });
    const second = await site.build()();
    assert.deepEqual(second.posts['articles/aaaaaaaaaaaa.md'].oldAddresses, ['/first/']);
    assert.deepEqual(second.termOldAddresses, { 'topics/tttttttttttt.json': ['/topics/harbours/'] });
  });

  test('records the data source a post is made from, whose form the editor opens read-only (ADR 0079)', async () => {
    const described = { ...description, sources: { exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['story'], every: 15, staleAfter: 60 } } };
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('report', { source: { name: 'exchange', item: 'release-17', version: 'v1' } }),
      'articles/bbbbbbbbbbbb.md': post('other'),
    }, { described });
    const record = await site.build()();
    assert.equal(record.posts['articles/aaaaaaaaaaaa.md'].source, 'exchange');
    assert.equal(record.posts['articles/bbbbbbbbbbbb.md'].source, undefined);
  });

  test('records what the site has taken of an Admin\'s, its designs and its settings, which stands through builds that take none (ADR 0100)', async () => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-build-roles-${process.pid}-`));
    const file = (name, held) => {
      writeFileSync(join(folder, name), JSON.stringify(held));
      return join(folder, name);
    };
    const read = async ({ source }) => ({ admins: file('admins', ['ada']), reviewers: file('reviewers', []), pushers: file('pushers', Object.fromEntries(execFileSync('git', ['log', '--format=%H'], { cwd: source.folder, encoding: 'utf8' }).trim().split('\n').map((sha) => [sha, 'ada']))) });
    try {
      const design = (color) => JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': color } });
      const site = newSite({ 'settings.json': '{}', 'design/design.json': design('teal') }, { roles: { read } });
      const first = (await site.build()()).design;
      assert.equal(first.settings, createHash('sha256').update('{}').digest('hex'));
      assert.equal(first.taken.length, 1);
      site.save({ 'design/design.json': design('red;') });
      const refused = await site.build()();
      assert.deepEqual([refused.refusals.length, refused.design.taken, refused.design.settings], [1, first.taken, first.settings]);
      assert.notEqual(refused.design.history.at, first.history.at, 'what a build says of the history goes on with each');
      site.save({ 'design/design.json': design('plum') });
      const { reason, design: second } = await site.build({ astro: async () => { throw new Error('no'); } })();
      assert.notEqual(reason, null);
      assert.deepEqual([second.taken.length, second.taken[0]], [2, first.taken[0]]);
      assert.deepEqual((await site.build({ intake: async () => { throw new Error('no'); } })()).design, second);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('records each post\'s removed old addresses that count no more, which the Redirects page takes out of redirects.json (ADR 0036)', async () => {
    // Every save is an Admin's, Anna's, as the pushers say.
    let source = null;
    const roles = {
      read: async () => {
        const folder = join(source, '..', 'anna-roles');
        mkdirSync(folder, { recursive: true });
        const hashes = execFileSync('git', ['log', '--format=%H'], { cwd: source, encoding: 'utf8' }).trim().split('\n');
        writeFileSync(join(folder, 'admins.json'), '["anna"]');
        writeFileSync(join(folder, 'reviewers.json'), '[]');
        writeFileSync(join(folder, 'pushers.json'), JSON.stringify(Object.fromEntries(hashes.map((hash) => [hash, 'anna']))));
        return { admins: join(folder, 'admins.json'), reviewers: join(folder, 'reviewers.json'), pushers: join(folder, 'pushers.json') };
      },
    };
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') }, { roles });
    source = site.remote.source;
    const first = await site.build()();
    assert.equal(first.posts['articles/aaaaaaaaaaaa.md'].lapsed, undefined);
    site.save({ 'redirects.json': '{ "rules": [], "released": [{ "post": "aaaaaaaaaaaa", "address": "/first/" }] }' });
    const second = await site.build()();
    assert.deepEqual(second.refusals, []);
    assert.deepEqual(second.posts['articles/aaaaaaaaaaaa.md'].lapsed, ['/first/']);
  });

  test('after a purge, drops its checkouts, takes both repositories as they now are, and makes a release of its own, alone (ADR 0078)', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const before = readlinkSync(join(site.root, 'public/current'));
    let purged = true;
    let done = 0;
    const purges = { take: async () => purged, done: () => {
      done += 1;
      purged = false;
    } };
    // A file in each checkout that no clone from Forgejo holds.
    writeFileSync(join(site.root, 'source/.git/left-behind'), 'x');
    writeFileSync(join(site.siteFolder, 'content/.git/left-behind'), 'x');
    await new Promise((go) => setTimeout(go, 1100));
    let forgot = 0;
    const record = await site.build({ purges, forgetShares: () => {
      forgot += 1;
    } })();
    assert.equal(record.outcome, 'live');
    assert.equal(forgot, 1, 'and every share link\'s build goes, which may hold what went');
    assert.ok(!existsSync(join(site.root, 'source/.git/left-behind')), 'the source\'s checkout is made anew');
    assert.ok(!existsSync(join(site.siteFolder, 'content/.git/left-behind')), 'and the content\'s');
    const now = readlinkSync(join(site.root, 'public/current'));
    assert.notEqual(now, before, 'a release of its own, though nothing a visitor sees changed');
    assert.deepEqual(readdirSync(join(site.root, 'public/releases')), [now.split('/').at(-1)], 'and no release from before');
    assert.equal(done, 1);
    await site.build({ purges, forgetShares: () => {
      forgot += 1;
    } })();
    assert.equal(readlinkSync(join(site.root, 'public/current')), now, 'and the next is as any');
    assert.equal(forgot, 1);
  });

  test('says of a new version that it is being published, until a build has read it', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'being-published');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').stillShown, true);
    await site.build()();
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
  });

  test('keeps a draft and a post ahead of its date off the site, and takes off one made a draft', async () => {
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('second', { status: 'draft' }),
      'articles/cccccccccccc.md': post('third', { status: 'scheduled', date: '2999-01-01T10:00:00Z' }),
    });
    const record = await site.build()();
    assert.equal(record.next, '2999-01-01T10:00:00Z');
    assert.deepEqual(readdirSync(join(site.siteFolder, 'content/articles')), ['first.md']);
    assert.equal(statusOf(site, 'articles/bbbbbbbbbbbb.md').status, 'draft');
    assert.equal(statusOf(site, 'articles/cccccccccccc.md').status, 'scheduled');
    assert.equal(statusOf(site, 'articles/cccccccccccc.md').at, '2999-01-01T10:00:00Z');
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', { status: 'draft' }) });
    await site.build()();
    assert.ok(!existsSync(join(site.siteFolder, 'content/articles/first.md')));
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'draft');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').stillShown, false);
  });

  test('records each coming version\'s file under its own path, with its state, its moment and the post it names (ADR 0098)', async () => {
    const version = (fields, body) => post('first', { versionOf: 'aaaaaaaaaaaa', ...fields }, body);
    const dated = { ...description, types: { story: { ...description.types.story, fields: { date: {} } } } };
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles-coming/cccccccccccc.md': version({ status: 'scheduled', moment: '2999-01-01T10:00:00Z' }),
      'articles-coming/dddddddddddd.md': version({ status: 'published', date: '2026-10-01T08:00:00Z' }, 'As it reads from now on.'),
      'articles-coming/eeeeeeeeeeee.md': version({ status: 'published', versionOf: 'ffffffffffff' }),
    }, { described: dated });
    const record = await site.build()();
    assert.equal(record.next, '2999-01-01T10:00:00Z');
    const recorded = (file) => {
      const { id, state, at, versionOf, why } = record.posts[file];
      return { id, state, at, versionOf, why };
    };
    assert.deepEqual(recorded('articles-coming/cccccccccccc.md'), { id: 'cccccccccccc', state: 'waiting', at: '2999-01-01T10:00:00Z', versionOf: 'aaaaaaaaaaaa', why: undefined });
    assert.deepEqual(recorded('articles-coming/dddddddddddd.md'), { id: 'dddddddddddd', state: 'live', at: null, versionOf: 'aaaaaaaaaaaa', why: undefined });
    assert.deepEqual(recorded('articles-coming/eeeeeeeeeeee.md'), { id: 'eeeeeeeeeeee', state: 'off', at: null, versionOf: 'ffffffffffff', why: 'no-post' });
    assert.match(record.posts['articles-coming/dddddddddddd.md'].out, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, 'the moment it went out, that of the build that first took it as published');
    assert.equal(record.posts['articles-coming/cccccccccccc.md'].version, site.version('articles-coming/cccccccccccc.md'));
    assert.deepEqual({ state: record.posts['articles/aaaaaaaaaaaa.md'].state, versionOf: record.posts['articles/aaaaaaaaaaaa.md'].versionOf }, { state: 'live', versionOf: undefined });
    assert.match(readFileSync(join(site.siteFolder, 'content/articles/first.md'), 'utf8'), /\nAs it reads from now on\.\n$/);
    assert.deepEqual(readdirSync(join(site.siteFolder, 'content')).filter((name) => name.startsWith('articles')), ['articles'], 'a coming version has no content file of its own');
    // The date the post has on the site, which a coming version's form gives a version without one.
    assert.match(readFileSync(join(site.siteFolder, 'content/articles/first.md'), 'utf8'), /^date: "?2026-10-01T08:00:00Z"?$/m);
    assert.equal(record.posts['articles/aaaaaaaaaaaa.md'].date, '2026-10-01T08:00:00Z');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').date, '2026-10-01T08:00:00Z');
    assert.equal(record.posts['articles-coming/cccccccccccc.md'].date, undefined);
    assert.equal(statusOf(site, 'articles-coming/cccccccccccc.md').status, 'scheduled');
    assert.equal(statusOf(site, 'articles-coming/dddddddddddd.md').status, 'live');
  });

  test('keeps a post that waits for another\'s publishing scheduled, with its triggers, and takes it in the build that publishes one', async () => {
    const triggers = [[{ published: [[{ words: 'launch' }]], since: '2026-01-01T00:00:00Z' }]];
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('waiting', { status: 'scheduled', triggers }) });
    const record = await site.build()();
    assert.equal(record.next, null);
    const waiting = statusOf(site, 'articles/aaaaaaaaaaaa.md');
    assert.equal(waiting.status, 'scheduled');
    assert.equal(waiting.at, null);
    assert.deepEqual(waiting.triggers, [[{ published: [[{ words: 'launch' }]], since: '2026-01-01T00:00:00Z', happened: false }]]);
    assert.deepEqual(waiting.terms, []);
    site.save({ 'articles/bbbbbbbbbbbb.md': post('launch') });
    await site.build()();
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.deepEqual(readdirSync(join(site.siteFolder, 'content/articles')).sort(), ['launch.md', 'waiting.md']);
  });

  test('keeps a waiting post\'s foreseen refusals through builds that leave it as it was, a failed one too, until it changes (ADR 0031)', async () => {
    const WAITING = 'articles/aaaaaaaaaaaa.md';
    const FORESEEN = [{ file: WAITING, field: { name: 'slug' }, name: 'refusal.address-held', values: { address: '/held/', holder: 'Another' }, reason: 'the address /held/ belongs to "Another"', foreseen: true, at: '2099-01-01T08:00:00Z' }];
    const site = newSite({ [WAITING]: post('waiting', { status: 'scheduled', date: '2099-01-01T08:00:00Z' }), 'articles/bbbbbbbbbbbb.md': post('other') });
    await site.build()();
    const record = site.control.record();
    site.control.writeRecord({ ...record, posts: { ...record.posts, [WAITING]: { ...record.posts[WAITING], foreseen: FORESEEN } } });
    site.save({ 'articles/bbbbbbbbbbbb.md': post('other', {}, 'New words.') });
    await site.build()();
    assert.deepEqual(statusOf(site, WAITING).foreseen, FORESEEN, 'a build that leaves it as it was keeps them until the next check');
    site.save({ 'articles/bbbbbbbbbbbb.md': post('other', {}, 'Newer words.') });
    const failed = await site.build({ astro: async () => { throw Object.assign(new Error('no'), { stderr: 'it broke' }); } })();
    assert.deepEqual(failed.reason, NOT_BUILT);
    assert.deepEqual(statusOf(site, WAITING).foreseen, FORESEEN, 'and so does one that fails');
    site.save({ [WAITING]: post('waiting', { status: 'scheduled', date: '2099-01-01T08:00:00Z' }, 'Changed.') });
    await site.build()();
    assert.equal(statusOf(site, WAITING).status, 'scheduled');
    assert.equal(statusOf(site, WAITING).foreseen, undefined, 'a version saved since is checked afresh');
  });

  test('takes a scheduled post once its moment has passed', async () => {
    const moment = '2031-03-01T08:00:00Z';
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first', { status: 'scheduled', date: moment }), 'articles/bbbbbbbbbbbb.md': post('second') });
    // A build at a clock of the test's, its intake's too, so that one build stands a second before
    // the moment and the next at it, and neither waits for a time to pass.
    const at = (clock) => ({
      now: () => new Date(clock),
      intake: intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder: site.siteFolder, contentFolder: site.content.folder, environment: { PATH: process.env.PATH, HOME: site.root, KONZILO_TEST_NOW: clock, NODE_OPTIONS: `--import=${intakeClock}` }, limit: ENDS_WITHIN }),
    });
    const record = await site.build(at('2031-03-01T07:59:59Z'))();
    assert.equal(record.next, moment);
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'scheduled');
    const later = await site.build(at(moment))();
    assert.equal(later.next, null);
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.deepEqual(statusOf(site, 'articles/aaaaaaaaaaaa.md').warnings, [], 'it went live at the moment it waited for');
    assert.equal(site.seen.astro, 2, 'what the clock has made visible is new content');
  });

  test('publishes at once a scheduled post whose moment had passed, and its status says so for as long as that version stands', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first', { status: 'scheduled', date: '2026-01-01T12:00:00Z' }) });
    await site.build()();
    for (const build of [1, 2]) {
      const status = statusOf(site, 'articles/aaaaaaaaaaaa.md');
      assert.equal(status.status, 'live', `build ${build}`);
      assert.deepEqual(status.warnings.map(({ field, name, values }) => ({ field: field.name, name, values })), [{ field: 'date', name: 'warning.scheduled-passed', values: { moment: { moment: '2026-01-01T12:00:00Z' } } }]);
      assert.match(status.warnings[0].reason, /^the post is scheduled for 1 January 2026 at \d\d:00 \S+, which had already passed when the site first read it, so it is published at once, with that moment as its date$/);
      assert.match(wordsIn('sv', status.warnings[0]), /^inlägget är schemalagt till 1 januari 2026 kl\. \d\d:00 \S+, en tidpunkt som redan hade passerat/);
      await site.build()();
    }
  });

  test('builds nothing again for the same content, code and origin, and still says live', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    // Saved otherwise, the same post: a new version, with nothing new to show.
    site.save({ 'articles/aaaaaaaaaaaa.md': `${post('first')}\n` });
    const record = await site.build()();
    assert.equal(site.seen.astro, 1);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    assert.equal(record.source, execFileSync('git', ['rev-parse', 'main'], { cwd: site.remote.source, encoding: 'utf8', env: ENV }).trim());
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    await site.build({ code: 'new code' })();
    assert.equal(site.seen.astro, 2, 'new code is built');
    await site.build({ code: 'new code', origin: 'http://localhost:2' })();
    assert.equal(site.seen.astro, 3, 'and a new origin');
  });

  // The launch has a release load the tag manager (ADR 0050), so a release built before it is no
  // release of the launched site, whatever else of the server's settings changed with it.
  test('builds again once the site is launched, and once it is no longer, and nothing more', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    await site.build({ launched: true })();
    assert.equal(site.seen.astro, 2, 'the launch is built');
    await site.build({ launched: true })();
    assert.equal(site.seen.astro, 2);
    await site.build()();
    assert.equal(site.seen.astro, 3, 'and its end');
  });

  // A release is named by the moment its build started and the save it was built from, so two
  // builds of one save within a second, as a launch soon after a build, need a release each.
  test('says that main was moved back where it no longer holds the save the last build read and no purge rewrote it, builds what stands, and goes on saying it', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const first = (await site.build()()).source;
    site.save({ 'articles/aaaaaaaaaaaa.md': post('second') });
    const second = await site.build()();
    assert.equal(second.movedBack, undefined, 'an ordinary save');
    execFileSync('git', ['update-ref', 'refs/heads/main', first], { cwd: site.remote.source, env: ENV });
    const moved = await site.build({ now: () => new Date('2026-12-27T21:00:00Z') })();
    assert.equal(moved.source, first);
    assert.deepEqual(moved.movedBack, { at: '2026-12-27T21:00:00.000Z' });
    assert.deepEqual(site.logged().at(-1).movedBack, { from: second.source, to: first });
    const next = await site.build()();
    assert.deepEqual(next.movedBack, { at: '2026-12-27T21:00:00.000Z' });
    assert.equal(site.logged().at(-1).movedBack, undefined, 'the log says it once');

    // A purge rewrites every save after the one it takes, which is no such thing.
    execFileSync('git', ['update-ref', 'refs/heads/main', second.source], { cwd: site.remote.source, env: ENV });
    const purged = await site.build({ purges: { take: async () => true, done: () => {} } })();
    assert.deepEqual(purged.movedBack, { at: '2026-12-27T21:00:00.000Z' });
  });

  test('reads the source\'s branch main, and never a tag of that name, which Git reads before it', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const { source: first } = await site.build()();
    execFileSync('git', ['tag', 'main', first], { cwd: site.remote.source, env: ENV });
    const saved = site.save({ 'articles/aaaaaaaaaaaa.md': post('second') });
    assert.equal((await site.build()()).source, saved);
  });

  test('makes a release of its own when it builds the same save again within the same second', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build({ now: () => new Date('2026-12-17T12:00:00.100Z') })();
    const first = readlinkSync(join(site.root, 'public/current'));
    const record = await site.build({ launched: true, now: () => new Date('2026-12-17T12:00:00.900Z') })();
    assert.deepEqual(site.seen.warned, []);
    assert.equal(record.reason, null);
    assert.notEqual(readlinkSync(join(site.root, 'public/current')), first);
    assert.equal(record.release.name, basename(readlinkSync(join(site.root, 'public/current'))));
    assert.equal(record.release.fingerprint.launched, true);
  });

  // The search index (ADR 0053): made once `current` is switched, and at a builder's first
  // build, which keeps no word of an index made before it started. One builder makes one
  // siteBuild(), so a build function called again is the same builder.
  test('makes the search index once a new release is in use, and again at a builder\'s first build', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const seen = [];
    const index = async () => {
      seen.push(readlinkSync(join(site.root, 'public/current')));
    };
    const build = site.build({ index });
    await build();
    assert.deepEqual(seen, [readlinkSync(join(site.root, 'public/current'))], 'the release in use');
    site.save({ 'articles/aaaaaaaaaaaa.md': `${post('first')}\n` });
    await build();
    assert.equal(seen.length, 1, 'nothing new to index');
    await site.build({ index })();
    assert.equal(seen.length, 2, 'a new builder indexes the release in use');
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    await build();
    assert.equal(seen.length, 3);
    assert.notEqual(seen[2], seen[0]);
    assert.deepEqual(Object.keys(site.logged().at(-1)), ['at', 'site', 'outcome', 'failures']);
  });

  test('keeps the release live when the search index cannot be made, says so in the build\'s line, and makes it at the next build', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    let answering = false;
    let made = 0;
    const build = site.build({
      index: async () => {
        if (!answering) throw new Error('Typesense does not answer at http://typesense:8108');
        made += 1;
      },
    });
    const record = await build();
    assert.equal(record.outcome, 'live');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.ok(existsSync(join(site.root, 'public/current/pages/index.html')), 'visitors have the release');
    const [line] = site.logged();
    assert.deepEqual(Object.keys(line), ['at', 'site', 'outcome', 'failures', 'unindexed']);
    assert.equal(line.outcome, 'live');
    assert.equal(line.unindexed, true);
    assert.match(site.seen.warned.at(-1), /^The search index could not be made: Typesense does not answer/);
    answering = true;
    site.save({ 'articles/aaaaaaaaaaaa.md': `${post('first')}\n` });
    await build();
    assert.equal(made, 1, 'made at the next build, though the release is the same');
    assert.equal(site.logged().at(-1).unindexed, undefined);
    site.save({ 'articles/aaaaaaaaaaaa.md': `${post('first')}\n\n` });
    await build();
    assert.equal(made, 1, 'and not again for the same release');
  });

  // As the service has it, which asks for one more build when it looks at the start of a minute
  // while a build runs, of the same release where nothing else was saved meanwhile.
  test('tries again, and says so, at each build of a release whose index could not be made, however well one made before went', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    let answering = true;
    let made = 0;
    const build = site.build({
      index: async () => {
        if (!answering) throw new Error('Typesense does not answer at http://typesense:8108');
        made += 1;
      },
    });
    await build();
    assert.equal(made, 1);
    answering = false;
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    await build();
    assert.equal(site.logged().at(-1).unindexed, true);
    site.save({ 'articles/aaaaaaaaaaaa.md': `${post('first', {}, 'New words.')}\n` });
    await build();
    assert.equal(site.logged().at(-1).unindexed, true, 'the same release, still not indexed');
    answering = true;
    site.save({ 'articles/aaaaaaaaaaaa.md': `${post('first', {}, 'New words.')}\n\n` });
    await build();
    assert.equal(made, 2, 'made at the next build, though the release is the same');
    assert.equal(site.logged().at(-1).unindexed, undefined);
  });

  test('publishes the rest when one post is refused, and says that visitors still see its last version', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second') });
    await site.build()();
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', { title: '' }), 'articles/bbbbbbbbbbbb.md': post('second', {}, 'New words.') });
    const record = await site.build()();
    assert.equal(record.outcome, 'failed', 'a standing refusal makes the build\'s outcome failed');
    assert.equal(record.reason, null, 'the build itself went well');
    const refused = statusOf(site, 'articles/aaaaaaaaaaaa.md');
    assert.equal(refused.status, 'failed');
    assert.equal(refused.stillShown, true);
    assert.equal(refused.refusals[0].field.name, 'title');
    assert.equal(refused.refusals[0].name, 'refusal.title-empty', 'by its name, which the publish status shows in the interface language');
    assert.equal(statusOf(site, 'articles/bbbbbbbbbbbb.md').status, 'live');
    assert.match(readFileSync(join(site.siteFolder, 'content/articles/second.md'), 'utf8'), /New words/);
    assert.ok(existsSync(join(site.siteFolder, 'content/articles/first.md')), 'the refused post keeps its file');
    assert.equal(site.logged().at(-1).failures[0].file, 'articles/aaaaaaaaaaaa.md');
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
  });

  test('tells a post refused for a reason its site\'s check gives by name in the interface language, in its publish status and on the Publishing page', async () => {
    const reasons = {
      'raised-empty': {
        short: { en: 'Raised and empty', sv: 'Upphöjd och tom' },
        what: { en: 'A section on the surface ‘{surface}’ shows nothing while it is empty.', sv: 'En sektion med ytan ”{surface}” visar ingenting så länge den är tom.' },
        how: 'Add a block to the section, or take the surface out.',
      },
    };
    const described = {
      ...description,
      components: { 'site-section': { label: { en: 'Section', sv: 'Sektion' }, form: 'container', body: 'blocks', attributes: { surface: { type: 'string', values: ['page', 'raised'], default: 'page' } }, reasons } },
      componentChecks: 'component-checks.js',
      types: { story: { ...description.types.story, elements: ['paragraph', 'site-section'] } },
    };
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'Words.\n\n:::site-section{surface="raised"}\n:::') }, { described });
    writeFileSync(join(site.siteFolder, 'component-checks.js'), `export function componentProblems(name, attributes, blocks) {
      if (name !== 'site-section' || attributes.surface !== 'raised' || blocks.length > 0) return [];
      return [{ name: 'raised-empty', values: { surface: attributes.surface }, attribute: 'surface', acts: [{ act: 'unset', attribute: 'surface' }] }];
    }\n`);
    await site.build()();
    const status = statusOf(site, 'articles/aaaaaaaaaaaa.md');
    assert.equal(status.status, 'failed');
    // What the service answers the editor, which has nothing else of the site's.
    const answered = JSON.parse(JSON.stringify({ posts: [status], others: { refusals: [], warnings: [] } }));
    const told = {
      en: 'block 2 (site-section): A section on the surface ‘raised’ shows nothing while it is empty. Add a block to the section, or take the surface out.',
      // What to do in the source language, since the site gives it in no other.
      sv: 'block 2 (site-section): En sektion med ytan ”raised” visar ingenting så länge den är tom. Add a block to the section, or take the surface out.',
    };
    const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
    try {
      for (const [language, words] of Object.entries(told)) {
        useInterfaceLanguage(language);
        assert.deepEqual(statusWords(answered.posts[0]).details, [words], language);
        const { react, draw } = aReact();
        globalThis.__SVELTIA_CMS_REACT__ = react;
        globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => answered });
        // The page asks again in a while, which a drawing once has no while for.
        Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
        const page = await draw(publishingPage({ site: 'https://www.example.com', collectionOf: (folder) => folder, credential: () => 'token anna' }));
        Object.assign(globalThis, waits);
        assert.deepEqual(find(page, (element) => element.type === 'li').map(textOf), [words], language);
      }
    } finally {
      Object.assign(globalThis, waits);
      delete globalThis.fetch;
      delete globalThis.__SVELTIA_CMS_REACT__;
      useInterfaceLanguage('en');
    }
  });

  test('keeps the release when Astro cannot build, says why, and builds at the next request', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    let tries = 0;
    const record = await site.build({ astro: async () => { tries += 1; throw Object.assign(new Error('no'), { stderr: 'it broke' }); } })();
    assert.equal(tries, 1, 'a build that failed otherwise is not tried again');
    assert.equal(record.outcome, 'failed');
    assert.deepEqual(record.reason, NOT_BUILT);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    const status = statusOf(site, 'articles/aaaaaaaaaaaa.md');
    assert.equal(status.status, 'failed');
    assert.deepEqual(status.reason, NOT_BUILT);
    // By its name, which the publish status shows in the interface language, and in British
    // English in the build log.
    assert.equal(wordsIn('sv', status.reason), 'webbplatsen gick inte att bygga av det, så besökare ser fortfarande den senaste versionen');
    assert.deepEqual(site.logged().at(-1).failures[0], { name: 'failure.not-built', values: {}, reason: 'the site could not be built from it, so visitors still see the last version' });
    assert.equal(status.stillShown, true);
    assert.equal(record.source, execFileSync('git', ['rev-parse', 'main'], { cwd: site.remote.source, encoding: 'utf8', env: ENV }).trim(), 'it has taken its request, and does not start again by itself');
    assert.match(site.seen.warned.at(-1), /it broke/);
    await site.build()();
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.notEqual(readlinkSync(join(site.root, 'public/current')), release);
  });

  // Node 26.13.1 can deadlock as it exits (nodejs/node#67596), by chance, so a command that has not
  // ended within the builder's time limit is stopped and the whole build runs once more.
  test('builds once more from the start when the site\'s build takes too long, publishes then, and says so', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    const astro = tooLong(site.astro, 1, () => {
      mkdirSync(join(site.root, 'dist'), { recursive: true });
      writeFileSync(join(site.root, 'dist/index.html'), 'half');
    });
    const record = await site.build({ astro })();
    assert.equal(astro.runs(), 2);
    assert.equal(record.outcome, 'live');
    assert.equal(record.reason, null);
    assert.notEqual(readlinkSync(join(site.root, 'public/current')), release);
    assert.equal(readFileSync(join(site.root, 'public/current/pages/index.html'), 'utf8'), 'built 2');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.equal(site.logged().length, 2, 'one line for the build');
    assert.deepEqual(site.logged().at(-1).failures, []);
    assert.equal(site.logged().at(-1).retried, STOPPED_WORDS, 'which says why it ran once more');
    assert.deepEqual(site.seen.warned, [`A command of the build took too long, so the build runs once more from the start: ${STOPPED_WORDS}`]);
  });

  // The service counts a data source's run made meanwhile by it (ADR 0028).
  test('says which source commit it has read, anew at its second try, for as long as the mark that it builds stands, and no longer', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const head = () => execFileSync('git', ['rev-parse', 'main'], { cwd: site.remote.source, encoding: 'utf8', env: ENV }).trim();
    const coming = [];
    let saved = null;
    const astro = tooLong(async () => {
      coming.push(site.control.coming());
      return site.astro();
    }, 1, () => {
      coming.push(site.control.coming());
      saved = site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    });
    const first = head();
    assert.deepEqual(site.control.coming(), []);
    site.control.request();
    assert.deepEqual(site.control.coming(), [null], 'one asked for reads the source as it stands once it begins');
    site.control.building(true);
    site.control.takeRequest();
    assert.deepEqual(site.control.coming(), [null], 'and so does one that has not read it yet');
    await site.build({ astro })();
    assert.deepEqual(coming, [[first], [saved]]);
    site.control.request();
    assert.deepEqual(site.control.coming(), [saved, null]);
    site.control.takeRequest();
    site.control.building(false);
    assert.deepEqual(site.control.coming(), []);
    await site.build()();
    assert.equal(site.control.isBuilding(), false, 'a build no one marks leaves no mark');
  });

  test('records a build whose site\'s build takes too long twice as failed, with a reason of its own, and keeps the release', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    const astro = tooLong(site.astro, 2, () => {
      mkdirSync(join(site.root, 'dist'), { recursive: true });
      writeFileSync(join(site.root, 'dist/index.html'), 'half');
    });
    const record = await site.build({ astro })();
    assert.equal(astro.runs(), 2, 'tried once more, and no more');
    assert.equal(record.outcome, 'failed');
    assert.deepEqual(record.reason, TOOK_TOO_LONG);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    assert.equal(readFileSync(join(site.root, 'public/current/pages/index.html'), 'utf8'), 'built 1', 'nothing of what the stopped build wrote');
    const status = statusOf(site, 'articles/aaaaaaaaaaaa.md');
    assert.equal(status.status, 'failed');
    assert.deepEqual(status.reason, TOOK_TOO_LONG);
    assert.equal(status.stillShown, true);
    assert.equal(wordsIn('sv', status.reason), 'bygget tog för lång tid och stoppades, så besökare ser fortfarande den senaste versionen');
    const line = site.logged().at(-1);
    assert.equal(site.logged().length, 2);
    assert.deepEqual(line.failures, [{ name: 'failure.took-too-long', values: {}, reason: 'the build took too long and was stopped, so visitors still see the last version' }]);
    assert.equal(line.retried, STOPPED_WORDS);
    assert.match(site.seen.warned.at(-1), /^A command of the build took too long again, so the build failed: /);
    assert.equal(record.source, execFileSync('git', ['rev-parse', 'main'], { cwd: site.remote.source, encoding: 'utf8', env: ENV }).trim(), 'it has taken its request, and does not start again by itself');
    await site.build()();
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
  });

  test('runs the intake once more when it takes too long, with what it wrote undone and a confirmed deletion still confirmed', async () => {
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('second'),
      'articles/cccccccccccc.md': post('third'),
    });
    await site.build()();
    site.save({ 'articles/aaaaaaaaaaaa.md': null, 'articles/bbbbbbbbbbbb.md': null });
    const stopped = await site.build()();
    assert.equal(stopped.reason.name, 'failure.stopped');
    site.control.confirm(stopped.stopped.code);
    const intake = tooLong(site.intake, 1, () => {
      writeFileSync(join(site.siteFolder, 'content/articles/half.md'), 'half');
      writeFileSync(join(site.siteFolder, 'content/articles/third.md'), 'half');
    });
    const record = await site.build({ intake })();
    assert.equal(intake.runs(), 2);
    assert.equal(record.reason, null);
    assert.deepEqual(readdirSync(join(site.siteFolder, 'content/articles')), ['third.md']);
    assert.match(readFileSync(join(site.siteFolder, 'content/articles/third.md'), 'utf8'), /^---\n/);
    assert.equal(site.logged().at(-1).retried, STOPPED_WORDS);
  });

  test('records a build whose intake takes too long twice as failed, undoing what it wrote', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    const intake = tooLong(site.intake, 2, () => writeFileSync(join(site.siteFolder, 'content/articles/first.md'), 'half'));
    const record = await site.build({ intake })();
    assert.equal(intake.runs(), 2);
    assert.deepEqual(record.reason, TOOK_TOO_LONG);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    assert.doesNotMatch(readFileSync(join(site.siteFolder, 'content/articles/first.md'), 'utf8'), /half|New words/);
    const status = statusOf(site, 'articles/aaaaaaaaaaaa.md');
    assert.deepEqual({ status: status.status, reason: status.reason, stillShown: status.stillShown }, { status: 'failed', reason: TOOK_TOO_LONG, stillShown: true }, 'a version the stopped build read');
    assert.deepEqual(site.logged().at(-1).failures, [TOOK_TOO_LONG]);
    assert.equal(site.seen.astro, 1);
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'Newer words.') });
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'being-published', 'a version saved since');
    await site.build()();
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
  });

  test('keeps the release when what a build wrote for the web server cannot be taken', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    const built = join(site.root, 'dist-bad');
    mkdirSync(built);
    writeFileSync(join(built, '_headers'), '/*\n  Set-Cookie: nothing=good\n');
    const record = await site.build({ astro: async () => built })();
    assert.deepEqual(record.reason, NOT_RELEASED);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    assert.match(site.seen.warned.at(-1), /Set-Cookie is no header a release may set/);
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'failed');
  });

  // ADR 0093: the release's rules lead the site's admin path to the editor, and a site that has
  // switched it off has none.
  test('writes the rules of the site\'s admin path into the release, and none where it is off', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build({ adminPaths: ['/admin', '/sv/admin'] })();
    const rules = readFileSync(join(site.root, 'public/current/web-rules.caddy'), 'utf8');
    assert.match(rules, /in \["\/admin", "\/admin\/", "\/sv\/admin", "\/sv\/admin\/"\]/);
    assert.match(rules, /redir @konzilo-admin-path \{env\.KONZILO_ADMIN_ORIGIN\}\/ 302/);
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    await site.build()();
    assert.doesNotMatch(readFileSync(join(site.root, 'public/current/web-rules.caddy'), 'utf8'), /admin/);
  });

  // ADR 0047: the release's list of its Markdown alternates becomes the web server's marks, each
  // line checked before the release is current.
  test('marks the pages the release has Markdown alternates of, and keeps the release when a line names no file of the new one', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const made = (files) => {
      const built = join(site.root, `dist-${Object.keys(files).length}-${Math.random().toString(36).slice(2)}`);
      for (const [path, contents] of Object.entries(files)) {
        mkdirSync(dirname(join(built, path)), { recursive: true });
        writeFileSync(join(built, path), contents);
      }
      return built;
    };
    const release = { 'index.html': 'start', 'first/index.html': 'first', 'first.md': '# First', 'llms.txt': '# Site', _markdown: '/first/ /first.md /llms.txt\n' };
    await site.build({ astro: async () => made(release) })();
    const marks = join(site.root, 'public/current/pages/_konzilo/alternates');
    assert.deepEqual(readdirSync(marks, { recursive: true }).sort(), ['llms', 'llms/first.md', 'markdown', 'markdown/first.md']);
    assert.match(readFileSync(join(site.root, 'public/current/web-rules.caddy'), 'utf8'), /rel="alternate"; type="text\/markdown"/);
    const current = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    const record = await site.build({ astro: async () => made({ ...release, _markdown: '/ /index.md\n/first/ /first.md /llms.txt\n' }) })();
    assert.deepEqual(record.reason, NOT_RELEASED);
    assert.equal(readlinkSync(join(site.root, 'public/current')), current);
    assert.match(site.seen.warned.at(-1), /_markdown, line 1: \/index\.md is no file of the release/);
  });

  // ADR 0051: the release's list of its documents gives each its ETag in the web server's rules,
  // each line checked before the release is current, and an unchanged one is linked.
  test('gives each document of the release its ETag, links one unchanged, and keeps the release when a line names no file of the new one', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const hash = 'c'.repeat(64);
    const made = (files) => {
      const built = join(site.root, `dist-${Math.random().toString(36).slice(2)}`);
      for (const [path, contents] of Object.entries(files)) {
        mkdirSync(dirname(join(built, path)), { recursive: true });
        writeFileSync(join(built, path), contents);
      }
      return built;
    };
    const release = { 'index.html': 'start', 'documents/report.pdf': '%PDF-1.7', _headers: headersFile([['X-Content-Type-Options', 'nosniff']], [DOCUMENT_HEADERS, documentTypeHeaders('pdf')]), _documents: `/documents/report.pdf ${hash}\n` };
    await site.build({ astro: async () => made(release) })();
    assert.match(readFileSync(join(site.root, 'public/current/web-rules.caddy'), 'utf8'), new RegExp(`\`/documents/report\\.pdf\` \`report\\.pdf\` \`"${hash}"\` \`application/pdf\``));
    assert.equal(existsSync(join(site.root, 'public/current/pages/_documents')), false);
    const first = statSync(join(site.root, 'public/current/pages/documents/report.pdf')).ino;
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    await site.build({ astro: async () => made(release) })();
    assert.equal(statSync(join(site.root, 'public/current/pages/documents/report.pdf')).ino, first);
    const current = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'Newer words.') });
    const record = await site.build({ astro: async () => made({ ...release, _documents: `/documents/report.pdf ${hash}\n/documents/gone.pdf ${hash}\n` }) })();
    assert.deepEqual(record.reason, NOT_RELEASED);
    assert.equal(readlinkSync(join(site.root, 'public/current')), current);
    assert.match(site.seen.warned.at(-1), /_documents, line 2: \/documents\/gone\.pdf is no file of the release/);
  });

  test('says what it can when the source cannot be read, and goes on', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const first = await site.build()();
    rmSync(site.remote.source, { recursive: true });
    const record = await site.build()();
    assert.deepEqual(record.reason, NOT_READ);
    assert.equal(record.source, first.source);
    assert.deepEqual(record.release, first.release);
    assert.deepEqual(record.posts, first.posts);
  });

  test('fails closed when the check itself breaks', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    writeFileSync(join(site.siteFolder, 'site-description.json'), '{ not json');
    const record = await site.build()();
    assert.deepEqual(record.reason, CHECK_BROKE);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    assert.doesNotMatch(readFileSync(join(site.siteFolder, 'content/articles/first.md'), 'utf8'), /New words/);
  });

  test('stops at a deletion of most of the site, until an operator confirms it with its code', async () => {
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('second'),
      'articles/cccccccccccc.md': post('third'),
    });
    await site.build()();
    const release = readlinkSync(join(site.root, 'public/current'));
    site.save({ 'articles/aaaaaaaaaaaa.md': null, 'articles/bbbbbbbbbbbb.md': post('second', { status: 'draft' }) });
    const stopped = await site.build()();
    const STOPPED = stopReason({ count: 2, total: 3 });
    assert.deepEqual(stopped.reason, STOPPED);
    assert.equal(stopped.stopped.count, 2);
    assert.deepEqual(stopped.stopped.datasets, []);
    assert.match(stopped.stopped.code, /^[0-9a-f]{8}$/);
    assert.equal(readlinkSync(join(site.root, 'public/current')), release);
    assert.ok(existsSync(join(site.siteFolder, 'content/articles/first.md')));
    const held = statusOf(site, 'articles/bbbbbbbbbbbb.md');
    assert.equal(held.status, 'failed');
    assert.deepEqual(held.reason, STOPPED);
    assert.equal(wordsIn('en', held.reason), 'the build would remove 2 of the site’s 3 posts, so it waits until the deletion is confirmed');
    assert.equal(wordsIn('sv', held.reason), 'bygget skulle ta bort 2 av webbplatsens 3 inlägg, så det väntar tills borttagningen har bekräftats');
    assert.match(site.seen.warned.at(-1), new RegExp(`^The deletion guard stopped the build, code ${stopped.stopped.code}: the build would remove 2 of the site’s 3 posts`));
    assert.equal(held.stillShown, true);
    assert.equal(site.logged().at(-1).outcome, 'failed');
    site.control.confirm('00000000');
    assert.deepEqual((await site.build()()).reason, STOPPED, 'another code confirms nothing');
    assert.equal(site.control.takeConfirmed(), null, 'and a code holds for one build');
    site.control.confirm(stopped.stopped.code);
    const confirmed = await site.build()();
    assert.equal(confirmed.reason, null);
    assert.ok(!existsSync(join(site.siteFolder, 'content/articles/first.md')));
    assert.equal(statusOf(site, 'articles/bbbbbbbbbbbb.md').status, 'draft');
  });

  test('stops at a removal of most of a dataset\'s rows, naming it, and records how many go, not which', async () => {
    const prices = { label: { en: 'Share prices', sv: 'Aktiekurser' }, columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date' };
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'datasets/share-price.csv': 'date,close,_status\n2026-01-01,1,published\n2026-01-02,2,published\n2026-01-03,3,published\n' }, { described: { ...description, datasets: { 'share-price': prices } } });
    await site.build()();
    site.save({ 'datasets/share-price.csv': 'date,close,_status\n2026-01-03,3,published\n' });
    const stopped = await site.build()();
    assert.deepEqual(stopped.stopped.datasets, [{ name: 'share-price', label: { en: 'Share prices', sv: 'Aktiekurser' }, file: 'datasets/share-price.csv', count: 2, total: 3 }]);
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live', 'a post that stays shows as it was');
    const status = { reason: site.control.record().reason };
    assert.equal(wordsIn('en', status.reason), 'the build would remove 2 of the 3 rows of the dataset ‘Share prices’, so it waits until the deletion is confirmed');
    assert.equal(wordsIn('sv', status.reason), 'bygget skulle ta bort 2 av de 3 raderna i datamängden ”Aktiekurser”, så det väntar tills borttagningen har bekräftats');
    site.control.confirm(stopped.stopped.code);
    assert.equal((await site.build()()).reason, null);
    assert.equal(readFileSync(join(site.siteFolder, 'content/datasets/share-price.csv'), 'utf8'), 'date,close\n2026-01-03,3\n');
  });

  test('takes an Admin\'s yes to a data source\'s run held back as the yes for exactly what it removes, until a build has read the commit it was written for', async () => {
    const prices = { label: 'Share prices', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date' };
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('second'),
      'articles/cccccccccccc.md': post('third'),
      'datasets/share-price.csv': 'date,close,_status\n2026-01-01,1,published\n2026-01-02,2,published\n2026-01-03,3,published\n',
    }, { described: { ...description, datasets: { 'share-price': prices } } });
    await site.build()();
    // The service writes each yes before the commit it is for, and a second one adds to the first.
    const posts = site.control.grant('exchange', { posts: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], rows: {} });
    const rows = site.control.grant('exchange', { posts: [], rows: { 'share-price': ['["2026-01-01"]', '["2026-01-02"]'] } });
    const other = site.control.grant('calendar', { posts: [], rows: { 'share-price': ['["2026-01-03"]'] } });
    const unread = await site.build()();
    assert.equal(unread.reason, null, 'a build before the run is written removes nothing');
    assert.equal(site.control.grants().length, 3, 'and spends no yes');
    const commit = site.save({ 'articles/aaaaaaaaaaaa.md': null, 'articles/bbbbbbbbbbbb.md': null, 'datasets/share-price.csv': 'date,close,_status\n2026-01-03,3,published\n' });
    const pending = await site.build()();
    assert.equal(pending.reason, null, 'a build that reads the commit before the service knows it is not stopped');
    assert.ok(!existsSync(join(site.siteFolder, 'content/articles/first.md')));
    assert.equal(readFileSync(join(site.siteFolder, 'content/datasets/share-price.csv'), 'utf8'), 'date,close\n2026-01-03,3\n');
    assert.equal(site.control.grants().length, 3, 'and spends no yes whose commit is not known');
    site.control.grantCommitted('exchange', posts, commit);
    site.control.grantCommitted('exchange', rows, commit);
    site.control.grantCommitted('calendar', other, 'f'.repeat(40));
    await site.build()();
    assert.deepEqual(site.control.grants().map(({ name }) => name), ['calendar'], 'the yeses whose commit it read are spent, and the other waits');
  });

  test('takes a yes the service wrote while the build read the source', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second'), 'articles/cccccccccccc.md': post('third') });
    await site.build()();
    site.save({ 'articles/aaaaaaaaaaaa.md': null, 'articles/bbbbbbbbbbbb.md': null });
    const source = { ...site.source, refresh: async () => {
      const head = await site.source.refresh();
      site.control.grant('exchange', { posts: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], rows: {} });
      return head;
    } };
    assert.equal((await site.build({ source })()).reason, null);
  });

  test('a yes spent never waives the guard for a later row of the same key', async () => {
    const prices = { label: 'Share prices', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date' };
    const rows = 'date,close,_status\n2026-01-01,1,published\n2026-01-02,2,published\n2026-01-03,3,published\n';
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'datasets/share-price.csv': rows }, { described: { ...description, datasets: { 'share-price': prices } } });
    await site.build()();
    const yes = site.control.grant('exchange', { posts: [], rows: { 'share-price': ['["2026-01-01"]', '["2026-01-02"]', '["2026-01-03"]'] } });
    // The run's commit removes one row of the three the yes names; the build that reads it spends
    // the whole yes.
    const commit = site.save({ 'datasets/share-price.csv': 'date,close,_status\n2026-01-02,2,published\n2026-01-03,3,published\n' });
    site.control.grantCommitted('exchange', yes, commit);
    assert.equal((await site.build()()).reason, null);
    assert.deepEqual(site.control.grants(), []);
    site.save({ 'datasets/share-price.csv': 'date,close,_status\n' });
    const stopped = await site.build()();
    assert.ok(stopped.stopped, 'the rows the yes named are counted again');
    assert.equal(stopped.stopped.datasets[0].count, 2);
  });

  test('tells the site\'s build when each data source last succeeded, as the service wrote it, and builds again when that changed', async () => {
    const given = [];
    let site;
    const astro = async (options = {}) => {
      given.push(options.environment?.KONZILO_SOURCE_SUCCESSES);
      return site.astro();
    };
    site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build({ astro })();
    assert.deepEqual(given, ['{}'], 'none before a first success');
    site.control.writeSuccesses({ exchange: '2026-12-01T17:30:00.000Z' });
    // A release is named by the second it was started in, and the source's commit.
    await new Promise((go) => setTimeout(go, 1100));
    const record = await site.build({ astro })();
    assert.deepEqual(given.at(-1), '{"exchange":"2026-12-01T17:30:00.000Z"}', 'built again for it, though nothing else changed');
    assert.equal(record.reason, null);
    await site.build({ astro })();
    assert.equal(given.length, 2, 'and not again while nothing changed');
  });

  test('costs visitors nothing when the content repository cannot be reached', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    site.save({ 'articles/aaaaaaaaaaaa.md': post('first', {}, 'New words.') });
    rmSync(site.remote.content, { recursive: true });
    const record = await site.build()();
    assert.equal(record.outcome, 'live');
    assert.equal(statusOf(site, 'articles/aaaaaaaaaaaa.md').status, 'live');
    assert.match(site.seen.warned.at(-1), /could not be pushed/);
  });

  test('comes back from the content repository when its checkout is lost, keeping the ledger', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    await site.build()();
    const ledger = readFileSync(join(site.siteFolder, 'content/.post-ids.json'), 'utf8');
    rmSync(join(site.siteFolder, 'content'), { recursive: true });
    const record = await site.build()();
    assert.equal(record.outcome, 'live');
    assert.equal(readFileSync(join(site.siteFolder, 'content/.post-ids.json'), 'utf8'), ledger);
    assert.equal(site.seen.astro, 1, 'the same content needs no new release');
  });

  test('replaces what a folder with no history holds, as a developer\'s copy of the demo content', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    mkdirSync(join(site.siteFolder, 'content/articles'), { recursive: true });
    writeFileSync(join(site.siteFolder, 'content/articles/left-behind.md'), 'old');
    const record = await site.build()();
    assert.equal(record.outcome, 'live');
    assert.deepEqual(readdirSync(join(site.siteFolder, 'content/articles')), ['first.md']);
  });

  // A share link's build (ADR 0032): the published posts and the one post shared, as its latest
  // saved version, from the source the last public build read, in a content folder of its own, by
  // Astro below the share's own address, and nothing of it in the public site's content.
  test('a share link\'s build: the post it shares beside what is published, below its own address, and nothing of it in the public content', async () => {
    const asked = [];
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('shared', { status: 'draft' }) });
    await site.build()();
    const make = shareBuild({
      source: site.source,
      content: site.content,
      siteFolder: site.siteFolder,
      roles: site.roles,
      intake: site.intake,
      successes: () => ({ exchange: '2026-12-01T17:30:00.000Z' }),
      astro: async (given) => {
        asked.push(given);
        rmSync(given.built, { recursive: true, force: true });
        mkdirSync(join(given.built, 'shared'), { recursive: true });
        writeFileSync(join(given.built, 'shared', 'index.html'), readdirSync(join(site.siteFolder, given.environment.KONZILO_CONTENT, 'articles')).sort().join(' '));
        writeFileSync(join(given.built, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'\n  X-Content-Type-Options: nosniff\n");
        writeFileSync(join(given.built, '_redirects'), '');
        return given.built;
      },
    });
    const made = await make({ id: 'AAAAAAAAAAAAAAAAAAAAAA', path: 'articles/bbbbbbbbbbbb.md' });
    assert.deepEqual(asked.map(({ args, environment }) => ({ args, environment })), [{ args: ['--base', '/share/AAAAAAAAAAAAAAAAAAAAAA/', '--outDir', './share-dist'], environment: { KONZILO_CONTENT: './share-content', KONZILO_SOURCE_SUCCESSES: '{"exchange":"2026-12-01T17:30:00.000Z"}' } }], 'told when each data source last succeeded, as the public build was');
    assert.equal(made.address, '/shared/');
    assert.deepEqual(made.headers, [['Content-Security-Policy', "default-src 'self'"], ['X-Content-Type-Options', 'nosniff']]);
    assert.equal(readFileSync(join(made.pages, 'shared', 'index.html'), 'utf8'), 'first.md shared.md');
    assert.deepEqual(readdirSync(made.pages).sort(), ['shared']);
    assert.deepEqual(readdirSync(join(site.siteFolder, 'content', 'articles')), ['first.md'], 'the public content holds no draft');
    assert.equal(existsSync(join(site.siteFolder, 'share-content', '.git')), false);
  });

  // What stands in for a refused block is the live preview's alone (ADR 0032): a share link's
  // build reads its post as it is saved, the intake refuses the post for the block, and nothing
  // of the post is built, neither as written nor with anything in the block's place.
  test('a share link\'s build of a post with a refused component has the post refused, as a build has it, and nothing built of it', async () => {
    const section = { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } };
    const described = { ...description, components: { 'site-section': section }, types: { story: { ...description.types.story, elements: ['paragraph', 'site-section'] } } };
    const shared = 'articles/bbbbbbbbbbbb.md';
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), [shared]: post('shared', { status: 'draft' }, 'Words before.\n\n:::site-section{surface="dark"}\n\nWords within.\n\n:::\n\nWords after.') }, { described });
    await site.build()();
    const everyFile = (folder) => readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
    let ran;
    let held;
    const make = shareBuild({
      source: site.source,
      content: site.content,
      siteFolder: site.siteFolder,
      roles: site.roles,
      intake: async (...asked) => {
        ran = await site.intake(...asked);
        return ran;
      },
      astro: async (given) => {
        held = Object.fromEntries(everyFile(join(site.siteFolder, given.environment.KONZILO_CONTENT)).map((file) => [file.slice(join(site.siteFolder, given.environment.KONZILO_CONTENT).length + 1), readFileSync(file, 'utf8')]));
        rmSync(given.built, { recursive: true, force: true });
        mkdirSync(given.built, { recursive: true });
        writeFileSync(join(given.built, '_headers'), '');
        return given.built;
      },
    });
    const made = await make({ id: 'AAAAAAAAAAAAAAAAAAAAAA', path: shared });
    assert.deepEqual(ran.report.posts.filter(({ file }) => file === shared).map(({ state }) => state), ['refused']);
    assert.deepEqual(ran.report.refusals.filter(({ file }) => file === shared).map(({ block, name, attribute }) => [block?.path, name, attribute]), [['2', 'refusal.directive-value', 'surface']]);
    assert.equal(made.address, null, 'the post has no page');
    assert.deepEqual(Object.keys(held).filter((file) => file.startsWith('articles/')), ['articles/first.md']);
    assert.doesNotMatch(Object.values(held).join('\n'), new RegExp(`Words (before|within|after)|${STAND_IN}|konzilo-preview-marks`));
  });

  // A share link's build holds the documents its post names, as its published posts' are held
  // on the public site, and none another post names, whatever the public content folder holds.
  test('a share link\'s build holds the documents its post names, and no others', async () => {
    const reports = { language: 'en_GB', types: { report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } } } };
    const entry = (slug) => `${JSON.stringify({ title: slug, slug, file: `/documents/${slug}-0123456789.pdf` })}\n`;
    const site = newSite({
      'document-library/d0c000000001.json': entry('published-report'),
      'document-library/d0c000000002.json': entry('shared-report'),
      'documents/published-report-0123456789.pdf': pointerOf('%PDF-1.7\npublished\n'),
      'documents/shared-report-0123456789.pdf': pointerOf('%PDF-1.7\nshared\n'),
      'reports/aaaaaaaaaaaa.md': post('published', { file: 'd0c000000001' }),
      'reports/bbbbbbbbbbbb.md': post('shared', { status: 'draft', file: 'd0c000000002' }),
    }, { described: reports, objects: ['%PDF-1.7\npublished\n', '%PDF-1.7\nshared\n'] });
    await site.build()();
    assert.ok(existsSync(join(site.siteFolder, 'content/documents/published-report.pdf')));
    const make = shareBuild({
      source: site.source,
      content: site.content,
      siteFolder: site.siteFolder,
      roles: site.roles,
      intake: site.intake,
      // As the site's build writes them (document-files.js).
      astro: async (given) => {
        rmSync(given.built, { recursive: true, force: true });
        mkdirSync(given.built, { recursive: true });
        const documents = writeDocuments(given.built, join(site.siteFolder, given.environment.KONZILO_CONTENT));
        writeFileSync(join(given.built, '_documents'), documentList(documents));
        // What else a site's code may leave there, which no list names.
        writeFileSync(join(given.built, 'documents/left-over.pdf'), '%PDF-1.7\nleft over\n');
        mkdirSync(join(given.built, 'documents/more'));
        writeFileSync(join(given.built, 'documents/more/other.pdf'), '%PDF-1.7\nother\n');
        writeFileSync(join(given.built, '_headers'), headersFile([['X-Content-Type-Options', 'nosniff']], [DOCUMENT_HEADERS, documentTypeHeaders('pdf')]));
        return given.built;
      },
    });
    const made = await make({ id: 'AAAAAAAAAAAAAAAAAAAAAA', path: 'reports/bbbbbbbbbbbb.md' });
    assert.deepEqual(readdirSync(join(made.pages, 'documents')), ['shared-report.pdf']);
    assert.equal(readFileSync(join(made.pages, 'documents/shared-report.pdf'), 'utf8'), '%PDF-1.7\nshared\n');
    assert.deepEqual(made.documents, [{ address: '/documents/shared-report.pdf', name: 'shared-report.pdf', type: 'pdf', hash: createHash('sha256').update('%PDF-1.7\nshared\n').digest('hex') }]);
    assert.deepEqual(made.headers, [['X-Content-Type-Options', 'nosniff']]);
    assert.equal(existsSync(join(made.pages, '_documents')), false);
  });

  // A share link's build of a coming version (ADR 0098): the version in its post's place, at the
  // post's address, with the documents the version names and not those the published post does,
  // and nothing of it in the public site's content.
  test('a share link\'s build of a coming version: the version at its post\'s address, with the documents it names, and the public content as published', async () => {
    const reports = { language: 'en_GB', types: { report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } } } };
    const entry = (slug) => `${JSON.stringify({ title: slug, slug, file: `/documents/${slug}-0123456789.pdf` })}\n`;
    const shared = 'reports-coming/cccccccccccc.md';
    const site = newSite({
      'document-library/d0c000000001.json': entry('published-report'),
      'document-library/d0c000000002.json': entry('coming-report'),
      'documents/published-report-0123456789.pdf': pointerOf('%PDF-1.7\npublished\n'),
      'documents/coming-report-0123456789.pdf': pointerOf('%PDF-1.7\ncoming\n'),
      'reports/aaaaaaaaaaaa.md': post('offer', { file: 'd0c000000001' }, 'No offer is open.'),
      [shared]: post('offer', { status: 'draft', versionOf: 'aaaaaaaaaaaa', file: 'd0c000000002' }, 'The offer is open.'),
    }, { described: reports, objects: ['%PDF-1.7\npublished\n', '%PDF-1.7\ncoming\n'] });
    const record = await site.build()();
    assert.equal(Object.hasOwn(record.posts['reports/aaaaaaaaaaaa.md'], 'fromVersion'), false);
    let held;
    const make = shareBuild({
      source: site.source,
      content: site.content,
      siteFolder: site.siteFolder,
      roles: site.roles,
      intake: site.intake,
      astro: async (given) => {
        const content = join(site.siteFolder, given.environment.KONZILO_CONTENT);
        held = readFileSync(join(content, 'reports/offer.md'), 'utf8');
        rmSync(given.built, { recursive: true, force: true });
        mkdirSync(given.built, { recursive: true });
        const documents = writeDocuments(given.built, content);
        writeFileSync(join(given.built, '_documents'), documentList(documents));
        writeFileSync(join(given.built, '_headers'), headersFile([['X-Content-Type-Options', 'nosniff']], [DOCUMENT_HEADERS, documentTypeHeaders('pdf')]));
        return given.built;
      },
    });
    const made = await make({ id: 'AAAAAAAAAAAAAAAAAAAAAA', path: shared });
    assert.match(held, /The offer is open\./);
    assert.equal(made.address, '/offer/', 'the post\'s address, which the coming version is shown at');
    assert.deepEqual(readdirSync(join(made.pages, 'documents')), ['coming-report.pdf']);
    assert.deepEqual(made.documents.map(({ address }) => address), ['/documents/coming-report.pdf']);
    assert.match(readFileSync(join(site.siteFolder, 'content/reports/offer.md'), 'utf8'), /No offer is open\./, 'the public content holds the post as published');
    assert.equal(existsSync(join(site.siteFolder, 'content/documents/coming-report.pdf')), false, 'and no document the coming version alone names');
  });

  // The build's record says which coming version a post's content is from (ADR 0098), by which a
  // share link of that coming version ends once it has gone out (ADR 0032).
  test('the record names the coming version a post is written from, under the post\'s own file', async () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('offer', {}, 'No offer is open.'), 'articles-coming/cccccccccccc.md': post('offer', { status: 'published', versionOf: 'aaaaaaaaaaaa' }, 'The offer is open.') });
    const record = await site.build()();
    assert.equal(record.posts['articles/aaaaaaaaaaaa.md'].fromVersion, 'articles-coming/cccccccccccc.md');
    assert.equal(typeof record.posts['articles-coming/cccccccccccc.md'].out, 'string');
  });

});

describe('releases', () => {
  let folder;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-releases-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('keeps the one in use and the one before, and clears what else lies there', () => {
    const root = join(folder, 'public');
    mkdirSync(join(root, 'an-old-page'), { recursive: true });
    writeFileSync(join(root, 'index.html'), 'from before there were releases');
    const built = join(folder, 'dist');
    mkdirSync(built);
    const live = releases(root);
    assert.equal(live.current(), null);
    for (const name of ['1', '2', '3']) {
      writeFileSync(join(built, 'index.html'), name);
      live.publish(built, name);
      assert.equal(live.current(), name);
      assert.equal(readFileSync(join(root, 'current/pages/index.html'), 'utf8'), name);
    }
    assert.deepEqual(readdirSync(root).sort(), ['by-rules', 'current', 'releases']);
    assert.deepEqual(readdirSync(join(root, 'releases')).sort(), ['2', '3']);
  });

  test('holds its rules beside its pages, where no visitor reaches them, and none of what they came from', () => {
    const root = join(folder, 'rules');
    const built = join(folder, 'dist-rules');
    mkdirSync(built);
    for (const file of ['index.html', '_headers', '_redirects', '_markdown']) writeFileSync(join(built, file), 'x');
    releases(root).publish(built, '1', 'the rules\n');
    assert.match(readFileSync(join(root, 'current/web-rules.caddy'), 'utf8'), /\nthe rules\n$/);
    assert.deepEqual(readdirSync(join(root, 'current/pages')), ['index.html']);
  });

  // The web server reads a release's rules a second or two after `current` has moved, so its
  // rules name the pages they go with, by a link that the same rules always name: rules that
  // change reach the new pages only as the web server takes them, and rules that stay reach the
  // new pages at once, with no reload. Never the rules of one release with the pages of another.
  test('names, in its rules, a place that leads to its own pages until other rules name a later release', () => {
    const root = join(folder, 'one-step');
    const built = join(folder, 'dist-one-step');
    mkdirSync(built);
    const live = releases(root);
    // The pages a release's rules lead to, as the web server reads the place they name, with
    // its own folder, `{args[0]}`, given as it imports them.
    const ledTo = (release) => {
      const rules = readFileSync(join(root, 'releases', release, 'web-rules.caddy'), 'utf8');
      const [, place] = /^root \* \{args\[0\]\}\/([^\s]+)\n/.exec(rules) ?? [];
      assert.ok(place, `the rules of ${release} name their pages first`);
      return readFileSync(join(root, place, 'index.html'), 'utf8');
    };
    for (const [name, rules] of [['1', 'rules A\n'], ['2', 'rules B\n']]) {
      writeFileSync(join(built, 'index.html'), `pages ${name}`);
      live.publish(built, name, rules);
    }
    assert.equal(ledTo('2'), 'pages 2');
    assert.equal(ledTo('1'), 'pages 1', 'the rules before still lead to their own pages');
    writeFileSync(join(built, 'index.html'), 'pages 3');
    live.publish(built, '3', 'rules B\n');
    assert.equal(readFileSync(join(root, 'releases/3/web-rules.caddy'), 'utf8'), readFileSync(join(root, 'releases/2/web-rules.caddy'), 'utf8'), 'the same rules, so no reload');
    assert.equal(ledTo('2'), 'pages 3', 'the same rules lead to the new pages at once');
    writeFileSync(join(built, 'index.html'), 'pages 4');
    live.publish(built, '4', 'rules A\n');
    assert.equal(ledTo('4'), 'pages 4');
    assert.equal(ledTo('3'), 'pages 3');
    assert.deepEqual(readdirSync(join(root, 'releases')).sort(), ['3', '4']);
    assert.equal(readdirSync(join(root, 'by-rules')).length, 2, 'a place for each release kept, and none for one gone');
    assert.deepEqual(readdirSync(root).sort(), ['by-rules', 'current', 'releases']);
  });

  test('holds its consent revision beside its pages, where the service reads it and no visitor reaches it, and a release without one holds none', () => {
    const root = join(folder, 'consent');
    const built = join(folder, 'dist-consent');
    mkdirSync(built);
    writeFileSync(join(built, 'index.html'), 'x');
    writeFileSync(join(built, '_consent.json'), '{"revision":"0123456789abcdef"}');
    releases(root).publish(built, '1');
    assert.equal(readFileSync(join(root, 'current/consent.json'), 'utf8'), '{"revision":"0123456789abcdef"}');
    assert.deepEqual(readdirSync(join(root, 'current/pages')), ['index.html']);
    rmSync(join(built, '_consent.json'));
    releases(root).publish(built, '2');
    assert.deepEqual(readdirSync(join(root, 'current')).sort(), ['_redirects', 'pages', 'web-rules.caddy']);
  });

  test('holds the marks the web server reads of its Markdown alternates, as empty files, and none the build wrote there', () => {
    const root = join(folder, 'marks');
    const built = join(folder, 'dist-marks');
    mkdirSync(join(built, '_konzilo/alternates/markdown'), { recursive: true });
    writeFileSync(join(built, 'index.html'), 'x');
    writeFileSync(join(built, '_konzilo/alternates/markdown/planted.md'), '');
    releases(root).publish(built, '1', '', ['_konzilo/alternates/markdown/index.md', '_konzilo/alternates/llms/a/b.md']);
    const marks = join(root, 'current/pages/_konzilo/alternates');
    assert.deepEqual(readdirSync(marks, { recursive: true }).sort(), ['llms', 'llms/a', 'llms/a/b.md', 'markdown', 'markdown/index.md']);
    assert.equal(readFileSync(join(marks, 'markdown/index.md'), 'utf8'), '');
  });

  // The log of addresses not found lets an address go that a rule of the release answers (ADR 0040).
  test('keeps its redirects as the build wrote them beside its pages, where no visitor reaches them', () => {
    const root = join(folder, 'redirects');
    const built = join(folder, 'dist-redirects');
    mkdirSync(built);
    writeFileSync(join(built, 'index.html'), 'x');
    writeFileSync(join(built, '_redirects'), '/old/ /new/ 301\n');
    releases(root).publish(built, '1', '');
    assert.equal(readFileSync(join(root, 'current/_redirects'), 'utf8'), '/old/ /new/ 301\n');
    rmSync(join(built, '_redirects'));
    releases(root).publish(built, '2', '');
    assert.equal(readFileSync(join(root, 'current/_redirects'), 'utf8'), '');
  });

  // A large report costs one copy whichever release holds it (ADR 0022).
  test('links a document unchanged since the release before into the new one, and copies one corrected', () => {
    const root = join(folder, 'documents');
    const built = join(folder, 'dist-documents');
    mkdirSync(join(built, 'documents'), { recursive: true });
    writeFileSync(join(built, 'index.html'), 'x');
    const one = 'a'.repeat(64);
    const other = 'b'.repeat(64);
    writeFileSync(join(built, 'documents/report.pdf'), '%PDF-1.7 the report');
    writeFileSync(join(built, 'documents/price-list.pdf'), '%PDF-1.7 the prices');
    const live = releases(root);
    live.publish(built, '1', '', [], { documents: [{ address: '/documents/report.pdf', hash: one }, { address: '/documents/price-list.pdf', hash: one }] });
    writeFileSync(join(built, 'documents/price-list.pdf'), '%PDF-1.7 the prices, corrected');
    live.publish(built, '2', '', [], { documents: [{ address: '/documents/report.pdf', hash: one }, { address: '/documents/price-list.pdf', hash: other }] });
    const inode = (release, name) => statSync(join(root, 'releases', release, 'pages/documents', name)).ino;
    assert.equal(inode('2', 'report.pdf'), inode('1', 'report.pdf'));
    assert.notEqual(inode('2', 'price-list.pdf'), inode('1', 'price-list.pdf'));
    assert.equal(readFileSync(join(root, 'current/pages/documents/price-list.pdf'), 'utf8'), '%PDF-1.7 the prices, corrected');
    assert.equal(readFileSync(join(root, 'releases/1/pages/documents/price-list.pdf'), 'utf8'), '%PDF-1.7 the prices');
    // A release that went without it holds nothing to link from: the next copies it again.
    const linkedBefore = inode('2', 'report.pdf');
    live.publish(built, '3', '', [], { documents: [{ address: '/documents/price-list.pdf', hash: other }] });
    rmSync(join(built, 'documents/price-list.pdf'));
    live.publish(built, '4', '', [], { documents: [{ address: '/documents/report.pdf', hash: one }] });
    assert.notEqual(inode('4', 'report.pdf'), linkedBefore);
    assert.equal(readFileSync(join(root, 'current/pages/documents/report.pdf'), 'utf8'), '%PDF-1.7 the report');
  });

  test('clears a release a stop left half made', () => {
    const root = join(folder, 'stopped');
    mkdirSync(join(root, 'releases/.half'), { recursive: true });
    const built = join(folder, 'dist-two');
    mkdirSync(built);
    releases(root).publish(built, '1');
    assert.deepEqual(readdirSync(join(root, 'releases')), ['1']);
  });
});

// Git LFS is the builder's: what the repositories ask of it, recorded, and the rest of Git run.
// A large report costs no copy at a build: the site's build puts each document of the content
// folder into its output as a link to the content folder's file (document-files.js).
describe('a build\'s documents', () => {
  test('are links to the content folder\'s files, listed with their hashes, and none without its facts', () => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-build-documents-${process.pid}-`));
    try {
      const content = join(folder, 'content');
      const dist = join(folder, 'dist');
      mkdirSync(join(content, 'documents'), { recursive: true });
      mkdirSync(join(dist, 'documents'), { recursive: true });
      const hash = 'd'.repeat(64);
      writeFileSync(join(content, 'documents/report.pdf'), '%PDF-1.7 the report');
      writeFileSync(join(content, 'documents/report.json'), JSON.stringify({ title: 'The report', type: 'pdf', size: 19, pages: null, hash, cover: null }));
      writeFileSync(join(content, 'documents/no-facts.pdf'), '%PDF-1.7');
      writeFileSync(join(dist, 'documents/report.pdf'), 'what the build wrote there before');
      const documents = writeDocuments(dist, content);
      assert.deepEqual(documents.map(({ address, hash: given }) => [address, given]), [['/documents/report.pdf', hash]]);
      assert.equal(statSync(join(dist, 'documents/report.pdf')).ino, statSync(join(content, 'documents/report.pdf')).ino);
      assert.equal(readFileSync(join(dist, 'documents/report.pdf'), 'utf8'), '%PDF-1.7 the report');
      assert.deepEqual(readdirSync(join(dist, 'documents')), ['report.pdf']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('the repositories and Git LFS', () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-repositories-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: ENV });
  const recording = () => {
    const asked = [];
    const command = async (program, args, options) => {
      if (args[0] === 'lfs' || args[0] === 'push') asked.push(args.join(' '));
      return args[0] === 'lfs' ? { stdout: '' } : run(program, args, options);
    };
    return { asked, command };
  };
  const access = () => ({ user: 'builder', token: 'a-token', home: folder });
  let count = 0;
  const bare = () => {
    const path = join(folder, `remote-${(count += 1)}.git`);
    mkdirSync(path);
    git(path, 'init', '--quiet', '--bare', '--initial-branch=main');
    return path;
  };

  test('the content repository keeps a document\'s file in LFS, and pushes its objects before the branch', async () => {
    const remote = bare();
    const { asked, command } = recording();
    const content = contentRepository({ remote: `file://${remote}`, folder: join(folder, `content-${count}`), access: access(), command });
    await content.prepare();
    assert.equal(readFileSync(join(content.folder, '.gitattributes'), 'utf8'), ['pdf', 'jpeg', 'png', 'webp'].map((type) => `documents/*.${type} filter=lfs diff=lfs merge=lfs -text\n`).join(''));
    for (const name of ['report.pdf', 'photo.jpeg', 'chart.png', 'scan.webp']) assert.match(git(content.folder, 'check-attr', 'filter', '--', `documents/${name}`), /: filter: lfs$/m, name);
    for (const name of ['report.json', '../media/photo-0123456789.webp']) assert.match(git(content.folder, 'check-attr', 'filter', '--', `documents/${name}`), /: filter: unspecified$/m, name);
    mkdirSync(join(content.folder, 'documents'));
    writeFileSync(join(content.folder, 'documents/report.pdf'), '%PDF-1.7\n');
    await content.commit('Publish');
    await content.push();
    assert.deepEqual(asked, ['lfs install --local --skip-repo', 'lfs push origin main', 'push --quiet origin main']);
    assert.match(git(remote, 'ls-tree', '-r', '--name-only', 'main'), /^\.gitattributes$/m);
  });

  test('a content repository made before keeps its documents in LFS too', async () => {
    const remote = bare();
    const made = join(folder, `content-${count}`);
    const { command } = recording();
    await contentRepository({ remote: `file://${remote}`, folder: made, access: access(), command }).prepare();
    rmSync(join(made, '.gitattributes'));
    const { asked, command: again } = recording();
    await contentRepository({ remote: `file://${remote}`, folder: made, access: access(), command: again }).prepare();
    assert.ok(existsSync(join(made, '.gitattributes')));
    assert.deepEqual(asked, ['lfs install --local --skip-repo']);
  });

  test('the source repository leaves documents as their pointers, and fetches the objects of those a post names alone', async () => {
    const remote = bare();
    const writing = join(folder, `writing-${count}`);
    mkdirSync(writing);
    git(writing, 'init', '--quiet', '--initial-branch=main');
    const files = {
      'document-library/d0c000000001.json': JSON.stringify({ title: 'Named', slug: 'named', file: '/documents/named-0123456789.pdf' }),
      'document-library/d0c000000002.json': JSON.stringify({ title: 'Unnamed', slug: 'unnamed', file: '/documents/unnamed-0123456789.pdf' }),
      'reports/aaaaaaaaaaaa.md': post('report', { status: 'draft', file: 'd0c000000001' }),
      ...Object.fromEntries(['named', 'unnamed'].map((name, at) => [`documents/${name}-0123456789.pdf`, `version https://git-lfs.github.com/spec/v1\noid sha256:${String(at).repeat(64)}\nsize 1234\n`])),
    };
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(writing, path)), { recursive: true });
      writeFileSync(join(writing, path), contents);
    }
    git(writing, 'add', '--all');
    git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', '--message=A save');
    git(writing, 'push', '--quiet', `file://${remote}`, 'main');
    const { asked, command } = recording();
    const source = sourceRepository({ remote: `file://${remote}`, folder: join(folder, `source-${count}`), access: access(), command });
    await source.refresh();
    for (const path of Object.keys(files).filter((path) => path.startsWith('documents/'))) assert.equal(readFileSync(join(source.folder, path), 'utf8'), files[path]);
    assert.deepEqual(asked, ['lfs install --local --skip-repo', 'lfs fetch --include=documents/named-0123456789.pdf --exclude= origin']);
  });
});
