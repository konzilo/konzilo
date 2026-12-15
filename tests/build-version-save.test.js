// The save that brings a coming version that has gone out into its post's own source file
// (ADR 0098), with real Git repositories and the real intake command, and only Astro, Forgejo's
// save and who pushed what standing in: after a build that took a coming version out, one save by
// the version writer gives the post's file the version's content, published, and removes the
// version's file; the build after it writes the same content files and makes no release; a file
// changed since the build read it leaves the save for the next build; and a coming version whose
// post's file is gone is removed.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { versionSave } from '../src/build/version-save.js';
import { VERSION_WRITER } from '../src/format/version-save.js';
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
    folder = mkdtempSync(join(tmpdir(), 'konzilo-build-version-save-'));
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
    const intake = intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder, contentFolder: content.folder, environment: { PATH: process.env.PATH, HOME: root }, limit: ENDS_WITHIN });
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
      head: () => git(remote.source, 'rev-parse', 'main').trim(),
      // The source's file at `path` as the branch holds it, or null where it holds none.
      shown: (path) => {
        try {
          return git(remote.source, 'show', `main:${path}`);
        } catch {
          return null;
        }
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
    assert.equal(site.ledger().versions, undefined);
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
});
