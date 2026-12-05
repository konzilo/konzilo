// A data source's run held back, from the duty to the release: the run is held, an Admin confirms
// it through the duty, which writes it to a real source repository through a stand-in for Forgejo's
// contents API, and a real build, with the real intake command, passes the deletion guard on exactly
// what that run removes (ADR 0028, ADR 0079).

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { sourceRecords } from '../src/service/source-records.js';
import { sourceDuty } from '../src/service/sources.js';
import { openStore } from '../src/service/store.js';
import { siteDescription } from '../src/site-description.js';
import { ENDS_WITHIN } from './lib/astro.js';

const run = promisify(execFile);
const core = fileURLToPath(new URL('../', import.meta.url));
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));

const declared = {
  language: 'en_GB',
  types: { release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'], fields: {} } },
  datasets: { 'share-price': { label: 'Share price', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date', source: 'exchange' } },
  sources: { exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['release'], datasets: ['share-price'], every: 15, staleAfter: 60 } },
};

let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), 'konzilo-sources-chain-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

test('a run held back and confirmed through the duty passes a real build\'s deletion guard on exactly what it removes', async () => {
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: ENV, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const remote = join(root, 'source.git');
  mkdirSync(remote);
  git(remote, 'init', '--quiet', '--bare', '--initial-branch=main');
  const content = join(root, 'content.git');
  mkdirSync(content);
  git(content, 'init', '--quiet', '--bare', '--initial-branch=main');
  const writing = join(root, 'writing');
  mkdirSync(writing);
  git(writing, 'init', '--quiet', '--initial-branch=main');
  git(writing, 'remote', 'add', 'origin', remote);
  const commit = (message) => {
    git(writing, 'add', '--all');
    git(writing, '-c', 'user.name=source-exchange', '-c', 'user.email=source-exchange@localhost', 'commit', '--quiet', '--allow-empty', `--message=${message}`);
    git(writing, 'push', '--quiet', 'origin', 'main');
    return git(writing, 'rev-parse', 'HEAD').toString().trim();
  };
  commit('The site begins');

  // Forgejo's contents API, as the source's account reaches it, over the real repository.
  const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const get = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const prefix = '/api/v1/repos/org/source/contents';
    if (pathname.startsWith(`${prefix}/`)) {
      const path = decodeURIComponent(pathname.slice(prefix.length + 1));
      const ref = searchParams.get('ref') === 'main' ? 'HEAD' : searchParams.get('ref');
      let kind;
      try {
        kind = git(writing, 'cat-file', '-t', `${ref}:${path}`).toString().trim();
      } catch {
        return answerOf({ message: 'not found' }, 404);
      }
      if (kind === 'blob') return answerOf({ content: git(writing, 'show', `${ref}:${path}`).toString('base64'), sha: git(writing, 'rev-parse', `${ref}:${path}`).toString().trim() });
      return answerOf(git(writing, 'ls-tree', ref, `${path}/`).toString().trim().split('\n').filter(Boolean).map((line) => {
        const [about, entry] = line.split('\t');
        const [, type, sha] = about.split(' ');
        return { type: type === 'blob' ? 'file' : 'dir', name: entry.split('/').at(-1), path: entry, sha };
      }));
    }
    if (pathname === prefix && init.method === 'POST') {
      const body = JSON.parse(init.body);
      for (const file of body.files) {
        const at = join(writing, file.path);
        if (file.operation === 'delete') rmSync(at);
        else {
          mkdirSync(dirname(at), { recursive: true });
          writeFileSync(at, Buffer.from(file.content, 'base64'));
        }
      }
      return answerOf({ commit: { sha: commit(body.message) } }, 201);
    }
    throw new Error(`nothing to say of ${url}`);
  };

  // The build, every commit pushed by the source's own account.
  const siteFolder = join(root, 'site');
  mkdirSync(siteFolder);
  writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(declared));
  const access = { user: 'builder', token: 'a-token', home: root };
  const control = buildControl(join(root, 'control'));
  mkdirSync(join(root, 'public'));
  const roles = {
    read: async () => {
      const folder = join(root, 'roles');
      mkdirSync(folder, { recursive: true });
      const hashes = git(remote, 'log', '--format=%H', 'main').toString().trim().split('\n');
      writeFileSync(join(folder, 'admins.json'), '[]');
      writeFileSync(join(folder, 'reviewers.json'), '[]');
      writeFileSync(join(folder, 'pushers.json'), JSON.stringify(Object.fromEntries(hashes.map((hash) => [hash, 'source-exchange']))));
      return { admins: join(folder, 'admins.json'), reviewers: join(folder, 'reviewers.json'), pushers: join(folder, 'pushers.json') };
    },
  };
  const contentRepo = contentRepository({ remote: `file://${content}`, folder: join(siteFolder, 'content'), access, command: noLfs });
  let built = 0;
  const build = siteBuild({
    site: 'a-site',
    origin: 'http://localhost:1',
    code: 'the code',
    source: sourceRepository({ remote: `file://${remote}`, folder: join(root, 'source'), access, command: noLfs }),
    content: contentRepo,
    roles,
    control,
    live: releases(join(root, 'public')),
    astro: async () => {
      built += 1;
      const into = join(root, 'dist');
      rmSync(into, { recursive: true, force: true });
      mkdirSync(into);
      writeFileSync(join(into, 'index.html'), `built ${built}`);
      return into;
    },
    intake: intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder, contentFolder: contentRepo.folder, environment: { PATH: process.env.PATH, HOME: root }, limit: ENDS_WITHIN }),
    warn: () => {},
  });

  // The duty, the build's shared folder its own too.
  const store = openStore(join(root, 'service.sqlite'));
  const records = sourceRecords(store);
  const answers = [];
  let clock = new Date('2026-12-01T10:00:00Z');
  const duty = sourceDuty({ store, site: () => siteDescription(declared), forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => 'token', control: { run: async () => answers.shift() }, build: control, get, now: () => clock, warn: () => {}, pause: async () => {} });
  const later = async () => {
    clock = new Date(clock.getTime() + 15 * 60_000);
    await duty.run();
  };
  const release = (key) => ({ key, type: 'release', title: `Release ${key}`, date: '2026-12-01T07:00:00Z', body: `Text of ${key}.` });
  const published = () => git(content, 'ls-tree', '-r', '--name-only', 'main').toString().trim().split('\n').filter((path) => path.startsWith('releases/'));

  try {
    answers.push({ answer: { posts: ['r1', 'r2', 'r3'].map(release), rows: { 'share-price': { put: [{ date: '2026-12-01', close: 1 }, { date: '2026-12-02', close: 2 }, { date: '2026-12-03', close: 3 }] } } } });
    await duty.run();
    assert.equal((await build()).reason, null);
    assert.equal(published().length, 3);

    answers.push({ answer: { posts: ['r1', 'r2', 'r3'].map((key) => ({ key, withdrawn: true })), rows: { 'share-price': { remove: [{ date: '2026-12-01' }, { date: '2026-12-02' }, { date: '2026-12-03' }] } } } });
    await later();
    const { held } = records.of('exchange');
    assert.deepEqual({ posts: held.posts, datasets: held.datasets }, { posts: { count: 3, total: 3, titles: ['Release r1', 'Release r2', 'Release r3'] }, datasets: [{ name: 'share-price', label: 'Share price', count: 3, total: 3 }] });
    assert.deepEqual(await duty.confirm('exchange', 'anna', held.at), { written: true });
    const [yes] = control.grants();
    assert.equal(yes.commit, git(remote, 'rev-parse', 'main').toString().trim(), 'the yes names the commit it was written for');

    // Without the yes, the build stops on the removals.
    control.ungrant(yes.name, yes.id);
    const stopped = await build();
    assert.ok(stopped.stopped, 'the guard stops a build the yes is not given to');
    assert.equal(published().length, 3);
    const again = control.grant(yes.name, { posts: yes.posts, rows: yes.rows });
    control.grantCommitted(yes.name, again, yes.commit);

    const record = await build();
    assert.equal(record.reason, null, 'the build that publishes the confirmed run passes the guard');
    assert.equal(record.stopped, null);
    assert.deepEqual(published(), []);
    assert.equal(readFileSync(join(siteFolder, 'content/datasets/share-price.csv'), 'utf8'), 'date,close\n');
    assert.deepEqual(control.grants(), [], 'and spends the yes');
    assert.ok(!existsSync(join(siteFolder, 'content/releases')));
  } finally {
    store.close();
  }
});
