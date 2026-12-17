// `konzilo update` and `konzilo start` on a server (ADR 0013): the choice of what an update that did
// not come up restores, by whether Forgejo's or the service's data moved forward, as a pure
// function; how far forward each is, read from their databases; the core's images a release's
// Compose files name, whose signatures src/core-signatures.js checks; the hosts it checks; and the
// update's steps,
// against stand-ins for Git, Docker and the site, each way it can go.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { restoreRequest, serverRequest, usageOf, UsageError } from '../src/archive/command.js';
import { movedParts, restoreChoice } from '../src/update/choice.js';
import { markedRestore, restoreUnfinished } from '../src/update/restore-mark.js';
import { dataVersions } from '../src/update/data-versions.js';
import { hostChecks, untilAnswering } from '../src/update/hosts.js';
import { backupTaken, imagesIn, releaseOf, serverOf, serverSettings, startSite, UpdateFailure, UpdateRefusal, updateSite } from '../src/update/update.js';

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
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-data-versions-'));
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
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-env-'));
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

test('takes a key\'s file for start and update, and nothing else', () => {
  assert.deepEqual(serverRequest('update', []), { key: undefined });
  assert.deepEqual(serverRequest('start', ['--key', 'key.pub']), { key: 'key.pub' });
  assert.deepEqual(serverRequest('update', ['--key=key.pub']), { key: 'key.pub' });
  assert.throws(() => serverRequest('update', ['now']), UsageError);
  assert.throws(() => serverRequest('update', ['--force']), /unknown option '--force'/);
  assert.match(usageOf('update'), /konzilo update \[--key <file>\]/);
  assert.match(usageOf(), /konzilo start \[--key <file>\]/);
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

// A server's site that does what `script` says, and records each step it takes in `steps`.
function standIn(script = {}) {
  const steps = [];
  const step = (name, value) => {
    steps.push(name);
    if (script[name] instanceof Error) throw script[name];
    return typeof script[name] === 'function' ? script[name]() : value;
  };
  let head = 'a'.repeat(40);
  const files = { [head]: [COMPOSE.replaceAll('0.41.0', '0.40.0'), SERVER], ['b'.repeat(40)]: [COMPOSE, SERVER] };
  let versions = 0;
  return {
    steps,
    server: {
      server: script.server ?? true,
      owned: () => script.owned ?? true,
      owner: () => script.owner ?? { uid: 999, name: 'konzilo' },
      git: {
        changes: () => script.changes ?? [],
        fetch: () => step('fetch'),
        head: () => head,
        upstream: () => ('upstream' in script ? script.upstream : 'b'.repeat(40)),
        contains: () => script.contains ?? true,
        show: () => '',
        forward: (commit) => {
          step('forward');
          head = commit;
        },
        back: (commit) => {
          step('back');
          head = commit;
        },
      },
      composeFiles: (commit) => files[commit ?? head],
      verify: () => step('verify'),
      dataVersions: () => {
        steps.push('data');
        versions += 1;
        if (versions > 1 && script.dataAgain instanceof Error) throw script.dataAgain;
        return versions === 1 ? { forgejo: FORGEJO, service: 23 } : (script.after ?? { forgejo: FORGEJO, service: 23 });
      },
      answering: async () => step('answering', script.answered ?? ['example.org', 'cms.example.org', 'git.cms.example.org', 'preview.cms.example.org']),
      hosts: () => ['example.org', 'cms.example.org', 'git.cms.example.org', 'preview.cms.example.org'],
      backup: async () => step('backup', script.backup ?? { destination: 1, snapshot: 'f'.repeat(64), said: [] }),
      pull: () => step('pull'),
      up: () => {
        const tries = steps.filter((one) => one === 'up').length;
        steps.push('up');
        if (tries === 0 && script.up instanceof Error) throw script.up;
        if (tries === 1 && script.upAgain instanceof Error) throw script.upAgain;
      },
      failing: () => step('failing', script.failing ?? []),
      restoreUnfinished: () => script.unfinished ?? null,
      untilAnswering: async () => step('untilAnswering', script.unanswered ?? []),
      stop: () => step('stop'),
      restore: async () => step('restore'),
      forget: () => step('forget'),
    },
  };
}

test('updates a site whose new version comes up: the signatures checked, a backup taken, then the pull and the start, and the backup let go', async () => {
  const { server, steps } = standIn({ backup: { destination: 2, snapshot: 'f'.repeat(64), said: ['destination 1, sftp:backup@example.net:/site, cannot reach the server'] } });
  const said = [];
  const done = await updateSite(server, { log: (line) => said.push(line) });
  assert.deepEqual(said.slice(1, 4), ['taking a backup first', 'the backup was not taken at destination 1, sftp:backup@example.net:/site, cannot reach the server', 'took the snapshot ffffffff of backup destination 2']);
  assert.deepEqual(done, { from: 'a'.repeat(40), to: 'b'.repeat(40), updated: true });
  assert.deepEqual(steps, ['fetch', 'verify', 'data', 'answering', 'backup', 'forward', 'pull', 'up', 'untilAnswering', 'forget']);
  assert.equal(said.at(-1), `updated the site from Konzilo 0.40.0, at aaaaaaaa, to Konzilo 0.41.0, at bbbbbbbb`);
});

test('changes nothing where the site is up to date, or where it may not update it', async () => {
  const upToDate = standIn({ upstream: 'a'.repeat(40) });
  assert.deepEqual(await updateSite(upToDate.server), { from: 'a'.repeat(40), to: 'a'.repeat(40), updated: false });
  assert.deepEqual(upToDate.steps, ['fetch']);
  for (const [script, words] of [
    [{ server: false }, /holds no server\.env/],
    [{ owned: false }, /^run it as the account that owns the site's folder, konzilo, such as: sudo -u konzilo -i sh -c 'cd site && konzilo update'$/],
    // A uid with no name is sudo's own `#<uid>`, quoted so that no shell reads a comment.
    [{ owned: false, owner: { uid: 999, name: null } }, /^run it as the account that owns the site's folder, the user 999, such as: sudo -u '#999' -i sh -c 'cd site && konzilo update'$/],
    [{ changes: [' M site-description.json'] }, /changes Git tracks and no commit holds, .*: site-description\.json/],
    [{ upstream: null }, /follows no branch/],
    [{ contains: false }, /which its repository's branch does not hold/],
    [{ verify: new UpdateRefusal('the images\' signatures do not check') }, /signatures do not check/],
  ]) {
    const { server, steps } = standIn(script);
    await assert.rejects(updateSite(server), (error) => error instanceof UpdateRefusal && words.test(error.message));
    assert.ok(!steps.includes('backup') && !steps.includes('forward'), steps.join(' '));
  }
});

test('brings the previous version back where the new one does not come up, with no backup taken in where no data moved, and says why', async () => {
  const { server, steps } = standIn({ up: new Error('docker compose failed (1): container site-editors-1 exited (1)'), failing: [{ service: 'editors', said: 'editors stopped with status 1: the service cannot start' }] });
  await assert.rejects(updateSite(server), (error) => {
    assert.ok(error instanceof UpdateFailure);
    assert.equal(error.message, 'the update to Konzilo 0.41.0, at bbbbbbbb, did not come up: editors stopped with status 1: the service cannot start. Konzilo 0.40.0, at aaaaaaaa, runs again, with its data as it was, which had not moved forward; the backup taken before the update is the snapshot ffffffff of backup destination 1');
    return true;
  });
  assert.deepEqual(steps, ['fetch', 'verify', 'data', 'answering', 'backup', 'forward', 'pull', 'up', 'failing', 'stop', 'back', 'data', 'up']);
});

test('says that a snapshot leaves out the release in use, and that the previous version, taken back from it, has none until a build makes one', async () => {
  const left = 'it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew';
  const backup = { destination: 1, snapshot: 'f'.repeat(64), said: [], withoutRelease: left };
  const moved = standIn({ backup, up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } });
  const said = [];
  await assert.rejects(updateSite(moved.server, { log: (line) => said.push(line) }), (error) => {
    assert.ok(error instanceof UpdateFailure);
    assert.equal(error.message, 'the update to Konzilo 0.41.0, at bbbbbbbb, did not come up: editors stopped with status 1. Konzilo 0.40.0, at aaaaaaaa, runs again, with the site as the backup taken before the update held it, since the service\'s data had moved forward, but with no release in use, which the backup left out, so that the site answers only once a build has made one; the backup taken before the update is the snapshot ffffffff of backup destination 1');
    return true;
  });
  assert.deepEqual(said.slice(2, 4), ['took the snapshot ffffffff of backup destination 1', `the snapshot leaves out the release in use: ${left}`]);
  // Where it was not taken back, the release in use is as it was.
  const kept = standIn({ backup, up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }] });
  await assert.rejects(updateSite(kept.server), (error) => error instanceof UpdateFailure && /runs again, with its data as it was, which had not moved forward; the backup taken/.test(error.message));
});

test('takes the backup in again where the new version had moved Forgejo\'s or the service\'s data forward', async () => {
  const { server, steps } = standIn({ up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], after: { forgejo: FORGEJO, service: 24 } });
  await assert.rejects(updateSite(server), (error) => error instanceof UpdateFailure && /runs again, with the site as the backup taken before the update held it, since the service's data had moved forward/.test(error.message));
  assert.deepEqual(steps.slice(-6), ['failing', 'stop', 'back', 'data', 'restore', 'up']);
});

test('brings the previous version back where a host that answered before does not answer after', async () => {
  const { server, steps } = standIn({ unanswered: ['cms.example.org did not answer: connect ECONNREFUSED 127.0.0.1:443'] });
  await assert.rejects(updateSite(server), (error) => error instanceof UpdateFailure && /did not come up: cms\.example\.org did not answer/.test(error.message));
  assert.deepEqual(steps.slice(-5), ['untilAnswering', 'stop', 'back', 'data', 'up']);
});

test('says so where the previous version does not come up again either, and names the backup', async () => {
  const { server } = standIn({ up: new Error('failed'), upAgain: new Error('docker compose failed (1): container site-web-1 is unhealthy'), failing: [], backup: { file: '/srv/konzilo/updates/site-2026-12-17T12-00-00Z.konzilo' } });
  await assert.rejects(updateSite(server), (error) => error instanceof UpdateFailure && /did not come up again either: container site-web-1 is unhealthy\. The backup taken before the update is the archive \/srv\/konzilo\/updates\/site-2026-12-17T12-00-00Z\.konzilo\. Once that is put right/.test(error.message));
});

test('leaves the site as it was where the new images cannot be pulled', async () => {
  const { server, steps } = standIn({ pull: new Error('docker compose failed (1): manifest unknown') });
  await assert.rejects(updateSite(server), (error) => error instanceof UpdateRefusal && /could not be pulled, so the site runs as it was, at aaaaaaaa: manifest unknown$/.test(error.message));
  assert.deepEqual(steps.slice(-4), ['forward', 'pull', 'back', 'forget']);
});

test('starts a site once its images\' signatures check, and refuses one that pins no release', async () => {
  const { server, steps } = standIn();
  assert.deepEqual(await startSite(server), { release: '0.40.0' });
  assert.deepEqual(steps, ['verify', 'up']);
  await assert.rejects(startSite({ ...server, composeFiles: () => ['', ''] }), /pins no release of the core/);
  const failing = standIn({ up: new Error('docker compose failed (1): dependency failed to start'), failing: [{ service: 'sources', said: 'sources is unhealthy: EACCES' }] });
  await assert.rejects(startSite(failing.server), (error) => error instanceof UpdateRefusal && error.message === 'the site did not start: sources is unhealthy: EACCES');
});

test('says which step of bringing the previous version back failed, and the commands that finish it by hand', async () => {
  const snapshot = 'f'.repeat(64);
  const failing = async (script) => {
    const { server, steps } = standIn({ up: new Error('failed'), failing: [{ service: 'editors', said: 'editors stopped with status 1' }], ...script });
    let said;
    await assert.rejects(updateSite(server), (error) => {
      assert.ok(error instanceof UpdateFailure, error.stack);
      said = error.message;
      return true;
    });
    return { said, steps };
  };
  const restore = failing({ after: { forgejo: FORGEJO, service: 24 }, restore: new Error('restic failed (1): unable to open the repository at sftp:backup@example.net:/site') });
  const { said, steps } = await restore;
  assert.equal(said, `the update to Konzilo 0.41.0, at bbbbbbbb, did not come up: editors stopped with status 1; and bringing Konzilo 0.40.0, at aaaaaaaa, back failed as it took the backup in again: restic failed (1): unable to open the repository at sftp:backup@example.net:/site. Finish it by hand, as konzilo in the site's folder: konzilo restore --replace --destination 1 ${snapshot}, then konzilo start`);
  assert.deepEqual(steps.slice(-3), ['back', 'data', 'restore'], 'nothing started after the failed restore');
  // A step before it, each with what is left to do.
  assert.match((await failing({ stop: new Error('docker compose failed (1): Cannot connect to the Docker daemon') })).said, new RegExp(`back failed as it stopped the new version: Cannot connect to the Docker daemon\\. Finish it by hand, as konzilo in the site's folder: docker compose stop, then git reset --hard ${'a'.repeat(40)}, then konzilo restore --replace --destination 1 ${snapshot}, then konzilo start$`));
  assert.match((await failing({ dataAgain: new Error('docker compose failed (1): no space left on device') })).said, new RegExp(`back failed as it read how far forward Forgejo's and the service's data had moved: no space left on device\\. Finish it by hand, as konzilo in the site's folder: konzilo restore --replace --destination 1 ${snapshot}, then konzilo start$`));
  assert.match((await failing({ backup: { file: '/srv/konzilo/updates/site.konzilo' }, after: { forgejo: FORGEJO, service: 24 }, restore: new Error('the archive cannot be read') })).said, /Finish it by hand, as konzilo in the site's folder: konzilo import --replace \/srv\/konzilo\/updates\/site\.konzilo, then konzilo start$/);
  // The previous version that does not come up again either.
  assert.match((await failing({ failing: [], upAgain: new Error('docker compose failed (1): container site-web-1 is unhealthy') })).said, /did not come up again either: container site-web-1 is unhealthy\. The backup taken before the update is the snapshot ffffffff of backup destination 1\. Once that is put right, start it by hand, as konzilo in the site's folder: konzilo start$/);
});

test('says which hosts it does not check after the update, since they did not answer before it, and that it checks none where none did', async () => {
  const said = async (answered) => {
    const lines = [];
    const { server } = standIn({ answered });
    await updateSite(server, { log: (line) => lines.push(line) });
    return lines;
  };
  assert.ok((await said([])).includes('no host of the site answered over HTTPS before the update, such as where its names do not lead to this server yet, so none is checked after it: the update goes by the containers\' health checks alone'));
  assert.ok((await said(['example.org'])).includes('cms.example.org, git.cms.example.org and preview.cms.example.org did not answer over HTTPS before the update, so they are not checked after it'));
  assert.ok(!(await said(['example.org', 'cms.example.org', 'git.cms.example.org', 'preview.cms.example.org'])).some((line) => /not checked|none is checked/.test(line)));
});

// A server's site in a folder of the test's own, by serverOf(), with stand-ins for Compose and the
// export.
function siteIn(folder, { environment = 'KONZILO_PUBLIC_HOST=example.org\n', composed = () => '' } = {}) {
  const site = join(folder, 'site');
  mkdirSync(site);
  writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  const docker = { compose: (...args) => (args[0] === 'config' && args[1] === '--environment' ? environment : assert.fail(args.join(' '))), composeDone: (...args) => composed(args) };
  const exportArchive = async ({ file }) => {
    writeFileSync(`${file}site-2026-12-17T12-00-00Z.konzilo`, 'the whole site', { mode: 0o644 });
    return { file: `${file}site-2026-12-17T12-00-00Z.konzilo`, manifest: { holds: ['site'] }, withoutRelease: 'the site has none yet; its first build makes one' };
  };
  return serverOf({ folder: site, docker, git: {}, exportArchive });
}

test('archives a site with no backup destination into a folder only its owner reads, as a file only its owner reads, which goes once the update passes', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-update-archive-'));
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
    // The account that owns the site's folder, by its name.
    assert.deepEqual(server.owner(), { uid: userInfo().uid, name: userInfo().username });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('takes the backup by the backup\'s own program through Compose, and reads what it says where a destination failed', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-update-backup-'));
  try {
    const state = { destinations: [{ number: 1, destination: 'sftp:backup@example.net:/site', failing: { at: '2026-12-17T12:00:00.000Z', reason: 'unreachable', message: 'cannot reach the server' }, last: null }, { number: 2, destination: 's3:s3.example.net/site', failing: null, last: { snapshot: 'e'.repeat(64) } }] };
    const asked = [];
    const server = siteIn(folder, {
      environment: 'KONZILO_BACKUP_1=sftp:backup@example.net:/site\nKONZILO_BACKUP_2=s3:s3.example.net/site\n',
      composed: (args) => {
        asked.push(args.join(' '));
        return { status: 1, signal: null, stdout: Buffer.from(`${JSON.stringify(state)}\n`), stderr: Buffer.from('konzilo-backup: warning: the backup to KONZILO_BACKUP_1, sftp:backup@example.net:/site, failed\n') };
      },
    });
    assert.deepEqual(await server.backup(() => {}), { destination: 2, snapshot: 'e'.repeat(64), said: ['destination 1, sftp:backup@example.net:/site, cannot reach the server'], withoutRelease: null });
    assert.deepEqual(asked, ['exec -T backup node /konzilo/bin/konzilo-backup.js now']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('says in its help that it backs up to the destinations, and archives the site only where there are none', () => {
  const help = usageOf('update').replace(/\s+/g, ' ');
  assert.match(help, /takes a backup to each of the site's backup destinations, and changes nothing where none took it/);
  // The folder `updates` beside the site's, which is /srv/konzilo/updates on a server the line
  // prepared, and elsewhere wherever the site's folder is.
  assert.match(help, /where the site names none, a whole archive of the site, unlocked, into the folder updates beside the site's, \/srv\/konzilo\/updates on a server the install line prepared, which only the account reads, and which goes once the update has passed/);
});

test('checks the signatures of the core\'s images on a server before a restore runs any of them, and takes the key to check them against', () => {
  assert.deepEqual(restoreRequest(['--key', 'key.pub']).key, 'key.pub');
  assert.equal('key' in restoreRequest([]), false);
  assert.match(usageOf('restore'), /konzilo restore \[--destination <n>\] \[--replace\] \[--key <file>\] \[<snapshot>\]/);
  assert.match(usageOf('restore').replace(/\s+/g, ' '), /against the core's maintainers' public key, \/etc\/konzilo\/image-signing-key\.pub, unless --key names another file, as start does/);
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-restore-check-'));
  try {
    // Docker, which says it was asked, and Compose's settings, which are none.
    mkdirSync(join(folder, 'bin'));
    writeFileSync(join(folder, 'bin/docker'), `#!/bin/sh\nprintf '%s\\n' "$*" >>"${join(folder, 'asked')}"\n`);
    chmodSync(join(folder, 'bin/docker'), 0o755);
    mkdirSync(join(folder, 'site'));
    writeFileSync(join(folder, 'site/server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    const bin = fileURLToPath(new URL('../bin/konzilo.js', import.meta.url));
    for (const args of [['restore'], ['restore', '--list']]) {
      const done = spawnSync(process.execPath, [bin, ...args], { cwd: join(folder, 'site'), encoding: 'utf8', env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}` } });
      assert.equal(done.status, 1, done.stderr);
      // Said once, by the check itself, where the site pins a release.
      assert.match(done.stderr, /^konzilo: the site pins no release of the core whose images a server pulls/);
      assert.ok(!readFileSync(join(folder, 'asked'), 'utf8').split('\n').some((line) => / run /.test(` ${line} `)), 'no image run');
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('starts and updates no site a restore on the server left unfinished, and says what to do', async () => {
  const mark = '/srv/konzilo/restore-unfinished';
  const said = `a restore begun on this server did not finish, so the site is not started, since it may hold what a purge made since the backup took. Restore it again, over what that one left, by konzilo restore --replace, which removes the mark once it has finished, and start it then; or, where the site was brought back otherwise since, such as by konzilo import, remove ${mark}`;
  const starting = standIn({ unfinished: mark });
  await assert.rejects(startSite(starting.server), (error) => error instanceof UpdateRefusal && error.message === said);
  assert.deepEqual(starting.steps, []);
  const updating = standIn({ unfinished: mark });
  await assert.rejects(updateSite(updating.server), (error) => error instanceof UpdateRefusal && error.message === said.replace('so the site is not started', 'so nothing is updated'));
  assert.deepEqual(updating.steps, []);
});

test('marks a restore on a server beside the site\'s folder from when it begins to change the project until it has finished, and leaves the mark where it failed after', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-restore-mark-'));
  try {
    const site = join(folder, 'site');
    mkdirSync(site);
    const mark = join(folder, 'restore-unfinished');
    assert.equal(restoreUnfinished(site), null);
    assert.equal(await markedRestore(site, async (changing) => {
      assert.equal(restoreUnfinished(site), null, 'not while it only reads');
      changing();
      assert.equal(restoreUnfinished(site), mark, 'marked once it changes the project');
      return 'restored';
    }), 'restored');
    assert.equal(existsSync(mark), false);
    await assert.rejects(markedRestore(site, async () => {
      throw new Error('restic failed (1): unable to open the repository');
    }), /unable to open the repository/);
    assert.equal(restoreUnfinished(site), null, 'a restore that changed nothing leaves no mark');
    await assert.rejects(markedRestore(site, async (changing) => {
      changing();
      throw new Error('Making Forgejo\'s data failed (1): no space left on device');
    }), /no space left/);
    assert.equal(restoreUnfinished(site), mark);
    await assert.rejects(markedRestore(site, async () => {
      throw new Error('restic failed (1): unable to open the repository');
    }), /unable to open the repository/);
    assert.equal(restoreUnfinished(site), mark, 'nor takes away the mark one before it left');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
