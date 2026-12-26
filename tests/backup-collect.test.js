// The one way a site's parts are collected (ADR 0099), against folders laid out as the backup's
// container mounts the volumes: every part an archive holds, in its order; the builds held by a
// purge's mark, and the saves held only while a consistent point is taken, each repository bundled
// afterwards as it stood then, and both let go after; a hold that lasts longer than a save waits
// given up, and one that broke, at the end too; an LFS object Forgejo is still writing left out; a
// purge that waits or holds the builds refused, holding nothing; a release in use built before the
// last purge was done, or none, left out, never refused; and one collection at a time, two for the
// backup among them.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';

import { archivesInHandSince, collectParts, CollectRefusal, FOLDERS, holdArchive, letArchiveGo, runFolder, sweepLeft } from '../src/backup/collect.js';
import { backupMarks, collectionFor, HOLDER, holderOf, markOfCollection, STALE } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-backup-collect-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' } }).trim();
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const ORIGINAL = 'the original image';
const HALF = 'half an upload';

// Each volume's folder, as the container mounts it, below `folder`.
const folders = Object.fromEntries(Object.entries(FOLDERS).map(([name, path]) => [name, join(folder, 'volumes', path)]));
const lfsPath = (oid) => join(folders.forgejo, 'git/lfs', oid.slice(0, 2), oid.slice(2, 4), oid.slice(4));

before(() => {
  for (const path of Object.values(folders)) mkdirSync(path, { recursive: true });
  git(folders.site, 'init', '-q', '-b', 'main');
  writeFileSync(join(folders.site, 'site-description.json'), '{}\n');
  git(folders.site, 'add', '.');
  git(folders.site, 'commit', '-q', '-m', 'The site');

  mkdirSync(join(folders.forgejo, 'data'), { recursive: true });
  const database = new DatabaseSync(join(folders.forgejo, 'data/gitea.db'));
  database.exec("CREATE TABLE repository (id INTEGER PRIMARY KEY, owner_name TEXT, lower_name TEXT, default_branch TEXT); INSERT INTO repository (owner_name, lower_name, default_branch) VALUES ('acme', 'source', 'main')");
  database.close();
  const work = join(folder, 'source-work');
  mkdirSync(work);
  git(work, 'init', '-q', '-b', 'main');
  writeFileSync(join(work, 'post.md'), '# A post\n');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'A post');
  const source = join(folders.forgejo, 'git/repositories/acme/source.git');
  mkdirSync(source, { recursive: true });
  git(source, 'init', '-q', '--bare', '-b', 'main');
  git(work, 'push', '-q', source, 'main');
  for (const [oid, text] of [[sha256(ORIGINAL), ORIGINAL], [sha256('whole upload'), HALF]]) {
    mkdirSync(join(lfsPath(oid), '..'), { recursive: true });
    writeFileSync(lfsPath(oid), text);
  }
  mkdirSync(join(folders.forgejo, 'custom/conf'), { recursive: true });
  writeFileSync(join(folders.forgejo, 'custom/conf/app.ini'), '[security]\nINTERNAL_TOKEN = internal-token-value\n');

  const service = new DatabaseSync(join(folders.service, 'service.sqlite'));
  service.exec("PRAGMA journal_mode = WAL; CREATE TABLE submission (id INTEGER PRIMARY KEY, text TEXT); INSERT INTO submission (text) VALUES ('Hello')");
  service.close();
  writeFileSync(join(folders.state, 'instance-token'), 'token\n');
  mkdirSync(join(folders.public, 'releases/20261217T030000.000Z-a1b2c3d4e5f6/pages'), { recursive: true });
  writeFileSync(join(folders.public, 'releases/20261217T030000.000Z-a1b2c3d4e5f6/pages/index.html'), '<!doctype html>');
  symlinkSync('releases/20261217T030000.000Z-a1b2c3d4e5f6', join(folders.public, 'current'));
});

let made = 0;
const fresh = () => join(folder, `collected-${(made += 1)}`);

test('collects every part an archive holds, in its order, holding the builds and, while Forgejo\'s data and the service\'s are copied, the saves', async () => {
  const marks = backupMarks(folders.backupControl);
  const control = buildControl(folders.control);
  const seen = [];
  const into = fresh();
  const started = Date.now();
  const { parts, at } = await collectParts({
    into,
    work: `${into}-work`,
    collection: collectionFor('backup'),
    folders,
    async sleep() {
      seen.push({ saves: marks.savesHeld(), builds: control.buildsHeld() });
    },
  });
  assert.ok(at.valueOf() >= started && at.valueOf() <= Date.now(), 'when the consistent point was taken');
  assert.deepEqual(parts.map(({ path }) => path), [
    'site.bundle',
    'forgejo/forgejo.db',
    'forgejo/keys/app.ini',
    `forgejo/lfs/${sha256(ORIGINAL)}`,
    'forgejo/repositories/acme/source.bundle',
    'service/service.sqlite',
    'state/instance-token',
    'release/pages/index.html',
  ]);
  assert.deepEqual(seen, [{ saves: true, builds: true }], 'held while it settled');
  assert.equal(marks.savesHeld(), false, 'the saves let go');
  assert.equal(control.buildsHeld(), false, 'the builds let go');
  assert.equal(marks.collecting(), null);
  const copy = new DatabaseSync(join(into, 'service/service.sqlite'), { readOnly: true });
  assert.deepEqual(copy.prepare('SELECT text FROM submission').all().map((row) => ({ ...row })), [{ text: 'Hello' }]);
  copy.close();
  assert.match(git(folder, 'bundle', 'list-heads', join(into, 'forgejo/repositories/acme/source.bundle')), /refs\/heads\/main/);
  assert.equal(readFileSync(join(into, `forgejo/lfs/${sha256(ORIGINAL)}`), 'utf8'), ORIGINAL);
});

test('takes neither Forgejo\'s keys nor `state` unless the archive is whole, and the release alone holding no save', async () => {
  const into = fresh();
  const held = [];
  const { parts } = await collectParts({ into, work: `${into}-work`, collection: collectionFor('export'), folders, whole: false, sleep: async () => held.push(true) });
  assert.ok(!parts.some(({ path }) => path.startsWith('state/') || path.startsWith('forgejo/keys/')));
  const release = fresh();
  assert.deepEqual((await collectParts({ into: release, work: `${release}-work`, collection: collectionFor('export'), folders, holds: ['release'], sleep: async () => assert.fail('no save held') })).parts.map(({ path }) => path), ['release/pages/index.html']);
});

test('refuses while a purge waits, holding neither the builds nor the saves', async () => {
  const purges = purgeControl(folders.purgeControl);
  purges.askPurge({ id: 'waiting-1', path: 'articles/a0c000000002.md', by: { login: 'anna' }, at: '2026-12-17T03:00:00Z' });
  try {
    const into = fresh();
    await assert.rejects(collectParts({ into, work: `${into}-work`, collection: collectionFor('backup'), folders, sleep: async () => {} }), (error) => error instanceof CollectRefusal && error.reason === 'purge' && /the purge of articles\/a0c000000002\.md waits to run/.test(error.message));
    assert.equal(buildControl(folders.control).buildsHeld(), false);
    assert.equal(backupMarks(folders.backupControl).collecting(), null);
  } finally {
    purges.takePurgeRequest('waiting-1');
  }
});

test('refuses at once where an update has a claim on the builds, though a build runs, and another collection, that it would else wait for', async () => {
  const control = buildControl(folders.control);
  const marks = backupMarks(folders.backupControl);
  const claim = control.beginUpdate();
  control.building(true);
  try {
    for (const running of [null, collectionFor('backup')]) {
      if (running) marks.take(running);
      const into = fresh();
      await assert.rejects(collectParts({ into, work: `${into}-work`, collection: collectionFor('export'), folders, sleep: async () => assert.fail('it waits') }), (error) => error instanceof CollectRefusal && error.reason === 'busy' && /^an update of the site is starting its new version/.test(error.message));
      assert.equal(control.buildsHeld(), false);
      assert.equal(marks.collecting()?.by ?? null, running === null ? null : 'backup');
      if (running) marks.release(running);
    }
  } finally {
    control.building(false);
    claim.release();
  }
});

// The new version an update starts is up once it has built the site, which a collection holds back.
test('refuses while an update has a claim on the builds, letting them go again, but for the update\'s own backup, which a purge that waits for the update does not hold up', async () => {
  const purges = purgeControl(folders.purgeControl);
  const control = buildControl(folders.control);
  const claim = control.beginUpdate();
  try {
    for (const by of ['export', 'backup']) {
      const into = fresh();
      await assert.rejects(collectParts({ into, work: `${into}-work`, collection: collectionFor(by), folders, sleep: async () => {} }), (error) => error instanceof CollectRefusal && error.reason === 'busy' && /^an update of the site is starting its new version/.test(error.message));
      assert.equal(control.buildsHeld(), false);
      assert.equal(backupMarks(folders.backupControl).collecting(), null);
    }
    purges.askPurge({ id: 'waiting-2', path: 'articles/a0c000000002.md', by: { login: 'anna' }, at: '2026-12-17T03:00:00Z' });
    const into = fresh();
    const { parts } = await collectParts({ into, work: `${into}-work`, collection: collectionFor('backup'), ofUpdate: true, folders, sleep: async () => {} });
    assert.ok(parts.length > 0);
  } finally {
    claim.release();
    purges.takePurgeRequest('waiting-2');
  }
  // The backup it takes before it claims the builds gives way to a purge as any does.
  purges.askPurge({ id: 'waiting-3', path: 'articles/a0c000000002.md', by: { login: 'anna' }, at: '2026-12-17T03:00:00Z' });
  try {
    const into = fresh();
    await assert.rejects(collectParts({ into, work: `${into}-work`, collection: collectionFor('backup'), ofUpdate: true, folders, sleep: async () => {} }), { reason: 'purge' });
  } finally {
    purges.takePurgeRequest('waiting-3');
  }
});

test('waits while another collection runs, one for the backup too, and takes over one that was stopped', async () => {
  let time = Date.parse('2026-12-17T03:00:00Z');
  const marks = backupMarks(folders.backupControl, { now: () => time });
  // The backup at its time, which `konzilo-backup now`, another for the backup, waits for.
  marks.take(collectionFor('backup'));
  const into = fresh();
  let waited = 0;
  const said = [];
  await collectParts({
    into,
    work: `${into}-work`,
    collection: collectionFor('backup'),
    folders,
    now: () => time,
    log: (line) => said.push(line),
    async sleep(ms) {
      if (ms === 2000) {
        waited += 1;
        time += 60_000;
      }
    },
  });
  assert.equal(waited, 3, 'until the other\'s mark had stood two minutes unrenewed');
  assert.ok(said.some((line) => /^the collection of a backup that was stopped before it ended/.test(line)), said.join('\n'));
  assert.equal(existsSync(join(folders.backupControl, 'collecting')), false);
});

test('lets the saves go once a consistent point is taken, and bundles each repository and copies each LFS object as they stood then', async () => {
  const source = join(folders.forgejo, 'git/repositories/acme/source.git');
  const stood = git(source, 'rev-parse', 'refs/heads/main');
  const later = sha256('saved after the hold');
  const into = fresh();
  const said = [];
  try {
    const { parts } = await collectParts({
      into,
      work: `${into}-work`,
      collection: collectionFor('backup'),
      folders,
      sleep: async () => {},
      log(line) {
        said.push(line);
        if (!/^bundling Forgejo's repositories/.test(line)) return;
        // A save goes through as soon as the saves are let go: a commit, and an LFS object.
        said.push(`saves held: ${backupMarks(folders.backupControl).savesHeld()}`);
        const work = join(folder, 'later-work');
        git(folder, 'clone', '-q', source, work);
        writeFileSync(join(work, 'later.md'), '# Later\n');
        git(work, 'add', '.');
        git(work, 'commit', '-q', '-m', 'Saved after the hold');
        git(work, 'push', '-q', 'origin', 'main');
        mkdirSync(join(lfsPath(later), '..'), { recursive: true });
        writeFileSync(lfsPath(later), 'saved after the hold');
      },
    });
    assert.ok(said.includes('saves held: false'), said.join('\n'));
    assert.notEqual(git(source, 'rev-parse', 'refs/heads/main'), stood, 'Forgejo took the save');
    assert.match(git(folder, 'bundle', 'list-heads', join(into, 'forgejo/repositories/acme/source.bundle')), new RegExp(`^${stood} refs/heads/main$`, 'm'), 'the bundle holds the repository as it stood');
    assert.ok(!parts.some(({ path }) => path === `forgejo/lfs/${later}`), 'an LFS object written after the hold left out');
  } finally {
    rmSync(lfsPath(later), { force: true });
    git(source, 'update-ref', 'refs/heads/main', stood);
  }
});

test('gives up a hold that lasts longer than a save waits, letting the saves go at once, and refuses', async () => {
  const marks = backupMarks(folders.backupControl);
  const into = fresh();
  let looked;
  const heldAfter = new Promise((go) => {
    looked = go;
  });
  await assert.rejects(collectParts({
    into,
    work: `${into}-work`,
    collection: collectionFor('backup'),
    folders,
    holdAtMost: 200,
    sleep: async () => {},
    async onHeld() {
      await new Promise((go) => setTimeout(go, 400));
      looked(marks.savesHeld());
    },
  }), (error) => error instanceof CollectRefusal && error.reason === 'held' && /held the saves for longer than/.test(error.message));
  assert.equal(await heldAfter, false, 'let go at the bound, while the copy still ran');
  assert.equal(marks.collecting(), null);
  assert.equal(buildControl(folders.control).buildsHeld(), false);
});

test('holds the builds by a mark it renews while it waits for a build that runs longer than a mark stands unrenewed, which neither a sweep nor a purge takes over', async () => {
  const control = buildControl(folders.control);
  const collection = collectionFor('backup');
  let time = Date.now();
  const looked = [];
  control.building(true);
  try {
    const into = fresh();
    await collectParts({
      into,
      work: `${into}-work`,
      collection,
      folders,
      holds: ['site'],
      now: () => time,
      renewEvery: 1,
      async sleep() {
        if (!control.isBuilding()) return;
        // A look at the build each half minute, with a pause the collection renews its marks in.
        time += 30_000;
        await new Promise((go) => setTimeout(go, 20));
        sweepLeft({ folders, now: () => time });
        const read = control.buildsHeldBy();
        looked.push(holderOf(read, time) === HOLDER.collection && markOfCollection(read, collection));
        if (looked.length === 12) control.building(false);
      },
    });
  } finally {
    control.building(false);
  }
  assert.deepEqual(looked, Array(12).fill(true), 'its own, and standing, through the six minutes the build ran');
  assert.equal(control.buildsHeld(), false, 'let go once it had collected');
});

test('lets go of the builds\' mark only where it is its own, as where a build ran too long and a purge took the builds meanwhile', async () => {
  const control = buildControl(folders.control);
  let time = Date.now();
  control.building(true);
  try {
    const into = fresh();
    await assert.rejects(collectParts({
      into,
      work: `${into}-work`,
      collection: collectionFor('backup'),
      folders,
      now: () => time,
      async sleep() {
        if (!control.isBuilding()) return;
        time += 60_000;
        // The purge's program, which took the builds as the collection was kept from renewing its mark.
        control.holdBuilds();
      },
    }), (error) => error instanceof CollectRefusal && error.reason === 'building');
    assert.equal(control.buildsHeldBy(), '', 'the purge\'s mark stays');
  } finally {
    control.building(false);
    control.releaseBuilds();
  }
});

test('refuses where a purge holds the builds, and leaves its mark the purge\'s', async () => {
  const control = buildControl(folders.control);
  control.holdBuilds();
  const purges = purgeControl(folders.purgeControl);
  purges.writePurgeState({ id: 'running-1', state: 'running', at: '2026-12-17T03:00:00Z' });
  try {
    const into = fresh();
    await assert.rejects(collectParts({ into, work: `${into}-work`, collection: collectionFor('backup'), folders, sleep: async () => {} }), (error) => error instanceof CollectRefusal && error.reason === 'purge' && /runs/.test(error.message));
    assert.equal(control.buildsHeldBy(), '', 'the purge\'s mark');
  } finally {
    control.releaseBuilds();
    purges.writePurgeState({ id: 'running-1', state: 'done', at: '2026-12-17T03:01:00Z' });
  }
});

test('gives up a hold that broke, as where its files were taken away, letting the saves go, and refuses', async () => {
  const into = fresh();
  await assert.rejects(collectParts({
    into,
    work: `${into}-work`,
    collection: collectionFor('backup'),
    folders,
    sleep: async () => {},
    async onHeld() {
      for (const name of readdirSync(folders.backupControl).filter((one) => one.startsWith('saves-held-'))) rmSync(join(folders.backupControl, name));
      await new Promise((go) => setTimeout(go, 700));
    },
  }), (error) => error instanceof CollectRefusal && error.reason === 'lapsed' && /the saves' hold broke/.test(error.message));
  assert.equal(backupMarks(folders.backupControl).savesHeld(), false);
  assert.equal(backupMarks(folders.backupControl).collecting(), null);
});

test('refuses a hold that lapsed at its very end, before it could be renewed, as a save may have gone through', async () => {
  let time = Date.now();
  const into = fresh();
  await assert.rejects(collectParts({
    into,
    work: `${into}-work`,
    collection: collectionFor('backup'),
    folders,
    now: () => time,
    sleep: async () => {},
    async onHeld() {
      // The copy stalls past the seconds the hold was written ahead, and ends before it is renewed.
      time += 5000;
    },
  }), (error) => error instanceof CollectRefusal && error.reason === 'lapsed');
  assert.equal(backupMarks(folders.backupControl).collecting(), null);
});

test('never refuses for what only a build can end: collects the site without a release in use built before the last purge was done, or with none yet, saying why, and the release once a build has made it anew', async () => {
  const control = buildControl(folders.control);
  const collect = (holds) => {
    const into = fresh();
    return collectParts({ into, work: `${into}-work`, collection: collectionFor('backup'), folders, holds, sleep: async () => {} });
  };
  const paths = ({ parts }) => parts.map(({ path }) => path);
  // A purge done after the release in use was built, whose build has not run, or keeps failing.
  control.notePurged('2026-12-17T04:00:00.000Z');
  const stale = await collect(['site', 'release']);
  assert.deepEqual(stale.holds, ['site']);
  assert.ok(paths(stale).includes('forgejo/forgejo.db') && !paths(stale).some((path) => path.startsWith('release/')), 'the site, Forgejo\'s data among it, and no release');
  assert.equal(stale.withoutRelease, 'it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew');
  assert.deepEqual(await collect(['release']).then(({ holds, parts }) => ({ holds, parts })), { holds: [], parts: [] }, 'of the release alone, nothing');
  assert.equal(control.buildsHeld(), false);

  const anew = '20261217T040002.500Z-b2c3d4e5f6a1';
  mkdirSync(join(folders.public, 'releases', anew, 'pages'), { recursive: true });
  writeFileSync(join(folders.public, 'releases', anew, 'pages/index.html'), '<!doctype html>');
  rmSync(join(folders.public, 'current'));
  symlinkSync(`releases/${anew}`, join(folders.public, 'current'));
  const built = await collect(['site', 'release']);
  assert.deepEqual(built.holds, ['site', 'release']);
  assert.equal(built.withoutRelease, null);
  assert.ok(paths(built).includes('release/pages/index.html'));

  // A site whose first build has not made a release, or keeps failing.
  rmSync(join(folders.public, 'current'));
  try {
    const none = await collect(['site', 'release']);
    assert.deepEqual(none.holds, ['site']);
    assert.equal(none.withoutRelease, 'the site has none yet; its first build makes one');
  } finally {
    symlinkSync(`releases/${anew}`, join(folders.public, 'current'));
  }
});

test('takes away the folder a killed run of the backup\'s program left in its work, once it has not renewed it for two minutes, and leaves a live run\'s', () => {
  const killed = runFolder(folders.work, collectionFor('backup'));
  const live = runFolder(folders.work, collectionFor('backup'));
  for (const run of [killed, live]) {
    mkdirSync(run, { recursive: true });
    writeFileSync(join(run, 'acme.konzilo'), 'every part of the site');
  }
  const renewed = Date.now();
  utimesSync(killed, new Date(renewed - STALE - 1000), new Date(renewed - STALE - 1000));
  const said = [];
  sweepLeft({ folders, log: (line) => said.push(line) });
  assert.equal(existsSync(killed), false);
  assert.equal(existsSync(join(live, 'acme.konzilo')), true);
  assert.equal(said.length, 1, said.join('\n'));
  rmSync(live, { recursive: true });
});

test('tells when the earliest archive a run of the backup\'s program holds and has yet to send began to be collected, and forgets a killed run\'s with its folder', () => {
  const work = join(folder, 'in-hand');
  const atItsTime = runFolder(work, collectionFor('backup'));
  const now = runFolder(work, collectionFor('backup'));
  const killed = runFolder(work, collectionFor('backup'));
  assert.equal(archivesInHandSince(work), null, 'none before any run');
  for (const run of [atItsTime, now, killed]) mkdirSync(run, { recursive: true });
  assert.equal(archivesInHandSince(work), null, 'a run that holds no archive');
  holdArchive(now, new Date('2026-12-17T03:00:30.250Z'));
  holdArchive(atItsTime, new Date('2026-12-17T03:00:10Z'));
  holdArchive(killed, new Date('2026-12-17T02:00:00Z'));
  utimesSync(killed, new Date(Date.now() - STALE - 1000), new Date(Date.now() - STALE - 1000));
  sweepLeft({ folders: { ...folders, work } });
  assert.deepEqual(archivesInHandSince(work), new Date('2026-12-17T03:00:10Z'));
  letArchiveGo(atItsTime);
  assert.deepEqual(archivesInHandSince(work), new Date('2026-12-17T03:00:30.250Z'));
});
