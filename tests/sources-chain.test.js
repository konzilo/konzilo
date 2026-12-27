// A data source's run held back, from the duty to the release: the run is held, an Admin confirms
// it through the duty, which writes it to a real source repository through a stand-in for Forgejo's
// contents API, and a real build, with the real intake command, passes the deletion guard on exactly
// what that run removes (ADR 0028, ADR 0079). A run is counted by what the site shows, so that one
// made while an earlier removal waits for Forgejo to name its push, or is refused, is held where the
// two together take most, and the guard then stops no build on them; and by what a build under way
// brings to the site, also where that build takes longer than the run waits for it. A post the source
// dates ahead leaves the site until then, and is counted with those it withdraws.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { purgeEntry } from '../src/purge/entry.js';
import { sourceRecords } from '../src/service/source-records.js';
import { sourceDuty } from '../src/service/sources.js';
import { openStore } from '../src/service/store.js';
import { siteDescription } from '../src/site-description.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { cloneOf } from './lib/repositories.js';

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

const EXCHANGE = 'source-exchange';
const aMoment = (ms) => new Promise((go) => setTimeout(go, ms));
const PRICES = 'datasets/share-price.csv';

let folder;
let sites = 0;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-sources-chain-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

// A site with its source repository, its build and its duty, which reads the build's record.
const newSite = () => {
  let described = declared;
  const root = join(folder, `site-${(sites += 1)}`);
  mkdirSync(root);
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
  // Who pushed each commit, null for one Forgejo has not named, and whether the builder waits for it
  // to: a save made while `naming.late` is one of those.
  const pushers = new Map();
  const naming = { late: false, over: false };
  // Who is an Admin, by login.
  const admins = [];
  const commit = (message, by = EXCHANGE) => {
    git(writing, 'add', '--all');
    git(writing, '-c', 'user.name=source-exchange', '-c', 'user.email=source-exchange@localhost', 'commit', '--quiet', '--allow-empty', `--message=${message}`);
    git(writing, 'push', '--quiet', 'origin', 'main');
    const sha = git(writing, 'rev-parse', 'HEAD').toString().trim();
    pushers.set(sha, { by, named: !naming.late });
    return sha;
  };
  commit('The site begins');

  // Forgejo's API of a repository's files and commits, as the source's account reaches it, over the real
  // repository.
  const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const get = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const prefix = '/api/v1/repos/org/source/contents';
    if (pathname.startsWith('/api/v1/repos/org/source/git/commits/')) {
      const sha = pathname.split('/').at(-1);
      try {
        git(writing, 'cat-file', '-e', `${sha}^{commit}`);
      } catch {
        return answerOf({ message: 'not found' }, 404);
      }
      return answerOf({ sha });
    }
    if (pathname === '/api/v1/repos/org/source/commits') {
      const [size, page] = [Number(searchParams.get('limit')), Number(searchParams.get('page'))];
      const listed = git(writing, 'rev-list', `--max-count=${size}`, `--skip=${(page - 1) * size}`, 'HEAD', `^${searchParams.get('not')}`).toString().trim().split('\n').filter(Boolean);
      return answerOf(listed.map((sha) => ({ sha, files: git(writing, 'show', '--format=', '--name-only', sha).toString().trim().split('\n').filter(Boolean).map((filename) => ({ filename, status: 'modified' })) })));
    }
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

  // The build, which is told who pushed each commit Forgejo has named.
  const siteFolder = join(root, 'site');
  mkdirSync(siteFolder);
  const describe = (site) => {
    described = site;
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(site));
  };
  describe(declared);
  const access = { user: 'builder', token: 'a-token', home: root };
  const control = buildControl(join(root, 'control'));
  mkdirSync(join(root, 'public'));
  const roles = {
    read: async () => {
      const folder = join(root, 'roles');
      mkdirSync(folder, { recursive: true });
      const named = [...pushers].filter(([, push]) => push.named);
      const waited = naming.over ? [] : [...pushers].filter(([, push]) => !push.named).map(([sha]) => sha);
      writeFileSync(join(folder, 'admins.json'), JSON.stringify(admins));
      writeFileSync(join(folder, 'reviewers.json'), '[]');
      writeFileSync(join(folder, 'pushers.json'), JSON.stringify(Object.fromEntries(named.map(([sha, { by }]) => [sha, by]))));
      writeFileSync(join(folder, 'unconfirmed.json'), JSON.stringify(waited));
      return { admins: join(folder, 'admins.json'), reviewers: join(folder, 'reviewers.json'), pushers: join(folder, 'pushers.json'), unconfirmed: join(folder, 'unconfirmed.json') };
    },
  };
  const contentRepo = contentRepository({ remote: `file://${content}`, folder: join(siteFolder, 'content'), access, command: noLfs });
  let built = 0;
  // Whether a purge was made since the last build that took one in.
  let purged = false;
  // What is done once a build has read the source, before its release is made and recorded.
  const under = { way: async () => {} };
  const build = siteBuild({
    site: 'a-site',
    origin: 'http://localhost:1',
    code: 'the code',
    source: sourceRepository({ remote: `file://${remote}`, folder: join(root, 'source'), access, command: noLfs }),
    content: contentRepo,
    roles,
    control,
    purges: { take: async () => purged, done: () => { purged = false; } },
    live: releases(join(root, 'public')),
    astro: async () => {
      built += 1;
      await under.way();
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
  // What a second of a wait for a build is here.
  const second = () => aMoment(20);
  let pausing = second;
  let clock = new Date('2026-12-01T10:00:00Z');
  const duty = sourceDuty({ store, site: () => siteDescription(described), forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => 'token', control: { run: async () => answers.shift() }, build: control, get, now: () => clock, warn: () => {}, pause: () => pausing() });
  const later = async () => {
    clock = new Date(clock.getTime() + 15 * 60_000);
    await duty.run();
  };
  const published = () => git(content, 'ls-tree', '-r', '--name-only', 'main').toString().trim().split('\n').filter((path) => path.startsWith('releases/'));
  return {
    admins,
    answers,
    build,
    control,
    describe,
    duty,
    git,
    later,
    naming,
    published,
    records,
    remote,
    siteFolder,
    store,
    // A build as the builder makes it, its mark standing meanwhile, with `work` begun once it has read
    // the source. It is over once `work` waits for it, or is done, and that wait lasts until it is;
    // or, `longer` than any wait, only once `work` is done, every wait for it having run out. No
    // clock says which, so that a loaded machine changes nothing. One that `fails` makes no site.
    buildDuring: async (work, { longer = false, fails = false } = {}) => {
      let doing;
      let waits;
      let over;
      const waiting = new Promise((go) => { waits = go; });
      const ended = new Promise((go) => { over = go; });
      pausing = longer ? async () => {} : () => {
        waits();
        return ended;
      };
      under.way = async () => {
        doing = work();
        await (longer ? doing : Promise.race([doing, waiting]));
        if (fails) throw new Error('no site was made');
      };
      control.building(true);
      const record = await build();
      under.way = async () => {};
      control.building(false);
      over();
      const did = await doing;
      pausing = second;
      return { record, did };
    },
    // The source's next run, which gives `answer`: whether it was held, and what it wrote.
    run: async (answer) => {
      const before = pushers.size;
      answers.push({ answer });
      await later();
      const { held, failure } = records.of('exchange');
      return { held: held && { posts: held.posts, datasets: held.datasets }, wrote: pushers.size > before, failure: failure?.kind ?? null };
    },
    confirm: () => duty.confirm('exchange', 'anna', records.of('exchange').held.at),
    // A save of `changes`, a file's text by its path, null for one it deletes, by the account `by`.
    save: (changes, by = EXCHANGE) => {
      for (const [path, text] of Object.entries(changes)) {
        if (text === null) rmSync(join(writing, path));
        else {
          mkdirSync(dirname(join(writing, path)), { recursive: true });
          writeFileSync(join(writing, path), text);
        }
      }
      return commit('A save', by);
    },
    // An Admin purges the deleted post at `path`: both histories are rewritten, who pushed each save
    // carried over, and what the service keeps for the build by a save with it.
    purge: async (path) => {
      const renamed = {};
      await purgeEntry({
        source: cloneOf(remote),
        content: cloneOf(content),
        entry: { path, kind: 'post', collection: path.split('/')[0] },
        by: { login: 'anna', name: 'Anna Admin' },
        at: '2026-12-01T12:00:00Z',
        pushedBy: async () => ({}),
        noted: async (step, more) => Object.assign(renamed, step === 'planned' ? more.renamed : {}),
      });
      for (const [before, now] of Object.entries(renamed)) {
        if (now !== null) pushers.set(now, pushers.get(before));
        pushers.delete(before);
      }
      git(writing, 'fetch', '--quiet', 'origin', 'main');
      git(writing, 'reset', '--quiet', '--hard', 'FETCH_HEAD');
      purged = true;
      control.grantsRenamed(renamed);
    },
    // Forgejo names who pushed every commit made so far.
    nameAll: () => {
      for (const push of pushers.values()) push.named = true;
      Object.assign(naming, { late: false, over: false });
    },
    shownRows: () => readFileSync(join(siteFolder, 'content', PRICES), 'utf8').trim().split('\n').slice(1),
  };
};

const release = (key) => ({ key, type: 'release', title: `Release ${key}`, date: '2026-12-01T07:00:00Z', body: `Text of ${key}.` });

test('a run held back and confirmed through the duty passes a real build\'s deletion guard on exactly what it removes', async () => {
  const { answers, build, control, duty, git, later, published, records, remote, siteFolder, store } = newSite();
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

describe('a data source\'s removal, also one made while an earlier one has not reached the site,', () => {
  const KEYS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
  const day = (at) => `2026-12-0${at}`;
  const file = (...days) => `date,close\n${days.map((at) => `${day(at)},${at}\n`).join('')}`;
  const removing = (...days) => ({ rows: { 'share-price': { remove: days.map((at) => ({ date: day(at) })) } } });
  const putting = (...days) => ({ rows: { 'share-price': { put: days.map((at) => ({ date: day(at), close: at })) } } });
  const withdrawing = (...keys) => ({ posts: keys.map((key) => ({ key, withdrawn: true })) });
  const giving = (...posts) => ({ posts });
  const rowsHeld = (count, earlier) => [{ name: 'share-price', label: 'Share price', count, total: 6, ...(earlier ? { earlier } : {}) }];
  const postsHeld = (keys, earlier) => ({ count: keys.length, total: 6, titles: keys.map((key) => `Release ${key}`), ...(earlier ? { earlier } : {}) });

  // A site that shows six posts and six rows of the source's, each by a build.
  const settled = async (work) => {
    const site = newSite();
    try {
      assert.equal((await site.run({ ...giving(...KEYS.map(release)), ...putting(1, 2, 3, 4, 5, 6) })).wrote, true);
      assert.equal((await site.build()).outcome, 'live');
      assert.equal(site.published().length, 6);
      assert.equal(site.shownRows().length, 6);
      await work(site);
    } finally {
      site.store.close();
    }
  };
  const small = async (site, answer) => assert.deepEqual(await site.run(answer), { held: null, wrote: true, failure: null }, 'a removal under the share asks no one');
  const confirmedOnly = async (site) => assert.deepEqual(await site.confirm(), { written: true });
  // What the site ends with once an Admin has confirmed the run held and Forgejo has named every
  // push: no build is stopped, and the yes is spent.
  const confirmed = async (site, { rows, posts }) => {
    await confirmedOnly(site);
    await site.build();
    site.nameAll();
    const record = await site.build();
    assert.equal(record.stopped, null, 'the deletion guard stops no build on what an Admin was asked');
    assert.equal(record.outcome, 'live');
    assert.equal(site.shownRows().length, rows);
    assert.equal(site.published().length, posts);
    assert.deepEqual(site.control.grants(), [], 'and the yes is spent');
  };

  test('of rows, while the first waits for its push to be named, is counted with it', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, removing(1, 2));
    await site.build();
    assert.equal(site.shownRows().length, 6, 'the first waits');
    const { held, wrote } = await site.run(removing(3, 4));
    assert.equal(wrote, false);
    assert.deepEqual(held.datasets, rowsHeld(4, 2));
    await confirmed(site, { rows: 2, posts: 6 });
  }));

  test('of rows an Admin said yes to is made, and its yes spent, where a purge gave its commit a new identity meanwhile', () => settled(async (site) => {
    const NOTE = 'releases/0dd000000001.md';
    site.save({ [NOTE]: '---\ntitle: A note\nslug: a-note\nstatus: draft\n---\nText.\n' }, 'edith');
    site.save({ [NOTE]: null }, 'edith');
    site.naming.late = true;
    assert.equal((await site.run(removing(1, 2, 3, 4))).wrote, false);
    await confirmedOnly(site);
    await site.build();
    assert.equal(site.control.grants().length, 1, 'the removal waits, and its yes with it');
    await site.purge(NOTE);
    site.nameAll();
    const made = await site.build();
    assert.equal(made.stopped, null);
    assert.deepEqual([site.shownRows().length, site.control.grants()], [2, []]);
    // The same rows, given back and removed again, are asked about.
    await small(site, putting(1, 2, 3, 4));
    await site.build();
    const { held, wrote } = await site.run(removing(1, 2, 3, 4));
    assert.equal(wrote, false);
    assert.deepEqual(held.datasets, rowsHeld(4));
  }));

  test('of posts, while the first waits for its push to be named, is counted with it', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, withdrawing('r1', 'r2'));
    await site.build();
    assert.equal(site.published().length, 6, 'the first waits');
    const { held, wrote } = await site.run(withdrawing('r3', 'r4'));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, postsHeld(['r1', 'r2', 'r3', 'r4'], 2));
    await confirmed(site, { rows: 6, posts: 2 });
  }));

  test('of rows and posts, while the first is refused since no one was named for it in time, is counted with it', () => settled(async (site) => {
    Object.assign(site.naming, { late: true, over: true });
    await small(site, { ...removing(1, 2), ...withdrawing('r1', 'r2') });
    const refused = await site.build();
    assert.deepEqual(refused.refusals.map(({ name }) => name).sort(), ['refusal.source-dataset-unconfirmed', 'refusal.source-post-gone-unconfirmed', 'refusal.source-post-gone-unconfirmed']);
    const { held, wrote } = await site.run({ ...removing(3, 4), ...withdrawing('r3', 'r4') });
    assert.equal(wrote, false);
    assert.deepEqual(held, { posts: postsHeld(['r1', 'r2', 'r3', 'r4'], 2), datasets: rowsHeld(4, 2) });
    await confirmed(site, { rows: 2, posts: 2 });
  }));

  test('of what an Admin said yes to, while that waits, asks again about a run that removes most of what is left, by what is left', () => settled(async (site) => {
    site.naming.late = true;
    assert.equal((await site.run({ ...removing(1, 2, 3), ...withdrawing('r1', 'r2') })).wrote, true);
    assert.equal((await site.run({ ...removing(4), ...withdrawing('r3', 'r4') })).wrote, false);
    await confirmedOnly(site);
    await site.build();
    assert.deepEqual([site.shownRows().length, site.published().length, site.control.grants().length], [6, 6, 1], 'what the Admin said yes to waits');
    const { held, wrote } = await site.run({ ...removing(5, 6), ...withdrawing('r5', 'r6') });
    assert.equal(wrote, false);
    const [posts, [rows]] = [postsHeld(['r5', 'r6']), rowsHeld(2)];
    assert.deepEqual(held, { posts: { ...posts, total: 2 }, datasets: [{ ...rows, total: 2 }] });
    await confirmed(site, { rows: 0, posts: 0 });
  }));

  test('of a post Forgejo never names the push of is refused, saying what an Admin can do, which takes the post off the site', () => settled(async (site) => {
    const { path } = site.records.items('exchange').get('r1');
    site.naming.late = true;
    await small(site, withdrawing('r1'));
    site.naming.over = true;
    const refused = await site.build();
    assert.deepEqual(refused.refusals.map(({ file, name, gone }) => ({ file, name, gone })), [{ file: path, name: 'refusal.source-post-gone-unconfirmed', gone: true }]);
    assert.match(refused.refusals[0].message, /an Admin can purge it for good on the Deleted page$/);
    assert.equal(site.published().length, 6);
    await site.purge(path);
    const purged = await site.build();
    assert.deepEqual([purged.outcome, purged.refusals], ['live', []]);
    assert.equal(site.published().length, 5);
  }));

  test('of posts, of which an Editor deleted some before the source withdrew them, takes all an Admin was asked about off the site, and spends the yes', () => settled(async (site) => {
    const fileOf = (key) => site.records.items('exchange').get(key).path;
    site.save(Object.fromEntries(['r1', 'r2', 'r3'].map((key) => [fileOf(key), null])), 'edith');
    const refused = await site.build();
    assert.deepEqual(refused.refusals.map(({ name }) => name), ['r1', 'r2', 'r3'].map(() => 'refusal.source-post-gone'));
    assert.equal(site.published().length, 6);
    const { held, wrote } = await site.run(withdrawing('r1', 'r2', 'r3', 'r4'));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, postsHeld(['r1', 'r2', 'r3', 'r4']));
    await confirmed(site, { rows: 6, posts: 2 });
  }));

  test('of rows, while the dataset is refused as an Editor changed it, is counted with the rows the Editor took', () => settled(async (site) => {
    site.save({ [PRICES]: file(3, 4, 5, 6) }, 'edith');
    const refused = await site.build();
    assert.deepEqual(refused.refusals.map(({ name }) => name), ['refusal.source-dataset']);
    const { held, wrote } = await site.run(removing(3, 4));
    assert.equal(wrote, false);
    assert.deepEqual(held.datasets, rowsHeld(4, 2));
    await confirmed(site, { rows: 2, posts: 6 });
  }));

  // The site declares one more column, so that the dataset is refused for what its file holds, which
  // no run of the source can read, until someone takes the file away and the source gives it anew.
  test('of rows, while the dataset is refused for what it holds, is written by no run, and is counted once the source gives the file anew', () => settled(async (site) => {
    const { columns, ...rest } = declared.datasets['share-price'];
    site.describe({ ...declared, datasets: { 'share-price': { ...rest, columns: [...columns, { name: 'volume', type: 'number', required: true, label: 'Volume' }] } } });
    const refused = await site.build();
    assert.deepEqual(refused.refusals.map(({ dataset }) => dataset?.name), ['share-price']);
    assert.equal(refused.outcome, 'failed');
    assert.deepEqual(await site.run(removing(3, 4)), { held: null, wrote: false, failure: 'not-saved' });
    site.save({ [PRICES]: null }, 'anna');
    await site.build();
    assert.equal(site.shownRows().length, 6);
    const { held, wrote } = await site.run({ rows: { 'share-price': { put: [5, 6].map((at) => ({ date: day(at), close: at, volume: 100 })) } } });
    assert.equal(wrote, false);
    assert.deepEqual(held.datasets, rowsHeld(4, 4));
    await confirmed(site, { rows: 2, posts: 6 });
  }));

  test('of rows, whose dataset someone else left with few, is asked about only by a run that changes the dataset', () => settled(async (site) => {
    site.save({ [PRICES]: file(5, 6) }, 'edith');
    await site.build();
    assert.deepEqual(await site.run(putting(5, 6)), { held: null, wrote: false, failure: null });
    const { held, wrote } = await site.run(putting(7));
    assert.equal(wrote, false, 'the run would make the rows the source\'s, and so take the four off the site');
    assert.deepEqual(held.datasets, rowsHeld(4, 4));
  }));

  test('of posts, whose withdrawal waits, is asked about only by a run that withdraws more', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, withdrawing('r1', 'r2', 'r3'));
    await site.build();
    assert.deepEqual(await site.run(giving(release('r7'))), { held: null, wrote: true, failure: null });
    assert.deepEqual((await site.run(withdrawing('r4'))).held.posts, postsHeld(['r1', 'r2', 'r3', 'r4'], 3));
  }));

  test('of a dataset\'s rows none of which the site shows yet asks no one', () => settled(async (site) => {
    const { 'share-price': prices } = declared.datasets;
    site.describe({ ...declared, datasets: { 'share-price': prices, turnover: { ...prices, label: 'Turnover' } }, sources: { exchange: { ...declared.sources.exchange, datasets: ['share-price', 'turnover'] } } });
    site.naming.late = true;
    const days = [1, 2, 3, 4].map((at) => ({ date: day(at), close: at }));
    await small(site, { rows: { turnover: { put: days } } });
    await site.build();
    assert.equal(site.control.record().release.keptOfSources.datasets.turnover, null);
    await small(site, { rows: { turnover: { remove: days.slice(0, 3).map(({ date }) => ({ date })) } } });
  }));

  test('is counted by a record written before it said what the site keeps, and by the next build\'s, which finds the rows in the history', () => settled(async (site) => {
    site.naming.late = true;
    const first = site.control.record().release.source;
    await small(site, { ...removing(1, 2), ...withdrawing('r1', 'r2') });
    const { release: { keptOfSources: kept, ...release }, ...record } = await site.build();
    assert.equal(kept.datasets['share-price'], first);
    assert.deepEqual(Object.values(kept.posts).sort((one, other) => one.title.localeCompare(other.title)), ['r1', 'r2'].map((key) => ({ source: 'exchange', title: `Release ${key}` })));
    site.control.writeRecord({ ...record, release });
    await small(site, putting(7));
    await site.build();
    assert.deepEqual(site.control.record().release.keptOfSources, kept);
    // One whose commit the history holds no longer, as after a purge, is found again too.
    site.control.writeRecord({ ...record, release: { ...release, keptOfSources: { ...kept, datasets: { 'share-price': '0'.repeat(40) } } } });
    await site.build();
    assert.deepEqual(site.control.record().release.keptOfSources, kept);
    assert.deepEqual((await site.run(removing(3, 4))).held.datasets, rowsHeld(4, 2));
  }));

  // The build the guard stops leaves the site and the content repository as they were, while its
  // record is of the posts as the source gave them then, without those withdrawn before.
  test('of posts and rows, once a build that would make the first was stopped for something else, is counted with it', () => settled(async (site) => {
    const { 'share-price': prices } = declared.datasets;
    const HOURS = 'datasets/opening-hours.csv';
    const hours = (count) => `date,close,_status\n${Array.from({ length: count }, (_, at) => `${day(at + 1)},${at},published\n`).join('')}`;
    site.describe({ ...declared, datasets: { 'share-price': prices, 'opening-hours': { ...prices, label: 'Opening hours', source: undefined } } });
    site.save({ [HOURS]: hours(5) }, 'edith');
    assert.equal((await site.build()).outcome, 'live');
    await small(site, { ...removing(1, 2), ...withdrawing('r1', 'r2') });
    site.save({ [HOURS]: hours(1) }, 'edith');
    assert.deepEqual((await site.build()).stopped.datasets.map(({ name, count, total }) => [name, count, total]), [['opening-hours', 4, 5], ['share-price', 2, 6]]);
    const { held, wrote } = await site.run({ ...removing(3, 4), ...withdrawing('r3', 'r4') });
    assert.equal(wrote, false);
    assert.deepEqual(held, { posts: postsHeld(['r1', 'r2', 'r3', 'r4'], 2), datasets: rowsHeld(4, 2) });
    site.save({ [HOURS]: hours(5) }, 'edith');
    await confirmed(site, { rows: 2, posts: 2 });
  }));

  test('of posts, while a change of theirs waits and visitors see them as they were, is counted by what visitors see', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, giving(...KEYS.map((key) => ({ ...release(key), body: 'Corrected.' }))));
    const waits = await site.build();
    assert.deepEqual(Object.values(waits.posts).map(({ state }) => state), KEYS.map(() => 'unconfirmed'));
    const { held, wrote } = await site.run(withdrawing('r1', 'r2', 'r3', 'r4'));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, postsHeld(['r1', 'r2', 'r3', 'r4']));
    await confirmed(site, { rows: 6, posts: 2 });
  }));

  // The site shows six; a build under way has read the run that added twelve more, and the next run
  // takes ten of those away before the build's record says that the site shows eighteen.
  for (const { of: what, adding, removes, count } of [
    { of: 'rows', adding: { rows: { 'share-price': { put: Array.from({ length: 12 }, (_, at) => ({ date: `2026-11-${10 + at}`, close: at })) } } }, removes: { rows: { 'share-price': { remove: Array.from({ length: 10 }, (_, at) => ({ date: `2026-11-${10 + at}` })) } } }, count: ({ datasets }) => datasets[0] },
    { of: 'posts', adding: giving(...Array.from({ length: 12 }, (_, at) => release(`n${at}`))), removes: withdrawing(...Array.from({ length: 10 }, (_, at) => `n${at}`)), count: ({ posts }) => posts },
  ]) {
    test(`of ${what} a build under way is bringing to the site is counted once the build is over`, () => settled(async (site) => {
      await small(site, adding);
      const { record, did } = await site.buildDuring(() => site.run(removes));
      assert.equal(record.outcome, 'live');
      const { stopped } = await site.build();
      assert.equal(stopped, null, `the guard stops the build on what no Admin was asked: ${stopped?.reason}`);
      assert.equal(did.wrote, false);
      assert.deepEqual([count(did.held).count, count(did.held).total], [10, 18]);
    }));

    test(`of ${what} a build is bringing to the site that takes longer than the run waits for is counted by what that build brings`, () => settled(async (site) => {
      await small(site, adding);
      const { record, did } = await site.buildDuring(() => site.run(removes), { longer: true });
      assert.equal(record.outcome, 'live');
      assert.deepEqual([site.shownRows().length + site.published().length], [24], 'the build brought the twelve');
      const { stopped } = await site.build();
      assert.equal(stopped, null, `the guard stops the build on what no Admin was asked: ${stopped?.reason}`);
      assert.equal(did.wrote, false);
      assert.deepEqual([count(did.held).count, count(did.held).total], [10, 18]);
      await confirmed(site, what === 'rows' ? { rows: 8, posts: 6 } : { rows: 6, posts: 8 });
    }));
  }

  // Twelve posts and twelve rows more than the six of each the site shows, and a run that takes the
  // first `count` of them away.
  const twelve = { ...giving(...Array.from({ length: 12 }, (_, at) => release(`n${at}`))), rows: { 'share-price': { put: Array.from({ length: 12 }, (_, at) => ({ date: `2026-11-${10 + at}`, close: at })) } } };
  const taking = (count) => ({ ...withdrawing(...Array.from({ length: count }, (_, at) => `n${at}`)), rows: { 'share-price': { remove: Array.from({ length: count }, (_, at) => ({ date: `2026-11-${10 + at}` })) } } });

  test('of what a build that takes longer than any run waits for is bringing is counted with what an earlier run took of it, and an Admin\'s yes meanwhile holds for the build after', () => settled(async (site) => {
    const NOTE = 'releases/0dd000000001.md';
    site.save({ [NOTE]: '---\ntitle: A note\nslug: a-note\nstatus: draft\n---\nText.\n' }, 'edith');
    await small(site, twelve);
    const { record, did } = await site.buildDuring(async () => {
      site.save({ [NOTE]: null }, 'edith');
      await small(site, { ...taking(8), posts: taking(6).posts });
      const asked = await site.run({ ...removing(1, 2), ...withdrawing('r1', 'r2', 'n6', 'n7') });
      return { ...asked, confirmed: await site.confirm() };
    }, { longer: true });
    assert.equal(record.outcome, 'live');
    const keys = [...Array.from({ length: 8 }, (_, at) => `n${at}`), 'r1', 'r2'];
    assert.deepEqual(did, { held: { posts: { ...postsHeld(keys, 6), total: 18 }, datasets: [{ ...rowsHeld(10, 8)[0], total: 18 }] }, wrote: false, failure: null, confirmed: { written: true } }, 'the source\'s own posts, by the titles they had, and no one else\'s');
    assert.deepEqual([site.shownRows().length, site.published().length], [18, 18]);
    const { stopped, outcome } = await site.build();
    assert.deepEqual([stopped, outcome], [null, 'live'], stopped?.reason);
    assert.deepEqual([site.shownRows().length, site.published().length, site.control.grants()], [8, 8, []]);
  }));

  test('of posts a build that takes longer than the run waits for is bringing is counted with those whose withdrawal waits, which that build leaves on the site', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, withdrawing('r1', 'r2'));
    site.naming.late = false;
    await small(site, { posts: twelve.posts });
    const { did } = await site.buildDuring(() => site.run({ posts: taking(8).posts }), { longer: true });
    assert.equal(site.published().length, 18);
    assert.equal(did.wrote, false);
    assert.deepEqual([did.held.posts.count, did.held.posts.total, did.held.posts.earlier], [10, 18, 2]);
    await confirmed(site, { rows: 6, posts: 8 });
  }));

  // What that build reads beside the twelve, new too, and does not publish, which only it can tell.
  const unpublished = (more) => Array.from({ length: 20 }, (_, at) => ({ ...release(`w${at}`), ...more }));
  for (const { what, more = {}, late = false, fails = false, posts } of [
    { what: 'whose moment has not come', more: { date: '2099-01-01T07:00:00Z' }, posts: 8 },
    { what: 'it refuses', more: { body: '## A heading the type does not take\n\nText.' }, posts: 8 },
    { what: 'whose push Forgejo has not named yet', late: true, posts: 28 },
    { what: 'it refuses, and then fails,', more: { body: '## A heading the type does not take\n\nText.' }, fails: true, posts: 8 },
  ]) {
    test(`of posts a build is bringing to the site that takes longer than the run waits for looks no smaller for new posts ${what} beside them`, () => settled(async (site) => {
      await small(site, { posts: twelve.posts });
      site.naming.late = late;
      await small(site, giving(...unpublished(more)));
      site.naming.late = false;
      const { record, did } = await site.buildDuring(() => site.run({ posts: taking(10).posts }), { longer: true, fails });
      assert.equal(Object.values(record.posts).filter(({ state }) => state === 'live').length, 18, 'the build publishes the twelve alone');
      assert.deepEqual([did.wrote, did.held?.posts.count, did.held?.posts.total], [false, 10, 16], 'of those withdrawn and those the site is known to show');
      await confirmedOnly(site);
      site.nameAll();
      const { stopped, reason } = await site.build();
      assert.deepEqual([stopped, reason], [null, null], 'the deletion guard stops no build on what an Admin was asked');
      assert.deepEqual([site.published().length, site.control.grants()], [posts, []]);
    }));
  }

  // A post its source dates ahead leaves the site until then, as one withdrawn does for good.
  const FAR = '2099-01-01T07:00:00Z';
  const dating = (date, ...keys) => giving(...keys.map((key) => ({ ...release(key), date })));
  const datedHeld = (keys, more = {}) => ({ count: keys.length, total: 6, titles: [], dated: keys.map((key) => ({ title: `Release ${key}`, date: FAR })), ...more });
  const NEWS = 'releases/0dd000000001.md';
  const news = (site, title) => site.save({ [NEWS]: `---\ntitle: ${title}\nslug: news\nstatus: published\ndate: 2026-12-01T07:00:00Z\n---\nText.\n` }, 'edith');

  test('of posts by dating most of them ahead is held, an Editor\'s save published meanwhile, and once an Admin says yes a build takes them off and is not stopped', () => settled(async (site) => {
    const { held, wrote } = await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'));
    news(site, 'News');
    const meanwhile = await site.build();
    assert.deepEqual([meanwhile.stopped, meanwhile.outcome, site.published().length], [null, 'live', 7], 'nothing holds back what an Editor saves');
    assert.equal(wrote, false, 'nothing of the run is written');
    assert.deepEqual(held.posts, datedHeld(['r1', 'r2', 'r3', 'r4']));
    await confirmedOnly(site);
    const taken = await site.build();
    assert.deepEqual([taken.stopped, taken.outcome, site.published().length, site.control.grants()], [null, 'live', 3, []]);
  }));

  test('of posts by withdrawing some and dating others ahead, neither of which is most by itself, is held where they are most together', () => settled(async (site) => {
    const { held, wrote } = await site.run(giving(...withdrawing('r1', 'r2').posts, ...dating(FAR, 'r3', 'r4').posts));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, { ...datedHeld(['r3', 'r4']), count: 4, titles: ['Release r1', 'Release r2'] });
    await confirmed(site, { rows: 6, posts: 2 });
  }));

  test('of posts by dating them ahead is over once a run gives them dates that have come, which is written', () => settled(async (site) => {
    assert.equal((await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'))).wrote, false);
    assert.deepEqual(await site.run(dating('2026-12-01T09:00:00Z', 'r1', 'r2', 'r3', 'r4')), { held: null, wrote: true, failure: null });
    const { stopped, outcome } = await site.build();
    assert.deepEqual([stopped, outcome, site.published().length], [null, 'live', 6]);
  }));

  test('of posts by dating them ahead, while an earlier one of the kind waits for its push to be named, is counted with it, and the yes holds until the build that makes it', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, dating(FAR, 'r1', 'r2'));
    await site.build();
    assert.equal(site.published().length, 6, 'the first waits');
    const { held, wrote } = await site.run(dating(FAR, 'r3', 'r4'));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, datedHeld(['r1', 'r2', 'r3', 'r4'], { earlier: 2 }));
    await confirmedOnly(site);
    await site.build();
    assert.deepEqual([site.published().length, site.control.grants().length], [6, 1], 'the posts wait, and the yes with them');
    await site.build();
    assert.deepEqual([site.published().length, site.control.grants().length], [6, 1], 'however many builds that takes');
    site.nameAll();
    const { stopped } = await site.build();
    assert.deepEqual([stopped, site.published().length, site.control.grants()], [null, 2, []]);
  }));

  test('of posts an Admin said yes to dating ahead, while that waits, asks again about a run that takes others', () => settled(async (site) => {
    site.naming.late = true;
    assert.equal((await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'))).wrote, false);
    await confirmedOnly(site);
    await site.build();
    const { held, wrote } = await site.run(giving(...dating(FAR, 'r5').posts, ...withdrawing('r6').posts));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, { ...datedHeld(['r5']), count: 2, total: 2, titles: ['Release r6'] });
    await confirmed(site, { rows: 6, posts: 0 });
  }));

  test('of posts an Admin said yes to dating ahead is over once they are off the site, and once their dates have come: dated ahead again, they are asked about', () => settled(async (site) => {
    const dates = dating(FAR, 'r1', 'r2', 'r3', 'r4');
    assert.equal((await site.run(dates)).wrote, false);
    await confirmedOnly(site);
    await site.build();
    assert.deepEqual([site.published().length, site.control.grants()], [2, []]);
    assert.deepEqual(await site.run(giving(...['r1', 'r2', 'r3', 'r4'].map(release))), { held: null, wrote: true, failure: null });
    await site.build();
    assert.equal(site.published().length, 6);
    site.naming.late = true;
    assert.equal((await site.run(dates)).wrote, false);
    await confirmedOnly(site);
    assert.deepEqual(await site.run(giving(...['r1', 'r2', 'r3', 'r4'].map(release))), { held: null, wrote: true, failure: null });
    await site.build();
    assert.deepEqual([site.published().length, site.control.grants()], [6, []], 'a yes to what the source has put right is spent');
    const { held, wrote } = await site.run(dates);
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, datedHeld(['r1', 'r2', 'r3', 'r4']));
  }));

  // The duty's clock is behind the build's here, as where a date comes between the run and the build.
  test('of posts by dates that come before the build that reads them leaves them on the site, and spends the yes', () => settled(async (site) => {
    assert.equal((await site.run(dating('2026-12-02T07:00:00Z', 'r1', 'r2', 'r3', 'r4'))).wrote, false);
    await confirmedOnly(site);
    const { stopped } = await site.build();
    assert.deepEqual([stopped, site.published().length, site.control.grants()], [null, 6, []]);
  }));

  test('of a post dated ahead by one run and withdrawn by the next counts it once, as withdrawn', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, dating(FAR, 'r1', 'r2'));
    await site.build();
    await small(site, withdrawing('r1'));
    await site.build();
    const { held, wrote } = await site.run(withdrawing('r2', 'r3', 'r4'));
    assert.equal(wrote, false);
    assert.deepEqual(held.posts, postsHeld(['r1', 'r2', 'r3', 'r4'], 1));
    await confirmed(site, { rows: 6, posts: 2 });
  }));

  test('of posts, dated ahead by an earlier run whose push waits, is asked about only by a run that takes more', () => settled(async (site) => {
    site.naming.late = true;
    await small(site, dating(FAR, 'r1', 'r2', 'r3'));
    await site.build();
    assert.deepEqual(await site.run(giving(release('r7'))), { held: null, wrote: true, failure: null });
    assert.deepEqual(await site.run(dating('2099-02-01T07:00:00Z', 'r1')), { held: null, wrote: true, failure: null }, 'another date ahead takes nothing more');
    assert.deepEqual((await site.run(withdrawing('r4'))).held.posts, { count: 4, total: 6, titles: ['Release r4'], dated: [{ title: 'Release r1', date: '2099-02-01T07:00:00Z' }, { title: 'Release r2', date: FAR }, { title: 'Release r3', date: FAR }], earlier: 3 });
  }));

  // The build that failed has spent the yes, and the site still shows the posts.
  test('of posts an Admin said yes to dating ahead, whose build failed at the site\'s pages, is asked about by no run that takes nothing', () => settled(async (site) => {
    assert.equal((await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'))).wrote, false);
    await confirmedOnly(site);
    await site.buildDuring(async () => {}, { longer: true, fails: true });
    assert.deepEqual(await site.run(giving(release('r7'))), { held: null, wrote: true, failure: null });
    await small(site, dating('2099-02-01T07:00:00Z', 'r1', 'r2', 'r3', 'r4'));
    const { stopped } = await site.build();
    assert.deepEqual([stopped, site.published().length], [null, 3]);
  }));

  test('of new posts dated ahead, which the site never showed, takes nothing off it and is asked about by none', () => settled(async (site) => {
    const scheduled = Array.from({ length: 20 }, (_, at) => `w${at}`);
    await small(site, dating(FAR, ...scheduled));
    // Under a build that has read them, and after it.
    const { did } = await site.buildDuring(() => site.run(giving(...withdrawing('r1').posts, ...dating('2099-02-01T07:00:00Z', ...scheduled.slice(0, 8), 'x1', 'x2').posts)), { longer: true });
    assert.deepEqual([did.held, did.wrote], [null, true]);
    assert.equal((await site.build()).stopped, null);
    assert.deepEqual(await site.run(giving(...withdrawing('r2', ...scheduled.slice(8)).posts, ...dating('2099-03-01T07:00:00Z', ...scheduled.slice(0, 8)).posts)), { held: null, wrote: true, failure: null });
    assert.deepEqual([(await site.build()).stopped, site.published().length], [null, 4]);
  }));

  for (const longer of [false, true]) {
    test(`of posts a build ${longer ? 'that takes longer than the run waits for' : 'under way'} is bringing to the site, by dating them ahead, is counted as one that withdraws them`, () => settled(async (site) => {
      const fresh = Array.from({ length: 12 }, (_, at) => `n${at}`);
      await small(site, giving(...fresh.map(release)));
      const { record, did } = await site.buildDuring(() => site.run(dating(FAR, ...fresh.slice(0, 10))), { longer });
      assert.equal(record.outcome, 'live');
      assert.deepEqual([did.wrote, did.held?.posts.count, did.held?.posts.total, did.held?.posts.dated.length], [false, 10, 18, 10]);
      await confirmed(site, { rows: 6, posts: 8 });
    }));
  }

  test('of posts dated ahead under a build that has read them as they were, and then of more, is counted with what that build brings', () => settled(async (site) => {
    const fresh = Array.from({ length: 12 }, (_, at) => `n${at}`);
    await small(site, giving(...fresh.map(release)));
    const { did } = await site.buildDuring(async () => {
      await small(site, dating(FAR, ...fresh.slice(0, 6)));
      return site.run(dating(FAR, ...fresh.slice(6, 10)));
    }, { longer: true });
    assert.deepEqual([did.wrote, did.held?.posts.count, did.held?.posts.total, did.held?.posts.earlier], [false, 10, 18, 6]);
    await confirmed(site, { rows: 6, posts: 8 });
  }));

  // No source may change a legal page, which stays until an Admin chooses another.
  test('of a legal page by dating it ahead waits until another page is chosen, and the yes with it, which then takes it off', () => settled(async (site) => {
    site.admins.push('anna');
    const id = site.records.items('exchange').get('r1').path.split('/').at(-1).replace('.md', '');
    site.save({ 'settings.json': JSON.stringify({ legalPages: { privacyPolicy: id } }) }, 'anna');
    await site.build();
    const { held, wrote } = await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'));
    assert.deepEqual([wrote, held.posts.dated.map(({ title, legal }) => [title, legal])], [false, [['Release r1', true], ['Release r2', undefined], ['Release r3', undefined], ['Release r4', undefined]]], 'the Admin is told which is a legal page');
    await confirmedOnly(site);
    const waits = await site.build();
    assert.deepEqual([waits.stopped, Object.values(waits.posts).flatMap(({ refusals }) => refusals.map(({ name }) => name)), site.published().length, site.control.grants().map(({ posts, dated }) => ({ posts, dated }))], [null, ['refusal.admin-legal'], 3, [{ posts: [], dated: [id] }]]);
    site.save({ 'settings.json': '{}' }, 'anna');
    const { stopped } = await site.build();
    assert.deepEqual([stopped, site.published().length, site.control.grants()], [null, 2, []]);
  }));

  // The Admin is told which is a legal page, since their yes takes it off the site too.
  test('of a legal page, withdrawn with most of the others, tells the Admin that it is one, and is made once they say yes', () => settled(async (site) => {
    site.admins.push('anna');
    const id = site.records.items('exchange').get('r1').path.split('/').at(-1).replace('.md', '');
    site.save({ 'settings.json': JSON.stringify({ legalPages: { privacyPolicy: id } }) }, 'anna');
    await site.build();
    const { held, wrote } = await site.run(withdrawing('r1', 'r2', 'r3', 'r4'));
    assert.deepEqual([wrote, held.posts], [false, { count: 4, total: 6, titles: ['Release r2', 'Release r3', 'Release r4'], legalTitles: ['Release r1'] }]);
    await confirmedOnly(site);
    const { stopped, refusals } = await site.build();
    assert.deepEqual([stopped, refusals, site.published().length, site.control.grants()], [null, [], 2, []]);
  }));

  // The yes was given to a date, after which the page comes back by itself, not to its removal for good.
  for (const { who, refusal, takes } of [
    { who: 'the source withdraws it alone', refusal: 'refusal.admin-legal-gone', takes: async (site) => small(site, withdrawing('r1')) },
    { who: 'an Editor deletes its file', refusal: 'refusal.source-post-gone', takes: async (site) => { site.save({ [site.records.items('exchange').get('r1').path]: null }, 'edith'); } },
  ]) {
    test(`of a legal page an Admin said yes to dating ahead leaves it on the site where ${who} afterwards`, () => settled(async (site) => {
      site.admins.push('anna');
      const id = site.records.items('exchange').get('r1').path.split('/').at(-1).replace('.md', '');
      site.save({ 'settings.json': JSON.stringify({ legalPages: { privacyPolicy: id } }) }, 'anna');
      await site.build();
      assert.equal((await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'))).wrote, false);
      await confirmedOnly(site);
      assert.deepEqual([(await site.build()).stopped, site.published().length], [null, 3]);
      await takes(site);
      const { stopped, refusals } = await site.build();
      assert.deepEqual([stopped, refusals.map(({ name }) => name), site.published().length], [null, [refusal], 3]);
    }));
  }

  // The yes stands until a build has read the run it was given to, and the run after it put the
  // dates right, so that a third one takes the posts off anew.
  for (const { how, again, told } of [
    { how: 'withdraws them for good', again: withdrawing('r1', 'r2', 'r3', 'r4'), told: { count: 4, total: 6, titles: ['r1', 'r2', 'r3', 'r4'].map((key) => `Release ${key}`) } },
    { how: 'dates them ahead anew', again: dating(FAR, 'r1', 'r2', 'r3', 'r4'), told: datedHeld(['r1', 'r2', 'r3', 'r4']) },
  ]) {
    test(`of posts an Admin said yes to dating ahead, whose dates were put right before any build, is asked about where it ${how}`, () => settled(async (site) => {
      assert.equal((await site.run(dating(FAR, 'r1', 'r2', 'r3', 'r4'))).wrote, false);
      await confirmedOnly(site);
      await small(site, dating('2026-12-01T09:00:00Z', 'r1', 'r2', 'r3', 'r4'));
      const { held, wrote } = await site.run(again);
      assert.deepEqual([wrote, held?.posts], [false, told]);
      await confirmedOnly(site);
      const { stopped } = await site.build();
      assert.deepEqual([stopped, site.published().length, site.control.grants()], [null, 2, []]);
    }));
  }

  // A yes covers one removal: what was put back since it was given is asked about anew, also where it
  // is taken off again a few at a time, whichever build reads it, and whoever takes it off.
  test('of rows an Admin said yes to, which the source has put back since and no build has read, is asked about when it removes them again', () => settled(async (site) => {
    assert.equal((await site.run(removing(1, 2, 3, 4))).wrote, false);
    await confirmedOnly(site);
    await small(site, putting(1, 2, 3, 4));
    const { held, wrote } = await site.run(removing(1, 2, 3, 4));
    assert.deepEqual([wrote, held?.datasets], [false, rowsHeld(4)]);
    await confirmed(site, { rows: 2, posts: 6 });
  }));

  test('of rows and posts an Admin said yes to, which the source has put back since and takes off again a few at a time, is asked about once they are most', () => settled(async (site) => {
    assert.equal((await site.run({ ...removing(1, 2, 3, 4), ...dating(FAR, 'r1', 'r2', 'r3', 'r4') })).wrote, false);
    await confirmedOnly(site);
    await small(site, { ...putting(1, 2, 3, 4), ...dating('2026-12-01T09:00:00Z', 'r1', 'r2', 'r3', 'r4') });
    await small(site, { ...removing(1, 2), ...dating(FAR, 'r1', 'r2') });
    const { held, wrote } = await site.run({ ...removing(3, 4), ...dating(FAR, 'r3', 'r4') });
    assert.deepEqual([wrote, held], [false, { posts: datedHeld(['r1', 'r2', 'r3', 'r4'], { earlier: 2 }), datasets: rowsHeld(4, 2) }]);
    await confirmed(site, { rows: 2, posts: 2 });
  }));

  test('of the rows an Admin said yes to that the source has not put back since asks no one again', () => settled(async (site) => {
    assert.equal((await site.run(removing(1, 2, 3, 4))).wrote, false);
    await confirmedOnly(site);
    await small(site, putting(1));
    await small(site, { rows: { 'share-price': { put: [{ date: day(5), close: 50 }] } } });
    await small(site, removing(1));
    const { stopped } = await site.build();
    assert.deepEqual([stopped, site.shownRows().length, site.control.grants()], [null, 2, []]);
  }));

  test('of rows an Admin said yes to, put back and removed again past the count, stops the build', () => settled(async (site) => {
    assert.equal((await site.run(removing(1, 2, 3, 4))).wrote, false);
    await confirmedOnly(site);
    await small(site, putting(1, 2, 3, 4));
    site.save({ [PRICES]: file(5, 6) });
    const { stopped } = await site.build();
    assert.deepEqual([stopped?.datasets, site.shownRows().length], [[{ name: 'share-price', label: 'Share price', file: PRICES, count: 4, total: 6 }], 6]);
  }));

  test('of posts an Admin said yes to, which an Editor then restores and deletes, leaves them on the site, as any the Editor deletes', () => settled(async (site) => {
    const paths = ['r1', 'r2', 'r3', 'r4'].map((key) => site.records.items('exchange').get(key).path);
    const texts = paths.map((path) => site.git(site.remote, 'show', `main:${path}`).toString());
    assert.equal((await site.run(withdrawing('r1', 'r2', 'r3', 'r4'))).wrote, false);
    await confirmedOnly(site);
    site.save(Object.fromEntries(paths.map((path, at) => [path, texts[at]])), 'edith');
    site.save(Object.fromEntries(paths.map((path) => [path, null])), 'edith');
    const { stopped, refusals } = await site.build();
    assert.deepEqual([stopped, refusals.map(({ name }) => name), site.published().length], [null, paths.map(() => 'refusal.source-post-gone'), 6]);
  }));

  // New posts that wait for their moment never reach the site by that build.
  for (const longer of [false, true]) {
    test(`of new posts dated ahead, withdrawn under a build that ${longer ? 'takes longer than the run waits for' : 'has read them'}, is asked about by none`, () => settled(async (site) => {
      const scheduled = Array.from({ length: 12 }, (_, at) => `w${at}`);
      await small(site, dating(FAR, ...scheduled));
      const { did } = await site.buildDuring(() => site.run(withdrawing(...scheduled)), { longer });
      assert.deepEqual(did, { held: null, wrote: true, failure: null });
      assert.deepEqual([(await site.build()).stopped, site.published().length], [null, 6]);
    }));
  }

  // The content repository holds what a build that fails at the site's pages has published there, and
  // the deletion guard counts by it, though visitors never saw it.
  for (const { when, longer } of [{ when: 'while a build that then fails is under way for longer than it waits', longer: true }, { when: 'after a build that failed', longer: false }]) {
    test(`of what that build was bringing, made ${when}, is asked about, and the build after it stopped by nothing`, () => settled(async (site) => {
      await small(site, twelve);
      const { record, did } = await site.buildDuring(async () => longer && site.run(taking(10)), { longer: true, fails: true });
      assert.equal(record.outcome, 'failed');
      const { held, wrote } = longer ? did : await site.run(taking(10));
      assert.deepEqual([wrote, held?.posts.count, held?.posts.total, held?.datasets[0].count, held?.datasets[0].total], [false, 10, 18, 10, 18]);
      await confirmed(site, { rows: 8, posts: 8 });
      await small(site, removing(1));
    }));
  }
});

// A source writes its posts in the site's main language, and an Editor their translations, which are
// posts of their own that stay as they are.
for (const { how, part, answer, kind } of [
  { how: 'withdraws', part: 'posts', answer: (key) => ({ key, withdrawn: true }), kind: ({ titles }) => titles.length },
  { how: 'dates ahead', part: 'dated', answer: (key) => ({ ...release(key), date: '2099-01-01T07:00:00Z' }), kind: ({ dated }) => dated?.length },
]) {
  test(`on a site in several languages, a run that ${how} most of the source's posts is held by those the source wrote, and leaves their translations`, async () => {
    const site = newSite();
    try {
      site.describe({ ...declared, language: undefined, languages: ['en_GB', 'sv_SE'] });
      const keys = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
      await site.run({ posts: keys.map(release) });
      const items = site.records.items('exchange');
      site.save(Object.fromEntries(keys.map((key) => [items.get(key).path.replace('/en-GB/', '/sv-SE/'), `---\ntitle: Pressmeddelande ${key}\nslug: pressmeddelande-${key}\nstatus: published\ndate: 2026-12-01T07:00:00Z\n---\nText.\n`])), 'edith');
      assert.equal((await site.build()).outcome, 'live');
      const among = (tag) => site.published().filter((path) => path.startsWith(`releases/${tag}/`)).length;
      assert.deepEqual([among('en-GB'), among('sv-SE')], [6, 6]);
      const { held, wrote } = await site.run({ posts: keys.slice(0, 4).map(answer) });
      assert.deepEqual([wrote, held?.posts.count, held?.posts.total, held && kind(held.posts)], [false, 4, 6, 4]);
      assert.deepEqual(await site.confirm(), { written: true });
      assert.deepEqual(site.control.grants()[0][part].sort(), keys.slice(0, 4).map((key) => items.get(key).path.replace(/^releases\/|\.md$/g, '')).sort());
      const { stopped } = await site.build();
      assert.deepEqual([stopped, among('en-GB'), among('sv-SE'), site.control.grants()], [null, 2, 6, []]);
    } finally {
      site.store.close();
    }
  });
}

test('a removal of posts the site\'s first build is bringing looks no smaller for posts beside them whose moment has not come', async () => {
  const site = newSite();
  try {
    const giving = (letter, count, more = {}) => Array.from({ length: count }, (_, at) => ({ ...release(`${letter}${at}`), ...more }));
    await site.run({ posts: [...giving('n', 12), ...giving('w', 20, { date: '2099-01-01T07:00:00Z' })] });
    const { record, did } = await site.buildDuring(() => site.run({ posts: giving('n', 10).map(({ key }) => ({ key, withdrawn: true })) }), { longer: true });
    assert.deepEqual([record.outcome, site.published().length], ['live', 12]);
    assert.deepEqual([did.wrote, did.held?.posts.count], [false, 10]);
    await site.confirm();
    assert.equal((await site.build()).stopped, null);
    assert.equal(site.published().length, 2);
  } finally {
    site.store.close();
  }
});

// The limits of a dataset are one rule for the intake and the service, so that a file one refuses,
// as a source left it before the service held it to them, the other writes again at its largest.
test('a dataset left larger than the build takes is taken again once a run of its source makes it fit', async () => {
  const site = newSite();
  try {
    site.describe({ ...declared, datasets: { ...declared.datasets, log: { label: 'Log', columns: [{ name: 'number', type: 'integer', required: true, label: 'Number' }], key: 'number', source: 'exchange' } }, sources: { exchange: { ...declared.sources.exchange, datasets: ['share-price', 'log'] } } });
    const numbers = (from, count) => Array.from({ length: count }, (_, at) => ({ number: from + at }));
    await site.run({ rows: { log: { put: numbers(1, 3) } } });
    assert.equal((await site.build()).outcome, 'live');
    site.save({ 'datasets/log.csv': `number\n${numbers(1, 100_001).map(({ number }) => `${number}\n`).join('')}` });
    assert.deepEqual((await site.build()).refusals.map(({ name }) => name), ['refusal.dataset-rows']);
    assert.deepEqual(await site.run({ rows: { log: { put: numbers(200_000, 1) } } }), { held: null, wrote: false, failure: 'dataset-too-large' });
    assert.equal((await site.run({ rows: { log: { remove: numbers(100_001, 1) } } })).wrote, true);
    assert.equal((await site.build()).outcome, 'live');
    assert.equal(readFileSync(join(site.siteFolder, 'content/datasets/log.csv'), 'utf8').trim().split('\n').length, 100_001);
  } finally {
    site.store.close();
  }
});
