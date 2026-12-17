// `konzilo update` and `konzilo start` on a server (ADR 0013): the choice of what an update that did
// not come up restores, by whether Forgejo's or the service's data moved forward, as a pure
// function; how far forward each is, read from their databases; the core's images a release's
// Compose files name, whose signatures src/core-signatures.js checks; the hosts it checks; and the
// update's steps,
// against stand-ins for Git, Docker and the site, each way it can go.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { serverRequest, usageOf, UsageError } from '../src/archive/command.js';
import { movedParts, restoreChoice } from '../src/update/choice.js';
import { dataVersions } from '../src/update/data-versions.js';
import { hostChecks, untilAnswering } from '../src/update/hosts.js';
import { backupTaken, imagesIn, releaseOf, serverSettings, startSite, UpdateFailure, UpdateRefusal, updateSite } from '../src/update/update.js';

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

test('reads a server\'s settings file, and knows a folder without one', () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-env-'));
  try {
    assert.equal(serverSettings(folder), null);
    writeFileSync(join(folder, 'server.env'), '# a comment\nKONZILO_PUBLIC_HOST=example.org\nKONZILO_FIRST_ADMIN_NAME=Anna Andersson\n');
    assert.deepEqual(serverSettings(folder), { KONZILO_PUBLIC_HOST: 'example.org', KONZILO_FIRST_ADMIN_NAME: 'Anna Andersson' });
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
  assert.deepEqual(backupTaken({ status: 0, signal: null, stdout: stdout(took), stderr }), { destination: 1, snapshot, said: [] });
  assert.deepEqual(backupTaken({ status: 1, signal: null, stdout: stdout(failed, took), stderr: `${stderr}konzilo-backup: warning: the backup to KONZILO_BACKUP_2, s3:s3.example.net/site, failed\n` }), { destination: 1, snapshot, said: ['destination 2, s3:s3.example.net/site, Fatal: unable to open repository: dial tcp: i/o timeout'] });
  const refusal = (message) => (error) => error instanceof UpdateRefusal && error.message === message;
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: stdout(failed), stderr }), refusal('no backup destination took the backup, so nothing is updated: destination 2, s3:s3.example.net/site, Fatal: unable to open repository: dial tcp: i/o timeout'));
  assert.throws(() => backupTaken({ status: 3, signal: null, stdout: '', stderr: 'konzilo-backup: refused: the site names no backup destination to back up to\n' }), refusal('the backup was refused, so nothing is updated: the site names no backup destination to back up to'));
  assert.throws(() => backupTaken({ status: 143, signal: null, stdout: '', stderr: 'konzilo-backup: backing up to KONZILO_BACKUP_1\n' }), refusal('the backup was stopped by SIGTERM, so nothing is updated'));
  assert.throws(() => backupTaken({ status: null, signal: 'SIGKILL', stdout: '', stderr: '' }), refusal('the backup was stopped by SIGKILL, so nothing is updated'));
  // Docker's own words, where the backup's container does not run; the program's last diagnostic,
  // or an uncaught error's own line, where it failed otherwise.
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'service "backup" is not running\n' }), refusal('the backup could not be taken, so nothing is updated: service "backup" is not running'));
  assert.throws(() => backupTaken({ status: 1, signal: null, stdout: '', stderr: 'konzilo-backup: backing up to KONZILO_BACKUP_1\nfile:///konzilo/bin/konzilo-backup.js:251\n  throw error;\n  ^\n\nError: EACCES: permission denied, open \'/backup-control/state.json.new\'\n    at writeFileSync (node:fs:2421:20)\n\nNode.js v26.15.0\n' }), refusal('the backup could not be taken, so nothing is updated: Error: EACCES: permission denied, open \'/backup-control/state.json.new\''));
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
      owner: () => 999,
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
        return versions === 1 ? { forgejo: FORGEJO, service: 23 } : (script.after ?? { forgejo: FORGEJO, service: 23 });
      },
      answering: async () => step('answering', ['example.org', 'cms.example.org']),
      backup: async () => step('backup', script.backup ?? { destination: 1, snapshot: 'f'.repeat(64), said: [] }),
      pull: () => step('pull'),
      up: () => {
        const tries = steps.filter((one) => one === 'up').length;
        steps.push('up');
        if (tries === 0 && script.up instanceof Error) throw script.up;
        if (tries === 1 && script.upAgain instanceof Error) throw script.upAgain;
      },
      failing: () => step('failing', script.failing ?? []),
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
    [{ owned: false }, /run it as the account that owns the site's folder/],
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
  await assert.rejects(updateSite(server), (error) => error instanceof UpdateFailure && /did not come up again either: container site-web-1 is unhealthy\. The backup taken before the update is the archive \/srv\/konzilo\/updates\/site-2026-12-17T12-00-00Z\.konzilo$/.test(error.message));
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
