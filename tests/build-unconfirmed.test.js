// A change only an Admin may make whose pusher Forgejo's feed names late (ADR 0008), built with
// real Git repositories, the real intake command and the real lookup of who pushed what, with only
// Forgejo's feed and teams, Astro and the clock standing in: while the feed has not named the push,
// the rest of the build goes live and the settings wait at the version last accepted, on their
// way; once the feed names an Admin, 40 seconds on, one build takes them live with no new save,
// and none for the push named again; a non-Admin named late is refused; a newer save supersedes
// an older one; a restart goes on waiting; and a push still unnamed after ten minutes is refused
// in words of its own.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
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
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));

describe('a change only an Admin may make whose pusher the feed names late', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-build-unconfirmed-'));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site whose source an Admin, `ada`, made, which the feed names at once; `edith` is an Editor.
  const newSite = () => {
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
    // One save of `changes`, a file's text by its path, which the feed names at once where `by`
    // says who pushed it.
    const commit = (changes, by = null) => {
      for (const [path, contents] of Object.entries(changes)) {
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
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(description));
    const access = { user: 'builder', token: 'a-token', home: root };
    const source = sourceRepository({ remote: `file://${remote.source}`, folder: join(root, 'source'), access, command: noLfs });
    const content = contentRepository({ remote: `file://${remote.content}`, folder: join(siteFolder, 'content'), access, command: noLfs });
    const control = buildControl(join(root, 'control'));
    mkdirSync(join(root, 'public'));
    const live = releases(join(root, 'public'));
    const astro = async () => {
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
      // The publish status of the post, at the version the branch holds.
      postStatus: () => publishStatus(control.record(), POST, git(remote.source, 'rev-parse', `main:${POST}`).trim()),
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
});
