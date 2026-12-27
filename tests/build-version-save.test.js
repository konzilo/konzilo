// The save that brings a coming version that has gone out into its post's own source file
// (ADR 0098), with real Git repositories and the real intake command, and only Astro, Forgejo's
// save and who pushed what standing in: after a build that took a coming version out, one save by
// the version writer gives the post's file the version's content, published, and removes the
// version's file; the build after it writes the same content files and makes no release; a file
// changed since the build read it leaves the save for the next build; and a coming version whose
// post's file is gone is removed. And what the service answers of the coming versions
// (service/coming-versions.js) by the record of such a build, and through the save: none that has
// gone out.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { comingVersionStatus } from '../src/build/status.js';
import { forgejoVersionSave, versionSave } from '../src/build/version-save.js';
import { VERSION_WRITER } from '../src/format/version-save.js';
import { MIGRATOR } from '../src/migrations/migrator.js';
import { comingVersions } from '../src/service/coming-versions.js';
import { siteDescription } from '../src/site-description.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { sourcePost } from './lib/intake.js';

const run = promisify(execFile);
const core = fileURLToPath(new URL('../', import.meta.url));
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const description = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
    page: { label: 'Page', plural: 'Pages', collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'] },
  },
};
// What stands in for the videos' services in the intake's command, so that nothing it asks reaches
// the network (lib/services-stand-in.js).
const standIn = new URL('./lib/services-stand-in.js', import.meta.url).href;
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));

const POST = 'articles/aaaaaaaaaaaa.md';
const VERSION = 'articles-coming/cccccccccccc.md';
const PUBLISHED = '2026-10-01T08:00:00Z';
const MOMENT = '2026-11-10T08:00:00Z';
const post = (fields = {}, body = 'No offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', status: 'published', date: PUBLISHED, ...fields }, body);
const version = (fields = {}, body = 'The offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, body);

describe('a build that took a coming version out', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-build-version-save-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site whose source holds `files`, pushed by an Admin, `admin`, where a test names no other;
  // `edith` is an Editor.
  const newSite = (files, declared = description) => {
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
    // Who pushed each commit, as Forgejo's feed tells it.
    const pushers = {};
    // One save of `changes`, a file's text by its path, or null for a file removed.
    const commit = (who, changes, message = 'A save') => {
      try {
        git(writing, 'pull', '--quiet', 'origin', 'main');
      } catch {
        // Nothing is pushed yet.
      }
      for (const [path, contents] of Object.entries(changes)) {
        if (contents === null) {
          rmSync(join(writing, path));
          continue;
        }
        mkdirSync(dirname(join(writing, path)), { recursive: true });
        writeFileSync(join(writing, path), contents);
      }
      git(writing, 'add', '--all');
      git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', `--message=${message}`);
      git(writing, 'push', '--quiet', 'origin', 'main');
      const sha = git(writing, 'rev-parse', 'HEAD').trim();
      pushers[sha] = who;
      return sha;
    };
    commit('admin', files);

    const siteFolder = join(root, 'site');
    mkdirSync(siteFolder);
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(declared));
    const access = { user: 'builder', token: 'a-token', home: root };
    const source = sourceRepository({ remote: `file://${remote.source}`, folder: join(root, 'source'), access, command: noLfs });
    const content = contentRepository({ remote: `file://${remote.content}`, folder: join(siteFolder, 'content'), access, command: noLfs });
    const control = buildControl(join(root, 'control'));
    const live = releases(join(root, 'public'));
    mkdirSync(join(root, 'public'));
    const astro = async () => {
      const into = join(root, 'dist');
      rmSync(into, { recursive: true, force: true });
      mkdirSync(into);
      writeFileSync(join(into, 'index.html'), 'built');
      return into;
    };
    const rolesFolder = join(root, 'roles');
    mkdirSync(rolesFolder);
    const roles = {
      read: async () => {
        writeFileSync(join(rolesFolder, 'admins.json'), '["admin"]');
        writeFileSync(join(rolesFolder, 'reviewers.json'), '["rita"]');
        writeFileSync(join(rolesFolder, 'pushers.json'), JSON.stringify(pushers));
        return { admins: join(rolesFolder, 'admins.json'), reviewers: join(rolesFolder, 'reviewers.json'), pushers: join(rolesFolder, 'pushers.json') };
      },
    };
    // What each video's service answers, by the video's address, and each address the intake asked.
    const answers = join(root, 'answers.json');
    const asked = join(root, 'asked.txt');
    writeFileSync(answers, '{}');
    const intake = intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder, contentFolder: content.folder, environment: { PATH: process.env.PATH, HOME: root, KONZILO_TEST_ANSWERS: answers, KONZILO_TEST_ASKED: asked, NODE_OPTIONS: `--import=${standIn}` }, limit: ENDS_WITHIN });
    // Forgejo's save of many files in one commit, each against the version it was read at, a file
    // with no text removed, refused where the branch holds another version of any, as its contents
    // API refuses one.
    const saves = [];
    let beforeSave = null;
    let failing = null;
    const save = async ({ files: saved, message }) => {
      if (beforeSave) {
        const once = beforeSave;
        beforeSave = null;
        once();
      }
      if (failing) throw failing;
      git(writing, 'pull', '--quiet', 'origin', 'main');
      for (const { path, sha } of saved) {
        const held = (() => {
          try {
            return git(writing, 'rev-parse', `HEAD:${path}`).trim();
          } catch {
            return null;
          }
        })();
        if (held !== sha) return { conflict: true };
      }
      const made = commit(VERSION_WRITER, Object.fromEntries(saved.map(({ path, text }) => [path, text])), message);
      saves.push({ sha: made, message, files: Object.fromEntries(saved.map(({ path, text }) => [path, text])) });
      return { saved: true };
    };
    const warned = [];
    const build = () => siteBuild({ site: 'a-site', origin: 'http://localhost:1', code: 'the code', source, content, roles, control, live, astro, intake, bringIn: versionSave({ save }), warn: (line) => warned.push(line) })();
    const walk = (at, below = '') => readdirSync(join(at, below), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (entry.name === '.git' ? [] : walk(at, join(below, entry.name))) : [join(below, entry.name)]));
    return {
      build,
      commit,
      saves,
      warned,
      live,
      beforeSave: (act) => {
        beforeSave = act;
      },
      failSaves: (error) => {
        failing = error;
      },
      answer: (given) => writeFileSync(answers, JSON.stringify(given)),
      asked: () => (existsSync(asked) ? readFileSync(asked, 'utf8').split('\n').filter(Boolean) : []),
      head: () => git(remote.source, 'rev-parse', 'main').trim(),
      // The source's file at `path` as the branch holds it, or null where it holds none.
      shown: (path) => {
        try {
          return git(remote.source, 'show', `main:${path}`);
        } catch {
          return null;
        }
      },
      // Each file of the source as the branch holds it, with its version.
      tree: () => Object.fromEntries(git(remote.source, 'ls-tree', '-r', 'main').trim().split('\n').map((line) => line.split('\t')).map(([about, path]) => [path, about.split(' ')[2]])),
      // What Forgejo answers the service of the source: where its branch stands, and files'
      // contents by their versions.
      forgejo: async (path) => {
        const { pathname, searchParams } = new URL(path, 'http://forgejo.test');
        if (pathname === '/branches/main') return { json: async () => ({ commit: { id: git(remote.source, 'rev-parse', 'main').trim() } }) };
        if (pathname === '/git/blobs') return { json: async () => searchParams.get('shas').split(',').map((sha) => ({ sha, content: Buffer.from(git(remote.source, 'cat-file', 'blob', sha)).toString('base64') })) };
        throw new Error(`Nothing answers ${path}`);
      },
      // The paths a commit changed.
      changedIn: (sha) => git(remote.source, 'show', '--format=', '--name-only', sha).trim().split('\n').sort(),
      // Every content file but the ledger, by its path.
      published: () => Object.fromEntries(walk(content.folder).filter((path) => path !== '.post-ids.json').sort().map((path) => [path, readFileSync(join(content.folder, path), 'utf8')])),
      ledger: () => JSON.parse(readFileSync(join(content.folder, '.post-ids.json'), 'utf8')),
    };
  };

  test('gives the post\'s file the version\'s content, published, and removes the version\'s file, in one save by the version writer, and the next build writes the same content files and makes no release', async () => {
    const site = newSite({ [POST]: post() });
    await site.build();
    site.commit('edith', { [VERSION]: version({ status: 'scheduled', moment: MOMENT }) });
    const out = await site.build();
    assert.deepEqual(site.warned, []);
    assert.equal(out.reason, null);
    assert.equal(out.posts[VERSION].state, 'live');

    assert.equal(site.saves.length, 1);
    assert.deepEqual(site.changedIn(site.head()), [VERSION, POST], 'one commit holds both');
    assert.equal(site.shown(VERSION), null);
    assert.equal(site.shown(POST), '---\ntitle: "The offer"\nslug: "offer"\ndate: 2026-10-01T08:00:00Z\nstatus: "published"\n---\n\nThe offer is open.\n');
    assert.deepEqual(site.warned, []);

    const release = site.live.current();
    const before = site.published();
    const entry = site.ledger().posts.aaaaaaaaaaaa;
    const next = await site.build();
    assert.equal(next.source, site.head(), 'the build read what the save left');
    assert.equal(next.outcome, 'live');
    assert.deepEqual(site.published(), before);
    assert.equal(site.live.current(), release, 'no new release');
    assert.equal(site.saves.length, 1, 'and nothing more is saved');
    const { source: _was, ...kept } = entry;
    const { source: _is, ...keeps } = site.ledger().posts.aaaaaaaaaaaa;
    assert.deepEqual(keeps, kept, 'the ledger keeps of the post what it kept, but for the hash of the post\'s own file');
    assert.equal(_is, createHash('sha256').update(site.shown(POST)).digest('hex'), 'which is the file the save left');
    assert.equal(site.ledger().versions, undefined);
  });

  test('a coming version that has gone out has no publish status and stands in neither of the service\'s answers of the coming versions, by the record of the build that took it out, once the save has removed its file and after the build of the save, while one that still waits stands in both', async () => {
    const waiting = 'articles-coming/dddddddddddd.md';
    const site = newSite({ [POST]: post() });
    await site.build();
    site.commit('edith', { [VERSION]: version({ status: 'scheduled', moment: MOMENT }), [waiting]: version({ title: 'The offer, closed', status: 'scheduled', moment: '2031-01-01T08:00:00Z' }, 'The offer is closed.') });
    // The service's answers, by the source as it stands and by the last build's record.
    let record = null;
    const coming = comingVersions({ ask: site.forgejo, tree: async () => site.tree(), site: () => siteDescription(description), record: () => record, lastSaves: async () => ({}) });
    const answered = async () => ({
      every: (await coming.every()).map(({ file, status, versionOf, title }) => ({ file, status, versionOf, title })),
      ofThePost: (await coming.of({ collection: 'articles', post: 'aaaaaaaaaaaa' })).map(({ id, languages }) => ({ id, status: languages.map(({ status }) => status) })),
    });
    const theOneThatWaits = { every: [{ file: waiting, status: 'scheduled', versionOf: 'aaaaaaaaaaaa', title: 'The offer' }], ofThePost: [{ id: 'dddddddddddd', status: ['scheduled'] }] };

    // The build took it out and its save could not be made, so that the source holds its file still.
    site.failSaves(new Error('Forgejo is away'));
    record = await site.build();
    assert.equal(site.saves.length, 0);
    assert.notEqual(site.tree()[VERSION], undefined);
    assert.equal(record.posts[VERSION].state, 'live');
    assert.equal(record.posts[VERSION].wentOut, true);
    assert.equal(comingVersionStatus(record, VERSION, site.tree()[VERSION]), null, 'it is its post');
    assert.equal(comingVersionStatus(record, waiting, site.tree()[waiting]).status, 'scheduled');
    assert.deepEqual(await answered(), theOneThatWaits);

    // The save is made, by what the build's report said of who saved the version last, and the
    // record is still that of the build before it, which names the version's file.
    site.failSaves(null);
    record = await site.build();
    assert.equal(site.saves.length, 1);
    assert.match(site.saves[0].message, /saved last by edith/);
    assert.equal(site.tree()[VERSION], undefined);
    assert.equal(record.posts[VERSION].state, 'live');
    assert.deepEqual(await answered(), theOneThatWaits, 'no entry is left of the one brought into its post');

    // The build of the save.
    record = await site.build();
    assert.equal(record.posts[VERSION], undefined);
    assert.equal(record.posts[POST].state, 'live');
    assert.deepEqual(await answered(), theOneThatWaits);
  });

  test('with the dating key on, the post\'s file holds the moment the version went out as its date, and the built page\'s date is the same before and after the save', async () => {
    const site = newSite({ [POST]: post() });
    await site.build();
    site.commit('edith', { [VERSION]: version({ status: 'scheduled', moment: MOMENT, dateByMoment: true }) });
    await site.build();
    assert.equal(site.shown(POST), `---\ntitle: "The offer"\nslug: "offer"\ndate: ${MOMENT}\nstatus: "published"\n---\n\nThe offer is open.\n`);
    const before = site.published();
    assert.match(before['articles/offer.md'], new RegExp(`^date: ${MOMENT}$`, 'm'));
    await site.build();
    assert.deepEqual(site.published(), before);
  });

  test('a coming version whose date lies after the moment it goes out is refused, in the build that would take it out and in the build after it, so that its post stays on the site and nothing is saved', async () => {
    const site = newSite({ [POST]: post() });
    await site.build();
    const before = site.published();
    site.commit('edith', { [VERSION]: version({ status: 'published', date: '2031-01-01T00:00:00Z' }) });
    for (const record of [await site.build(), await site.build()]) {
      assert.equal(record.posts[VERSION].state, 'refused');
      assert.deepEqual(record.posts[VERSION].refusals.map(({ name, field }) => ({ name, field: field.name })), [{ name: 'refusal.version-date-after', field: 'date' }]);
      assert.equal(record.posts[POST].state, 'live');
      assert.deepEqual(record.posts[POST].refusals, []);
      assert.deepEqual(site.published(), before, 'the post is on the site as it was');
    }
    assert.equal(site.saves.length, 0);
    assert.equal(site.shown(POST), post());
    assert.notEqual(site.shown(VERSION), null);
  });

  test('a coming version with no date leaves its post dated as it was, the save writes that date into the post\'s file, and the built page\'s date is the same before and after the save', async () => {
    const site = newSite({ [POST]: post() });
    await site.build();
    site.commit('edith', { [VERSION]: version({ status: 'published', date: undefined }) });
    const out = await site.build();
    assert.equal(out.posts[VERSION].state, 'live');
    const before = site.published();
    assert.match(before['articles/offer.md'], new RegExp(`^date: ${PUBLISHED}$`, 'm'));
    assert.match(before['articles/offer.md'], /The offer is open\./);
    assert.equal(site.shown(POST), `---\ntitle: "The offer"\nslug: "offer"\nstatus: "published"\ndate: ${PUBLISHED}\n---\n\nThe offer is open.\n`);
    await site.build();
    assert.deepEqual(site.published(), before);
  });

  test('a post\'s own file saved between the build\'s reading and the save is left as it is, the build is none the worse, and the save is made after the next build', async () => {
    const site = newSite({ [POST]: post() });
    await site.build();
    site.commit('edith', { [VERSION]: version({ status: 'published' }) });
    const urgent = post({}, 'No offer is open yet.');
    site.beforeSave(() => site.commit('edith', { [POST]: urgent }));
    const out = await site.build();
    assert.equal(out.outcome, 'live');
    assert.equal(site.saves.length, 0);
    assert.equal(site.shown(POST), urgent);
    assert.equal(site.shown(VERSION), version({ status: 'published' }));
    assert.equal(site.warned.length, 1);
    assert.match(site.warned[0], /saved since the build read it/);

    await site.build();
    assert.equal(site.saves.length, 1);
    assert.match(site.shown(POST), /The offer is open\./);
    assert.equal(site.shown(VERSION), null);
  });

  test('a coming version\'s file saved between the build\'s reading and the save leaves both files as they are', async () => {
    const site = newSite({ [POST]: post(), [VERSION]: version({ status: 'published' }) });
    const again = version({ status: 'published' }, 'The offer is open until Friday.');
    site.beforeSave(() => site.commit('edith', { [VERSION]: again }));
    await site.build();
    assert.equal(site.saves.length, 0);
    assert.equal(site.shown(POST), post());
    assert.equal(site.shown(VERSION), again);
    await site.build();
    assert.match(site.shown(POST), /The offer is open until Friday\./);
  });

  test('a save that cannot be made fails no build, is said in the builder\'s log, and is made after the next build', async () => {
    const site = newSite({ [POST]: post(), [VERSION]: version({ status: 'published' }) });
    site.failSaves(new Error('Forgejo answered 500'));
    const out = await site.build();
    assert.equal(out.outcome, 'live');
    assert.equal(out.posts[VERSION].state, 'live');
    assert.deepEqual(site.warned.map((line) => line.replace(/:.*/, '')), ['The coming versions that went out could not be brought into their posts\' files, and the next build tries again']);
    assert.match(site.warned[0], /Forgejo answered 500$/);
    site.failSaves(null);
    await site.build();
    assert.equal(site.saves.length, 1);
    assert.equal(site.shown(VERSION), null);
  });

  test('a coming version whose post\'s file has been deleted is removed by the save, whatever its status', async () => {
    const waiting = 'articles-coming/dddddddddddd.md';
    const site = newSite({ [POST]: post(), 'articles/bbbbbbbbbbbb.md': post({ title: 'Another', slug: 'another' }), [VERSION]: version({ status: 'draft' }), [waiting]: version({ status: 'scheduled', moment: '2031-01-01T08:00:00Z' }) });
    await site.build();
    assert.equal(site.saves.length, 0, 'a draft and one that waits are left alone while their post stands');
    site.commit('edith', { [POST]: null });
    const record = await site.build();
    assert.equal(record.outcome, 'live');
    assert.equal(site.saves.length, 1);
    assert.deepEqual(site.saves[0].files, { [VERSION]: null, [waiting]: null });
    assert.equal(site.shown(VERSION), null);
    assert.equal(site.shown(waiting), null);
    assert.equal(site.saves[0].message, `Remove 2 coming versions whose posts are gone\n\n${VERSION}: its post is gone\n${waiting}: its post is gone`);
    await site.build();
    assert.equal(site.saves.length, 1);
  });

  test('a coming version saved after its post was deleted, as one restored from the Deleted page, stays, and goes with its post where the post is restored and deleted again', async () => {
    const site = newSite({ [POST]: post(), 'articles/bbbbbbbbbbbb.md': post({ title: 'Another', slug: 'another' }), [VERSION]: version({ status: 'draft' }) });
    await site.build();
    site.commit('edith', { [POST]: null });
    await site.build();
    assert.deepEqual(site.saves.map(({ files }) => files), [{ [VERSION]: null }], 'it went with its post');
    site.commit('edith', { [VERSION]: version({ status: 'draft' }) });
    const record = await site.build();
    assert.equal(record.posts[VERSION].why, 'no-post');
    assert.equal(site.saves.length, 1, 'restored while its post is gone, it is not removed again');
    assert.notEqual(site.shown(VERSION), null);
    await site.build();
    assert.equal(site.saves.length, 1);
    site.commit('edith', { [POST]: post({ status: 'draft' }) });
    await site.build();
    assert.equal(site.saves.length, 1, 'its post is back, and it stays');
    site.commit('edith', { [POST]: null });
    await site.build();
    assert.deepEqual(site.saves.map(({ files }) => files), [{ [VERSION]: null }, { [VERSION]: null }], 'deleted again, the post takes it along');
  });

  test('a machine account\'s save of a coming version\'s file after its post was deleted, as a migration step\'s, is no save that keeps it, and it goes with its post', async () => {
    const site = newSite({ [POST]: post(), 'articles/bbbbbbbbbbbb.md': post({ title: 'Another', slug: 'another' }), [VERSION]: version({ status: 'draft' }) });
    await site.build();
    site.commit('edith', { [POST]: null });
    site.commit(MIGRATOR, { [VERSION]: version({ status: 'draft' }, 'The offer is open, as a step left it.') });
    const record = await site.build();
    assert.equal(record.outcome, 'live');
    assert.deepEqual(site.saves.map(({ files }) => files), [{ [VERSION]: null }]);
    assert.equal(site.shown(VERSION), null);
  });

  test('a coming version an editor saved after its post was deleted and before the next build, as from a form still open, stays, with no post', async () => {
    const site = newSite({ [POST]: post(), 'articles/bbbbbbbbbbbb.md': post({ title: 'Another', slug: 'another' }), [VERSION]: version({ status: 'draft' }) });
    await site.build();
    site.commit('edith', { [POST]: null });
    site.commit('edith', { [VERSION]: version({ status: 'draft' }, 'The offer is open, as the form held it.') });
    const record = await site.build();
    assert.equal(record.posts[VERSION].why, 'no-post');
    assert.equal(site.saves.length, 0);
    assert.notEqual(site.shown(VERSION), null);
  });

  test('a coming version that names a post the source has never held is left as it is', async () => {
    const site = newSite({ [POST]: post(), [VERSION]: version({ versionOf: 'eeeeeeeeeeee', status: 'draft' }) });
    const record = await site.build();
    assert.equal(record.posts[VERSION].why, 'no-post');
    assert.equal(site.saves.length, 0);
    assert.notEqual(site.shown(VERSION), null);
  });

  test('a coming version that names no post is left as it is', async () => {
    const site = newSite({ [POST]: post(), [VERSION]: version({ versionOf: undefined, status: 'published' }) });
    const record = await site.build();
    assert.equal(record.posts[VERSION].why, 'no-post');
    assert.equal(site.saves.length, 0);
    assert.notEqual(site.shown(VERSION), null);
  });

  test('a coming version of a post whose file a Reviewer took away stays, since the site does not take the deletion', async () => {
    const site = newSite({ [POST]: post(), 'articles/bbbbbbbbbbbb.md': post({ title: 'Another', slug: 'another' }), [VERSION]: version({ status: 'draft' }) });
    await site.build();
    site.commit('rita', { [POST]: null });
    const record = await site.build();
    assert.deepEqual(record.posts[VERSION].why, 'no-post');
    assert.equal(site.saves.length, 0);
    assert.notEqual(site.shown(VERSION), null);
  });

  test('each coming version of the post that went out before the one that is the post is removed in the same save, and one that still waits stays', async () => {
    const earlier = 'articles-coming/bbbbbbbbbbbb.md';
    const waiting = 'articles-coming/dddddddddddd.md';
    const site = newSite({
      [POST]: post(),
      [earlier]: version({ status: 'scheduled', moment: '2026-11-01T08:00:00Z' }, 'The offer opens soon.'),
      [VERSION]: version({ status: 'scheduled', moment: MOMENT }),
      [waiting]: version({ status: 'scheduled', moment: '2031-01-01T08:00:00Z' }, 'The offer has closed.'),
    });
    await site.build();
    assert.equal(site.saves.length, 1);
    assert.deepEqual(Object.keys(site.saves[0].files).sort(), [earlier, VERSION, POST]);
    assert.match(site.shown(POST), /The offer is open\./);
    assert.equal(site.shown(earlier), null);
    assert.equal(site.shown(VERSION), null);
    assert.notEqual(site.shown(waiting), null);
    assert.equal(site.saves[0].message, `Bring a coming version that went out into its post\n\n${POST}: ${VERSION} went out at ${MOMENT}, saved last by admin\n${POST}: ${earlier} went out before it`);
    const before = site.published();
    const record = await site.build();
    assert.deepEqual(site.published(), before);
    assert.equal(record.posts[waiting].state, 'waiting', 'the one that waits still names its post');
  });

  describe('of a legal page', () => {
    const settings = `${JSON.stringify({ legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }, null, 2)}\n`;
    const refusals = (record) => [...record.refusals, ...Object.values(record.posts).flatMap((one) => one.refusals)].map(({ name }) => name);

    test('a coming version an Admin saved goes out, is brought into the page\'s file, and the page stays published, also where an Editor saved the page\'s own file last', async () => {
      const site = newSite({ [POST]: post() });
      site.commit('edith', { [POST]: post({}, 'No offer is open today.') });
      await site.build();
      site.commit('admin', { 'settings.json': settings });
      await site.build();
      site.commit('admin', { [VERSION]: version({ status: 'published' }) });
      const out = await site.build();
      assert.deepEqual(refusals(out), []);
      assert.equal(site.saves.length, 1);
      assert.match(site.saves[0].message, new RegExp(`^${POST}: ${VERSION} went out at \\S+, saved last by admin$`, 'm'));
      const before = site.published();
      const release = site.live.current();
      const next = await site.build();
      assert.deepEqual(refusals(next), []);
      assert.equal(next.outcome, 'live');
      assert.equal(next.posts[POST].state, 'live');
      assert.deepEqual(site.published(), before);
      assert.equal(site.live.current(), release);
    });

    test('a coming version an Editor saved is refused, and nothing is saved', async () => {
      const site = newSite({ [POST]: post(), 'settings.json': settings });
      await site.build();
      site.commit('edith', { [VERSION]: version({ status: 'published' }) });
      const record = await site.build();
      assert.deepEqual(refusals(record), ['refusal.admin-legal-version']);
      assert.equal(site.saves.length, 0);
      assert.equal(site.shown(POST), post());
    });

    test('a save of the page by an Editor gains nothing by a message that says a coming version went out', async () => {
      const site = newSite({ [POST]: post(), 'settings.json': settings });
      await site.build();
      const before = site.published();
      site.commit('edith', { [POST]: post({}, 'The offer is open.') }, `Bring a coming version that went out into its post\n\n${POST}: ${VERSION} went out at ${MOMENT}, saved last by admin`);
      const record = await site.build();
      assert.deepEqual(refusals(record), ['refusal.admin-legal']);
      assert.deepEqual(site.published(), before);
    });
  });

  test('on a site in several languages a coming version is brought into its post\'s file of its own language, which keeps the translation set it names', async () => {
    const inTwo = { languages: ['en_GB', 'sv_SE'], images: description.images, types: { story: { ...description.types.story, address: { en_GB: '/{slug}/', sv_SE: '/sv/{slug}/' } } } };
    const english = 'articles/en-GB/aaaaaaaaaaaa.md';
    const swedish = 'articles/sv-SE/bbbbbbbbbbbb.md';
    const coming = 'articles-coming/sv-SE/cccccccccccc.md';
    const site = newSite({
      [english]: post({ translationKey: '0123456789abcdef' }),
      [swedish]: post({ title: 'Erbjudandet', slug: 'erbjudandet', translationKey: '0123456789abcdef' }, 'Inget erbjudande är öppet.'),
      [coming]: version({ title: 'Erbjudandet', slug: 'erbjudandet', versionOf: 'bbbbbbbbbbbb', translationKey: 'fedcba9876543210', status: 'published' }, 'Erbjudandet är öppet.'),
    }, inTwo);
    const out = await site.build();
    assert.deepEqual(site.warned, []);
    assert.equal(out.posts[coming].state, 'live');
    assert.deepEqual(Object.keys(site.saves[0].files).sort(), [coming, swedish]);
    assert.equal(site.shown(swedish), '---\ntitle: "Erbjudandet"\nslug: "erbjudandet"\ndate: 2026-10-01T08:00:00Z\ntranslationKey: "0123456789abcdef"\nstatus: "published"\n---\n\nErbjudandet är öppet.\n');
    assert.equal(site.shown(english), post({ translationKey: '0123456789abcdef' }));
    const before = site.published();
    assert.match(before['articles/sv-SE/erbjudandet.md'], /translationKey: "0123456789abcdef"/);
    await site.build();
    assert.deepEqual(site.published(), before);
  });

  test('on a site in several languages a coming version in a language its post has no file in stays while the post has a file in another, and is removed once the post has none', async () => {
    const inTwo = { languages: ['en_GB', 'sv_SE'], images: description.images, types: { story: { ...description.types.story, address: { en_GB: '/{slug}/', sv_SE: '/sv/{slug}/' } } } };
    const english = 'articles/en-GB/aaaaaaaaaaaa.md';
    const swedish = 'articles-coming/sv-SE/cccccccccccc.md';
    const site = newSite({
      [english]: post(),
      'articles/en-GB/bbbbbbbbbbbb.md': post({ title: 'Another', slug: 'another' }),
      [swedish]: version({ title: 'Erbjudandet', slug: 'erbjudandet', status: 'draft' }, 'Erbjudandet är öppet.'),
    }, inTwo);
    const record = await site.build();
    assert.equal(record.posts[swedish].why, 'no-post');
    assert.equal(site.saves.length, 0, 'the post stands, in another language');
    assert.notEqual(site.shown(swedish), null);
    site.commit('edith', { [english]: null });
    await site.build();
    assert.deepEqual(site.saves.map(({ files }) => files), [{ [swedish]: null }]);
  });

  test('a coming version that went out by its triggers is brought in without them', async () => {
    const triggers = [[{ published: [[{ type: 'page' }]], since: '2026-11-05T00:00:00Z' }]];
    const site = newSite({ [POST]: post(), [VERSION]: version({ status: 'scheduled', triggers, dateByMoment: true }) });
    const waits = await site.build();
    assert.equal(waits.posts[VERSION].state, 'waiting');
    assert.equal(site.saves.length, 0);
    site.commit('edith', { 'pages/eeeeeeeeeeee.md': sourcePost({ title: 'A page', slug: 'a-page', status: 'published' }, 'Text.') });
    const out = await site.build();
    const moment = out.posts[VERSION].out;
    assert.equal(site.shown(POST), `---\ntitle: "The offer"\nslug: "offer"\ndate: ${moment}\nstatus: "published"\n---\n\nThe offer is open.\n`);
    const before = site.published();
    assert.match(before['articles/offer.md'], new RegExp(`^date: ${moment}$`, 'm'));
    await site.build();
    assert.deepEqual(site.published(), before);
  });

  test('a published coming version dated by the moment it goes out gives the post\'s file the moment of the build that took it', async () => {
    const site = newSite({ [POST]: post(), [VERSION]: version({ status: 'published', dateByMoment: true }) });
    const out = await site.build();
    const moment = out.posts[VERSION].out;
    assert.match(moment, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.match(site.shown(POST), new RegExp(`^date: ${moment}$`, 'm'));
    const before = site.published();
    assert.match(before['articles/offer.md'], new RegExp(`^date: ${moment}$`, 'm'));
    await site.build();
    assert.deepEqual(site.published(), before);
  });

  test('a coming version whose body embeds a video is brought in with what the video\'s service said of it, and the build of the save asks no service and makes no release', async () => {
    const VIMEO = 'https://vimeo.com/76979871';
    const answer = (title) => ({ [VIMEO]: { body: { title, thumbnail_url: 'https://i.vimeocdn.com/video/1.jpg', upload_date: '2013-10-15 14:08:29' } } });
    const withVideos = { ...description, types: { ...description.types, story: { ...description.types.story, elements: ['paragraph', 'embed'] } } };
    const site = newSite({ [POST]: post() }, withVideos);
    site.answer(answer('The harbour at dusk'));
    await site.build();
    site.commit('edith', { [VERSION]: version({ status: 'scheduled', moment: MOMENT }, `The offer is open.\n\n${VIMEO}`) });
    const out = await site.build();
    assert.equal(out.posts[VERSION].state, 'live');
    assert.equal(site.asked().length, 1, 'the coming version\'s save asked the service');
    assert.equal(site.saves.length, 1);
    const before = site.published();
    assert.match(before['articles/offer.md'], /\nvideoFacts: \[\{"address":"https:\/\/vimeo\.com\/76979871","name":"The harbour at dusk",/);
    const release = site.live.current();

    // What the service would say now shows in the content file if it is asked again.
    site.answer(answer('The harbour at dawn'));
    const next = await site.build();
    assert.equal(next.source, site.head(), 'the build read what the save left');
    assert.equal(site.asked().length, 1, 'the save is no save of an editor\'s, and asks nothing');
    assert.deepEqual(site.published(), before);
    assert.equal(site.live.current(), release, 'no new release');
    assert.deepEqual(next.posts[POST].warnings, []);
    assert.deepEqual(site.ledger().videos, { aaaaaaaaaaaa: { source: createHash('sha256').update(site.shown(POST)).digest('hex'), videos: { [VIMEO]: { name: 'The harbour at dusk', thumbnailUrl: 'https://i.vimeocdn.com/video/1.jpg', uploadDate: '2013-10-15' } } } }, 'the ledger keeps them by the post\'s own file from then on');

    await site.build();
    assert.equal(site.asked().length, 1, 'and no later build of the post unchanged asks');
    site.commit('edith', { [POST]: site.shown(POST).replace('The offer is open.', 'The offer is still open.') });
    await site.build();
    assert.equal(site.asked().length, 2, 'an editor\'s save of the post asks, as ever');
    assert.match(site.published()['articles/offer.md'], /"name":"The harbour at dawn"/);
  });

  describe('beside a post that waits for the publishing of a post', () => {
    const WAITER = 'articles/bbbbbbbbbbbb.md';
    const withTopics = {
      ...description,
      taxonomies: { topic: { label: 'Topic', plural: 'Topics', collection: 'topics' } },
      types: { ...description.types, story: { ...description.types.story, fields: { ...description.types.story.fields, topics: { taxonomy: 'topic' } } } },
    };
    const HARBOURS = { 'topics/harbours0000.json': `${JSON.stringify({ name: 'Harbours' }, null, 2)}\n` };
    const waiter = (conditions, since) => sourcePost({ title: 'The waiting post', slug: 'waiting', status: 'scheduled', triggers: [[{ published: conditions, since }]] }, 'Text.');
    // The waiting post's state in three builds: before the coming version is saved, the build that
    // takes it out, and the build of the save, which writes what the build before it wrote.
    const through = async (files, coming) => {
      const site = newSite(files, withTopics);
      const before = await site.build();
      site.commit('edith', { [VERSION]: coming });
      const out = await site.build();
      assert.equal(out.posts[VERSION].state, 'live');
      assert.equal(site.saves.length, 1);
      const published = site.published();
      const release = site.live.current();
      const saved = await site.build();
      assert.equal(saved.source, site.head(), 'the build read what the save left');
      assert.deepEqual(site.published(), published);
      assert.equal(site.live.current(), release, 'no new release');
      return [before, out, saved].map((record) => record.posts[WAITER].state);
    };
    const BEFORE_THE_POST = '2026-09-01T00:00:00Z';
    const AFTER_THE_POST = '2026-11-01T00:00:00Z';

    test('a coming version that gives its post a title the waiting post\'s trigger names lets it out in the build it goes out in, as a save of the published post does, and not in the build of the save', async () => {
      const files = { [POST]: post(), [WAITER]: waiter([[{ words: 'open' }]], BEFORE_THE_POST) };
      assert.deepEqual(await through(files, version({ status: 'published', title: 'The open offer' })), ['waiting', 'live', 'live']);
    });

    test('a coming version that gives its post a term the waiting post\'s trigger names lets it out in the build it goes out in, and not in the build of the save', async () => {
      const files = { ...HARBOURS, [POST]: post(), [WAITER]: waiter([[{ term: 'harbours0000' }]], BEFORE_THE_POST) };
      assert.deepEqual(await through(files, version({ status: 'published', topics: ['harbours0000'] })), ['waiting', 'live', 'live']);
    });

    test('a date a coming version gives its post, written by hand or the moment it goes out, is no publishing, neither when it goes out nor in the build of the save', async () => {
      for (const dated of [{ date: '2026-11-05T00:00:00Z' }, { dateByMoment: true }]) {
        const files = { [POST]: post(), [WAITER]: waiter([[{ type: 'story' }]], AFTER_THE_POST) };
        assert.deepEqual(await through(files, version({ status: 'published', ...dated })), ['waiting', 'waiting', 'waiting'], JSON.stringify(dated));
      }
    });
  });

  describe('with a publishing set', () => {
    const PRESS = 'articles/pressrelease.md';
    const SETS = 'publishing-sets.json';
    const LATER = '2026-11-10T09:00:00Z';
    const sets = (...lists) => `${JSON.stringify({ sets: lists.map((ids) => ({ members: ids.map((id) => ({ post: id })) })) }, null, 2)}\n`;
    const press = (fields = {}) => sourcePost({ title: 'The press release', slug: 'press', status: 'scheduled', date: LATER, ...fields }, 'Text.');
    const dateOf = (file) => /^date: (.*)$/m.exec(file)[1];
    const said = (record) => [...record.refusals, ...record.warnings, ...Object.values(record.posts).flatMap((one) => [...one.refusals, ...one.warnings])].map(({ name }) => name);
    // The build of the save: the site as it stood before it, and nothing new said.
    const sameAfterSave = async (site, out) => {
      assert.equal(site.saves.length, 1);
      const before = site.published();
      const release = site.live.current();
      const next = await site.build();
      assert.equal(next.source, site.head(), 'the build read what the save left');
      assert.equal(site.published()['articles/offer.md'], before['articles/offer.md']);
      assert.deepEqual(site.published(), before);
      assert.equal(site.live.current(), release, 'no new release');
      assert.deepEqual(said(next), said(out).filter((name) => !name.startsWith('warning.version-')), 'and nothing new is said');
      return next;
    };

    for (const dateByMoment of [false, true]) {
      test(`a coming version that went out with a publishing set leaves its post's date as it was through the save, with the dating key ${dateByMoment ? 'on' : 'off'}`, async () => {
        const site = newSite({ [POST]: post() });
        await site.build();
        site.commit('edith', { [SETS]: sets(['cccccccccccc', 'pressrelease']), [VERSION]: version({ status: 'scheduled', moment: MOMENT, ...(dateByMoment ? { dateByMoment: true } : {}) }), [PRESS]: press() });
        const out = await site.build();
        assert.equal(out.posts[VERSION].state, 'live');
        assert.equal(out.posts[VERSION].out, LATER, 'it went out at the set\'s moment');
        assert.equal(dateOf(site.published()['articles/offer.md']), dateByMoment ? LATER : PUBLISHED);
        assert.equal(dateOf(site.shown(POST)), dateByMoment ? LATER : PUBLISHED);
        const next = await sameAfterSave(site, out);
        assert.equal(next.posts[PRESS].state, 'live');
      });
    }

    for (const dateByMoment of [false, true]) {
      test(`a post its own publishing set dated keeps its date when a coming version that holds the date of the post's own file goes out, and through the save, with the dating key ${dateByMoment ? 'on' : 'off'}`, async () => {
        // The post went out with the press release, dated by the set's moment, later than its own.
        const site = newSite({ [SETS]: sets(['aaaaaaaaaaaa', 'pressrelease']), [POST]: post({ status: 'scheduled' }), [PRESS]: press() });
        await site.build();
        assert.equal(dateOf(site.published()['articles/offer.md']), LATER);
        assert.deepEqual(site.ledger().posts.aaaaaaaaaaaa.publishedWith, { posts: ['pressrelease'], at: LATER, own: PUBLISHED });
        // Its coming version holds the date the post's own file holds.
        site.commit('edith', { [VERSION]: version({ status: 'published', ...(dateByMoment ? { dateByMoment: true } : {}) }) });
        const out = await site.build();
        assert.equal(out.posts[VERSION].state, 'live');
        const dated = dateOf(site.published()['articles/offer.md']);
        assert.equal(dated, dateByMoment ? out.posts[VERSION].out : LATER, 'the set\'s moment dates the post still, where the coming version holds the date the post\'s own file held');
        assert.equal(dateOf(site.shown(POST)), dateByMoment ? out.posts[VERSION].out : PUBLISHED);
        await sameAfterSave(site, out);
      });
    }

    test('a coming version that went out in one publishing set with its own post leaves the post dated by the set\'s moment, and through the save', async () => {
      const site = newSite({ [SETS]: sets(['cccccccccccc', 'aaaaaaaaaaaa']), [POST]: post({ status: 'scheduled' }), [VERSION]: version({ status: 'scheduled', moment: LATER }) });
      const out = await site.build();
      assert.equal(out.posts[VERSION].state, 'live');
      assert.equal(out.posts[VERSION].out, LATER);
      assert.equal(dateOf(site.published()['articles/offer.md']), LATER, 'as a member of a set is, where the coming version holds the date the post\'s own file held');
      assert.equal(dateOf(site.shown(POST)), PUBLISHED);
      await sameAfterSave(site, out);
    });
  });

  describe('on a site in several languages, of a field held the same in every language', () => {
    const edition = { label: 'Edition', type: 'string', control: 'select', options: ['first', 'second'] };
    const inTwo = { languages: ['en_GB', 'sv_SE'], images: description.images, types: { story: { ...description.types.story, address: { en_GB: '/{slug}/', sv_SE: '/sv/{slug}/' }, fields: { ...description.types.story.fields, edition } } } };
    const ENGLISH = 'articles/en-GB/aaaaaaaaaaaa.md';
    const SWEDISH = 'articles/sv-SE/aaaaaaaaaaaa.md';
    const COMING_ENGLISH = 'articles-coming/en-GB/cccccccccccc.md';
    const COMING_SWEDISH = 'articles-coming/sv-SE/cccccccccccc.md';
    const swedish = { title: 'Erbjudandet', slug: 'erbjudandet' };
    const editionOf = (file) => /^edition: "(.*)"$/m.exec(file)?.[1];
    const editions = (site) => ({ english: editionOf(site.published()['articles/en-GB/offer.md']), swedish: editionOf(site.published()['articles/sv-SE/erbjudandet.md']) });
    const warnings = (record) => Object.values(record.posts).flatMap((one) => one.warnings).map(({ name, field }) => ({ name, field: field?.name ?? field }));
    // The build of the save: the site as it stood before it, and the same said of it.
    const sameAfterSave = async (site, out) => {
      assert.deepEqual(site.warned, []);
      assert.equal(site.saves.length, 1);
      const before = site.published();
      const release = site.live.current();
      const next = await site.build();
      assert.equal(next.source, site.head(), 'the build read what the save left');
      assert.deepEqual(editions(site), { english: editionOf(before['articles/en-GB/offer.md']), swedish: editionOf(before['articles/sv-SE/erbjudandet.md']) });
      assert.deepEqual(site.published(), before);
      assert.equal(site.live.current(), release, 'no new release');
      assert.deepEqual(warnings(next), warnings(out), 'and the same is said of it');
    };

    test('a coming version that went out in another language than the main one alone leaves the field as the post holds it in the main language, before the save and after it', async () => {
      const site = newSite({ [ENGLISH]: post({ edition: 'first' }), [SWEDISH]: post({ ...swedish, edition: 'first' }, 'Inget erbjudande är öppet.') }, inTwo);
      await site.build();
      site.commit('edith', { [COMING_SWEDISH]: version({ ...swedish, edition: 'second', status: 'published' }, 'Erbjudandet är öppet.') });
      const out = await site.build();
      assert.equal(out.posts[COMING_SWEDISH].state, 'live');
      assert.match(site.published()['articles/sv-SE/erbjudandet.md'], /Erbjudandet är öppet\./);
      assert.deepEqual(editions(site), { english: 'first', swedish: 'first' }, 'the main language\'s post holds the field, as for a post\'s own file');
      assert.deepEqual(warnings(out), [{ name: 'warning.alike-differs', field: 'edition' }]);
      assert.deepEqual(out.posts[COMING_SWEDISH].warnings.map(({ name }) => name), ['warning.alike-differs'], 'said of the coming version\'s file');
      await sameAfterSave(site, out);
    });

    test('a coming version that went out in the main language alone gives the field to the post in every language, before the save and after it', async () => {
      const site = newSite({ [ENGLISH]: post({ edition: 'first' }), [SWEDISH]: post({ ...swedish, edition: 'first' }, 'Inget erbjudande är öppet.') }, inTwo);
      await site.build();
      site.commit('edith', { [COMING_ENGLISH]: version({ edition: 'second', status: 'published' }) });
      const out = await site.build();
      assert.equal(out.posts[COMING_ENGLISH].state, 'live');
      assert.deepEqual(editions(site), { english: 'second', swedish: 'second' });
      assert.match(site.published()['articles/sv-SE/erbjudandet.md'], /Inget erbjudande är öppet\./);
      assert.deepEqual(warnings(out), [{ name: 'warning.alike-differs', field: 'edition' }]);
      assert.deepEqual(out.posts[SWEDISH].warnings.map(({ name }) => name), ['warning.alike-differs'], 'said of the Swedish post\'s own file, which holds another value');
      await sameAfterSave(site, out);
    });

    test('a coming version that went out in one language while the main language\'s is a draft takes nothing from the draft', async () => {
      const site = newSite({ [ENGLISH]: post({ edition: 'first' }), [SWEDISH]: post({ ...swedish, edition: 'first' }, 'Inget erbjudande är öppet.') }, inTwo);
      await site.build();
      site.commit('edith', {
        [COMING_ENGLISH]: version({ edition: 'second', status: 'draft', translationsTogether: false }),
        [COMING_SWEDISH]: version({ ...swedish, edition: 'first', status: 'published', translationsTogether: false }, 'Erbjudandet är öppet.'),
      });
      const out = await site.build();
      assert.equal(out.posts[COMING_SWEDISH].state, 'live');
      assert.deepEqual(editions(site), { english: 'first', swedish: 'first' }, 'nothing of a draft is public');
      assert.deepEqual(warnings(out), []);
      await sameAfterSave(site, out);
      assert.notEqual(site.shown(COMING_ENGLISH), null, 'the draft stays');
    });

    test('a coming version that went out in every language gives the field as its main language\'s file holds it, before the save and after it', async () => {
      const site = newSite({ [ENGLISH]: post({ edition: 'first' }), [SWEDISH]: post({ ...swedish, edition: 'first' }, 'Inget erbjudande är öppet.') }, inTwo);
      await site.build();
      site.commit('edith', {
        [COMING_ENGLISH]: version({ edition: 'second', status: 'published' }),
        [COMING_SWEDISH]: version({ ...swedish, edition: 'second', status: 'published' }, 'Erbjudandet är öppet.'),
      });
      const out = await site.build();
      assert.deepEqual([out.posts[COMING_ENGLISH].state, out.posts[COMING_SWEDISH].state], ['live', 'live']);
      assert.deepEqual(editions(site), { english: 'second', swedish: 'second' });
      assert.deepEqual(warnings(out), []);
      await sameAfterSave(site, out);
    });
  });
});

describe('the version writer\'s save through Forgejo', () => {
  // A stand-in for Forgejo, which answers each request with the next of `statuses`.
  const forgejoOf = async (statuses) => {
    const asked = [];
    const server = createServer((incoming, outgoing) => {
      let body = '';
      incoming.on('data', (chunk) => {
        body += chunk;
      });
      incoming.on('end', () => {
        asked.push({ method: incoming.method, url: incoming.url, authorization: incoming.headers.authorization, body: JSON.parse(body) });
        outgoing.writeHead(statuses.shift() ?? 201, { 'content-type': 'application/json' });
        outgoing.end('{}');
      });
    });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    return { asked, address: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((go) => server.close(go)) };
  };
  const files = [{ path: POST, text: 'The offer is open.', sha: 'abc' }, { path: VERSION, text: null, sha: 'def' }];
  const saving = (forgejo) => forgejoVersionSave({ forgejo: forgejo.address, repository: 'org/source', token: 'version-writer-token', pause: async () => {} });

  test('is one commit with the version writer\'s credential, the post\'s file changed and the version\'s removed, each against the version the build read', async () => {
    const forgejo = await forgejoOf([201]);
    try {
      assert.deepEqual(await saving(forgejo)({ files, message: 'Bring a coming version that went out into its post' }), { saved: true });
      assert.equal(forgejo.asked.length, 1);
      const [{ method, url, authorization, body }] = forgejo.asked;
      assert.deepEqual([method, url, authorization], ['POST', '/api/v1/repos/org/source/contents', 'token version-writer-token']);
      assert.equal(body.branch, 'main');
      assert.equal(body.message, 'Bring a coming version that went out into its post');
      assert.deepEqual(body.files, [
        { operation: 'update', path: POST, sha: 'abc', content: Buffer.from('The offer is open.').toString('base64') },
        { operation: 'delete', path: VERSION, sha: 'def' },
      ]);
    } finally {
      await forgejo.close();
    }
  });

  test('a file saved or deleted since the build read it is another save that came first', async () => {
    for (const status of [404, 409, 422]) {
      const forgejo = await forgejoOf([status]);
      try {
        assert.deepEqual(await saving(forgejo)({ files, message: 'm' }), { conflict: true }, String(status));
      } finally {
        await forgejo.close();
      }
    }
  });

  test('a save Forgejo could not take just now is made again, and one it never takes says so', async () => {
    const again = await forgejoOf([503, 201]);
    try {
      assert.deepEqual(await saving(again)({ files, message: 'm' }), { saved: true });
      assert.equal(again.asked.length, 2);
    } finally {
      await again.close();
    }
    const never = await forgejoOf([500, 500, 500, 500]);
    try {
      await assert.rejects(saving(never)({ files, message: 'm' }), /Forgejo answered 500 to the version writer's save of articles\/aaaaaaaaaaaa\.md, articles-coming\/cccccccccccc\.md/);
    } finally {
      await never.close();
    }
  });
});
