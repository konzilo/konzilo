// `konzilo update` and `konzilo start` on a server (ADR 0013): the choice of what an update that did
// not come up restores, by whether Forgejo's or the service's data moved forward, as a pure
// function; how far forward each is, read from their databases; the core's images a release's
// Compose files name, whose signatures src/core-signatures.js checks; the hosts it checks; and the
// update's steps,
// against stand-ins for Git, Docker and the site, each way it can go.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { restoreRequest, serverRequest, usageOf, UsageError } from '../src/archive/command.js';
import { CollectRefusal } from '../src/backup/collect.js';
import { backupDestinations } from '../src/backup/destinations.js';
import { backupProgram } from '../src/backup/program.js';
import { REASON } from '../src/backup/reasons.js';
import { movedParts, restoreChoice } from '../src/update/choice.js';
import { markedWhile, restoreUnfinished } from '../src/update/restore-mark.js';
import { dataVersions } from '../src/update/data-versions.js';
import { hostChecks, untilAnswering } from '../src/update/hosts.js';
import { failedReleases, holdRelease, recordFailed, recordUse, removeUnused, siteRecord, storedReleases } from '../src/launcher/store.js';
import { TrialFailure, UpdateFailure, UpdateRefusal } from '../src/update/refusals.js';
import { imagesIn, releaseOf } from '../src/update/release-images.js';
import { bySsh, gitOf, holdsCredentials } from '../src/update/site-git.js';
import { endUnfinishedUpdate } from '../src/update/stopped-update.js';
import { backupTaken, readingSite, serverOf, serverSettings, startSite, updateSite } from '../src/update/update.js';
import { unfinishedUpdate, UpdateMarkDamaged } from '../src/update/update-mark.js';
import { flockIn } from './lib/flock.js';

const FORGEJO = { version: 305, forgejo_version: 44, migrations: 120 };

test('restores the backup only where Forgejo\'s or the service\'s data moved forward', () => {
  const before = { forgejo: FORGEJO, service: 23 };
  assert.deepEqual(restoreChoice({ before, after: before }), { restore: false, moved: [] });
  assert.deepEqual(restoreChoice({ before, after: { forgejo: { ...FORGEJO, version: 306 }, service: 23 } }), { restore: true, moved: ['forgejo'] });
  assert.deepEqual(restoreChoice({ before, after: { forgejo: { ...FORGEJO, forgejo_version: 45 }, service: 23 } }), { restore: true, moved: ['forgejo'] });
  assert.deepEqual(restoreChoice({ before, after: { forgejo: { ...FORGEJO, migrations: 121 }, service: 23 } }), { restore: true, moved: ['forgejo'] });
  assert.deepEqual(restoreChoice({ before, after: { forgejo: FORGEJO, service: 24 } }), { restore: true, moved: ['service'] });
  assert.deepEqual(restoreChoice({ before, after: { forgejo: { ...FORGEJO, version: 306 }, service: 24 } }), { restore: true, moved: ['forgejo', 'service'] });
  // A schema's table Forgejo had not made before counts as a move; one that went does not.
  assert.deepEqual(movedParts({ forgejo: { version: 305 }, service: 23 }, { forgejo: { version: 305, forgejo_version: 1 }, service: 23 }), ['forgejo']);
  assert.deepEqual(movedParts({ forgejo: FORGEJO, service: 23 }, { forgejo: { version: 305 }, service: 23 }), []);
  // A database that was not there, and is now.
  assert.deepEqual(movedParts({ forgejo: null, service: null }, { forgejo: FORGEJO, service: 23 }), ['forgejo', 'service']);
  assert.deepEqual(movedParts({ forgejo: FORGEJO, service: 23 }, { forgejo: { ...FORGEJO, version: 300 }, service: 20 }), []);
});

test('reads how far forward Forgejo\'s data and the service\'s are from their databases', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-data-versions-${process.pid}-`));
  try {
    assert.deepEqual(dataVersions({ forgejo: join(folder, 'forgejo'), service: join(folder, 'service') }), { forgejo: null, service: null });
    mkdirSync(join(folder, 'forgejo/data'), { recursive: true });
    mkdirSync(join(folder, 'service'));
    const forgejo = new DatabaseSync(join(folder, 'forgejo/data/gitea.db'));
    forgejo.exec(`CREATE TABLE version (id INTEGER PRIMARY KEY, version INTEGER); INSERT INTO version VALUES (1, 305);
      CREATE TABLE forgejo_version (id INTEGER PRIMARY KEY, version INTEGER); INSERT INTO forgejo_version VALUES (1, 44);
      CREATE TABLE forgejo_migration (id TEXT PRIMARY KEY, created_unix INTEGER); INSERT INTO forgejo_migration VALUES ('v17a_one', 1), ('v17a_two', 2);`);
    forgejo.close();
    const service = new DatabaseSync(join(folder, 'service/service.sqlite'));
    service.exec('PRAGMA user_version = 23');
    service.close();
    assert.deepEqual(dataVersions({ forgejo: join(folder, 'forgejo'), service: join(folder, 'service') }), { forgejo: { version: 305, forgejo_version: 44, migrations: 2 }, service: 23 });
    // One it cannot read, said by its last line, which an update gives as why.
    const said = () => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/konzilo-data-versions.js', import.meta.url)), join(folder, 'forgejo'), join(folder, 'service')], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(said().stdout), { forgejo: { version: 305, forgejo_version: 44, migrations: 2 }, service: 23 });
    writeFileSync(join(folder, 'service/service.sqlite'), 'no database, but as long as the header of one, and so read as one, is what this file is, whatever it is named.');
    const unread = said();
    assert.equal(unread.status, 1);
    assert.equal(unread.stderr.trim().split('\n').at(-1), `${join(folder, 'service/service.sqlite')} cannot be read: file is not a database`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

const DIGEST = 'a'.repeat(64);
const COMPOSE = [
  '# The Compose file of Konzilo 0.41.0\'s release: the core\'s, with each image it builds named by the',
  'services:',
  `  web:\n    image: ghcr.io/konzilo/konzilo-web:0.41.0@sha256:${DIGEST}`,
  `  builder:\n    image: ghcr.io/konzilo/konzilo-builder:0.41.0@sha256:${'b'.repeat(64)}`,
  `  seed:\n    image: ghcr.io/konzilo/konzilo-builder:0.41.0@sha256:${'b'.repeat(64)}`,
  `  forgejo:\n    image: data.forgejo.org/forgejo/forgejo:17.0.3-rootless@sha256:${'c'.repeat(64)}`,
  '',
].join('\n');
const SERVER = ['services:', `  settings:\n    image: ghcr.io/konzilo/konzilo-builder:0.41.0@sha256:${'b'.repeat(64)}`, '  web:\n    ports: !override\n      - "80:80"', ''].join('\n');

test('names the core\'s images a release\'s Compose files run, each once, and the release they are of', () => {
  assert.deepEqual(imagesIn([COMPOSE, SERVER, '']), [`ghcr.io/konzilo/konzilo-builder:0.41.0@sha256:${'b'.repeat(64)}`, `ghcr.io/konzilo/konzilo-web:0.41.0@sha256:${DIGEST}`]);
  assert.equal(releaseOf(COMPOSE), '0.41.0');
  assert.equal(releaseOf('services: {}\n'), null);
});

test('refuses to update a site that does not run, before it fetches a release or checks an image, saying what starts it, and says that one with nothing to take is up to date', async () => {
  const stopped = 'the site is not running, so nothing is updated, since an update takes a backup of it first: start it with konzilo start, and run konzilo update again';
  const down = standIn({ runs: false });
  const { said, error } = await updated(down.server);
  assert.ok(error instanceof UpdateRefusal, error?.stack);
  assert.equal(error.message, stopped);
  assert.deepEqual(down.steps, ['fetch', 'releases']);
  assert.ok(!said.some((line) => /over HTTPS|taking a backup/.test(line)), said.join('\n'));
  // The folder's repository is as it was, where another was named.
  const named = standIn({ runs: false });
  assert.equal((await updated(named.server, { repository: 'https://git.example.org/later.git' })).error.message, stopped);
  assert.deepEqual([named.steps.at(-1), named.named, named.remote], ['unname', null, 'https://git.example.org/site.git']);
  // With nothing to take, there is nothing a site must run for.
  const newest = standIn({ runs: false, upstream: AT, inUse: '0.43.1' });
  assert.deepEqual((await updated(newest.server)).done, { from: AT, to: AT, release: '0.43.1', updated: false });
});

// `docker compose stop` takes no hold of the site, and a trial takes minutes.
test('starts no site a person stopped while the new version was tried, and changes nothing, whether data moves or not', async () => {
  for (const moving of [{}, { moves: ['service'] }]) {
    const site = standIn({ ...moving, backup: { file: '/srv/konzilo/updates/site.konzilo' }, runs: (steps) => !steps.includes('hand-over') });
    const { error } = await updated(site.server);
    refused(error, /^the site was stopped while the new version was tried, so nothing is updated, and it stays stopped: start it with konzilo start, and run konzilo update again$/);
    assert.equal(error.what, 'down');
    assert.deepEqual([site.ups, site.marked, site.steps.includes('mark')], [[], null, false], site.steps.join(' '));
    assert.ok(site.steps.lastIndexOf('forget') > site.steps.lastIndexOf('backup'), `no backup of it stays: ${site.steps.join(' ')}`);
  }
  // Where Docker does not say, nothing is begun either.
  const silent = standIn({ runs: (steps) => {
    if (steps.includes('hand-over')) throw new Error('docker compose ps failed (1): the daemon is gone');
    return true;
  } });
  assert.match((await updated(silent.server)).error.message, /the daemon is gone/);
  assert.deepEqual([silent.ups, silent.marked], [[], null]);
});

// The kernel let its claim go as it was stopped, so a purge that waited may have begun since.
test('claims the site\'s builds anew as it finishes an update that was stopped, or brings the version before back, from before it looks whether the new version is up until the site is, but for a backup it takes in again', async () => {
  const claimOf = async (script, how = started) => {
    const site = standIn({ updating: UPDATING, ...script });
    await how(site.server);
    assert.equal(site.claims.length, 1);
    const [{ from, to, how: asked }] = site.claims;
    assert.ok(to !== null, 'and has ended');
    return { asked, before: site.steps.slice(0, from), during: site.steps.slice(from, to), after: site.steps.slice(to) };
  };
  for (const how of [started, updated]) {
    const finished = await claimOf({ resting: ['builder stopped with status 0'], down: [] }, how);
    assert.deepEqual([finished.before.filter((step) => step !== 'clear'), finished.during, finished.after], [[], [`look at 0.43.1 since ${TAKEN}`, 'up', `look at 0.43.1 since ${TAKEN}`, 'untilAnswering', 'record 0.43.1', 'unmark', 'forget'], []]);
    assert.deepEqual(finished.asked, { atMost: 30 * 60_000, purges: true });
    const back = await claimOf({}, how);
    assert.deepEqual([back.during.at(-2), back.during.at(-1), back.after], ['up', 'unmark', []]);
  }
  const half = await claimOf({ updating: { ...UPDATING, stopped: true }, after: { forgejo: FORGEJO, service: 24 }, runs: false });
  assert.equal(half.after[0], 'restore', 'which makes the volume its lock lies in anew');
  // A purge that holds them ends only where its program runs; an export or a backup ends by itself.
  assert.deepEqual((await claimOf({ purges: false })).asked, { atMost: 30 * 60_000, purges: false });
  // One that had passed waits for no build, and the volumes of a site half restored are made anew.
  const passed = standIn({ updating: UPDATING, inUse: '0.43.1' });
  await started(passed.server);
  const restoring = standIn({ updating: { ...UPDATING, stopped: true, backIn: { moved: ['service'], done: false } }, runs: false, after: { forgejo: null, service: null } });
  await started(restoring.server);
  assert.ok(restoring.steps.includes('restore'), restoring.steps.join(' '));
  assert.deepEqual([passed.claims, restoring.claims], [[], []]);
});

// After a restart of the server Docker starts every program but the builder, which stopped as it
// made the new version's first build, so that nobody knows yet whether that builds.
test('starts the builder of a stopped update\'s new version again where that alone is down, as after a restart of the server, and finishes the update only where it builds', async () => {
  const resting = ['builder stopped with status 0'];
  const builds = standIn({ updating: UPDATING, resting, down: [] });
  const { said, done } = await started(builds.server);
  assert.deepEqual(done, { release: '0.43.1' });
  assert.deepEqual(builds.steps, [`look at 0.43.1 since ${TAKEN}`, 'up', `look at 0.43.1 since ${TAKEN}`, 'untilAnswering', 'record 0.43.1', 'unmark', 'forget']);
  assert.equal(builds.ups[0].release, '0.43.1');
  assert.ok(said.some((line) => /^builder stopped with status 0, which Docker starts no more by itself once the server has restarted: starting Konzilo 0\.43\.1, at bbbbbbbb, again, which waits until every container is up$/.test(line)), said.join('\n'));
  // A new version that does not build is no version to stay on.
  const breaks = standIn({ updating: UPDATING, resting, down: [], up: new Error('docker compose up failed (1): dependency failed to start'), failing: [{ service: 'builder', said: 'builder stopped with status 1' }] });
  assert.deepEqual((await started(breaks.server)).done, { release: '0.43.0' });
  assert.ok(!breaks.steps.includes('record 0.43.1') && breaks.steps.includes('failed 0.43.1'), breaks.steps.join(' '));
  assert.deepEqual(breaks.ups.map(({ release }) => release), ['0.43.1', '0.43.0']);
  const moved = standIn({ updating: UPDATING, resting, down: [], after: { forgejo: FORGEJO, service: 24 }, up: new Error('docker compose up failed (1): dependency failed to start'), failing: [{ service: 'builder', said: 'builder stopped with status 1' }] });
  assert.match((await started(moved.server)).error.message, /builder stopped with status 1/);
});

test('checks each host of a server by its name, Forgejo\'s by its health, and none of a local copy\'s', () => {
  const config = (scheme, name) => ({ services: { builder: { environment: { KONZILO_SITE_ORIGIN: `${scheme}://${name}`, KONZILO_ADMIN_ORIGIN: `${scheme}://cms.${name}`, KONZILO_FORGEJO_ORIGIN: `${scheme}://git.cms.${name}`, KONZILO_PREVIEW_ORIGIN: `${scheme}://preview.cms.${name}` } } } });
  assert.deepEqual(hostChecks(config('https', 'example.org')), [
    { host: 'site', name: 'example.org', path: '/' },
    { host: 'admin', name: 'cms.example.org', path: '/' },
    { host: 'git', name: 'git.cms.example.org', path: '/api/healthz' },
    { host: 'preview', name: 'preview.cms.example.org', path: '/' },
  ]);
  assert.deepEqual(hostChecks(config('http', 'localhost')), []);
});

test('waits for the hosts that answered before, and names each that does not answer in time', async () => {
  const checks = [{ name: 'a.example', path: '/' }, { name: 'b.example', path: '/' }, { name: 'c.example', path: '/' }];
  let asked = 0;
  const asking = async ({ name }) => {
    asked += 1;
    if (name === 'a.example') return asked > 3 ? { status: 200 } : { error: 'connect ECONNREFUSED 127.0.0.1:443' };
    if (name === 'b.example') return { status: 502 };
    return { error: 'no certificate' };
  };
  assert.deepEqual(await untilAnswering(checks, ['a.example'], { asking, every: 1, within: 1000 }), []);
  assert.deepEqual(await untilAnswering(checks, ['a.example', 'b.example'], { asking, every: 1, within: 20 }), ['b.example answered 502']);
});

test('reads a server\'s settings as Compose reads them, by Compose itself, and knows a folder without them', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-server-env-${process.pid}-`));
  try {
    const asked = [];
    // Compose, which reads .env and server.env as it reads them, quotes and `${}` among them.
    const docker = { compose: (...args) => asked.push(args.join(' ')) && 'PATH=/usr/bin\nKONZILO_PUBLIC_HOST=example.org\nKONZILO_FIRST_ADMIN_NAME=Anna Andersson\nKONZILO_REDIRECT_HOSTS=\n' };
    assert.equal(serverSettings(folder, docker), null);
    assert.deepEqual(asked, [], 'no server.env, nothing asked');
    writeFileSync(join(folder, 'server.env'), 'KONZILO_PUBLIC_HOST="example.org" # quoted\n');
    const settings = serverSettings(folder, docker);
    assert.deepEqual(asked, ['config --environment']);
    assert.deepEqual([settings.KONZILO_PUBLIC_HOST, settings.KONZILO_FIRST_ADMIN_NAME, settings.KONZILO_REDIRECT_HOSTS], ['example.org', 'Anna Andersson', '']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('takes for start and update a key\'s file, and that what was saved since an unfinished update may go, and for update one of the release alone, a major, or a repository, and nothing else', () => {
  assert.deepEqual(serverRequest('update', []), { key: undefined, replace: false, releaseOnly: false, major: null, repository: null });
  assert.deepEqual(serverRequest('start', ['--key', 'key.pub']), { key: 'key.pub', replace: false });
  assert.deepEqual(serverRequest('start', ['--replace']), { key: undefined, replace: true });
  assert.deepEqual(serverRequest('update', ['--replace', '--major', '0.44']), { key: undefined, replace: true, releaseOnly: false, major: '0.44', repository: null });
  assert.deepEqual(serverRequest('update', ['--key=key.pub']), { key: 'key.pub', replace: false, releaseOnly: false, major: null, repository: null });
  assert.deepEqual(serverRequest('update', ['--release-only']), { key: undefined, replace: false, releaseOnly: true, major: null, repository: null });
  assert.deepEqual(serverRequest('update', ['--major', '0.44']), { key: undefined, replace: false, releaseOnly: false, major: '0.44', repository: null });
  assert.deepEqual(serverRequest('update', ['--major=2']), { key: undefined, replace: false, releaseOnly: false, major: '2', repository: null });
  assert.deepEqual(serverRequest('update', ['--repository', 'git@git.example.org:owner/site.git']), { key: undefined, replace: false, releaseOnly: false, major: null, repository: 'git@git.example.org:owner/site.git' });
  assert.throws(() => serverRequest('update', ['now']), UsageError);
  assert.throws(() => serverRequest('update', ['--force']), /unknown option '--force'/);
  assert.throws(() => serverRequest('start', ['--release-only']), /unknown option '--release-only'/);
  for (const major of ['0.44.1', 'v1', '01', '0', '1.0']) assert.throws(() => serverRequest('update', ['--major', major]), new RegExp(`^UsageError: --major takes a major of Konzilo, such as "1", or below 1\\.0\\.0 the minor, such as "0\\.43", and was given ${major.replaceAll('.', '\\.')}$`));
  assert.throws(() => serverRequest('update', ['--release-only', '--major', '0.44']), /^UsageError: update takes at most one of --release-only, --major and --repository$/);
  assert.throws(() => serverRequest('update', ['--major', '0.44', '--repository', '/srv/site.git']), /takes at most one of --release-only, --major and --repository/);
  assert.throws(() => serverRequest('update', ['--major', '0.44', '--major', '0.45']), /^UsageError: update takes one major$/);
  assert.match(usageOf('update'), /konzilo update \[--key <file>\] \[--replace\] \[--release-only \| --major <major> \| --repository <address>\]/);
  assert.match(usageOf(), /konzilo start \[--key <file>\] \[--replace\]/);
});

// The backup an update takes first, as `konzilo-backup.js now` says it (bin/konzilo-backup.js): how
// each destination stands, as JSON alone on its standard output, each diagnostic on its standard
// error after `konzilo-backup:`, and its exit status, 1 where a destination did not take it, 3
// where it refused, and 128 and the signal's number where a signal stopped it.
test('reads the backup now took from the JSON on its standard output and its exit status, and says why none was taken', () => {
  const snapshot = 'f'.repeat(64);
  const took = { number: 1, destination: 'sftp:backup@example.net:/site', level: 'basic', next: '2026-12-18T03:00:00.000Z', last: { at: '2026-12-17T12:00:00.000Z', snapshot, added: 2048 }, failing: null };
  // Its last snapshot an earlier backup's, which this one is not.
  const failed = { number: 2, destination: 's3:s3.example.net/site', level: 'standard', next: '2026-12-17T12:05:00.000Z', last: { at: '2026-12-16T03:00:00.000Z', snapshot: 'e'.repeat(64), added: 0 }, failing: { at: '2026-12-17T12:00:00.000Z', reason: 'unreachable', message: 'Fatal: unable to open repository: dial tcp: i/o timeout' } };
  const stdout = (...destinations) => `${JSON.stringify({ at: '2026-12-17T12:01:00.000Z', destinations, refused: [] })}\n`;
  const stderr = 'konzilo-backup: backing up to KONZILO_BACKUP_1, KONZILO_BACKUP_2\nkonzilo-backup: backed up to KONZILO_BACKUP_1, sftp:backup@example.net:/site: the snapshot ffffffff, 2048 bytes added\n';
  assert.deepEqual(backupTaken({ status: 0, signal: null, stdout: stdout(took), stderr }), { destination: 1, snapshot, said: [], withoutRelease: null });
  assert.deepEqual(backupTaken({ status: 1, signal: null, stdout: stdout(failed, took), stderr: `${stderr}konzilo-backup: warning: the backup to KONZILO_BACKUP_2, s3:s3.example.net/site, failed\n` }), { destination: 1, snapshot, said: ['destination 2, s3:s3.example.net/site, Fatal: unable to open repository: dial tcp: i/o timeout'], withoutRelease: null });
  // A snapshot of the site without the release in use, as the archive's collection says it.
  const left = 'it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew';
  assert.equal(backupTaken({ status: 0, signal: null, stdout: stdout(took), stderr: `konzilo-backup: backing up to KONZILO_BACKUP_1\nkonzilo-backup: the archive leaves out the release in use, and its manifest says it holds the site alone: ${left}\nkonzilo-backup: backed up to KONZILO_BACKUP_1, sftp:backup@example.net:/site: the snapshot ffffffff, 2048 bytes added\n` }).withoutRelease, left);
  const refusal = (message) => (error) => error instanceof UpdateRefusal && error.message === message;
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: stdout(failed), stderr }), refusal('no backup destination took the backup, so nothing is updated: destination 2, s3:s3.example.net/site, Fatal: unable to open repository: dial tcp: i/o timeout'));
  // The server's own disk, where the archive could not be made, not a destination's.
  const why = (message) => {
    try {
      return backupTaken({ status: 1, signal: null, stdout: stdout({ ...failed, failing: { ...failed.failing, message } }), stderr: '' });
    } catch (error) {
      return error.what;
    }
  };
  assert.deepEqual(['ENOSPC: no space left on device, write', 'database or disk is full', 'restic failed (1): write /site/data: no space left on device'].map(why), ['room', 'room', 'backup']);
  assert.throws(() => backupTaken({ status: 3, signal: null, stdout: '', stderr: 'konzilo-backup: refused: the site names no backup destination to back up to\n' }), refusal('the backup was refused, so nothing is updated: the site names no backup destination to back up to'));
  assert.throws(() => backupTaken({ status: 143, signal: null, stdout: '', stderr: 'konzilo-backup: backing up to KONZILO_BACKUP_1\n' }), refusal('the backup was stopped by SIGTERM, so nothing is updated'));
  assert.throws(() => backupTaken({ status: null, signal: 'SIGKILL', stdout: '', stderr: '' }), refusal('the backup was stopped by SIGKILL, so nothing is updated'));
  // Docker's own words, where the backup's container does not run; the program's last diagnostic,
  // each line of which begins with its name, a failure of its own an error, where it failed
  // otherwise.
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'service "backup" is not running\n' }), refusal('the backup could not be taken, so nothing is updated: service "backup" is not running'));
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'konzilo-backup: backing up to KONZILO_BACKUP_1\nkonzilo-backup: error: EACCES: permission denied, open \'/backup-control/state.json.new\'\n' }), refusal('the backup could not be taken, so nothing is updated: error: EACCES: permission denied, open \'/backup-control/state.json.new\''));
  // Nothing is read but what the program says as its diagnostics, and Docker's own last words.
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'Error: a line of no one\'s\nkonzilo-backup: error: the disk is full\n' }), refusal('the backup could not be taken, so nothing is updated: error: the disk is full'));
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'konzilo-backup: error: TypeError: keep is not iterable\nkonzilo-backup:     at backUp (file:///konzilo/src/backup/program.js:148:17)\n' }), refusal('the backup could not be taken, so nothing is updated: error: TypeError: keep is not iterable'), 'the error, not the last line of its stack');
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'konzilo-backup: warning: the backup could not be made, and is tried again in a few minutes: the disk is full\n' }), refusal('the backup could not be taken, so nothing is updated: warning: the backup could not be made, and is tried again in a few minutes: the disk is full'));
});

// A server's site that does what `script` says, and records each step it takes in `steps`: its
// folder at the commit `a…`, whose files name the major 0.43, and its repository's branch at `b…`,
// whose files name `script.major`, 0.43 unless it says another; it runs Konzilo `script.inUse`,
// 0.43.0 unless it says another, the release address lists `script.listed`, the releases that did
// not come up on it before are `script.failed`, and the mark of an update begun on it that did not
// finish is `script.updating`, where it says one.
const AT = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const WRITTEN = 'c'.repeat(40);
const LATER = 'd'.repeat(40);
const WEB = [{ id: 'web-1', startedAt: '2026-12-17T12:05:00.5Z' }];
const PROVEN = { source: 'e'.repeat(40), reason: null, posts: { 'articles/one.md': 'f'.repeat(40) } };
const coreFor = (version) => `/store/releases/${version}/core`;
const versionAt = (core) => /releases\/([^/]+)\/core$/.exec(core)?.[1];
function standIn(script = {}) {
  let counted = false;
  const steps = [];
  const ups = [];
  const step = (name, value) => {
    steps.push(name);
    const named = name.split(' ')[0];
    if (script[named] instanceof Error) throw script[named];
    return typeof script[named] === 'function' ? script[named]() : value;
  };
  let head = script.head ?? AT;
  const majors = { [AT]: '0.43', [NEW]: 'major' in script ? script.major : '0.43' };
  let remote = 'remote' in script ? script.remote : 'https://git.example.org/site.git';
  // The repository an update names, beside the folder's own until it has passed.
  let named = script.named ?? null;
  let inUse = script.inUse ?? '0.43.0';
  let marked = script.updating ?? null;
  // Whether the release in use has been recorded as one that came up.
  let came = false;
  const failed = [...(script.failed ?? [])];
  // Whether the backup keeps every snapshot, as it does from an update's own backup on.
  const snapshots = { kept: true };
  // What is known of each release recorded as failed.
  const failures = [];
  // The destination each backup was asked for, null where it may be any, and whether another was to
  // be made after it.
  const backups = [];
  // The backup each bringing back took in again.
  const restored = [];
  // Each claim it has had on the site's builds.
  const claims = [];
  let versions = 0;
  // How the web server stood, by the mark, each time the site was asked whether it has run since.
  const asked = [];
  return {
    snapshots,
    steps,
    ups,
    asked,
    failures,
    backups,
    restored,
    claims,
    get remote() {
      return remote;
    },
    get named() {
      return named;
    },
    get marked() {
      return marked;
    },
    get came() {
      return came;
    },
    server: {
      server: script.server ?? true,
      owner: () => script.owner ?? { uid: 999, name: 'konzilo' },
      git: {
        changes: () => script.changes ?? [],
        remote: () => remote,
        name: (address) => {
          steps.push(`name ${address}`);
          named = address;
        },
        follow: () => {
          if (named === null) return;
          steps.push('follow');
          remote = named;
          named = null;
        },
        unname: () => {
          steps.push('unname');
          named = null;
        },
        // The host keys the account trusts, which a fetch of a repository named by SSH adds to.
        hostKeys: () => (steps.includes('fetch named') ? script.hostKeys ?? [] : []),
        fetch: (from = 'origin') => step(from === 'origin' ? 'fetch' : 'fetch named'),
        head: () => head,
        upstream: () => ('upstream' in script ? script.upstream : NEW),
        remoteHead: () => step('remoteHead', NEW),
        contains: (ancestor, commit) => (typeof script.contains === 'function' ? script.contains(ancestor, commit) : script.contains ?? true),
        show: (commit, path) => (path === 'package.json' && majors[commit] !== undefined ? `${JSON.stringify({ name: 'site', engines: majors[commit] === null ? {} : { konzilo: majors[commit] } })}\n` : assert.fail(`${commit}:${path}`)),
        forward: (commit) => {
          step('forward');
          head = commit;
        },
        reset: (commit) => {
          step('reset');
          head = commit;
        },
        writeMajor: (major) => {
          step('write');
          majors[WRITTEN] = major;
          return WRITTEN;
        },
      },
      inUse: () => inUse,
      core: coreFor(inUse),
      coreOf: coreFor,
      ownTemplates: () => script.ownTemplates ?? false,
      releases: async () => {
        steps.push('releases');
        if (script.releases instanceof Error) throw script.releases;
        return (script.listed ?? ['0.42.3', '0.43.0', '0.43.1', '0.44.0', '0.44.1-rc.1']).map((version) => ({ version, files: {} }));
      },
      take: async ({ version }) => step(`take ${version}`, coreFor(version)),
      composeFiles: (core) => [COMPOSE, SERVER].map((text) => text.replaceAll('0.41.0', versionAt(core))),
      verify: () => step('verify'),
      record: (version) => {
        steps.push(`record ${version}`);
        inUse = version;
      },
      recordFailed: (version, known) => {
        if (script.full) throw script.full;
        steps.push(`failed ${version}`);
        failed.push(version);
        failures.push({ version, ...known });
      },
      failedReleases: () => failed,
      // What brought the site back since it last came up, as the store records it.
      brought: () => script.brought ?? null,
      recordUp: () => {
        came = true;
      },
      dataVersions: () => {
        steps.push('data');
        versions += 1;
        if ((versions > 1 || script.updating) && script.dataAgain instanceof Error) throw script.dataAgain;
        // Where an update did not finish, its mark holds how far forward the data was before it.
        return versions === 1 && !script.updating ? { forgejo: FORGEJO, service: 23 } : (script.after ?? { forgejo: FORGEJO, service: 23 });
      },
      answering: async () => step('answering', script.answered ?? ['example.org', 'cms.example.org', 'git.cms.example.org', 'preview.cms.example.org']),
      hosts: () => ['example.org', 'cms.example.org', 'git.cms.example.org', 'preview.cms.example.org'],
      // The trial beside the live site: which data moves, `script.moves`, what its build gives or
      // throws, `script.build`, and what the first build then lost, `script.lost`.
      trial: {
        clear: () => {
          if (script.left instanceof Error) throw script.left;
        },
        whole: async (work) => {
          try {
            return await work();
          } finally {
            steps.push('clear');
          }
        },
        room: async ({ held, laid }) => {
          assert.equal(held, script.holds ?? false);
          counted = laid;
          return step('room', script.cramped ?? null);
        },
        moves: async () => step('moves', script.moves ?? []),
        build: async (core, { to, onCopied }) => {
          assert.equal(to !== null, counted, 'the files laid beside the site\'s folder are counted into the room');
          steps.push(`try ${versionAt(core)}${to === null ? '' : ` with ${to.slice(0, 8)}`}`);
          // It ends with what is done beside it, where that fails.
          await onCopied();
          if (script.build instanceof Error) throw script.build;
          return script.build ?? { worse: [], proven: PROVEN, made: { fingerprint: {}, code: '' }, times: { copy: 4000, build: 20_000 } };
        },
        handOver: async () => step('hand-over'),
        lost: async (core, proven) => {
          steps.push('lost');
          assert.deepEqual(proven, PROVEN);
          if (script.lost instanceof Error) throw script.lost;
          return script.lost ?? [];
        },
        // Its claim on the site's builds, which `script.held`, a refusal, keeps from it: how many steps
        // had been taken as it began, and as it ended.
        claim: async (log, how) => {
          if (script.held) {
            log('waiting for the purge that runs to end, for 30 minutes at the most');
            throw script.held;
          }
          const claim = { from: steps.length, to: null, how };
          claims.push(claim);
          return { end: async () => {
            claim.to ??= steps.length;
          } };
        },
        // `script.broken`: the step after which the hold did not stand all the while.
        holdSaves: async () => {
          step('hold');
          return { broken: async () => steps.includes(script.broken), end: async () => steps.push('let go') };
        },
      },
      backup: async (log, { to = null, more = false } = {}) => {
        backups.push({ to, more });
        const taken = step('backup', script.backup ?? { destination: 1, snapshot: 'f'.repeat(64), said: [] });
        if (backups.length > 1 && script.backupAgain) throw script.backupAgain;
        return taken;
      },
      pull: () => step('pull'),
      up: (core, { recreate = false } = {}) => {
        const tries = steps.filter((one) => one === 'up').length;
        steps.push('up');
        ups.push({ release: versionAt(core), recreate });
        if (tries === 0 && script.up instanceof Error) throw script.up;
        if (tries === 1 && script.upAgain instanceof Error) throw script.upAgain;
      },
      failing: () => step('failing', script.failing ?? []),
      // What the start of the release in `core` said of the key Forgejo locks by.
      saidOfKey: (core) => (script.ofKey ?? []).map((line) => `${line}, in ${versionAt(core)}`),
      // What was down before anything was done, the services' names.
      down: () => script.wasDown ?? [],
      // Whether the store holds an update's release, taken again where it does not.
      holds: async (version) => {
        if (script.gone) steps.push(`take ${version} again`);
        if (script.gone instanceof Error) throw script.gone;
        return script.gone !== 'unlisted';
      },
      // What of an update's new version is not up, asked of its containers: nothing where it is.
      // `script.resting` is what is down at the first look and may be started again.
      notUp: (core, { since } = {}) => {
        steps.push(`look at ${versionAt(core)}${since ? ` since ${since}` : ''}`);
        if (script.resting && !steps.includes('up')) return script.resting.map((said) => ({ said, again: true }));
        return (script.down ?? ['editors has not started']).map((said) => ({ service: said.split(' ')[0], said, again: false }));
      },
      runs: () => (typeof script.runs === 'function' ? script.runs(steps) : script.runs ?? true),
      purges: () => script.purges ?? true,
      // How the web server stands once the site is stopped, and why people may have saved since it
      // stood as the mark has it, by default since the site runs.
      webStopped: () => {
        if (script.webStopped instanceof Error) throw script.webStopped;
        return WEB;
      },
      openedSince: (web) => {
        asked.push(web);
        return script.opened ?? (script.runs ?? true ? { told: true, why: 'it runs now' } : null);
      },
      restoreUnfinished: () => script.unfinished ?? null,
      unfinishedUpdate: () => marked,
      folder: '/srv/konzilo/site',
      updateMark: '/srv/konzilo/update-unfinished',
      markUpdate: (state) => {
        if (script.full && steps.includes('up')) throw script.full;
        step('mark');
        marked = state;
      },
      unmarkUpdate: () => {
        steps.push('unmark');
        snapshots.kept = false;
        marked = null;
      },
      untilAnswering: async () => step('untilAnswering', script.unanswered ?? []),
      stop: () => step('stop'),
      restore: async (backup) => {
        restored.push(backup);
        return step('restore');
      },
      forget: () => step('forget'),
      keepNoLonger: () => {
        assert.equal(marked, null, 'what the site may be brought back from stays');
        snapshots.kept = false;
      },
      // The archive an earlier update left, `script.leftArchive`, gone, or an error where it cannot go.
      removeLeftArchive: () => {
        assert.deepEqual(steps, [], 'before anything else');
        if (script.leftArchive instanceof Error) throw script.leftArchive;
        script.leftArchive = null;
      },
      removeOldImages: () => {},
      makeRoomFor: (core) => {
        assert.equal(core, coreFor(versionAt(core)));
        return step('make room', script.holds ?? false);
      },
    },
  };
}

// Updates `server` with `options`, and gives what it said, a line each, beside what it gave, or the
// error it threw.
async function updated(server, options = {}) {
  const said = [];
  try {
    return { said, done: await updateSite(server, { ...options, log: (line) => said.push(line) }) };
  } catch (error) {
    return { said, error };
  }
}

const refused = (error, words) => {
  assert.ok(error instanceof UpdateRefusal, error?.stack ?? String(error));
  assert.match(error.message, words);
};

test('lets the images of releases no longer needed go once the site is updated or the previous version is back, and not where it refused, was up to date, or is left half brought back', async () => {
  const letGo = async (script, options) => {
    const { server, steps } = standIn(script);
    let after = null;
    server.removeOldImages = (log) => {
      assert.equal(typeof log, 'function');
      after = steps.at(-1);
    };
    await updated(server, options);
    return after;
  };
  assert.equal(await letGo({}), 'forget');
  assert.notEqual(await letGo({ up: new Error('docker compose up failed (1): editors is unhealthy'), failing: [{ said: 'editors is unhealthy' }] }), null);
  assert.equal(await letGo({ up: new Error('docker compose up failed (1): x'), failing: [{ said: 'editors is unhealthy' }], upAgain: new Error('docker compose up failed (1): x') }), null);
  assert.equal(await letGo({ backup: new UpdateRefusal('no backup destination took the backup, so nothing is updated') }), null);
  assert.equal(await letGo({}, { repository: 'https://someone:secret@example.org/site.git' }), null);
  assert.equal(await letGo({ upstream: AT, inUse: '0.43.1' }), null);
});

test('takes the commit the site repository\'s branch moved to and the newest release of the major its files name, the signatures checked, a backup taken, then the pull and the start, and the backup let go', async () => {
  const { server, steps, ups } = standIn({ backup: { destination: 2, snapshot: 'f'.repeat(64), said: ['destination 1, sftp:backup@example.net:/site, cannot reach the server'] } });
  const { said, done } = await updated(server);
  assert.deepEqual(done, { from: AT, to: NEW, release: '0.43.1', updated: true });
  assert.deepEqual(steps, ['fetch', 'releases', 'take 0.43.1', 'make room', 'room', 'verify', 'pull', 'data', 'answering', 'moves', 'try 0.43.1 with bbbbbbbb', 'backup', 'hand-over', 'clear', 'mark', 'forward', 'up', 'untilAnswering', 'lost', 'record 0.43.1', 'unmark', 'forget']);
  // The release's images, and the programs that read the site's folder started again, as its files moved.
  assert.deepEqual(ups, [{ release: '0.43.1', recreate: true }]);
  assert.ok(said.includes('checking the signatures of the 2 images of Konzilo 0.43.1, the newest release of 0.43, which the site\'s files at bbbbbbbb name'), said.join('\n'));
  assert.ok(said.includes('Konzilo 0.44.0, of a newer major, 0.44, is out: the site\'s files name 0.43, so it waits for the site\'s developer, who names it in them, as engines.konzilo in package.json'), said.join('\n'));
  assert.deepEqual(said.slice(said.indexOf('taking a backup'), said.indexOf('taking a backup') + 3), ['taking a backup', 'the backup was not taken at destination 1, sftp:backup@example.net:/site, cannot reach the server', 'took the snapshot ffffffff of backup destination 2']);
  assert.match(said.at(-1), /^the update's steps took, in seconds: release \d+\.\d, room \d+\.\d, .*trial: copy 4\.0, trial: build 20\.0, hand-over \d+\.\d, wait for the builds \d+\.\d, switch \d+\.\d$/);
  assert.deepEqual(said.slice(-3, -1), ['waiting until each host that answered before the update answers again, for 3 minutes at most', 'updated the site from Konzilo 0.43.0, at aaaaaaaa, to Konzilo 0.43.1, at bbbbbbbb']);
});

test('marks an update with what it was asked, by which it is taken again', async () => {
  for (const [options, asked] of [[{}, []], [{ releaseOnly: true }, ['--release-only']], [{ repository: 'https://git.example.org/later.git' }, ['--repository', 'https://git.example.org/later.git']], [{ major: '0.44' }, ['--major', '0.44']]]) {
    const updating = standIn(options.major ? { remote: null, upstream: null, up: new Error('docker compose up failed (1)'), stop: new Error('the daemon is gone') } : { up: new Error('docker compose up failed (1)'), stop: new Error('the daemon is gone') });
    await updated(updating.server, options);
    assert.deepEqual(updating.marked?.asked, asked, JSON.stringify(options));
  }
});

test('takes the release alone where asked, the site\'s files left as they are, or where the site\'s folder has no repository to take them from', async () => {
  const alone = standIn();
  const { done } = await updated(alone.server, { releaseOnly: true });
  assert.deepEqual(done, { from: AT, to: AT, release: '0.43.1', updated: true });
  assert.ok(!alone.steps.includes('fetch') && !alone.steps.includes('forward'), alone.steps.join(' '));
  assert.deepEqual(alone.ups, [{ release: '0.43.1', recreate: false }], 'the files as they were, which no program reads again');
  const own = standIn({ remote: null, upstream: null });
  assert.deepEqual((await updated(own.server)).done, { from: AT, to: AT, release: '0.43.1', updated: true });
  assert.ok(!own.steps.includes('fetch'), own.steps.join(' '));
});

test('takes the site\'s files alone where the release in use is the newest of their major, and starts again what reads them', async () => {
  const { server, steps, ups } = standIn({ listed: ['0.43.0'] });
  const { said, done } = await updated(server);
  assert.deepEqual(done, { from: AT, to: NEW, release: '0.43.0', updated: true });
  assert.ok(!steps.some((one) => one.startsWith('take ') || one.startsWith('record ')), steps.join(' '));
  assert.deepEqual(ups, [{ release: '0.43.0', recreate: true }]);
  assert.equal(said.at(-2), 'updated the site from Konzilo 0.43.0, at aaaaaaaa, to Konzilo 0.43.0, at bbbbbbbb');
});

test('takes the newest release of a newer major the site\'s files now name, in the same update', async () => {
  const { server, steps } = standIn({ major: '0.44' });
  const { done } = await updated(server);
  assert.deepEqual(done, { from: AT, to: NEW, release: '0.44.0', updated: true });
  assert.ok(steps.includes('take 0.44.0'), steps.join(' '));
});

test('refuses files that name an older major than the release in use, a major with no release, or none, the site as it was, saying why', async () => {
  for (const [script, words] of [
    [{ inUse: '0.44.0', major: '0.43' }, /^the site's files at bbbbbbbb name 0\.43, older than 0\.44, the major of Konzilo 0\.44\.0, which the site runs: a server never goes back to an older release, so nothing is updated, and the site runs as it was$/],
    [{ major: '0.45' }, /^the release address \S+ lists no release of 0\.45, which the site's files at bbbbbbbb name as engines\.konzilo in package\.json, so nothing is updated$/],
    [{ major: null }, /^the site's files at bbbbbbbb name no major of Konzilo, as engines\.konzilo in package\.json, such as "1", or below 1\.0\.0 the minor, such as "0\.43", so nothing is updated$/],
    [{ major: '0.43.1' }, /^the site's files at bbbbbbbb name engines\.konzilo "0\.43\.1", which is no major, such as "1", or below 1\.0\.0 the minor, such as "0\.43", so nothing is updated$/],
  ]) {
    const { server, steps } = standIn(script);
    refused((await updated(server)).error, words);
    assert.ok(!steps.some((one) => ['take', 'backup', 'forward'].includes(one.split(' ')[0])), steps.join(' '));
  }
});

test('says that the site is up to date where neither its files nor the newest release of their major moved', async () => {
  const upToDate = standIn({ upstream: AT, inUse: '0.43.1' });
  const again = await updated(upToDate.server);
  assert.deepEqual(again.done, { from: AT, to: AT, release: '0.43.1', updated: false });
  assert.deepEqual(upToDate.steps, ['fetch', 'releases']);
  assert.ok(again.said.includes('the site is up to date, at aaaaaaaa, with Konzilo 0.43.1, the newest release of 0.43'), again.said.join('\n'));
  // Where the address no longer lists the release in use or anything newer of its major, the site
  // stays on it.
  const withdrawn = standIn({ upstream: AT, inUse: '0.43.2', listed: ['0.43.0', '0.43.1'] });
  assert.deepEqual((await updated(withdrawn.server)).done, { from: AT, to: AT, release: '0.43.2', updated: false });
});

test('changes nothing where it may not update the site, or the release address does not answer, or a release\'s file does not check', async () => {
  for (const [script, words] of [
    [{ server: false }, /holds no server\.env/],
    [{ changes: [' M package.json'] }, /changes Git tracks and no commit holds, .*: package\.json/],
    [{ upstream: null }, /follows no branch/],
    [{ contains: false }, /which its repository's branch does not hold/],
    [{ releases: new UpdateRefusal('the release address https://releases.example.org/ did not answer: connect ECONNREFUSED, so nothing is updated') }, /did not answer: connect ECONNREFUSED, so nothing is updated/],
    [{ take: new UpdateRefusal('konzilo-core-0.43.1.tgz does not match the bundle of its signature, so nothing is updated') }, /does not match the bundle of its signature/],
    [{ verify: new UpdateRefusal('the images\' signatures do not check') }, /signatures do not check/],
  ]) {
    const { server, steps } = standIn(script);
    refused((await updated(server)).error, words);
    assert.ok(!steps.includes('backup') && !steps.includes('forward') && !steps.some((one) => one.startsWith('record ')), steps.join(' '));
  }
});

test('takes a built-in site to a newer major by its owner\'s command, its files naming it in a commit of their own, and refuses where the site\'s files are its developer\'s', async () => {
  const { server, steps, ups } = standIn({ remote: null, upstream: null });
  const { said, done } = await updated(server, { major: '0.44' });
  assert.deepEqual(done, { from: AT, to: WRITTEN, release: '0.44.0', updated: true });
  // Tried with the commit it wrote, which the folder is brought to at the switch alone.
  assert.deepEqual(steps, ['releases', 'take 0.44.0', 'make room', 'room', 'verify', 'pull', 'write', 'data', 'answering', 'moves', 'try 0.44.0 with cccccccc', 'backup', 'hand-over', 'clear', 'mark', 'forward', 'up', 'untilAnswering', 'lost', 'record 0.44.0', 'unmark', 'forget']);
  assert.deepEqual(ups, [{ release: '0.44.0', recreate: true }]);
  assert.ok(said.includes('the site\'s package.json names 0.44 in a commit of its own, cccccccc'), said.join('\n'));
  // Where a built-in site's major is out of date, its update says how to take the newer one.
  const waiting = standIn({ remote: null, upstream: null });
  assert.ok((await updated(waiting.server)).said.includes('Konzilo 0.44.0, of a newer major, 0.44, is out: the site\'s files name 0.43, so it waits; take it, with its built-in templates, by: konzilo update --major 0.44'));
  for (const [script, major, words] of [
    [{}, '0.44', /^the site's files come from the repository https:\/\/git\.example\.org\/site\.git and its developer, who names the major they are made for, as engines\.konzilo in package\.json: konzilo update takes it from there$/],
    // An address set by hand is shown without a password in it, or over HTTP or HTTPS a name, which
    // may be a token.
    [{ remote: 'https://owner:s3cret@git.example.org/site.git' }, '0.44', /^the site's files come from the repository https:\/\/git\.example\.org\/site\.git and its developer/],
    [{ remote: 'https://t0ken@git.example.org/site.git' }, '0.44', /^the site's files come from the repository https:\/\/git\.example\.org\/site\.git and its developer/],
    [{ remote: 'ssh://git:s3cret@git.example.org/site.git' }, '0.44', /^the site's files come from the repository ssh:\/\/git@git\.example\.org\/site\.git and its developer/],
    [{ remote: null, upstream: null, ownTemplates: true }, '0.44', /^the site has templates of its own, whose developer names the major they are made for: name 0\.44 as engines\.konzilo in its package\.json, commit it, and run konzilo update$/],
    [{ remote: null, upstream: null, inUse: '0.44.0' }, '0.43', /^0\.43 is older than 0\.44, the major of Konzilo 0\.44\.0, which the site runs: a server never goes back to an older release, so nothing is updated, and the site runs as it was$/],
    [{ remote: null, upstream: null }, '0.45', /^the release address \S+ lists no release of 0\.45, so nothing is updated$/],
  ]) {
    const refusing = standIn(script);
    refused((await updated(refusing.server, { major })).error, words);
    assert.ok(!refusing.steps.includes('write') && !refusing.steps.includes('backup'), refusing.steps.join(' '));
  }
  // The major the site runs already is an ordinary update.
  const same = standIn({ remote: null, upstream: null });
  assert.deepEqual((await updated(same.server, { major: '0.43' })).done, { from: AT, to: AT, release: '0.43.1', updated: true });
});

test('takes the site\'s files from a repository named later, whatever the folder held, beside the folder\'s own until the update has passed, and leaves the folder\'s repository as it was where it does not go through', async () => {
  const later = 'https://git.example.org/later.git';
  const named = standIn({ remote: null, upstream: null, contains: false });
  const { said, done } = await updated(named.server, { repository: later });
  assert.deepEqual(done, { from: AT, to: NEW, release: '0.43.1', updated: true });
  assert.deepEqual(named.steps.slice(0, 4), [`name ${later}`, 'fetch named', 'remoteHead', 'releases']);
  assert.ok(named.steps.includes('reset') && !named.steps.includes('forward'), named.steps.join(' '));
  // The repository named becomes the folder's own once the new version has come up, and not before.
  assert.ok(named.steps.indexOf('follow') > named.steps.indexOf('untilAnswering'), named.steps.join(' '));
  assert.equal(named.remote, later);
  assert.ok(said.includes(`fetched the site's files, at bbbbbbbb, from ${later}`), said.join('\n'));
  assert.ok(said.indexOf(`the site's files come from ${later} from now on`) > said.findIndex((line) => line.startsWith('starting Konzilo')), said.join('\n'));
  // A fetch that fails, a refusal after it, and a new version that does not come up each leave the
  // folder's repository as it was, its address and its branch, and say nothing of it as the site's.
  const failing = standIn({ remote: null, upstream: null, fetch: new Error('git fetch failed (128): fatal: repository not found') });
  refused((await updated(failing.server, { repository: later })).error, /^cannot fetch the site's files from the repository --repository names, so nothing is updated: fatal: repository not found$/);
  assert.deepEqual([failing.remote, failing.named, failing.steps.at(-1)], [null, null, 'unname']);
  const older = standIn({ remote: 'https://git.example.org/site.git', inUse: '0.44.0', major: '0.43' });
  const refusing = await updated(older.server, { repository: later });
  refused(refusing.error, /older than 0\.44/);
  assert.deepEqual([older.remote, older.named, older.steps.at(-1)], ['https://git.example.org/site.git', null, 'unname']);
  assert.ok(!older.steps.includes('follow') && !refusing.said.some((line) => line.includes('from now on')), refusing.said.join('\n'));
  const down = standIn({ remote: null, upstream: null, up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }] });
  assert.ok((await updated(down.server, { repository: later })).error instanceof UpdateFailure);
  assert.deepEqual([down.remote, down.named], [null, null]);
  assert.ok(down.steps.indexOf('unname') > down.steps.indexOf('stop') && !down.steps.includes('follow'), down.steps.join(' '));
});

test('refuses a repository\'s address that holds a password, or over HTTP or HTTPS a name, which Git would keep where others read it, and shows none it is given', async () => {
  for (const address of ['https://owner:s3cret@git.example.org/site.git', 'https://owner@git.example.org/site.git', 'http://owner@git.example.org/site.git', 'ssh://git:s3cret@git.example.org/site.git']) {
    const { server, steps } = standIn({ remote: null, upstream: null });
    const { error, said } = await updated(server, { repository: address });
    refused(error, /^the repository's address holds a password, or over HTTP or HTTPS a name, which Git would keep in the site's folder, where other accounts on the server read it, and which the update would show: give the address without it, and let the server in by a deploy key over SSH, or by a credential helper, so nothing is updated$/);
    assert.deepEqual(steps, []);
    assert.ok(!said.some((line) => line.includes('s3cret')), said.join('\n'));
  }
  for (const address of ['git@git.example.org:owner/site.git', 'ssh://git@git.example.org/owner/site.git', 'https://git.example.org/site.git', '/srv/site.git']) {
    const { server } = standIn({ remote: null, upstream: null });
    assert.equal((await updated(server, { repository: address })).done?.updated, true, address);
  }
});

test('shows the fingerprint of each host key the account took for a repository named by SSH, to be checked', async () => {
  const { server } = standIn({ remote: null, upstream: null, hostKeys: ['SHA256:Q2xhaW1zIHRoZSBob3N0IGtleSBvZiBpdHMgb3du (ED25519)'] });
  const { said } = await updated(server, { repository: 'git@git.example.org:owner/site.git' });
  assert.ok(said.includes('the site repository\'s server has the key SHA256:Q2xhaW1zIHRoZSBob3N0IGtleSBvZiBpdHMgb3du (ED25519), the only key konzilo now trusts for it: check it against what its provider says'), said.join('\n'));
  // And where the fetch fails, as the first does before the repository lets the account's key in:
  // the key is taken by then, and the next fetch finds it known.
  const refusing = standIn({ remote: null, upstream: null, hostKeys: ['SHA256:Q2xhaW1zIHRoZSBob3N0IGtleSBvZiBpdHMgb3du (ED25519)'], fetch: new Error('git fetch failed (128): Permission denied (publickey).') });
  const failing = await updated(refusing.server, { repository: 'git@git.example.org:owner/site.git' });
  refused(failing.error, /Permission denied \(publickey\)/);
  assert.ok(failing.said.some((line) => line.startsWith('the site repository\'s server has the key SHA256:Q2xhaW1zIHRoZSBob3N0IGtleSBvZiBpdHMgb3du (ED25519)')), failing.said.join('\n'));
});

test('puts the commit and the folder\'s repository back where the site\'s files cannot be taken, saying Git\'s words', async () => {
  const { server, steps } = standIn({ forward: new Error('git merge failed (128): fatal: unable to write new index file') });
  refused((await updated(server)).error, /^the site's files at bbbbbbbb could not be taken, so the site runs as it was, Konzilo 0\.43\.0 at aaaaaaaa: fatal: unable to write new index file$/);
  assert.deepEqual(steps.slice(-4), ['forward', 'reset', 'unmark', 'forget']);
  const writing = standIn({ remote: null, upstream: null, write: new Error('git commit-tree failed (1): error: unable to write the commit') });
  refused((await updated(writing.server, { major: '0.44' })).error, /^the site's package\.json could not name 0\.44, so nothing is updated: error: unable to write the commit$/);
  assert.equal(writing.steps.at(-1), 'write', 'nothing of the site was moved');
});

// The archive an update takes where the site names no backup destination holds every secret of it.
test('lets the backup and the repository named go where the update cannot be marked as begun, the site as it was', async () => {
  const site = standIn({ remote: null, upstream: null, contains: false, mark: new Error('ENOSPC: no space left on device, write') });
  const { error } = await updated(site.server, { repository: 'https://git.example.org/site.git' });
  refused(error, /^the server's disk is full, so nothing is updated: ENOSPC: no space left on device, write$/);
  assert.equal(error.what, 'room');
  assert.deepEqual(site.steps.slice(-3), ['mark', 'unname', 'forget']);
  assert.deepEqual([site.named, site.remote], [null, null]);
  untouched(site.steps.filter((one) => one !== 'mark'));
});

const TAKEN = '2026-12-17T12:00:00Z';
const HOSTS = ['example.org', 'cms.example.org'];
const UPDATING = { at: TAKEN, from: AT, to: NEW, inUse: '0.43.0', version: '0.43.1', data: { forgejo: FORGEJO, service: 23 }, hosts: HOSTS, backup: { destination: 1, snapshot: 'f'.repeat(64) }, moved: true, repository: false };
// Starts `server` with `options`, as updated() updates it.
async function started(server, options = {}) {
  const said = [];
  try {
    return { said, done: await startSite(server, { ...options, log: (line) => said.push(line) }) };
  } catch (error) {
    return { said, error };
  }
}

test('says last what the site said of its key as it started, after a start and after an update', async () => {
  const ofKey = ['Forgejo could not be given a key of its own', 'The second factor of erik opens with no key'];
  const saidIn = (release) => ofKey.map((line) => `${line}, in ${release}`);
  assert.deepEqual((await started(standIn({ ofKey }).server)).said.slice(-2), saidIn('0.43.0'));
  assert.deepEqual((await updated(standIn({ ofKey }).server)).said.slice(-2), saidIn('0.43.1'));
  // One that finishes an update, or brings the version before back, starts the site too.
  assert.deepEqual((await started(standIn({ ofKey, updating: UPDATING, down: [] }).server)).said.slice(-2), saidIn('0.43.1'));
  assert.deepEqual((await started(standIn({ ofKey, updating: { ...UPDATING, failed: true } }).server)).said.slice(-2), saidIn('0.43.0'));
  // With nothing to take, the site was not started.
  assert.ok(!(await updated(standIn({ ofKey, upstream: AT, inUse: '0.43.1' }).server)).said.some((line) => line.includes('second factor')));
});

test('finishes an update begun on the server that was stopped before it had passed, but came up, so that what was saved since stays', async () => {
  const later = 'https://git.example.org/later.git';
  const came = { updating: { ...UPDATING, repository: true }, named: later, down: [], after: { forgejo: FORGEJO, service: 24 } };
  const starting = standIn(came);
  const { said, done } = await started(starting.server);
  assert.deepEqual(done, { release: '0.43.1' });
  // Asked as an update asks it: its containers, those that read the site's files since these
  // moved, and the hosts that answered before it. The site runs on, nothing stopped or started.
  assert.deepEqual(starting.steps, [`look at 0.43.1 since ${TAKEN}`, 'untilAnswering', 'record 0.43.1', 'follow', 'unmark', 'forget']);
  assert.deepEqual([starting.remote, starting.marked, starting.server.inUse()], [later, null, '0.43.1']);
  // What it waits for is said before it waits.
  assert.deepEqual(said, ['an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, did not finish: looking whether that version is up all the same, once no container of it is still starting, for 15 minutes at most', 'waiting until each host that answered before the update answers again, for 3 minutes at most', 'an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, was stopped before it had passed, but came up: every container of it is up, and each host that answered before the update answers again. The update is finished, and the site stays on it, with everything saved since']);
  // An update finishes it too, as the update it is, and takes nothing more that time.
  const updating = standIn({ ...came, updating: UPDATING });
  const finished = await updated(updating.server);
  assert.deepEqual(finished.done, { from: AT, to: NEW, release: '0.43.1', updated: true });
  assert.deepEqual(updating.steps, [`look at 0.43.1 since ${TAKEN}`, 'untilAnswering', 'record 0.43.1', 'unmark', 'forget']);
  assert.equal(finished.said.at(-1), 'konzilo update, run again, takes what has come out since');
  // Whose files alone were new, on the release in use, there is no release to record.
  const files = standIn({ ...came, updating: { ...UPDATING, version: '0.43.0' } });
  assert.deepEqual((await started(files.server)).done, { release: '0.43.0' });
  assert.ok(!files.steps.some((one) => one.startsWith('record ')), files.steps.join(' '));
});

test('brings the previous version back at the next start or update, where an update begun on the server did not finish, saying so', async () => {
  const resumed = 'an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, did not finish';
  const starting = standIn({ updating: UPDATING, after: { forgejo: FORGEJO, service: 24 } });
  const { said, done } = await started(starting.server, { replace: true });
  assert.deepEqual(done, { release: '0.43.0' });
  // Its release is recorded as one that did not come up, whatever stopped it.
  assert.deepEqual(starting.steps, [`look at 0.43.1 since ${TAKEN}`, 'verify', 'failed 0.43.1', 'stop', 'mark', 'data', 'reset', 'mark', 'restore', 'mark', 'up', 'unmark']);
  assert.deepEqual(starting.ups, [{ release: '0.43.0', recreate: true }]);
  assert.ok(said.includes(`${resumed}, and its new version is not up: editors has not started: bringing Konzilo 0.43.0, at aaaaaaaa, back`), said.join('\n'));
  assert.ok(said.includes('Konzilo 0.43.0, at aaaaaaaa, runs again, with the site as the backup taken before the update held it, since the service\'s data had moved forward, so that what was saved after it was taken, at 2026-12-17T12:00:00Z, is gone; the backup taken before the update is the snapshot ffffffff of backup destination 1'), said.join('\n'));
  // An update finds it too, brings the previous version back, and updates nothing this time; the
  // folder's repository as it was where the update had named one.
  const updating = standIn({ updating: { ...UPDATING, repository: true }, named: 'https://git.example.org/later.git' });
  const { error } = await updated(updating.server);
  assert.ok(error instanceof UpdateFailure && error.broughtBack, error?.stack);
  assert.equal(error.message, `${resumed}. Konzilo 0.43.0, at aaaaaaaa, runs again, with its data as it was, which had not moved forward; the backup taken before the update is the snapshot ffffffff of backup destination 1. Run konzilo update again to take Konzilo 0.43.1`);
  assert.deepEqual(updating.steps, [`look at 0.43.1 since ${TAKEN}`, 'verify', 'data', 'failed 0.43.1', 'stop', 'mark', 'data', 'mark', 'reset', 'unname', 'up', 'unmark']);
  assert.deepEqual([updating.remote, updating.named, updating.marked], ['https://git.example.org/site.git', null, null]);
});

test('brings the previous version back where nothing can be written down of it, as on a full disk, and says so', async () => {
  const full = new Error('ENOSPC: no space left on device, write');
  const { server, steps } = standIn({ up: new Error('docker compose up failed (1)'), failing: [{ service: 'editors', said: 'editors is unhealthy' }], full });
  const { said, error } = await updated(server);
  assert.ok(error instanceof UpdateFailure && error.broughtBack, error?.stack);
  assert.deepEqual(steps.slice(steps.indexOf('up')), ['up', 'failing', 'data', 'stop', 'data', 'reset', 'up', 'unmark']);
  assert.ok(said.includes('that Konzilo 0.43.1 did not come up on this site could not be recorded, so a later import or restore may take it again: ENOSPC: no space left on device, write'), said.join('\n'));
  // A later start does likewise, from the mark as it was.
  const resumed = standIn({ updating: UPDATING, full });
  const later = await started(resumed.server);
  assert.deepEqual(later.done, { release: '0.43.0' }, later.error?.stack);
});

test('refuses to bring the previous version back where that would lose what was saved since, changing nothing, says from when, and names the option that lets it go and the way to keep it', async () => {
  const moved = { updating: UPDATING, after: { forgejo: FORGEJO, service: 24 }, down: ['editors is unhealthy', 'preview has not started'] };
  const words = (command, asked = '', key = '') => [
    `an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, did not finish, and its new version is not up: editors is unhealthy; preview has not started. Nothing is changed. The service's data has moved forward, which Konzilo 0.43.0, the version before, cannot read, so bringing that back puts the backup taken before the update, at ${TAKEN}, in place of everything saved on the site after it.`,
    '',
    'To finish the update, and keep everything, put right what is not up, such as by konzilo compose start where a container has only stopped, and run:',
    `  ${command}${key}`,
    '',
    'To bring Konzilo 0.43.0 back, and let go of what was saved, run:',
    `  ${command}${key} --replace`,
    '',
    'To bring Konzilo 0.43.0 back, and keep what was saved for a later release, run in turn:',
    '  konzilo export --whole --unlocked /srv/konzilo/kept-20261217T120000Z.konzilo',
    `  konzilo start${key} --replace`,
    `  konzilo update${key}${asked}  # once a release after Konzilo 0.43.1 is out`,
    '  konzilo import --replace /srv/konzilo/kept-20261217T120000Z.konzilo',
    `  konzilo start${key}`,
    'The import then takes the place of what is saved on the site meanwhile. Then remove /srv/konzilo/kept-20261217T120000Z.konzilo, which holds every secret of the site.',
  ].join('\n');
  const starting = standIn(moved);
  const start = await started(starting.server);
  assert.ok(start.error instanceof UpdateRefusal, start.error?.stack);
  assert.equal(start.error.message, words('konzilo start'));
  // It asks, and reads how far forward the data is, by the images of the release in use, once their
  // signatures check, and does nothing more.
  assert.deepEqual(starting.steps, [`look at 0.43.1 since ${TAKEN}`, 'verify', 'data']);
  assert.equal(starting.marked, UPDATING);
  const updating = standIn(moved);
  const update = await updated(updating.server);
  assert.ok(update.error instanceof UpdateRefusal, update.error?.stack);
  assert.equal(update.error.message, words('konzilo update'));
  assert.deepEqual(updating.steps, [`look at 0.43.1 since ${TAKEN}`, 'verify', 'data']);
  // The update is taken again as it was asked.
  const major = await started(standIn({ ...moved, updating: { ...UPDATING, asked: ['--major', '0.44'] } }).server);
  assert.equal(major.error.message, words('konzilo start', ' --major 0.44'));
  // By the key the command was given, where it is another than the server's.
  const keyed = await started(Object.assign(standIn(moved).server, { ownKey: '/srv/konzilo/own key.pub' }));
  assert.equal(keyed.error.message, words('konzilo start', '', ' --key \'/srv/konzilo/own key.pub\''));
  // A host that answered before the update and does not now is as little up.
  const silent = await started(standIn({ ...moved, down: [], unanswered: ['cms.example.org did not answer: connect ECONNREFUSED 127.0.0.1:443'] }).server);
  assert.match(silent.error.message, /did not finish, and its new version is not up: cms\.example\.org did not answer: connect ECONNREFUSED 127\.0\.0\.1:443\. Nothing is changed\./);
  // With the option, the previous version comes back.
  assert.deepEqual((await started(standIn(moved).server, { replace: true })).done, { release: '0.43.0' });
  const back = await updated(standIn(moved).server, { replace: true });
  assert.ok(back.error instanceof UpdateFailure && back.error.broughtBack, back.error?.stack);
});

test('refuses likewise where the new version had failed and still runs, whatever is up now, but goes on where bringing the previous one back had stopped it, since when nothing is saved', async () => {
  const failed = { updating: { ...UPDATING, failed: true }, after: { forgejo: FORGEJO, service: 24 }, down: [] };
  const refusing = standIn(failed);
  const { error } = await started(refusing.server);
  assert.ok(error instanceof UpdateRefusal, error?.stack);
  assert.ok(error.message.startsWith(`Konzilo 0.43.1, at bbbbbbbb, did not come up on this server, and bringing the previous version back did not finish. Nothing is changed. The service's data has moved forward, which Konzilo 0.43.0, the version before, cannot read, so bringing that back puts the backup taken before the update, at ${TAKEN}, in place of everything saved on the site after it.\n\nTo bring Konzilo 0.43.0 back, and let go of what was saved, run:\n  konzilo start --replace\n\nTo bring Konzilo 0.43.0 back, and keep what was saved for a later release, run in turn:\n`), error.message);
  assert.doesNotMatch(error.message, /finish the update/, 'one that failed, which nothing finishes');
  assert.deepEqual(refusing.steps, ['verify', 'data']);
  const stopped = standIn({ ...failed, updating: { ...UPDATING, failed: true, stopped: true, web: WEB }, runs: false });
  assert.deepEqual((await started(stopped.server)).done, { release: '0.43.0' });
  assert.deepEqual(stopped.asked, [WEB]);
  assert.deepEqual(stopped.steps, ['verify', 'failed 0.43.1', 'stop', 'mark', 'data', 'reset', 'mark', 'restore', 'mark', 'up', 'unmark']);
  // Started again by hand since, it may hold what was saved.
  assert.ok((await started(standIn({ ...failed, updating: { ...UPDATING, failed: true, stopped: true } }).server)).error instanceof UpdateRefusal);
});

// Its containers, started again by a person, are the new version's, and were made after the files
// moved, so that nothing of them says that these have gone back since.
test('finishes no update whose files have been brought back, though a person got every container of its new version up again', async () => {
  const back = { updating: { ...UPDATING, stopped: true }, head: AT, contains: (ancestor, commit) => ancestor === commit || commit === LATER, down: [] };
  const still = standIn(back);
  assert.deepEqual((await started(still.server)).done, { release: '0.43.0' });
  assert.ok(!still.steps.includes('record 0.43.1'), still.steps.join(' '));
  const moved = standIn({ ...back, after: { forgejo: FORGEJO, service: 24 } });
  const { error } = await started(moved.server);
  assert.ok(error instanceof UpdateRefusal, error?.stack);
  assert.doesNotMatch(error.message, /finish the update/);
  // One whose files stand as the update took them, or after that, or never moved, is finished as any is.
  for (const script of [{ head: NEW }, { head: LATER }, { head: AT, updating: { ...UPDATING, to: AT, moved: false, stopped: true } }]) assert.deepEqual((await started(standIn({ ...back, ...script }).server)).done, { release: '0.43.1' });
});

test('refuses to bring the previous version back over files changed by hand, naming them, or over commits made since, before it changes anything', async () => {
  const opening = 'an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, did not finish. Bringing Konzilo 0.43.0, at aaaaaaaa, back would lose';
  const changed = standIn({ updating: UPDATING, head: NEW, changes: [' M .env', ' M src/pages/index.astro'] });
  const { error } = await started(changed.server);
  assert.ok(error instanceof UpdateRefusal, error?.stack);
  assert.equal(error.message, `${opening} what was changed by hand in the site's files since: .env, src/pages/index.astro. Nothing is changed. To set those changes aside, and go on, run:\n  git stash\n  konzilo start\nThe changes come back by git stash pop`);
  assert.deepEqual(changed.steps, [`look at 0.43.1 since ${TAKEN}`]);
  // With the option too, which lets go of what was saved, not of the site's files.
  const replacing = await updated(standIn({ updating: UPDATING, head: NEW, changes: [' M .env'] }).server, { replace: true });
  assert.ok(replacing.error instanceof UpdateRefusal, replacing.error?.stack);
  assert.match(replacing.error.message, /run:\n  git stash\n  konzilo update --replace\n/);
  const OWN = 'd'.repeat(40);
  const committed = standIn({ updating: UPDATING, head: OWN, contains: () => true });
  const refusing = await updated(committed.server);
  assert.ok(refusing.error instanceof UpdateRefusal, refusing.error?.stack);
  assert.equal(refusing.error.message, `${opening} the commits made in the site's folder since, up to dddddddd. Nothing is changed. To keep them on a branch of their own, and go on, run:\n  git branch <name>\n  git reset --hard ${NEW}\n  konzilo update`);
  assert.deepEqual(committed.steps, [`look at 0.43.1 since ${TAKEN}`]);
  // A commit on the previous version's own files, such as a repair after they were back, stays.
  const repaired = standIn({ updating: { ...UPDATING, failed: true }, head: OWN, contains: (ancestor) => ancestor === AT });
  assert.deepEqual((await started(repaired.server)).done, { release: '0.43.0' });
  assert.ok(!repaired.steps.includes('reset'), repaired.steps.join(' '));
  // An update that moved no file of the site's changes none as it is undone.
  const files = standIn({ updating: { ...UPDATING, to: AT, moved: false }, changes: [' M .env'] });
  assert.deepEqual((await started(files.server)).done, { release: '0.43.0' });
  assert.ok(!files.steps.includes('reset'), files.steps.join(' '));
});

test('finishes an update begun on the server that had passed before it stopped, the repository it named the folder\'s own', async () => {
  const later = 'https://git.example.org/later.git';
  const { server, steps } = standIn({ updating: { ...UPDATING, repository: true }, inUse: '0.43.1', named: later });
  const said = [];
  assert.deepEqual(await startSite(server, { log: (line) => said.push(line) }), { release: '0.43.1' });
  // The backup let go too, as an update that passes lets it go, an unlocked archive of the site
  // where it has no destination.
  assert.deepEqual(steps, ['follow', 'unmark', 'forget', 'verify', 'up']);
  assert.ok(said.includes('an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, had passed before it stopped: the site runs it'), said.join('\n'));
});

test('brings the previous commit and the previous release back together where the new version does not come up, with no backup taken in where no data moved, and says why', async () => {
  const { server, steps, ups } = standIn({ up: new Error('docker compose up failed (1): container site-editors-1 exited (1)'), failing: [{ service: 'editors', said: 'editors stopped with status 1: the service cannot start' }] });
  const { error } = await updated(server);
  assert.ok(error instanceof UpdateFailure);
  assert.equal(error.message, 'Konzilo 0.43.1, at bbbbbbbb, did not come up: editors stopped with status 1: the service cannot start. Konzilo 0.43.0, at aaaaaaaa, runs again, with its data as it was, which had not moved forward; the backup taken before the update is the snapshot ffffffff of backup destination 1');
  assert.ok(error.broughtBack, 'the previous version runs again');
  assert.deepEqual(steps, ['fetch', 'releases', 'take 0.43.1', 'make room', 'room', 'verify', 'pull', 'data', 'answering', 'moves', 'try 0.43.1 with bbbbbbbb', 'backup', 'hand-over', 'clear', 'mark', 'forward', 'up', 'failing', 'data', 'failed 0.43.1', 'mark', 'stop', 'mark', 'data', 'mark', 'reset', 'up', 'unmark']);
  assert.deepEqual(ups, [{ release: '0.43.1', recreate: true }, { release: '0.43.0', recreate: true }], 'the previous release, its programs reading the previous files');
  assert.equal(server.inUse(), '0.43.0', 'the release in use as it was');
});

test('says that a snapshot leaves out the release in use, and that the previous version, taken back from it, has none until a build makes one', async () => {
  const left = 'it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew';
  const backup = { destination: 1, snapshot: 'f'.repeat(64), said: [], withoutRelease: left };
  const moved = standIn({ moves: ['service'], backup, up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } });
  const { said, error } = await updated(moved.server);
  assert.ok(error instanceof UpdateFailure);
  assert.equal(error.message, 'Konzilo 0.43.1, at bbbbbbbb, did not come up: editors stopped with status 1. Konzilo 0.43.0, at aaaaaaaa, runs again, with the site as the backup taken before the update held it, since the service\'s data had moved forward, but with no release in use, which the backup left out, so that the site answers only once a build has made one; the backup taken before the update is the snapshot ffffffff of backup destination 1');
  const took = said.indexOf('took the snapshot ffffffff of backup destination 1');
  assert.deepEqual(said.slice(took, took + 2), ['took the snapshot ffffffff of backup destination 1', `the snapshot leaves out the release in use: ${left}`]);
  // Where it was not taken back, the release in use is as it was.
  const kept = standIn({ backup, up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }] });
  assert.match((await updated(kept.server)).error.message, /runs again, with its data as it was, which had not moved forward; the backup taken/);
});

// What an earlier mark says of it is no longer so, and a later start is to ask.
test('brings the previous version back where Docker does not say how the web server stands once the new version is stopped, says so, and marks nothing of it', async () => {
  const site = standIn({ updating: { ...UPDATING, failed: true, stopped: true, web: WEB }, runs: false, webStopped: new Error('docker compose ps failed (1): the daemon is gone'), after: { forgejo: FORGEJO, service: 24 }, restore: new Error('the destination did not answer') });
  const { said, error } = await started(site.server);
  assert.ok(error instanceof UpdateFailure && /back failed as it took the backup in again/.test(error.message), error?.stack);
  assert.ok(said.some((line) => line.startsWith('how the web server stands, now that it is stopped, could not be read, so where this is stopped too, a later start may ask about what was saved since the update: ')), said.join('\n'));
  assert.deepEqual([site.marked.stopped, site.marked.web], [true, null]);
});

test('takes the backup in again where the new version had moved Forgejo\'s or the service\'s data forward', async () => {
  const { server, steps } = standIn({ moves: ['service'], up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } });
  const { error } = await updated(server);
  assert.ok(error instanceof UpdateFailure && /runs again, with the site as the backup taken before the update held it, since the service's data had moved forward/.test(error.message), error.message);
  assert.deepEqual(steps.slice(-11), ['stop', 'mark', 'let go', 'mark', 'data', 'reset', 'mark', 'restore', 'mark', 'up', 'unmark']);
});

test('brings the previous version back where a host that answered before does not answer after', async () => {
  const { server, steps } = standIn({ unanswered: ['cms.example.org did not answer: connect ECONNREFUSED 127.0.0.1:443'] });
  const { error } = await updated(server);
  assert.ok(error instanceof UpdateFailure && /did not come up: cms\.example\.org did not answer/.test(error.message), error.message);
  assert.deepEqual(steps.slice(-11), ['untilAnswering', 'data', 'failed 0.43.1', 'mark', 'stop', 'mark', 'data', 'mark', 'reset', 'up', 'unmark']);
});

test('says so where the previous version does not come up again either, and names the backup', async () => {
  const { server } = standIn({ up: new Error('failed'), upAgain: new Error('docker compose up failed (1): container site-web-1 is unhealthy'), failing: [], backup: { file: '/srv/konzilo/updates/site-2026-12-17T12-00-00Z.konzilo' } });
  const { error } = await updated(server);
  assert.ok(error instanceof UpdateFailure && /did not come up again either: container site-web-1 is unhealthy\. The backup taken before the update is the archive \/srv\/konzilo\/updates\/site-2026-12-17T12-00-00Z\.konzilo\. Once that is put right/.test(error.message), error.message);
});

test('leaves the site as it was where the new images cannot be pulled', async () => {
  const { server, steps } = standIn({ pull: new Error('docker compose pull failed (1): manifest unknown') });
  refused((await updated(server)).error, /^the images of Konzilo 0\.43\.1 could not be pulled, so nothing is updated: manifest unknown$/);
  assert.deepEqual(steps, ['fetch', 'releases', 'take 0.43.1', 'make room', 'room', 'verify', 'pull']);
  assert.equal(server.inUse(), '0.43.0');
});

// Everything before the mark leaves the live site as it is.
const TOUCHES = ['mark', 'forward', 'reset', 'up', 'stop', 'restore', 'hold'];
const untouched = (steps) => assert.deepEqual(steps.filter((one) => TOUCHES.includes(one)), [], steps.join(' '));
const REFUSED = { post: { file: 'articles/one.md', title: 'One', address: '/one/' }, refusals: [{ reason: 'the headline is too long' }] };

test('leaves the live site as it is where the trial fails, records the release and the files with why, and lets the backup taken meanwhile go', async () => {
  const site = standIn({ build: new TrialFailure('articles/one.md, which the live site shows, is refused: the headline is too long', { worse: [REFUSED] }) });
  const { error } = await updated(site.server);
  assert.ok(error instanceof TrialFailure, error?.stack);
  assert.equal(error.message, 'Konzilo 0.43.1, at bbbbbbbb, failed its trial beside the live site, which is as it was, Konzilo 0.43.0 at aaaaaaaa: articles/one.md, which the live site shows, is refused: the headline is too long');
  assert.deepEqual(error.worse, [REFUSED]);
  untouched(site.steps);
  assert.deepEqual(site.steps.slice(-4), ['backup', 'clear', 'forget', 'failed 0.43.1']);
  assert.deepEqual(site.failures, [{ version: '0.43.1', files: NEW, by: 'trial', why: 'articles/one.md, which the live site shows, is refused: the headline is too long' }]);
  // A developer's change alone, and a repository named, which the folder does not follow then.
  const change = standIn({ listed: ['0.43.0'], build: new TrialFailure('the site could not be built') });
  assert.match((await updated(change.server, { repository: 'https://git.example.org/later.git' })).error.message, /^Konzilo 0\.43\.0, at bbbbbbbb, failed its trial/);
  untouched(change.steps);
  assert.deepEqual([change.named, change.failures[0].version, change.failures[0].files], [null, '0.43.0', NEW]);
});

test('tries nothing, and records nothing as failed, where the server has no room, before it pulls an image, or where no trial could be made, and names what stands in the way', async () => {
  const cramped = standIn({ cramped: { refused: 'the new version and its trial build take 6.2 GB of the server\'s disk, and 5.4 GB is free', what: 'room' } });
  const { error } = await updated(cramped.server);
  refused(error, /^the new version and its trial build take 6\.2 GB of the server's disk, and 5\.4 GB is free, so nothing is updated$/);
  assert.equal(error.what, 'room');
  assert.deepEqual(cramped.steps, ['fetch', 'releases', 'take 0.43.1', 'make room', 'room'], 'the images of releases no longer needed let go first, and none pulled');
  // Memory comes back by itself, and images a refused update pulled take up no room anew.
  assert.equal((await updated(standIn({ holds: true, cramped: { refused: 'the trial build takes 1.1 GB of the server\'s memory, and 0.9 GB is free', what: 'memory' } }).server)).error.what, 'memory');
  assert.equal((await updated(standIn({ pull: new Error('docker compose pull failed (1): write /var/lib/docker/tmp: no space left on device') }).server)).error.what, 'room');
  const offline = standIn({ build: new UpdateRefusal('the site\'s own packages could not be fetched, so nothing is updated', { what: 'packages' }) });
  assert.equal((await updated(offline.server)).error.what, 'packages');
  untouched(offline.steps);
  assert.deepEqual(offline.failures, []);
  const unbacked = standIn({ backup: new UpdateRefusal('no backup destination took the backup, so nothing is updated', { what: 'backup' }) });
  assert.equal((await updated(unbacked.server)).error.what, 'backup');
  untouched(unbacked.steps);
  assert.deepEqual([(await updated(standIn({ runs: false }).server)).error.what, (await updated(standIn({ changes: [' M site-description.json'] }).server)).error.what, (await updated(standIn({ fetch: new Error('git fetch failed (128): fatal: unable to access') }).server)).error.what], ['down', 'files', 'repository']);
});

test('claims the site\'s builds from before it holds the saves until the new version has built the site, or the one before is back, and lets it go before it takes the backup in again', async () => {
  const claimOf = async (script) => {
    const site = standIn(script);
    const { error, said } = await updated(site.server);
    assert.equal(site.claims.length, 1);
    const [{ from, to }] = site.claims;
    assert.ok(to !== null, 'and has ended');
    return { error, said, before: site.steps.slice(0, from), during: site.steps.slice(from, to), after: site.steps.slice(to) };
  };
  const plain = await claimOf({});
  assert.equal(plain.before.at(-1), 'clear');
  assert.deepEqual(plain.during, ['mark', 'forward', 'up', 'untilAnswering', 'lost', 'record 0.43.1', 'unmark', 'forget']);
  assert.match(plain.said.at(-1), /, wait for the builds \d+\.\d, switch /);
  const moving = await claimOf({ moves: ['service'] });
  assert.deepEqual([moving.before.at(-1), moving.during.slice(0, 3)], ['clear', ['hold', 'backup', 'forget']]);
  const down = { up: new Error('failed'), failing: [{ service: 'builder', said: 'builder is unhealthy' }] };
  const back = await claimOf(down);
  assert.ok(back.error instanceof UpdateFailure);
  assert.deepEqual(back.during.filter((one) => one === 'up').length, 2, 'whose first build waits for a purge too');
  // The volume its lock lies in is made anew then.
  const restored = await claimOf({ ...down, moves: ['service'], after: { forgejo: FORGEJO, service: 24 } });
  assert.deepEqual([restored.during.includes('restore'), restored.after[0]], [false, 'restore']);
  assert.equal((await claimOf({ moves: ['service'], backupAgain: new UpdateRefusal('no backup', { what: 'backup' }) })).error.message, 'no backup');
  assert.equal((await claimOf({ moves: ['service'], hold: new UpdateRefusal('not held', { what: 'trial' }) })).error.message, 'not held');
});

test('leaves the live site as it is, and records nothing as failed, where something holds the site\'s builds for as long as it waits, or it is stopped as it waits', async () => {
  for (const held of [new UpdateRefusal('the purge that runs has held the site\'s builds back for 30 minutes, so nothing is updated', { what: 'builds' }), new UpdateRefusal('the update was stopped by SIGINT, so nothing is updated')]) {
    const site = standIn({ held, moves: ['service'] });
    const { error, said } = await updated(site.server, { repository: 'https://git.example.org/later.git' });
    assert.equal(error, held);
    untouched(site.steps);
    assert.deepEqual([site.steps.slice(-2), site.failures, site.marked, site.named, site.snapshots.kept], [['unname', 'forget'], [], null, null, false]);
    assert.ok(said.includes('waiting for the purge that runs to end, for 30 minutes at the most'), said.join('\n'));
  }
});

test('holds the saves until the new version has been found to run where it moves the site\'s data, once a backup taken beside the trial has left little for the one taken then', async () => {
  const moving = standIn({ moves: ['forgejo', 'service'] });
  const { said, done } = await updated(moving.server);
  assert.equal(done.release, '0.43.1');
  assert.deepEqual(moving.steps.slice(moving.steps.indexOf('moves')), ['moves', 'try 0.43.1 with bbbbbbbb', 'backup', 'hand-over', 'clear', 'hold', 'backup', 'forget', 'mark', 'forward', 'up', 'untilAnswering', 'lost', 'record 0.43.1', 'unmark', 'forget', 'let go']);
  assert.deepEqual(moving.backups, [{ to: null, more: true }, { to: 1, more: false }], 'the second made after the first, at the destination that took it');
  const still = standIn();
  await updated(still.server);
  assert.deepEqual(still.backups, [{ to: null, more: false }], 'none kept for another where nothing moves');
  assert.match(said.at(-1), /saves held \d+\.\d/);
  assert.ok(said.includes('the new version moves Forgejo\'s and the service\'s data forward, so what people save waits until the update is done'), said.join('\n'));
  // Let go once the new version is stopped, when nobody can save any more, and before the backup is
  // taken in again, which makes the volume the hold lies in anew; and where the backup is not taken.
  const failing = standIn({ moves: ['service'], up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } });
  assert.ok((await updated(failing.server)).error instanceof UpdateFailure);
  assert.deepEqual(failing.steps.filter((one) => ['stop', 'let go', 'restore', 'up'].includes(one)), ['up', 'stop', 'let go', 'restore', 'up']);
  assert.equal(failing.marked, null);
  // Nothing saved before the hold is lost: it is the second backup that is taken in again, which
  // holds all of it (tests/backup-beyond.test.js), and nothing is saved while the hold stands.
  let taken = 0;
  const undone = standIn({ moves: ['service'], backup: () => ({ file: `/srv/konzilo/updates/${taken += 1}.konzilo` }), up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } });
  assert.ok((await updated(undone.server)).error instanceof UpdateFailure);
  assert.deepEqual(undone.restored, [{ file: '/srv/konzilo/updates/2.konzilo' }]);
  const unbacked = standIn({ moves: ['service'], backup: new UpdateRefusal('no backup', { what: 'backup' }) });
  assert.equal((await updated(unbacked.server)).error.message, 'no backup');
  assert.deepEqual(unbacked.steps.slice(-3), ['try 0.43.1 with bbbbbbbb', 'backup', 'clear'], 'found before anything is held');
  const again = standIn({ moves: ['service'], backupAgain: new UpdateRefusal('no backup', { what: 'backup' }) });
  assert.equal((await updated(again.server)).error.message, 'no backup');
  assert.deepEqual(again.steps.slice(-4), ['hold', 'backup', 'forget', 'let go']);
  // An archive, which lies on the server's own disk, goes once the next is written, which is made
  // after it.
  const archived = standIn({ moves: ['service'], backup: { file: '/srv/konzilo/updates/site.konzilo' } });
  assert.equal((await updated(archived.server)).done.release, '0.43.1');
  assert.deepEqual(archived.steps.slice(archived.steps.indexOf('hold'), archived.steps.indexOf('mark')), ['hold', 'backup', 'forget']);
  // A step that fails on the copy changes nothing.
  const broken = standIn({ moves: new TrialFailure('the step that brings the service\'s data forward failed on a copy of it: no such table: submission') });
  assert.match((await updated(broken.server)).error.message, /failed its trial .*: the step that brings the service's data forward failed on a copy of it: no such table: submission$/);
  untouched(broken.steps);
  assert.ok(!broken.steps.includes('backup'));
});

// What an editor has saved, or a visitor sent, never goes without a word: where the saves were not
// held all the while, the previous version cannot come back but by a person's word.
test('takes no backup in over what may have been saved since where the hold did not stand, but leaves the site as it stands and asks', async () => {
  const breaking = { moves: ['service'], up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } };
  // Before the switch nothing has changed, and the release is tried again.
  const early = standIn({ ...breaking, broken: 'hold' });
  const { error: refusal } = await updated(early.server);
  refused(refusal, /^what people save was not held all the while the site's data was to move, so nothing is updated$/);
  assert.equal(refusal.what, 'trial');
  assert.deepEqual(early.steps.slice(-5), ['hold', 'backup', 'forget', 'forget', 'let go'], 'both backups let go');
  assert.deepEqual(early.failures, []);
  // After it, the site stays on what runs of the new version, and the ways on are said.
  const late = standIn({ ...breaking, broken: 'up' });
  const { error } = await updated(late.server);
  assert.ok(error instanceof UpdateFailure && !error.broughtBack, error?.stack);
  assert.ok(error.message.startsWith('Konzilo 0.43.1, at bbbbbbbb, did not come up: editors stopped with status 1. The site is left as it stands. The service\'s data has moved forward, which Konzilo 0.43.0, the version before, cannot read, so bringing that back puts the backup taken before the update, at '), error.message);
  assert.match(error.message, /in place of everything saved on the site after it\. People may have saved on the site since: what they save was not held all the while\./);
  assert.match(error.message, /\n {2}konzilo update --replace\n/);
  assert.match(error.message, /\n {2}konzilo export --whole --unlocked /);
  assert.deepEqual(late.steps.slice(-4), ['up', 'failing', 'data', 'let go'], late.steps.join(' '));
  assert.ok(late.marked && !late.marked.failed && late.failures.length === 0, 'so that the next command finishes it where it comes up all the same');
  // Where it broke as the new version was stopped, a start would find nothing saved since then: the
  // mark holds that there may be, until a person has said that it may go.
  const last = standIn({ ...breaking, broken: 'stop' });
  const { error: stopped } = await updated(last.server);
  assert.ok(stopped instanceof UpdateFailure && !stopped.broughtBack && /The new version is stopped, and nothing else is changed\. The service's data has moved forward/.test(stopped.message), stopped?.stack);
  assert.ok(!last.steps.includes('restore') && !last.steps.includes('reset'));
  assert.equal(last.marked.unheld, true);
  const next = { updating: last.marked, runs: false, after: { forgejo: FORGEJO, service: 24 } };
  refused((await started(standIn(next).server)).error, /People may have saved on the site since: what they save was not held all the while/);
  const told = standIn({ ...next, restore: new Error('the destination did not answer') });
  assert.ok((await started(told.server, { replace: true })).error instanceof UpdateFailure);
  assert.deepEqual([told.marked.unheld, told.marked.backIn], [false, { moved: ['service'], done: false }]);
  // The server restarted meanwhile: the restore it was at leaves a mark of its own, and the pair is
  // gone on with, not asked about again.
  const pair = standIn({ ...next, updating: told.marked, unfinished: '/srv/konzilo/restore-unfinished' });
  assert.deepEqual((await started(pair.server)).done, { release: '0.43.0' });
  // Where it was said beforehand that it may go, or where no data moved after all, the previous
  // version comes back.
  assert.ok((await updated(standIn({ ...breaking, broken: 'up' }).server, { replace: true })).error.broughtBack);
  assert.ok((await updated(standIn({ ...breaking, broken: 'up', after: undefined }).server)).error.broughtBack);
  // Data the trial did not find to move, which nothing was held for, is asked about too.
  const unforeseen = standIn({ ...breaking, moves: [] });
  assert.match((await updated(unforeseen.server)).error.message, /The site is left as it stands\. The service's data has moved forward/);
  assert.ok(!unforeseen.steps.includes('stop'));
});

// Whether data moved that nothing was held for can only be read, and a version that starts slowly may
// move it at any time until it is stopped.
test('takes no backup in unasked where whether the data moved cannot be read, or where it moved as the new version was stopped', async () => {
  const failing = { up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }] };
  const moved = { forgejo: FORGEJO, service: 24 };
  const unread = standIn({ ...failing, after: moved, dataAgain: new Error('docker compose run failed (1): Cannot connect to the Docker daemon') });
  const { error } = await updated(unread.server);
  assert.ok(error instanceof UpdateFailure && !error.broughtBack, error?.stack);
  assert.match(error.message, /did not come up: editors stopped with status 1\. The site is left as it stands\. How far forward Forgejo's and the service's data has moved could not be read: Cannot connect to the Docker daemon\./);
  assert.ok(!unread.steps.includes('stop') && unread.marked && !unread.marked.failed, unread.steps.join(' '));
  // Moved only once it was looked at: by an update, and by the start that comes upon one.
  const late = { ...failing };
  late.stop = () => Object.assign(late, { after: moved, runs: false });
  const slow = standIn(late);
  const { error: asked } = await updated(slow.server);
  assert.ok(asked instanceof UpdateFailure && !asked.broughtBack, asked?.stack);
  assert.match(asked.message, /The new version is stopped, and nothing else is changed\. The service's data has moved forward, .* People may have saved on the site since: what they save was not held all the while\..*\n {2}konzilo update --replace\n/s);
  assert.deepEqual([slow.marked.stopped, slow.marked.unheld, slow.steps.includes('restore'), slow.steps.includes('reset')], [true, true, false, false]);
  const begun = { updating: UPDATING };
  begun.stop = () => Object.assign(begun, { after: moved, runs: false });
  const later = standIn(begun);
  const { error: unstarted } = await started(later.server);
  assert.ok(unstarted instanceof UpdateFailure && !unstarted.broughtBack && !later.steps.includes('restore'), unstarted?.stack ?? later.steps.join(' '));
  assert.match(unstarted.message, /The new version is stopped, and nothing else is changed\. The service's data has moved forward, .*\n {2}konzilo start --replace\n/s);
  // The person's word is asked for once.
  begun.stop = null;
  assert.ok((await started(standIn({ ...begun, updating: later.marked, runs: false }).server, { replace: true })).done);
});

// A kill, or a full disk, between two marks would leave the first alone.
test('marks a new version as stopped only with whether what people saved until then was held', async () => {
  const breaking = { moves: ['service'], up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } };
  for (const broken of [undefined, 'stop']) {
    const site = standIn({ ...breaking, broken });
    const marks = [];
    const { markUpdate } = site.server;
    site.server.markUpdate = (state) => {
      marks.push(state);
      markUpdate(state);
    };
    const { error } = await updated(site.server);
    assert.equal(error.broughtBack, broken === undefined, error.stack);
    const stopped = marks.filter((state) => state.stopped);
    assert.equal(stopped[0].unheld, true, 'before the hold has answered');
    assert.equal(stopped.at(-1).unheld, broken !== undefined, 'once it has');
  }
});

// As a site whose design has never built stands: its builder ends, and everything else runs.
test('takes the version before for back where nothing is down but what was before the update, says so, and takes the next release', async () => {
  const skipped = { skipped: true, worse: [], proven: null, made: null, times: {} };
  const gone = { service: 'builder', said: 'builder stopped with status 1: The first build made no site' };
  const never = { wasDown: ['builder'], build: skipped, up: new Error('failed'), upAgain: new Error('failed'), failing: [gone], down: ['builder stopped with status 1'] };
  const first = standIn(never);
  const { error } = await updated(first.server);
  assert.ok(error instanceof UpdateFailure && error.broughtBack, error?.stack);
  assert.match(error.message, /\. Konzilo 0\.43\.0, at aaaaaaaa, runs again but for what was down before the update and still is \(builder stopped with status 1\), with its data as it was, which had not moved forward; the backup taken before the update is /);
  assert.deepEqual([first.marked, first.failures.map(({ version }) => version)], [null, ['0.43.1']]);
  const mended = standIn({ wasDown: ['builder'], build: skipped, listed: ['0.43.0', '0.43.1', '0.43.2'], failed: ['0.43.1'] });
  assert.equal((await updated(mended.server)).done.release, '0.43.2');
  // The start or the update that comes upon the mark of one that was stopped knows it too.
  for (const [run, options] of [[started], [updated], [started, { replace: true }]]) {
    const later = standIn({ ...never, updating: { ...UPDATING, failed: true, down: ['builder'] }, runs: false });
    const { error: ended } = await run(later.server, options);
    assert.ok(ended === undefined || ended.broughtBack, ended?.stack);
    assert.equal(later.marked, null);
  }
  // Anything more that is down is no site that is back, and neither is one where nothing says what is.
  for (const more of [{ down: ['builder stopped with status 1', 'editors is unhealthy'] }, { wasDown: [] }, { wasDown: ['editors'] }]) {
    const worse = standIn({ ...never, ...more });
    const { error: down } = await updated(worse.server);
    assert.ok(down instanceof UpdateFailure && !down.broughtBack && /did not come up again either/.test(down.message), down?.stack);
    assert.ok(worse.marked);
  }
  const unseen = standIn(never);
  unseen.server.notUp = async () => { throw new Error('docker compose config failed (1): x'); };
  assert.equal((await updated(unseen.server)).error.broughtBack, false);
});

// By the exit status a person, or a program, tells an update that changed nothing from one that did.
test('says what runs where a fault that is no full disk ends an update past its switch, and calls it no refusal', async () => {
  const fault = (words) => Object.assign(new Error(words), { code: words.split(':')[0] });
  for (const [step, words] of [['record', 'EROFS: read-only file system, open'], ['unmarkUpdate', 'EACCES: permission denied, unlink']]) {
    const site = standIn({ down: [] });
    const work = site.server[step];
    site.server[step] = () => { throw fault(words); };
    const { said, error } = await updated(site.server);
    assert.ok(error instanceof UpdateFailure && !error.broughtBack && error.what === 'unfinished', error?.stack);
    assert.equal(error.message, `the update to Konzilo 0.43.1, at bbbbbbbb, did not finish: ${words}. Konzilo 0.43.1 runs on the site. Once that is put right, konzilo start goes on from the mark the update left, /srv/konzilo/update-unfinished`);
    assert.match(said.at(-1), /^Error: .*\n {4}at /, 'where it came from is not lost');
    // The next command finishes it.
    site.server[step] = work;
    assert.equal((await started(site.server)).error, undefined, step);
    assert.deepEqual([site.marked, site.steps.includes('stop'), site.steps.includes('record 0.43.1')], [null, false, true], step);
  }
  // Before the switch nothing has changed, and the fault is told as the one it is.
  const early = standIn();
  early.server.dataVersions = () => { throw fault('EROFS: read-only file system, open'); };
  const { error: plain } = await updated(early.server);
  assert.ok(!(plain instanceof UpdateFailure) && plain.code === 'EROFS' && early.marked === null, plain?.stack);
});

test('lets go of the archive an earlier update left at each start and update, and goes on where it cannot, saying so', async () => {
  for (const run of [started, updated]) {
    const left = { leftArchive: 'www.konzilo' };
    await run(standIn(left).server);
    assert.equal(left.leftArchive, null);
    const { said, error } = await run(standIn({ leftArchive: new Error('EPERM: operation not permitted, unlink') }).server);
    assert.equal(error, undefined);
    assert.ok(said.includes('the archive of the site an update that was stopped left could not be removed, and holds every secret of the site: EPERM: operation not permitted, unlink'), said.join('\n'));
  }
});

test('keeps an update that passed where what only saves time, or only looks, fails, and says so', async () => {
  const site = standIn({ 'hand-over': new Error('ENOSPC: no space left on device, write'), lost: new Error('docker compose run failed (125): no such network'), forget: new Error('EPERM: operation not permitted, unlink') });
  const { said, done } = await updated(site.server);
  assert.equal(done?.release, '0.43.1', said.join('\n'));
  assert.ok(site.steps.includes('record 0.43.1') && site.steps.includes('unmark'));
  assert.ok(said.includes('the pages the trial built could not be handed to the live builder, whose first build makes them again: ENOSPC: no space left on device, write'), said.join('\n'));
  assert.ok(said.includes('whether the first build lost a post could not be looked at, so the new version stays: no such network'), said.join('\n'));
  assert.ok(said.some((line) => /^the backup taken before the update, the snapshot ffffffff of backup destination 1, could not be let go of: EPERM/.test(line)), said.join('\n'));
  const resumed = standIn({ updating: { ...UPDATING, proven: PROVEN }, down: [], lost: new Error('docker compose run failed (125): no such network') });
  assert.deepEqual((await started(resumed.server)).done, { release: '0.43.1' });
});

test('records files that failed as they were switched to by their start, at the release in use', async () => {
  const change = standIn({ listed: ['0.43.0'], up: new Error('failed'), failing: [{ service: 'web', said: 'web is unhealthy' }] });
  assert.ok((await updated(change.server)).error.broughtBack);
  assert.deepEqual(change.failures, [{ version: '0.43.0', files: NEW, by: 'start', why: 'web is unhealthy' }]);
});

test('starts the site whatever a stopped update\'s trial left, and takes no update while it is there', async () => {
  const left = new Error('docker volume rm failed (1): volume is in use');
  const starting = standIn({ left });
  const { said, done } = await started(starting.server);
  assert.deepEqual(done, { release: '0.43.0' });
  assert.ok(said.some((line) => /^what the trial of an update that was stopped left could not be removed, .*: volume is in use$/.test(line)), said.join('\n'));
  const updating = standIn({ left });
  const { error } = await updated(updating.server);
  assert.ok(error instanceof UpdateRefusal && /left could not be removed, so nothing is updated: volume is in use$/.test(error.message), error?.message);
  assert.equal(error.what, 'trial', 'which the timer meets at each tick, and tells of once');
  assert.deepEqual(updating.steps, []);
});

test('brings the previous version back where the first build by the new one loses a post its trial proved, a stopped update\'s too', async () => {
  const lost = ['articles/one.md is refused: the headline is too long'];
  const losing = standIn({ lost });
  const { error } = await updated(losing.server);
  assert.ok(error instanceof UpdateFailure && error.message.startsWith('Konzilo 0.43.1, at bbbbbbbb, did not come up: articles/one.md is refused: the headline is too long. Konzilo 0.43.0, at aaaaaaaa, runs again'), error?.message);
  assert.deepEqual(losing.steps.slice(losing.steps.indexOf('lost'), losing.steps.indexOf('stop')), ['lost', 'data', 'failed 0.43.1', 'mark']);
  const left = { ...UPDATING, proven: PROVEN };
  const resumed = standIn({ updating: left, down: [], lost });
  assert.deepEqual((await started(resumed.server)).done, { release: '0.43.0' });
  const whole = standIn({ updating: left, down: [] });
  assert.deepEqual((await started(whole.server)).done, { release: '0.43.1' });
});

test('starts a site once the signatures of the images of the release in use check, and refuses a release whose files name none', async () => {
  const { server, steps } = standIn();
  assert.deepEqual(await startSite(server), { release: '0.43.0' });
  assert.deepEqual(steps, ['verify', 'up']);
  await assert.rejects(startSite({ ...server, composeFiles: () => ['', ''] }), /^UpdateRefusal: the release at \/store\/releases\/0\.43\.0\/core names no image of the core's that a server pulls/);
  const failing = standIn({ up: new Error('docker compose up failed (1): dependency failed to start'), failing: [{ service: 'sources', said: 'sources is unhealthy: EACCES' }] });
  await assert.rejects(startSite(failing.server), (error) => error instanceof UpdateRefusal && error.message === 'the site did not start: sources is unhealthy: EACCES\n\nOnce that is put right, run:\n  konzilo start');
});

test('leaves the mark where a step of bringing the previous version back fails, names it, and says the commands that finish it by hand', async () => {
  const snapshot = 'f'.repeat(64);
  const again = 'Once that is put right, konzilo start tries again from the mark the update left, /srv/konzilo/update-unfinished. Or finish it by hand, as konzilo in the site\'s folder: ';
  const failing = async (script) => {
    const site = standIn({ moves: ['service'], up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], ...script });
    const { error } = await updated(site.server);
    assert.ok(error instanceof UpdateFailure && !error.broughtBack, error?.stack);
    assert.ok(!site.steps.includes('unmark') && site.marked !== null, `the mark stays: ${site.steps.join(' ')}`);
    return { said: error.message, steps: site.steps, marked: site.marked };
  };
  const { said, steps, marked } = await failing({ after: { forgejo: FORGEJO, service: 24 }, restore: new Error('restic failed (1): unable to open the repository at sftp:backup@example.net:/site') });
  assert.equal(said, `Konzilo 0.43.1, at bbbbbbbb, did not come up: editors stopped with status 1; and bringing Konzilo 0.43.0, at aaaaaaaa, back failed as it took the backup in again: restic failed (1): unable to open the repository at sftp:backup@example.net:/site. ${again}konzilo restore --replace --destination 1 ${snapshot}, then konzilo start`);
  assert.deepEqual(steps.slice(-4), ['data', 'reset', 'mark', 'restore'], 'nothing started after the failed restore');
  assert.deepEqual(marked.backIn, { moved: ['service'], done: false }, 'marked as half taken in');
  // A step before it, each with what is left to do, the new version stopped by the release in use,
  // the previous one, which Konzilo's command runs.
  const ends = ({ said: words }, step, commands) => assert.ok(words.endsWith(`back failed as it ${step}. ${again}${commands}`), words);
  ends(await failing({ stop: new Error('docker compose stop failed (1): Cannot connect to the Docker daemon') }), 'stopped the new version: Cannot connect to the Docker daemon', `konzilo compose stop, then git reset --hard ${AT}, then konzilo restore --replace --destination 1 ${snapshot}, then konzilo start`);
  ends(await failing({ dataAgain: new Error('docker run --rm failed (1): no space left on device') }), 'read how far forward Forgejo\'s and the service\'s data had moved: no space left on device', `git reset --hard ${AT}, then konzilo restore --replace --destination 1 ${snapshot}, then konzilo start`);
  ends(await failing({ backup: { file: '/srv/konzilo/updates/site.konzilo' }, after: { forgejo: FORGEJO, service: 24 }, restore: new Error('the archive cannot be read') }), 'took the backup in again: the archive cannot be read', 'konzilo import --replace /srv/konzilo/updates/site.konzilo, then konzilo start');
  // The previous version that does not come up again either.
  assert.match((await failing({ failing: [], upAgain: new Error('docker compose up failed (1): container site-web-1 is unhealthy') })).said, /did not come up again either: container site-web-1 is unhealthy\. The backup taken before the update is the snapshot ffffffff of backup destination 1\. Once that is put right, run konzilo start, as konzilo in the site's folder, which tries again from the mark the update left, \/srv\/konzilo\/update-unfinished$/);
});

test('tries again at the next start to bring the previous version back, from the step that failed, a backup half taken in taken in whole, whatever the data then says', async () => {
  const opening = 'Konzilo 0.43.1, at bbbbbbbb, did not come up on this server, and bringing the previous version back did not finish';
  const half = { ...UPDATING, failed: true, stopped: true, backIn: { moved: ['service'], done: false } };
  // The restore it left, marked as unfinished too, is this one's; it left the site stopped.
  const { server, steps } = standIn({ updating: half, runs: false, unfinished: '/srv/konzilo/restore-unfinished', after: { forgejo: null, service: null } });
  const said = [];
  assert.deepEqual(await startSite(server, { log: (line) => said.push(line) }), { release: '0.43.0' });
  assert.deepEqual(steps, ['verify', 'failed 0.43.1', 'stop', 'mark', 'reset', 'mark', 'restore', 'mark', 'up', 'unmark']);
  assert.ok(said.includes(`${opening}: bringing Konzilo 0.43.0, at aaaaaaaa, back`), said.join('\n'));
  // How the web server stands is marked anew each time, since what was saved before was let go of.
  const again = standIn({ updating: { ...half, web: [{ id: 'web-0', startedAt: TAKEN }] }, restore: new Error('the destination did not answer') });
  assert.ok((await started(again.server, { replace: true })).error instanceof UpdateFailure);
  assert.deepEqual(again.marked, { ...half, web: WEB, unheld: false });
  // One whose backup was taken in, and which then did not come up, is only started.
  const whole = standIn({ updating: { ...half, backIn: { moved: ['service'], done: true } } });
  assert.deepEqual(await startSite(whole.server), { release: '0.43.0' });
  assert.deepEqual(whole.steps, ['verify', 'failed 0.43.1', 'stop', 'mark', 'reset', 'up', 'unmark']);
  // An update brings it back too, and says that the version did not come up, not to take it again.
  const { error } = await updated(standIn({ updating: half, runs: false }).server);
  assert.ok(error instanceof UpdateFailure && error.broughtBack, error?.stack);
  assert.ok(error.message.startsWith(`${opening}. Konzilo 0.43.0, at aaaaaaaa, runs again, `), error.message);
  assert.match(error.message, /\. konzilo update tries Konzilo 0\.43\.1 again, unless a newer release of its major is out by then$/);
  // A restore begun by hand after it that did not finish refuses the start, as any does.
  await assert.rejects(startSite(standIn({ updating: { ...half, backIn: { moved: ['service'], done: true } }, unfinished: '/srv/konzilo/restore-unfinished' }).server), UpdateRefusal);
});

// A launcher of an earlier release, which the install line alone renews, removes a release of a major
// no site runs an hour after it was taken, whatever an update's mark says.
test('takes the release of a stopped update again where the store no longer holds it, before it asks whether it is up, and changes nothing where its address does not answer', async () => {
  const held = standIn({ updating: UPDATING, gone: true, down: [], after: { forgejo: FORGEJO, service: 24 } });
  assert.deepEqual((await started(held.server)).done, { release: '0.43.1' });
  assert.deepEqual(held.steps.slice(0, 2), ['take 0.43.1 again', `look at 0.43.1 since ${TAKEN}`]);
  const silent = standIn({ updating: UPDATING, gone: new UpdateRefusal('the release address http://127.0.0.1:9/releases did not answer: connect ECONNREFUSED 127.0.0.1:9') });
  const { error } = await started(silent.server);
  assert.ok(error instanceof UpdateRefusal, error?.stack);
  assert.equal(error.message, 'an update to Konzilo 0.43.1, at bbbbbbbb, begun on this server, did not finish. Whether that version is up cannot be told without its files, which the release store no longer holds, and they could not be taken again: the release address http://127.0.0.1:9/releases did not answer: connect ECONNREFUSED 127.0.0.1:9. Nothing is changed. Once that is put right, run konzilo start again');
  assert.deepEqual([silent.steps, silent.marked], [['take 0.43.1 again'], UPDATING]);
  // A person who lets go of what was saved since needs no answer of it; and one the address lists no
  // more cannot be stayed on.
  assert.deepEqual((await started(standIn({ updating: UPDATING, gone: new UpdateRefusal('no answer') }).server, { replace: true })).done, { release: '0.43.0' });
  const unlisted = standIn({ updating: UPDATING, gone: 'unlisted', after: { forgejo: FORGEJO, service: 24 } });
  const { message } = (await started(unlisted.server)).error;
  assert.match(message, /neither the release store nor the release address holds its files any longer/);
  // So the refusal gives no way to finish it, but both others.
  assert.doesNotMatch(message, /To finish the update/);
  assert.match(message, /\n\nTo bring Konzilo 0\.43\.0 back, and let go .*\n.*\n\nTo bring Konzilo 0\.43\.0 back, and keep /);
  assert.deepEqual(unlisted.steps, ['take 0.43.1 again', 'verify', 'data']);
});

// Such as where the backup's destination did not answer, before the restore changed anything, and a
// person got the site up again meanwhile, by konzilo compose start.
test('refuses to take a backup it had begun to take in again over a site that runs since, asking nothing of its data, which may be half replaced', async () => {
  const half = { ...UPDATING, failed: true, stopped: true, backIn: { moved: ['service'], done: false } };
  const running = standIn({ updating: half, unfinished: '/srv/konzilo/restore-unfinished' });
  const { error } = await started(running.server);
  assert.ok(error instanceof UpdateRefusal, error?.stack);
  assert.ok(error.message.startsWith(`Konzilo 0.43.1, at bbbbbbbb, did not come up on this server, and bringing the previous version back did not finish. Nothing is changed. The backup taken before the update, at ${TAKEN}, was being taken in again when that stopped. People may have saved on the site since: it runs now. Bringing Konzilo 0.43.0, the version before, back puts that backup in place of everything on the site.\n\nTo bring Konzilo 0.43.0 back, and let go of what was saved, run:\n  konzilo start --replace\n\nTo bring Konzilo 0.43.0 back, and keep what was saved for a later release, run in turn:\n  konzilo export `), error.message);
  assert.deepEqual(running.steps, ['verify']);
  assert.equal(running.marked, half);
  // A person's word takes it in, whole.
  const told = standIn({ updating: half, unfinished: '/srv/konzilo/restore-unfinished' });
  assert.deepEqual((await started(told.server, { replace: true })).done, { release: '0.43.0' });
  assert.ok(told.steps.includes('restore'), told.steps.join(' '));
});

test('says why people may have saved since the new version was stopped, or why that cannot be told, wherever it refuses to take the backup in over it', async () => {
  const removed = { told: false, why: 'the container of its web server has been removed' };
  const has = { told: true, why: 'it has run since the new version was stopped' };
  const stopped = { ...UPDATING, failed: true, stopped: true, web: WEB };
  const moved = { after: { forgejo: FORGEJO, service: 24 } };
  const unread = { dataAgain: new Error('docker run --rm failed (1): Cannot connect to the Docker daemon') };
  const half = { updating: { ...stopped, backIn: { moved: ['service'], done: false } }, unfinished: '/srv/konzilo/restore-unfinished' };
  for (const [name, script] of Object.entries({ moved: { updating: stopped, ...moved }, unread: { updating: stopped, ...unread }, half })) {
    const said = async (opened) => {
      const { error } = await started(standIn({ ...script, opened }).server);
      assert.ok(error instanceof UpdateRefusal, error?.stack);
      return error.message.split('\n\n')[0];
    };
    assert.match(await said(removed), / Whether people have saved on the site since cannot be told: the container of its web server has been removed\./, name);
    assert.match(await said(has), / People may have saved on the site since: it has run since the new version was stopped\./, name);
  }
  // Nothing of it where the new version was never stopped: the site ran all along.
  const { error } = await started(standIn({ updating: { ...UPDATING, failed: true }, ...moved }).server);
  assert.doesNotMatch(error.message, /People may have|people have saved/);
});

test('records a release that did not come up, which an update tries again, saying so, and the release in use with the files alone that did not come up with it', async () => {
  const failing = { up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }] };
  const { server, steps, failures } = standIn(failing);
  await updated(server);
  assert.ok(steps.indexOf('failed 0.43.1') < steps.indexOf('stop'), 'before the previous version is brought back, which may fail');
  assert.deepEqual(failures, [{ version: '0.43.1', files: NEW, by: 'start', why: 'editors stopped with status 1' }]);
  const files = standIn({ ...failing, listed: ['0.43.0'] });
  await updated(files.server);
  assert.deepEqual(files.failures, [{ version: '0.43.0', files: NEW, by: 'start', why: 'editors stopped with status 1' }], 'so that other files are taken');
  const again = await updated(standIn({ failed: ['0.43.1'] }).server);
  assert.equal(again.done?.release, '0.43.1');
  assert.ok(again.said.includes('Konzilo 0.43.1 failed on this site before: trying it again, as konzilo update asks'), again.said.join('\n'));
});

test('says which hosts it does not check after the update, since they did not answer before it, and that it checks none where none did', async () => {
  const said = async (answered) => (await updated(standIn({ answered }).server)).said;
  assert.ok((await said([])).includes('no host of the site answered over HTTPS before the update, such as where its names do not lead to this server yet, so none is checked after it: the update goes by the containers\' health checks alone'));
  assert.ok((await said(['example.org'])).includes('cms.example.org, git.cms.example.org and preview.cms.example.org did not answer over HTTPS before the update, so they are not checked after it'));
  assert.ok(!(await said(['example.org', 'cms.example.org', 'git.cms.example.org', 'preview.cms.example.org'])).some((line) => /not checked|none is checked/.test(line)));
});

// A server's site in a folder of the test's own, by serverOf(), with stand-ins for Compose and the
// export.
function siteIn(folder, { environment = 'KONZILO_PUBLIC_HOST=example.org\n', done = () => '', exec = assert.fail, startIn = assert.fail, env = process.env } = {}) {
  const site = join(folder, 'site');
  mkdirSync(site);
  writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  const docker = { compose: (...args) => (args[0] === 'config' && args[1] === '--environment' ? environment : args[0] === 'exec' ? exec(args.join(' ')) : assert.fail(args.join(' '))), heard: async (onLine, ...args) => done(args, onLine), startIn, project: () => ({ site: 'site' }) };
  const exportArchive = async ({ file, ofUpdate }) => {
    assert.equal(ofUpdate, true, 'which passes the update\'s own claim on the builds');
    writeFileSync(file, 'the whole site', { mode: 0o644 });
    return { file, manifest: { holds: ['site'] }, withoutRelease: 'the site has none yet; its first build makes one' };
  };
  return serverOf({ folder: site, env, docker, git: {}, exportArchive });
}

test('records the release an update took for the site\'s folder in the release store, which Konzilo\'s command runs from then on on a server', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-record-${process.pid}-`));
  try {
    const site = join(folder, 'site');
    mkdirSync(site);
    writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    const store = join(folder, 'store');
    const env = { KONZILO_STORE: store };
    // As Konzilo's command records the release it ran the site's folder by.
    recordUse(store, site, '0.43.0');
    const docker = { compose: () => 'KONZILO_PUBLIC_HOST=example.org\n' };
    const server = serverOf({ folder: site, env, docker, git: {} });
    assert.equal(server.inUse(), '0.43.0');
    server.record('0.43.1');
    assert.deepEqual(siteRecord(store, site), { folder: site, release: '0.43.1', before: '0.43.0' });
    assert.equal(serverOf({ folder: site, env, docker, git: {} }).inUse(), '0.43.1');
    assert.equal(serverOf({ folder: site, env, docker, git: {} }).coreOf('0.43.1'), join(store, 'releases', '0.43.1', 'core'));
    // One that did not come up is kept beside it, until it is the one the site runs.
    const known = { files: AT, by: 'start', why: 'editors stopped with status 1', at: '2026-12-17T12:00:00.000Z' };
    server.recordFailed('0.43.2', known);
    recordFailed(store, site, '0.43.3', known);
    assert.deepEqual(siteRecord(store, site), { folder: site, release: '0.43.1', before: '0.43.0', failed: [{ version: '0.43.2', ...known }, { version: '0.43.3', ...known }] });
    assert.deepEqual(server.failedReleases(), ['0.43.2', '0.43.3']);
    recordUse(store, site, '0.43.3');
    assert.deepEqual(failedReleases(store, site), ['0.43.2']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('keeps in the store a release an update takes while it runs, and the one an update that was stopped took until it is finished or undone, however long after', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-kept-${process.pid}-`));
  try {
    const server = siteIn(folder);
    const site = join(folder, 'site');
    const store = join(folder, 'store');
    // Releases taken two hours ago, of a major no site's folder runs, as an update takes one.
    const took = Date.now() / 1000 - 7200;
    const core = 'case $1 in NODE_RELEASE) echo 26.0.0;; *) echo aaaaaaaaaaaaaaaa;; esac\n';
    for (const version of ['0.43.0', '0.44.0', '0.44.1', '0.44.2']) {
      mkdirSync(join(store, 'releases', version, 'core/scripts'), { recursive: true });
      writeFileSync(join(store, 'releases', version, 'core/scripts/versions'), core);
      writeFileSync(join(store, 'releases', version, 'ready'), `${version}\n`);
      utimesSync(join(store, 'releases', version, 'ready'), took, took);
    }
    recordUse(store, site, '0.43.0');
    holdRelease(store, '0.44.1');
    server.markUpdate({ ...UPDATING, version: '0.44.0' });
    removeUnused(store);
    assert.deepEqual(storedReleases(store).sort(), ['0.43.0', '0.44.0', '0.44.1']);
    server.unmarkUpdate();
    removeUnused(store);
    assert.deepEqual(storedReleases(store).sort(), ['0.43.0', '0.44.1']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('marks an update beside the site\'s folder, in a file only the account reads, until it is taken away, as an import or a restore takes it away', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-mark-${process.pid}-`));
  try {
    const server = siteIn(folder);
    const site = join(folder, 'site');
    assert.equal(server.unfinishedUpdate(), null);
    server.markUpdate(UPDATING);
    assert.equal(statSync(join(folder, 'update-unfinished')).mode & 0o777, 0o600);
    assert.deepEqual(unfinishedUpdate(site), UPDATING);
    server.unmarkUpdate();
    assert.equal(existsSync(join(folder, 'update-unfinished')), false);
    server.markUpdate(UPDATING);
    endUnfinishedUpdate(site, { running: '0.43.0', git: { head: () => AT } });
    assert.equal(server.unfinishedUpdate(), null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('refuses, naming the file, what to look at and what to run, where the mark of an update cannot be read, and writes a mark whole or not at all', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-damaged-${process.pid}-`));
  try {
    const server = siteIn(folder);
    const file = join(folder, 'update-unfinished');
    for (const damaged of ['', '{"at":"2026-12-17T12:0', 'null', '{}']) {
      writeFileSync(file, damaged);
      utimesSync(file, new Date(TAKEN), new Date(TAKEN));
      assert.throws(() => server.unfinishedUpdate(), (error) => error instanceof UpdateMarkDamaged && error.message === [
        `the mark of an update that did not finish, ${file}, cannot be read, so how far that update came is not known. Nothing is changed.`,
        '',
        'To see it, look at the release each container is of, the tag of its image, and at the release in use:',
        '  konzilo compose ps --all --format \'{{.Service}} {{.Image}}\'',
        '  konzilo --version',
        '',
        'Where they are the same, the update had not come to start its new version. To take the mark away and start the site, run:',
        `  rm ${file}`,
        '  konzilo start',
        '',
        'Where a container is of a later release, the one in use may not read the site\'s data. To take the mark away and bring the site back from the backup the update took first, a snapshot of those konzilo restore --list lists, run:',
        `  rm ${file}`,
        '  konzilo restore --replace <snapshot>',
        '  konzilo start',
        `A site with no backup destination has that backup as a file in ${join(folder, 'updates')}, which konzilo import --replace <file> brings back.`,
        '',
        `Everything saved on the site since that backup was taken, at ${TAKEN} at the latest, is then lost, though the later release may be up and well. To keep it, run this once the mark is away, before the site is brought back:`,
        '  konzilo export --whole --unlocked <file>',
        'And this once konzilo update has taken the site to that later release, or to one after it, and not before, since the release in use takes that file and cannot read its data:',
        '  konzilo import --replace <file>',
        '  konzilo start',
        'Then remove that file, which holds every secret of the site.',
      ].join('\n'), damaged);
    }
    // One that cannot be written, as on a full disk, leaves the one before it as it was.
    server.markUpdate(UPDATING);
    mkdirSync(`${file}.new-${process.pid}`);
    assert.throws(() => server.markUpdate({ ...UPDATING, stopped: true }), /EISDIR/);
    assert.deepEqual(server.unfinishedUpdate(), UPDATING);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('asks the containers of a release whether it is up, by its own Compose files', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-up-${process.pid}-`));
  try {
    const site = join(folder, 'site');
    const core = join(folder, 'core');
    mkdirSync(site);
    mkdirSync(join(core, 'compose'), { recursive: true });
    writeFileSync(join(core, 'compose/compose.yaml'), COMPOSE);
    writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    let web = { ID: 'web-1', Service: 'web', Image: 'web:1', State: 'running', ExitCode: 0, Health: 'healthy', CreatedAt: '2026-12-17 13:00:01 +0100 CET' };
    const config = { services: { web: { image: 'web:1', restart: 'unless-stopped', volumes: [{ type: 'bind', source: site, target: '/site' }] } } };
    let startedAt = '2026-12-17T12:00:01.5Z';
    let volumes = ['acme_state', 'acme_caddy-data'];
    const answers = { 'config --environment': () => 'KONZILO_PUBLIC_HOST=example.org\n', 'config --format json': () => JSON.stringify(config), 'ps --all --format json': () => (web ? `${JSON.stringify(web)}\n` : '') };
    const docker = { compose: (...args) => (answers[args.join(' ')] ?? (() => assert.fail(args.join(' '))))(), startedAt: (id) => (id === web.ID ? startedAt : assert.fail(id)), project: () => ({ volumes: { state: 'acme_state', 'caddy-data': 'acme_caddy-data' } }), existing: (names) => names.filter((name) => volumes.includes(name)) };
    const server = serverOf({ folder: site, env: { KONZILO_STORE: join(folder, 'store'), KONZILO_CORE: core, KONZILO_RELEASE: '0.43.1' }, docker, git: {} });
    assert.deepEqual(await server.notUp(core, { since: TAKEN }), []);
    // What failed is down before an update; what was stopped, or is starting, is not.
    const running = web;
    const downs = [{}, { Health: 'starting' }, { State: 'exited', ExitCode: 0, Health: '' }, { Health: 'unhealthy' }, { State: 'exited', ExitCode: 1, Health: '' }, { State: 'restarting', Health: '' }].map((change) => {
      web = { ...running, ...change };
      return server.down();
    });
    assert.deepEqual(downs, [[], [], [], ['web'], ['web'], ['web']]);
    web = running;
    assert.deepEqual(await server.notUp(core, { since: '2026-12-17T12:00:02Z' }), [{ service: 'web', said: 'web has not read the site\'s files since they moved', again: false }]);
    assert.equal(server.runs(), true);
    web = { ...web, State: 'exited', Health: '' };
    assert.deepEqual(await server.notUp(core), [{ service: 'web', said: 'web stopped with status 0', again: false }]);
    assert.equal(server.runs(), false);
    // Forgejo alone, as a restore leaves it, is no site that runs, which its web server is.
    const forgejo = { ID: 'forgejo-1', Service: 'forgejo', Image: 'forgejo:1', State: 'running', ExitCode: 0, Health: 'healthy' };
    answers['ps --all --format json'] = () => [web, forgejo].map((one) => JSON.stringify(one)).join('\n');
    assert.equal(server.runs(), false);
    web = { ...web, State: 'restarting' };
    assert.equal(server.runs(), true);
    web = { ...web, State: 'exited' };
    answers['ps --all --format json'] = () => (web ? `${JSON.stringify(web)}\n` : '');
    // It has not been up since it stood so, and has where it was started again, or cannot be told
    // where it was made anew.
    const stood = server.webStopped();
    assert.deepEqual(stood, [{ id: 'web-1', startedAt: '2026-12-17T12:00:01.5Z' }]);
    assert.equal(server.openedSince(stood), null);
    startedAt = '2026-12-17T11:00:00Z';
    assert.deepEqual(server.openedSince(stood), { told: true, why: 'it has run since the new version was stopped' });
    startedAt = '0001-01-01T00:00:00Z';
    web = { ...web, ID: 'web-2', State: 'created' };
    assert.deepEqual(server.openedSince(stood), { told: false, why: 'the container of its web server has been made anew' });
    // Its container is removed by hand, as docker compose down does; and with its data, by a restore.
    web = null;
    assert.deepEqual(server.openedSince(stood), { told: false, why: 'the container of its web server has been removed' });
    volumes = ['acme_state'];
    assert.equal(server.openedSince(stood), null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// Until then every backup keeps every snapshot, as src/backup/program.js does by the update's own.
test('says that the snapshot it took need stay no longer once it has ended or refused, whatever stopped it, and not while it waits for a person\'s word', async () => {
  const ends = async (script, options) => {
    const { server, snapshots } = standIn(script);
    const { error } = await updated(server, options);
    return [snapshots.kept, error?.constructor.name ?? 'updated'];
  };
  assert.deepEqual(await ends({}), [false, 'updated']);
  assert.deepEqual(await ends({ runs: (steps) => !steps.includes('backup') }), [false, 'UpdateRefusal']);
  assert.deepEqual(await ends({ backup: new UpdateRefusal('no backup destination took the backup, so nothing is updated') }), [false, 'UpdateRefusal']);
  // One that was killed in its trial left it standing.
  assert.deepEqual(await ends({ upstream: AT, inUse: '0.43.1' }), [false, 'updated']);
  // A start says it too, since no update may come for months after one that was killed.
  const starting = standIn({ upstream: AT, inUse: '0.43.1', runs: false });
  await startSite(starting.server);
  assert.equal(starting.snapshots.kept, false);
  assert.deepEqual(await ends({ moves: ['service'], up: new Error('docker compose up failed (1): x'), failing: [{ said: 'editors is unhealthy' }], after: { forgejo: FORGEJO, service: 24 }, broken: 'up' }), [true, 'UpdateFailure']);
});

test('asks the backup\'s program to keep each snapshot no longer as its mark goes, and goes on where that program does not run', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-keeps-${process.pid}-`));
  try {
    const asked = [];
    const answers = { environment: 'KONZILO_BACKUP_1=s3:s3.example.net/site\n', exec: (args) => {
      asked.push(args);
      throw new Error('docker compose exec failed (1): service "backup" is not running');
    } };
    const server = siteIn(folder, answers);
    server.unmarkUpdate();
    assert.deepEqual(asked, ['exec -T backup node /konzilo/bin/konzilo-backup.js let-go']);
    // A site with no destination has its backup in an archive.
    siteIn(mkdtempSync(join(folder, 'other-')), { ...answers, environment: '' }).unmarkUpdate();
    assert.equal(asked.length, 1);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('archives a site with no backup destination into a folder only its owner reads, as a file only its owner reads, which goes once the update passes', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-archive-${process.pid}-`));
  try {
    mkdirSync(join(folder, 'updates'), { mode: 0o755 });
    chmodSync(join(folder, 'updates'), 0o755);
    const server = siteIn(folder);
    const said = [];
    const backup = await server.backup((line) => said.push(line));
    assert.equal(statSync(join(folder, 'updates')).mode & 0o777, 0o700);
    assert.equal(statSync(backup.file).mode & 0o777, 0o600);
    assert.equal(backup.withoutRelease, 'the site has none yet; its first build makes one', 'as the export says it');
    assert.match(said[0], /^the site names no backup destination, so the backup is a whole archive of it, unlocked, in .*\/updates, which only the account reads, and which goes once the update has passed$/);
    server.forget(backup);
    assert.equal(existsSync(backup.file), false);
    const first = await server.backup((line) => said.push(line), { more: true });
    assert.match(said.at(-1), /, and which goes once the next one is made$/, 'the first of two');
    server.forget(first);
    // The account that owns the site's folder, by its name.
    assert.deepEqual(server.owner(), { uid: userInfo().uid, name: userInfo().username });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('takes the backup by the backup\'s own program through Compose, and reads what it says where a destination failed', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-backup-${process.pid}-`));
  try {
    const state = { destinations: [{ number: 1, destination: 'sftp:backup@example.net:/site', failing: { at: '2026-12-17T12:00:00.000Z', reason: 'unreachable', message: 'cannot reach the server' }, last: null }, { number: 2, destination: 's3:s3.example.net/site', failing: null, last: { snapshot: 'e'.repeat(64) } }] };
    const asked = [];
    const server = siteIn(folder, {
      environment: 'KONZILO_BACKUP_1=sftp:backup@example.net:/site\nKONZILO_BACKUP_2=s3:s3.example.net/site\n',
      done: (args, onLine) => {
        asked.push(args.join(' '));
        for (const line of ['backing up to KONZILO_BACKUP_1, KONZILO_BACKUP_2', 'waiting for the export that runs to end, for 30 minutes at the most']) onLine(`konzilo-backup: ${line}`);
        return { status: 1, signal: null, stdout: Buffer.from(`${JSON.stringify(state)}\n`), stderr: Buffer.from('konzilo-backup: warning: the backup to KONZILO_BACKUP_1, sftp:backup@example.net:/site, failed\n') };
      },
    });
    const said = [];
    assert.deepEqual(await server.backup((line) => said.push(line)), { destination: 2, snapshot: 'e'.repeat(64), said: ['destination 1, sftp:backup@example.net:/site, cannot reach the server'], withoutRelease: null });
    assert.deepEqual(asked, ['compose exec -T backup node /konzilo/bin/konzilo-backup.js now --keep']);
    assert.deepEqual(said, ['waiting for the export that runs to end, for 30 minutes at the most'], 'as the backup begins to wait, what it waits for alone');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// The backup's program as `now --keep --twice` runs it: it answers the first backup, keeps its
// archive until it is asked for the second, by its destination, or its input ends, and says on
// `notes`, a file, what it did.
const PROGRAM = (notes) => `
  const { appendFileSync } = require('node:fs');
  const note = (line) => appendFileSync(${JSON.stringify(notes)}, line + '\\n');
  const answer = (snapshot) => console.log(JSON.stringify({ destinations: [{ number: 1, destination: 's3:one', failing: { message: 'cannot reach the server' }, last: null }, { number: 2, destination: 's3:two', failing: null, last: { snapshot } }] }));
  const [says] = process.argv.slice(1);
  if (says === 'refuses') { console.error('konzilo-backup: refused: a purge waits to run'); process.exit(3); }
  answer('1'.repeat(64));
  if (says === 'dies') process.exit(137);
  require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
    note('asked for ' + line);
    if (says === 'fails') { console.error('konzilo-backup: refused: another collection holds the builds'); process.exit(3); }
    answer('2'.repeat(64));
  }).on('close', () => note('let go'));
`;
test('asks the backup\'s own program for two backups in one run where another is to follow, the second at the destination that took the first, and lets go of what it keeps however the update goes on', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-twice-${process.pid}-`));
  try {
    const notes = join(folder, 'notes');
    const noted = () => (existsSync(notes) ? readFileSync(notes, 'utf8').split('\n').filter(Boolean) : []);
    const ended = [];
    const asked = [];
    const site = (says) => {
      rmSync(notes, { force: true });
      const at = mkdtempSync(join(folder, 'server-'));
      return siteIn(at, {
        environment: 'KONZILO_BACKUP_1=s3:one\nKONZILO_BACKUP_2=s3:two\n',
        startIn: (service, command) => {
          asked.push([service, ...command].join(' '));
          const child = spawn(process.execPath, ['--eval', PROGRAM(notes), says], { stdio: ['pipe', 'pipe', 'pipe'] });
          ended.push(new Promise((go) => child.on('close', go)));
          return child;
        },
        done: (args) => {
          asked.push(args.join(' '));
          return { status: 0, signal: null, stdout: JSON.stringify({ destinations: [{ number: 2, failing: null, last: { snapshot: '3'.repeat(64) } }] }), stderr: '' };
        },
      });
    };
    const said = ['destination 1, s3:one, cannot reach the server'];
    const server = site('answers');
    const first = await server.backup(() => {}, { more: true });
    assert.deepEqual(first, { destination: 2, snapshot: '1'.repeat(64), said, withoutRelease: null });
    assert.deepEqual(asked, ['backup node /konzilo/bin/konzilo-backup.js now --keep --twice']);
    assert.deepEqual(noted(), [], 'the archive kept meanwhile');
    assert.deepEqual(await server.backup(() => {}, { to: 2 }), { destination: 2, snapshot: '2'.repeat(64), said: [], withoutRelease: null });
    await ended[0];
    assert.deepEqual(noted(), ['asked for 2', 'let go']);

    // An update that ends before the second.
    const stopped = site('answers');
    stopped.forget(await stopped.backup(() => {}, { more: true }));
    await ended[1];
    assert.deepEqual(noted(), ['let go']);
    // A program that refuses the first, or the second.
    await assert.rejects(site('refuses').backup(() => {}, { more: true }), { message: 'the backup was refused, so nothing is updated: a purge waits to run' });
    const later = site('fails');
    await later.backup(() => {}, { more: true });
    await assert.rejects(later.backup(() => {}, { to: 2 }), { message: 'the backup was refused, so nothing is updated: another collection holds the builds' });
    // One that has ended meanwhile, as where the backup's container was started anew: a second whole.
    const dies = site('dies');
    await dies.backup(() => {}, { more: true });
    await ended.at(-1);
    asked.length = 0;
    assert.equal((await dies.backup(() => {}, { to: 2 })).snapshot, '3'.repeat(64));
    assert.deepEqual(asked, ['compose exec -T backup node /konzilo/bin/konzilo-backup.js now --keep 2']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// Two destinations that both take the first backup of an update, of which the second is asked of the
// one that took it first, and is not made there: the program's own answers, { first, second }, restic
// and the collection stood in for, `sends()` and `collects()` told how many backups there were before.
async function twoAnswers({ sends = () => {}, collects = () => {} }) {
  const { destinations } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', KONZILO_BACKUP_1: 'sftp:backup@example.net:/site', KONZILO_BACKUP_2: 'sftp:backup@example.org:/site' });
  let made = -1;
  const program = backupProgram({
    destinations,
    timeZone: 'UTC',
    archive: async () => {
      made += 1;
      collects(made);
      return { file: '/backup-work/acme.konzilo', at: new Date(), done: async () => {} };
    },
    resticFor: ({ number }) => ({
      ready: async () => 'opened',
      async send() {
        sends(made);
        return { snapshot: String(number * 10 + made).repeat(32), added: 1 };
      },
      forgetPurges: async () => {},
    }),
    handedOver: '/nowhere',
    writeState: () => {},
    log: () => {},
    warn: () => {},
  });
  const first = await program.now(destinations, { keep: true });
  return { first, second: await program.now([destinations[0]], { keep: true }) };
}

test('counts a second backup at the destination it was asked of alone, never the first one\'s snapshot at another, however it was not made, and says why', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-second-${process.pid}-`));
  try {
    const later = (wrong) => (made) => {
      if (made > 0) throw wrong;
    };
    const ways = {
      'restic did not reach it': [{ sends: later(new Error('Fatal: unable to open repository: dial tcp: i/o timeout')) }, 'Fatal: unable to open repository: dial tcp: i/o timeout', 'backup'],
      'its parts were not collected': [{ collects: later(new CollectRefusal(REASON.held, 'the saves could not be held all the while')) }, 'the saves could not be held all the while', 'backup'],
      'another collection ran': [{ collects: later(new CollectRefusal(REASON.busy, 'an export has collected the site\'s parts for longer than another waits for it')) }, 'an export has collected the site\'s parts for longer than another waits for it', 'backup'],
      'the server\'s disk is full': [{ collects: later(new Error('ENOSPC: no space left on device, write')) }, 'ENOSPC: no space left on device, write', 'room'],
    };
    for (const [how, [wrong, why, what]] of Object.entries(ways)) {
      const { first, second } = await twoAnswers(wrong);
      assert.deepEqual(first.destinations.map(({ failing, last }) => [failing, last.snapshot]), [[null, '10'.repeat(32)], [null, '20'.repeat(32)]], how);
      assert.equal(second.destinations[1].last.snapshot, '20'.repeat(32), 'the first still told of at the other');
      const refused = (error) => error instanceof UpdateRefusal && error.what === what && error.message === `the backup to destination 1, sftp:backup@example.net:/site, which took the one before it, was not made, so nothing is updated: ${why}`;
      // By the program that made the first, and by one of its own where that has ended.
      for (const whole of [false, true]) {
        const ended = [];
        const server = siteIn(mkdtempSync(join(folder, 'server-')), {
          environment: 'KONZILO_BACKUP_1=sftp:backup@example.net:/site\nKONZILO_BACKUP_2=sftp:backup@example.org:/site\n',
          startIn: () => {
            const child = spawn(process.execPath, ['--eval', `
              console.log(${JSON.stringify(JSON.stringify(first))});
              if (${whole}) process.exit(0);
              require('node:readline').createInterface({ input: process.stdin }).on('line', () => {
                console.log(${JSON.stringify(JSON.stringify(second))});
                process.exitCode = 1;
              });
            `], { stdio: ['pipe', 'pipe', 'pipe'] });
            ended.push(new Promise((go) => child.on('close', go)));
            return child;
          },
          done: () => ({ status: 1, signal: null, stdout: JSON.stringify(second), stderr: '' }),
        });
        assert.equal((await server.backup(() => {}, { more: true })).destination, 1);
        if (whole) await ended[0];
        await assert.rejects(server.backup(() => {}, { to: 1 }), refused, how);
        await ended[0];
      }
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// Git in a folder of the test's own, its settings none of the machine's.
function gitIn(folder, ...args) {
  const done = spawnSync('git', args, { cwd: folder, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', HOME: folder } });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
}

// A repository in `folder` of one commit, its package.json naming `major`.
function repositoryIn(folder, major, { bare = false } = {}) {
  mkdirSync(folder, { recursive: true });
  gitIn(folder, 'init', '--quiet', '--initial-branch=main');
  writeFileSync(join(folder, 'package.json'), `${JSON.stringify({ name: 'site', engines: { konzilo: major } }, null, 2)}\n`);
  gitIn(folder, 'add', 'package.json');
  gitIn(folder, '-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', 'commit', '--quiet', '--message=Make the site');
  if (!bare) return folder;
  const repository = `${folder}.git`;
  gitIn(dirname(folder), 'clone', '--quiet', '--bare', folder, repository);
  return repository;
}

// Git's settings of the machine's own, set aside for a test with Git in folders of its own.
function ownGit(work) {
  const before = { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM };
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  try {
    work();
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test('takes a site\'s files from a repository named later, of another history, writes the major a built-in site runs in a commit of its own, and follows the repository named once it has passed', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-git-${process.pid}-`));
  try {
    ownGit(() => {
      const site = repositoryIn(join(folder, 'site'), '0.43');
      const repository = repositoryIn(join(folder, 'developer'), '0.44', { bare: true });
      const git = gitOf(site, { home: folder });
      const first = git.head();
      assert.equal(git.remote(), null);
      assert.equal(git.upstream(), null);
      const written = git.writeMajor('0.44');
      assert.notEqual(written, first);
      assert.deepEqual([git.head(), git.changes()], [first, []], 'not taken yet, so that it is marked as the update\'s own before it is');
      git.forward(written);
      assert.deepEqual([git.head(), git.changes()], [written, []]);
      assert.equal(JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')).engines.konzilo, '0.44');
      assert.equal(JSON.parse(git.show(written, 'package.json')).engines.konzilo, '0.44');
      git.reset(first);
      assert.equal(git.head(), first);
      // Made again later, by any release, it is the same commit, whatever Git has been told
      // meanwhile, so that an archive made at the first is still of this site.
      const moment = gitIn(site, 'log', '-1', '--format=%cd', '--date=raw', first);
      assert.equal(gitIn(site, 'cat-file', 'commit', written), `tree ${gitIn(site, 'rev-parse', `${written}^{tree}`)}\nparent ${first}\nauthor konzilo update <update@konzilo.invalid> ${moment}\ncommitter konzilo update <update@konzilo.invalid> ${moment}\n\nName Konzilo 0.44, the major the site runs, by konzilo update --major`);
      assert.equal(git.show(written, 'package.json'), `${JSON.stringify({ name: 'site', engines: { konzilo: '0.44' } }, null, 2)}\n`);
      const settings = { 'user.name': 'Somebody', 'user.email': 'somebody@example.org', 'commit.gpgSign': 'true', 'gpg.program': 'false', 'log.showSignature': 'true', 'log.date': 'relative', 'i18n.commitEncoding': 'ISO-8859-1', 'core.autocrlf': 'true', 'core.fileMode': 'false' };
      for (const [name, value] of Object.entries(settings)) gitIn(site, 'config', name, value);
      const environment = { GIT_AUTHOR_NAME: 'Another', GIT_AUTHOR_EMAIL: 'another@example.org', GIT_COMMITTER_NAME: 'Another', GIT_COMMITTER_EMAIL: 'another@example.org', GIT_AUTHOR_DATE: '2027-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2027-01-01T00:00:00Z', TZ: 'Asia/Tokyo' };
      const had = Object.fromEntries(Object.keys(environment).map((name) => [name, process.env[name]]));
      Object.assign(process.env, environment);
      try {
        assert.equal(git.writeMajor('0.44'), written);
      } finally {
        for (const [name, value] of Object.entries(had)) {
          if (value === undefined) delete process.env[name];
          else process.env[name] = value;
        }
        for (const name of Object.keys(settings)) gitIn(site, 'config', '--unset', name);
      }
      git.name(repository);
      git.fetch('konzilo-update');
      const theirs = git.remoteHead('konzilo-update');
      assert.equal(git.contains(first, theirs), false, 'another history');
      assert.equal(git.remote(), null, 'the folder\'s own as it was until the update has passed');
      git.reset(theirs);
      assert.equal(git.head(), theirs);
      git.follow();
      assert.equal(git.upstream(), theirs, 'the folder\'s branch follows the repository\'s');
      assert.equal(git.remote(), repository);
      assert.equal(gitIn(site, 'remote'), 'origin');
      assert.deepEqual(git.changes(), []);
      // The account trusts no host's key here, as no repository was reached by SSH.
      assert.deepEqual(git.hostKeys(), []);
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('puts the files an update that did not finish had taken back once an import or a restore has made the site anew at the previous release, and lets its repository go', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-end-${process.pid}-`));
  try {
    ownGit(() => {
      const site = repositoryIn(join(folder, 'site'), '0.43');
      const git = gitOf(site, { home: folder });
      const from = git.head();
      const to = git.writeMajor('0.44');
      git.forward(to);
      const mark = join(folder, 'update-unfinished');
      const state = { ...UPDATING, from, to, version: '0.44.0', repository: true };
      const said = [];
      const failed = [];
      const end = (running) => {
        writeFileSync(mark, JSON.stringify(state));
        git.name('/srv/site.git');
        endUnfinishedUpdate(site, { running, log: (line) => said.push(line), failed: (version) => failed.push(version) });
        assert.equal(existsSync(mark), false);
      };
      end('0.43.0');
      assert.deepEqual([git.head(), gitIn(site, 'remote')], [from, '']);
      assert.deepEqual(said, [`brought the site's files back to ${from.slice(0, 8)}, as they were before the update to Konzilo 0.44.0, which did not finish`]);
      // Files moved since, such as to the archive's own, are left.
      const own = git.writeMajor('0.45');
      git.forward(own);
      end('0.43.0');
      assert.deepEqual([git.head(), said.length], [own, 1]);
      // Files changed by hand on the update's own stay too, and are named, with what brings the
      // others back.
      git.reset(to);
      writeFileSync(join(site, 'package.json'), '{}\n');
      end('0.43.0');
      assert.equal(git.head(), to);
      assert.equal(said.at(-1), [
        `the site's files stay as the update to Konzilo 0.44.0, which did not finish, left them, at ${to.slice(0, 8)}, since these were changed by hand: package.json. The site runs Konzilo 0.43.0. To go back to the files it ran before the update, with those changes kept aside, run:`,
        '  git stash',
        `  git reset --hard ${from}`,
        '  konzilo start',
        'The changes come back by git stash pop',
      ].join('\n'));
      // One that had passed before it stopped keeps what it took.
      git.reset(to);
      state.repository = false;
      failed.length = 0;
      end('0.44.0');
      assert.deepEqual([git.head(), failed], [to, []]);
      // So does one whose files a later release than it took now runs, as an import of an archive
      // that release made is handed to it.
      end('0.44.1');
      assert.deepEqual([git.head(), failed], [to, ['0.44.0']]);
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('leaves a folder\'s repository as it was, its address, its branch and what was fetched of it, where a repository named is let go', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-unname-${process.pid}-`));
  try {
    ownGit(() => {
      const own = repositoryIn(join(folder, 'own'), '0.43', { bare: true });
      gitIn(folder, 'clone', '--quiet', own, 'site');
      const site = join(folder, 'site');
      const other = repositoryIn(join(folder, 'developer'), '0.44', { bare: true });
      const git = gitOf(site, { home: folder });
      const before = { remote: git.remote(), upstream: git.upstream(), refs: gitIn(site, 'for-each-ref', '--format=%(refname) %(objectname) %(upstream)'), config: gitIn(site, 'config', '--local', '--list') };
      git.name(other);
      git.fetch('konzilo-update');
      git.remoteHead('konzilo-update');
      git.unname();
      assert.deepEqual({ remote: git.remote(), upstream: git.upstream(), refs: gitIn(site, 'for-each-ref', '--format=%(refname) %(objectname) %(upstream)'), config: gitIn(site, 'config', '--local', '--list') }, before);
      // And a repository named again after an update that stopped before it let one go.
      git.name(other);
      git.name(other);
      git.unname();
      assert.equal(gitIn(site, 'remote'), 'origin');
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('starts again the programs that read the site\'s folder, as Compose resolves the project', () => {
  const config = { services: {
    builder: { volumes: [{ type: 'bind', source: '/srv/konzilo/site', target: '/site' }, { type: 'volume', source: 'state', target: '/state' }] },
    web: { volumes: [{ type: 'volume', source: 'state', target: '/srv' }] },
    seed: { volumes: [{ type: 'bind', source: '/srv/konzilo/site', target: '/site', read_only: true }] },
    forgejo: {},
  } };
  assert.deepEqual(readingSite(config), ['builder', 'seed']);
});

test('says in its help that it backs up to the destinations, and archives the site only where there are none', () => {
  const help = usageOf('update').replace(/\s+/g, ' ');
  assert.match(help, /It exits 0 where it updated the site or found it up to date, which its standard output tells apart, updated or up to date, 1 where it refused, having changed nothing, 2 where it was asked wrongly, 3 where the new version did not come up and the previous one runs again, 4 where bringing the previous one back failed too, or waits for a person's word, since something saved could be lost by it, or a fault of the server's own, such as a full disk, ended it as the site was switched, and 5 where the new version failed its trial, the site as it was\./);
  assert.match(help, /tries the new version beside the live site, on a copy of it, and goes no further where the site would be the worse for it/);
  assert.match(help, /takes a backup to each of the site's backup destinations, and changes nothing where none took it/);
  // The folder `updates` beside the site's, which is /srv/konzilo/updates on a server the line
  // prepared, and elsewhere wherever the site's folder is.
  assert.match(help, /where the site names none, a whole archive of the site, unlocked, into the folder updates beside the site's, \/srv\/konzilo\/updates on a server the install line prepared, which only the account reads, and which goes once the update has passed/);
});

test('names a way back that works where the site does not start after an import or a restore, and records the release as failed only where that is what is new', async () => {
  const fault = { up: new Error('container konzilo-editors-1 is unhealthy'), failing: [{ service: 'editors', said: 'editors is unhealthy: Error: no' }] };
  const failing = async (brought, script = {}) => {
    const { server, steps } = standIn({ ...fault, brought, ...script });
    const { error } = await started(server);
    assert.ok(error instanceof UpdateRefusal, error?.stack);
    return { said: error.message, recorded: steps.filter((one) => one.startsWith('failed ')) };
  };
  const down = 'the site did not start: editors is unhealthy: Error: no';
  const again = `${down}\n\nOnce that is put right, run:\n  konzilo start`;
  assert.deepEqual(await failing(null), { said: again, recorded: [] }, 'brought back by nothing');
  // A release the restore took, new here and later than the one that made the backup, has nothing
  // to say for it, so the way back is at the one before it, given as it is typed.
  const restore = { by: 'restore', core: '0.42.9', again: ['restore', '--replace', '--destination', '2', 'ffffffff'], untried: true, before: '0.43.2' };
  const recorded = `${down}\n\nKonzilo 0.43.0 had not run this site before, so it is recorded as one that did not come up on it. Where the fault is another's, put it right, and run:\n  konzilo start`;
  assert.deepEqual(await failing(restore), {
    said: `${recorded}\n\nTo bring the site back at Konzilo 0.43.2, the release before it, run:\n  konzilo restore --replace --destination 2 ffffffff\n  konzilo start`,
    recorded: ['failed 0.43.0'],
  });
  const imported = { by: 'import', core: '0.42.9', again: ['import', '--replace', '/srv/konzilo/site 1.konzilo'], untried: true, before: null };
  assert.deepEqual(await failing(imported, { listed: ['0.42.9', '0.43.0', '0.43.1', '0.43.3'], failed: ['0.43.3'] }), {
    said: `${recorded}\n\nTo bring the site back at Konzilo 0.43.1, the newest other release of 0.43, run:\n  konzilo import --replace '/srv/konzilo/site 1.konzilo'\n  konzilo start`,
    recorded: ['failed 0.43.0'],
  });
  // One of another major is not what the site's files are made for.
  assert.match((await failing({ ...restore, before: '0.42.9' }, { listed: ['0.42.9', '0.43.1'] })).said, /To bring the site back at Konzilo 0\.43\.1, the newest other release of 0\.43, run:/);
  // One that cannot read what was brought back brings an earlier one back.
  assert.equal((await failing({ ...restore, core: '0.43.1', before: '0.43.0' }, { inUse: '0.43.2', listed: ['0.43.0', '0.43.1'], failed: ['0.43.1'] })).said, `${recorded.replaceAll('0.43.0', '0.43.2')}\n\nTo bring the site back at Konzilo 0.43.0, the release before it, take an earlier backup than this one, which Konzilo 0.43.1 made and Konzilo 0.43.0 cannot read, of those the first of these lists:\n  konzilo restore --list --destination 2\n  konzilo restore --replace --destination 2 <snapshot>\n  konzilo start`);
  // With no other release out, or none that can be asked for, it names none.
  assert.equal((await failing({ ...restore, before: null }, { listed: ['0.43.0', '0.44.0'] })).said, `${recorded}\n\nThe release address lists no other release of 0.43 to bring the site back at`);
  assert.equal((await failing({ ...restore, before: null }, { releases: new UpdateRefusal('the release address did not answer: connect ECONNREFUSED, so nothing is updated') })).said, `${recorded}\n\nWhether another release of 0.43 is out, to bring the site back at, is not known: the release address did not answer: connect ECONNREFUSED`);
  // One that ran the site before, or the very release that made what was brought back, is not what is new.
  const other = `${again}\n\nOr bring another backup back, of those the first of these lists:\n  konzilo restore --list\n  konzilo restore --replace <snapshot>\n  konzilo start`;
  const latest = { by: 'restore', core: '0.42.9', again: ['restore', '--replace', 'ffffffff'], untried: false, before: null };
  assert.deepEqual(await failing(latest), { said: other, recorded: [] });
  assert.deepEqual(await failing({ ...latest, core: '0.43.0', untried: true }), { said: other, recorded: [] });
  assert.deepEqual(await failing({ ...imported, core: '0.43.0', untried: false }), { said: `${again}\n\nOr, where you have an earlier archive of the site, bring that back:\n  konzilo import --replace <file>\n  konzilo start`, recorded: [] });
  // Once it has started, nothing more is said of what brought it back.
  const up = standIn({ brought: { ...restore, before: null } });
  assert.deepEqual((await started(up.server)).done, { release: '0.43.0' });
  assert.equal(up.came, true);
});

test('records what brought the site back, and whether the release has run it, until it has come up', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-brought-${process.pid}-`));
  try {
    const server = siteIn(folder, { env: { KONZILO_STORE: join(folder, 'store'), KONZILO_CORE: '/core' } });
    const [store, site] = [join(folder, 'store'), join(folder, 'site')];
    // As Konzilo's command records the first release of a server's site, and an import brings it back.
    recordUse(store, site, '0.43.0', { untried: true });
    assert.equal(server.brought(), null);
    recordUse(store, site, '0.43.0', { untried: true, brought: { by: 'import', core: '0.42.9', again: ['import', '--replace', 'a.konzilo'] } });
    assert.deepEqual(server.brought(), { by: 'import', core: '0.42.9', again: ['import', '--replace', 'a.konzilo'], untried: true, before: null });
    recordFailed(store, site, '0.43.0');
    assert.deepEqual(server.brought(), { by: 'import', core: '0.42.9', again: ['import', '--replace', 'a.konzilo'], untried: true, before: null }, 'a start that failed says it again');
    server.recordUp();
    assert.deepEqual(siteRecord(store, site), { folder: site, release: '0.43.0', before: null });
    // Brought back at the release that runs it, which has come up.
    recordUse(store, site, '0.43.0', { untried: true, brought: { by: 'restore', core: '0.43.0' } });
    assert.deepEqual(server.brought(), { by: 'restore', core: '0.43.0', untried: false, before: null });
    // An update that passed has seen its release come up.
    server.record('0.43.1');
    assert.deepEqual(siteRecord(store, site), { folder: site, release: '0.43.1', before: '0.43.0' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('checks the signatures of the core\'s images on a server before a restore runs any of them, and takes the key to check them against', () => {
  assert.deepEqual(restoreRequest(['--key', 'key.pub']).key, 'key.pub');
  assert.equal('key' in restoreRequest([]), false);
  assert.match(usageOf('restore'), /konzilo restore \[--destination <n>\] \[--replace\] \[--key <file>\] \[<snapshot>\]/);
  assert.match(usageOf('restore').replace(/\s+/g, ' '), /against the core's maintainers' public key, \/etc\/konzilo\/image-signing-key\.pub, unless --key names another file, as start does/);
  const folder = mkdtempSync(join(tmpdir(), `konzilo-restore-check-${process.pid}-`));
  try {
    // Docker, which says it was asked, and Compose's settings, which are none.
    flockIn(join(folder, 'bin'));
    writeFileSync(join(folder, 'bin/docker'), `#!/bin/sh\nprintf '%s\\n' "$*" >>"${join(folder, 'asked')}"\n`);
    chmodSync(join(folder, 'bin/docker'), 0o755);
    mkdirSync(join(folder, 'site'));
    writeFileSync(join(folder, 'site/server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    const bin = fileURLToPath(new URL('../bin/konzilo.js', import.meta.url));
    for (const args of [['restore'], ['restore', '--list']]) {
      const done = spawnSync(process.execPath, [bin, ...args], { cwd: join(folder, 'site'), encoding: 'utf8', env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}` } });
      assert.equal(done.status, 1, done.stderr);
      // Said once, by the check itself, where Konzilo's command names no release for the site.
      assert.match(done.stderr, /^konzilo: no release of Konzilo is in use here: run it by Konzilo's command, konzilo, which takes the newest release of the major the site's files name\n$/);
      assert.ok(!readFileSync(join(folder, 'asked'), 'utf8').split('\n').some((line) => / run /.test(` ${line} `)), 'no image run');
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('starts and updates no site a restore on the server left unfinished, and says what to do', async () => {
  const mark = '/srv/konzilo/restore-unfinished';
  const said = 'a restore begun on this server did not finish, so the site is not started, since it may hold what a purge made since the backup took. To restore it again, over what that one left, run:\n  konzilo restore --replace\n  konzilo start\nWhere the site was brought back otherwise since, such as by hand, remove /srv/konzilo/restore-unfinished';
  const starting = standIn({ unfinished: mark });
  await assert.rejects(startSite(starting.server), (error) => error instanceof UpdateRefusal && error.message === said);
  assert.deepEqual(starting.steps, []);
  const updating = standIn({ unfinished: mark });
  await assert.rejects(updateSite(updating.server), (error) => error instanceof UpdateRefusal && error.message === said.replace('so the site is not started', 'so nothing is updated'));
  assert.deepEqual(updating.steps, []);
});

test('marks a restore on a server beside the site\'s folder from when it begins to change the project until it has finished, and leaves the mark where it failed after', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-restore-mark-${process.pid}-`));
  try {
    const site = join(folder, 'site');
    mkdirSync(site);
    const mark = join(folder, 'restore-unfinished');
    assert.equal(restoreUnfinished(site), null);
    assert.equal(await markedWhile(site, async (changing) => {
      assert.equal(restoreUnfinished(site), null, 'not while it only reads');
      changing();
      assert.equal(restoreUnfinished(site), mark, 'marked once it changes the project');
      return 'restored';
    }), 'restored');
    assert.equal(existsSync(mark), false);
    await assert.rejects(markedWhile(site, async () => {
      throw new Error('restic failed (1): unable to open the repository');
    }), /unable to open the repository/);
    assert.equal(restoreUnfinished(site), null, 'a restore that changed nothing leaves no mark');
    await assert.rejects(markedWhile(site, async (changing) => {
      changing();
      throw new Error('Making Forgejo\'s data failed (1): no space left on device');
    }), /no space left/);
    assert.equal(restoreUnfinished(site), mark);
    await assert.rejects(markedWhile(site, async () => {
      throw new Error('restic failed (1): unable to open the repository');
    }), /unable to open the repository/);
    assert.equal(restoreUnfinished(site), mark, 'nor takes away the mark one before it left');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('keeps to the minor in use where it is bounded to it, as the update timer asks while a newer minor waits for its hour', async () => {
  const listed = ['1.0.0', '1.0.1', '1.1.0'];
  const taken = async (options) => (await updated(standIn({ listed, inUse: '1.0.0', major: '1' }).server, options)).done?.release;
  assert.equal(await taken({}), '1.1.0');
  assert.equal(await taken({ bound: 'minor' }), '1.0.1');
  const none = await updated(standIn({ listed: ['1.0.0', '1.1.0'], inUse: '1.0.0', major: '1', upstream: AT }).server, { bound: 'minor' });
  assert.equal(none.done?.updated ?? false, false, JSON.stringify(none.done));
});
