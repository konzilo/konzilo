// The backup (ADR 0099), against a real Compose project: a site with no destination warns at its
// start, in the backup's log, and to an Admin on the Publishing page; given a destination in the
// project, a folder restic writes in a volume of its own, which two backups made at once so that
// nothing opens it, it mends that as it starts, and backs up at its level's time, a save
// made while it holds the saves waiting at the web server and then going through; the snapshot
// reads back whole, its databases opening, its repositories passing `git fsck` and its LFS objects
// matching their digests; a time that passed while its container was stopped is to be made up for
// minutes after it starts, once; a second backup with nothing changed stores almost nothing new; the
// two an update takes, the second made after the first, which the backup's program keeps no longer
// than whoever asked for it lives; `konzilo export` makes its archive by the same way, one after
// another too; no container that sends an archive has a log, and none mounts Docker's socket; a hold of the
// saves whose holder is stopped lets them go at once, and one whose holder is killed within
// seconds; and a restore of the second of an update's two, taken before a purge of a passage, made
// after it, gives what was saved between the two, makes the purge again before the site opens, says so,
// and leaves the passage nowhere in either repository's history nor on the site; that purge comes
// between two backups of another update, whose second takes nothing of the first; and a purge of a
// deleted post that is asked for as the site is restored, and not made, is made once the site is up.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dockerOf } from '../src/archive/compose-project.js';
import { exportSite } from '../src/archive/export.js';
import { readArchive } from '../src/archive/index.js';
import { BACKUP_SAYS, NONE_KEPT } from '../src/backup/diagnostics.js';
import { HELD_AHEAD } from '../src/backup/marks.js';
import { NO_DESTINATION } from '../src/backup/program.js';
import { partsOf, UTC } from '../src/format/time-zone.js';
import { siteCompose } from '../src/site-compose.js';
import { twoBackups } from '../src/update/two-backups.js';
import { backupTaken } from '../src/update/update.js';
import { clonedAnew } from './lib/cloned.js';
import { readReachAround } from './lib/reach.js';
import { makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const CORE_VERSION = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version;
// What is purged, a person's name and number, in a post's text.
const PASSAGE = 'Ebba Svensson, 070-123 45 67';
// A post deleted before any backup, and what its text says.
const DELETED = { path: 'articles/0d0e0f0a0b0c.md', says: 'A line of the post that is deleted.' };
// What is saved, and uploaded, between the two backups of an update.
const BETWEEN = 'A line saved between the two backups.';
const UPLOADED = randomBytes(1 << 20);

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
async function until(what, check, within = 300_000) {
  const deadline = Date.now() + within;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`waited in vain for ${what}`);
    await wait(2000);
  }
}
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } });

describe('a backup taken from within the project, and a restore that makes every later purge again', () => {
  let site;
  let token;
  let work;
  let destination;
  let post;
  let snapshot;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const api = async (path, init = {}) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
  };
  const service = async (path, init = {}) => {
    const answer = await get(`${site.origin.admin}${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
  const repository = () => `/repos/${site.name}/source`;
  const fileOf = async (path) => {
    const { content, sha } = await api(`${repository()}/contents/${path}`);
    return { text: Buffer.from(content, 'base64').toString(), sha };
  };
  const save = async (path, text, message) => {
    const { sha } = await fileOf(path);
    await api(`${repository()}/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message, files: [{ operation: 'update', path, sha, content: Buffer.from(text).toString('base64') }] }) });
  };
  const inBackup = (...command) => site.compose('exec', '-T', 'backup', ...command);
  const stateOf = () => JSON.parse(inBackup('cat', '/backup-control/state.json'));
  const konzilo = (...args) => spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site.directory, env: site.env, encoding: 'utf8' });

  before(async () => {
    work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-backup-acceptance-')));
    site = await makeSite({ name: `t310-${process.pid}` });
    site.up();
    token = site.state('instance-token');
    // A post whose text names a person, which every snapshot taken here holds.
    const [first] = (await api(`${repository()}/contents/articles`)).filter(({ name }) => name.endsWith('.md'));
    post = first.path;
    const { text } = await fileOf(post);
    await save(post, `${text.trimEnd()}\n\nAsk ${PASSAGE} about it.\n`, 'Name the contact');
    const own = text.replace(/^title: .*$/m, 'title: The post that is deleted').replace(/^slug: .*\n/m, '').replace(/^title: .*$/m, (line) => `${line}\nslug: the-post-that-is-deleted`);
    await api(`${repository()}/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message: 'A post to delete', files: [{ operation: 'create', path: DELETED.path, content: Buffer.from(`${own.trimEnd()}\n\n${DELETED.says}\n`).toString('base64') }] }) });
    await api(`${repository()}/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message: 'Delete it', files: [{ operation: 'delete', path: DELETED.path, sha: (await fileOf(DELETED.path)).sha }] }) });
    // An original of 24 MB that nothing changes, kept in Git LFS, so that what a backup with nothing
    // changed adds is measured against an archive of a site's size, and not against restic's
    // smallest piece, half a megabyte.
    await api(`${repository()}/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message: 'An original nothing changes', files: [{ operation: 'create', path: 'media/ballast.bin', content: randomBytes(24 << 20).toString('base64') }] }) });
  }, { timeout: 1_200_000 });

  after(() => {
    site?.remove();
    if (destination) spawnSync('docker', ['volume', 'rm', destination]);
    rmSync(work, { recursive: true, force: true });
  });

  test('warns at its start, and to an Admin on the Publishing page, where the site has no destination', async () => {
    assert.ok(site.compose('logs', 'backup').includes(NO_DESTINATION), 'in the backup\'s log');
    const { body } = await service('/_konzilo/status');
    assert.deepEqual(body.backup, { none: true, failing: [], mended: [], refused: [] });
  });

  test('backs up at its level\'s time, while a save made as it copies waits and then goes through', async () => {
    // A destination in the project: a folder restic writes, in a volume the project did not make,
    // which the restore below leaves as it is.
    destination = `${site.name}-destination`;
    execFileSync('docker', ['volume', 'create', destination], { stdio: 'pipe' });
    execFileSync('docker', ['run', '--rm', '--user', '0', '--entrypoint', 'chown', '--volume', `${destination}:/d`, `konzilo-backup:${site.name}`, '1000:1000', '/d'], { stdio: 'pipe' });
    writeFileSync(join(site.directory, 'compose.backup.yaml'), `services:\n  backup:\n    volumes:\n      - destination:/destination\nvolumes:\n  destination:\n    external: true\n    name: ${destination}\n`);
    writeFileSync(join(work, 'backup-key'), 'the backup\'s own key, kept apart\n');
    // One that two backups made at once an hour ago, so that restic tries a wrong key first and nothing
    // opens it, with an archive nothing reads. All that follows, the restore too, is of it mended.
    const keys = JSON.parse(execFileSync('docker', ['run', '--rm', '--network', 'none', '--volume', `${destination}:/destination`, '--volume', `${join(work, 'backup-key')}:/key:ro`, '--volume', `${join(core, 'acceptance/lib')}:/states:ro`, `konzilo-backup:${site.name}`, 'node', '/states/made-twice.mjs', '/destination/restic', '/key'], { encoding: 'utf8' }));
    // Two minutes ahead, at the minute the site's clock shows then.
    const zone = JSON.parse(readFileSync(join(site.directory, 'site-description.json'), 'utf8')).timeZone ?? UTC;
    const minute = partsOf(Date.now() + 150_000, zone).minute;
    Object.assign(site.env, {
      COMPOSE_FILE: `${join(core, 'compose/compose.yaml')}:compose.backup.yaml`,
      KONZILO_BACKUP_1: '/destination/restic',
      KONZILO_BACKUP_1_LEVEL: 'custom',
      KONZILO_BACKUP_TIMES: `*:${minute}`,
      KONZILO_BACKUP_KEEP: 'last=10',
      KONZILO_BACKUP_KEY_FILE: join(work, 'backup-key'),
    });
    site.up();
    const mended = await until('the destination mended', () => stateOf().destinations.map(({ mended: one }) => one).find((one) => one?.done));
    assert.deepEqual([mended.key, mended.lost], [keys.wrong, 1]);
    assert.equal(inBackup('ls', '/destination/restic/keys').trim(), keys.right);
    const logged = site.compose('logs', 'backup');
    assert.match(logged, new RegExp(`warning: at KONZILO_BACKUP_1, /destination/restic, the snapshot [0-9a-f]{8} goes: it was written by the key ${keys.wrong.slice(0, 8)}, `));
    assert.match(logged, new RegExp(`mended the destination KONZILO_BACKUP_1, /destination/restic: it held the key ${keys.wrong.slice(0, 8)}, `));
    const { body } = await service('/_konzilo/status');
    assert.deepEqual(body.backup, { none: false, failing: [], mended: [{ setting: 'KONZILO_BACKUP_1', destination: '/destination/restic', at: mended.at, lost: 1 }], refused: [] });
    assert.equal(stateOf().destinations[0].level, 'custom');

    // Once the backup holds the saves, as the web server sees it, a save waits until it lets go.
    site.compose('exec', '-T', 'web', 'sh', '-c', 'until ls /srv/backup-control | grep -q saves-held-; do sleep 0.05; done');
    await wait(1500);
    const before = (await fileOf(post)).text;
    const started = Date.now();
    await save(post, `${before}\nA line saved while the backup copies.\n`, 'Saved while the backup copies');
    const took = Date.now() - started;
    assert.ok(took >= 1000, `the save waited, ${took} ms`);
    assert.ok(took < 30_000, `for the seconds a consistent point is taken, ${took} ms`);
    assert.match((await fileOf(post)).text, /A line saved while the backup copies\./, 'and went through');
    const done = await until('the backup', () => stateOf().destinations[0].last);
    assert.equal(stateOf().destinations[0].failing, null);
    snapshot = done.snapshot;
    assert.match(snapshot, /^[0-9a-f]{64}$/);
    assert.match(inBackup('restic', '--repo', '/destination/restic', '--password-file', '/run/secrets/backup-key', '--no-cache', '--retry-lock', '1m', 'check'), /no errors were found/);
  }, { timeout: 900_000 });

  test('reads its snapshot back whole: its databases open, its repositories pass git fsck, its LFS objects match their digests', async () => {
    const listed = konzilo('restore', '--list');
    assert.equal(listed.status, 0, listed.stderr);
    assert.match(listed.stdout, new RegExp(`^${snapshot.slice(0, 8)}  \\d{4}-\\d{2}-\\d{2}T`, 'm'));
    const file = join(work, 'snapshot.konzilo');
    writeFileSync(file, execFileSync('docker', siteCompose(site.directory, ['run', '--rm', '--no-deps', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'dump', '1', snapshot]), { cwd: site.directory, env: site.env, maxBuffer: 1 << 30 }));
    const into = join(work, 'snapshot');
    const manifest = await readArchive(file, { into, core: CORE_VERSION, forgejo: manifestForgejo() });
    assert.equal(manifest.kind, 'whole');
    assert.deepEqual(manifest.holds, ['site', 'release']);
    assert.equal(manifest.visitorsLeftOnServer, false, 'visitors\' data and all');
    for (const database of ['forgejo/forgejo.db', 'service/service.sqlite']) {
      const opened = new DatabaseSync(join(into, database), { readOnly: true });
      assert.equal(opened.prepare('PRAGMA integrity_check').get().integrity_check, 'ok', database);
      opened.close();
    }
    const bundles = [join(into, 'site.bundle'), ...readdirSync(join(into, 'forgejo/repositories', site.name)).map((name) => join(into, 'forgejo/repositories', site.name, name))];
    for (const bundle of bundles) {
      const clone = join(work, 'clones', bundle.split('/').at(-1));
      mkdirSync(join(clone, '..'), { recursive: true });
      git(work, 'clone', '--quiet', '--mirror', bundle, clone);
      git(clone, 'fsck', '--full', '--strict');
    }
    const objects = readdirSync(join(into, 'forgejo/lfs'));
    assert.ok(objects.length > 0, 'LFS objects');
    for (const id of objects) assert.equal(createHash('sha256').update(readFileSync(join(into, 'forgejo/lfs', id))).digest('hex'), id);
  }, { timeout: 600_000 });

  // As a backup asked for by hand and the program noting a purge may come to one in the same seconds.
  // Each round has processes of its own, by the program's own module, against the image's own restic,
  // and a key of the test's.
  test('makes a new destination once where two of its runs come to it at once, so that it opens again', async () => {
    const said = JSON.parse(inBackup('node', '--input-type=module', '-e', `
      import { spawn } from 'node:child_process';
      import { readdirSync, rmSync, writeFileSync } from 'node:fs';
      const RUN = "import { resticOf } from '/konzilo/src/backup/restic.js'; const [repository] = process.argv.slice(1);"
        + "process.stdout.write(await resticOf({ repository, key: '/backup-work/made-at-once-key', cache: '/backup-work/cache', home: '/tmp', site: 'twice', settles: 0 }).ready());";
      const run = (repository) => new Promise((resolve) => {
        const child = spawn(process.execPath, ['--input-type=module', '-e', RUN, repository], { stdio: ['ignore', 'pipe', 'inherit'] });
        let said = '';
        child.stdout.on('data', (chunk) => (said += chunk));
        child.on('close', (status) => resolve(status === 0 ? said : 'failed'));
      });
      const rounds = [];
      writeFileSync('/backup-work/made-at-once-key', 'the key of this test alone');
      for (const round of [1, 2, 3, 4]) {
        const repository = '/backup-work/made-at-once-' + round;
        const came = await Promise.all([run(repository), run(repository)]);
        rounds.push({ came: came.sort(), keys: readdirSync(repository + '/keys').length, then: await run(repository) });
        rmSync(repository, { recursive: true, force: true });
      }
      rmSync('/backup-work/made-at-once-key');
      process.stdout.write(JSON.stringify(rounds));
    `));
    assert.deepEqual(said, Array.from({ length: 4 }, () => ({ came: ['made', 'opened'], keys: 1, then: 'opened' })));
  }, { timeout: 120_000 });

  test('is to make up for a time that passed while its container was stopped, minutes after it starts again', async () => {
    // Stopped an hour ago, as far as what it last said goes, which its time, once each hour, has
    // passed since.
    site.compose('stop', 'backup');
    site.compose('run', '--rm', '--no-deps', '-T', 'backup', 'node', '-e', `
      const fs = require('node:fs');
      const state = JSON.parse(fs.readFileSync('/backup-control/state.json', 'utf8'));
      const [one] = state.destinations;
      const earlier = (at) => new Date(Date.parse(at) - 3_600_000).toISOString();
      Object.assign(one, { since: earlier(one.since), next: earlier(one.next), last: { ...one.last, at: earlier(one.last.at) } });
      fs.writeFileSync('/backup-control/state.json', JSON.stringify(state));
    `);
    const started = Date.now();
    site.compose('start', 'backup');
    const { due, next } = await until('the backup to start', () => stateOf().destinations.find((one) => Date.parse(one.next) > started));
    assert.ok(Date.parse(due) <= started, `due at ${due}`);
    const minutes = (Date.parse(next) - started) / 60_000;
    assert.ok(minutes > 4.9 && minutes < 6, `made ${minutes} minutes after the start`);
    assert.match(site.compose('logs', 'backup'), /the backup to KONZILO_BACKUP_1, \/destination\/restic, due at \S+, was not made, and is made at /);
  }, { timeout: 120_000 });

  // The first of which makes up for the time above, so that no other is made for it.
  // It is taken as an update takes its own, so that none after it lets go of any snapshot until the
  // update says that it has ended.
  test('stores almost nothing new in a second backup with nothing changed, and lets go of no snapshot from the one an update took until the update has ended', async () => {
    const now = (...args) => {
      const done = spawnSync('docker', siteCompose(site.directory, ['exec', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'now', ...args]), { cwd: site.directory, env: site.env, encoding: 'utf8' });
      assert.equal(done.status, 0, done.stderr);
      return { said: done.stderr, ...JSON.parse(done.stdout.trim().split('\n').at(-1)).destinations[0].last };
    };
    const first = now('--keep');
    const second = now();
    assert.match(second.said, /every snapshot stays, since an update of the site has not ended/);
    inBackup('node', '/konzilo/bin/konzilo-backup.js', 'let-go');
    assert.equal(inBackup('ls', '/backup-control').trim(), 'state.json');
    const size = readArchiveSize();
    assert.ok(size > 24 << 20, `an archive of ${size} bytes, the original among them`);
    assert.ok(second.added < size / 10, `the second added ${second.added} bytes of an archive of ${size}, the first ${first.added}`);
  }, { timeout: 600_000 });

  // As `konzilo update` asks for its two (src/update/two-backups.js), and what the runs of the program
  // keep on the disk.
  const asking = () => dockerOf({ folder: site.directory, env: site.env }).startIn('backup', ['node', '/konzilo/bin/konzilo-backup.js', 'now', '--keep', '--twice']);
  const kept = () => inBackup('find', '/backup-work/runs', '-type', 'f').trim().split('\n').filter(Boolean).map((path) => path.split('/').at(-1));
  test('takes the two backups of an update in one run, the second made after the first, of what has changed since, and lets the first go with it, or as soon as whoever asked has gone', async () => {
    const said = [];
    const child = asking();
    const ended = new Promise((go) => child.on('close', go));
    const program = twoBackups(child, { heard: (line) => said.push(line) });
    const first = backupTaken(await program.answer());
    assert.deepEqual(kept(), ['earlier.konzilo'], 'the first archive alone');
    const { text } = await fileOf(post);
    await save(post, `${text.trimEnd()}\n\n${BETWEEN}\n`, 'Saved between the two backups');
    await api(`${repository()}/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message: 'An original uploaded between the two backups', files: [{ operation: 'create', path: 'media/between.bin', content: UPLOADED.toString('base64') }] }) });
    said.length = 0;
    program.ask(first.destination);
    const second = backupTaken(await program.answer(), first.destination);
    assert.equal(await ended, 0);
    assert.notEqual(second.snapshot, first.snapshot);
    assert.deepEqual(kept(), []);
    assert.ok(!said.some((line) => /bundling the site repository/.test(line)), 'the site\'s code from within the first');
    // The one the restore below takes in.
    snapshot = second.snapshot;

    // Docker's command killed, as with the update's own process: nobody is left to say that it is over.
    const killed = asking();
    backupTaken(await twoBackups(killed).answer());
    assert.deepEqual(kept(), ['earlier.konzilo']);
    killed.kill('SIGKILL');
    await until('the first archive gone', () => kept().length === 0, 20_000);
    inBackup('node', '/konzilo/bin/konzilo-backup.js', 'let-go');
  }, { timeout: 600_000 });

  test('makes an archive after another where the site names no destination, whole by itself, in containers with no log', async () => {
    const drivers = [];
    const onHeld = async () => {
      const ids = execFileSync('docker', ['ps', '--quiet', '--filter', `label=com.docker.compose.project=${site.name}`, '--filter', 'label=com.docker.compose.service=collect'], { encoding: 'utf8' }).trim().split('\n');
      drivers.push(...ids.map((id) => execFileSync('docker', ['inspect', '--format', '{{.HostConfig.LogConfig.Type}}', id], { encoding: 'utf8' }).trim()));
    };
    const options = { folder: site.directory, holds: ['site', 'release'], kind: 'whole', docker: dockerOf({ folder: site.directory, env: site.env }), onHeld };
    const first = await exportSite({ ...options, file: join(work, 'first.konzilo'), beyond: { earlier: null } });
    const line = 'A line saved between the two archives.';
    const { text } = await fileOf(post);
    await save(post, `${text.trimEnd()}\n\n${line}\n`, 'Saved between the two archives');
    const second = await exportSite({ ...options, file: join(work, 'second.konzilo'), beyond: { earlier: first.left } });
    assert.deepEqual(drivers, ['none', 'none']);
    rmSync(first.file);
    const into = join(work, 'second');
    await readArchive(second.file, { into, core: CORE_VERSION, forgejo: manifestForgejo() });
    const clone = join(work, 'second-source');
    git(work, 'clone', '--quiet', join(into, 'forgejo/repositories', site.name, 'source.bundle'), clone);
    assert.match(readFileSync(join(clone, post), 'utf8'), new RegExp(`${BETWEEN}\\n\\n${line}`));
    assert.deepEqual(second.manifest.parts.filter(({ path }) => path.startsWith('forgejo/lfs/')), first.manifest.parts.filter(({ path }) => path.startsWith('forgejo/lfs/')));
    assert.ok(second.manifest.parts.some(({ path }) => path.startsWith('release/')));
  }, { timeout: 600_000 });

  test('has konzilo export make its archive by the same way, and no container mount Docker\'s socket', async () => {
    const made = konzilo('export', '--whole', '--unlocked', work);
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stderr, /collecting the site and the release in use from the site's project/);
    const config = JSON.parse(site.compose('config', '--format', 'json'));
    for (const [name, { volumes = [] }] of Object.entries(config.services)) {
      assert.ok(!volumes.some(({ source }) => /docker\.sock/.test(source ?? '')), name);
    }
    assert.equal(inBackup('ls', '/backup-control').trim(), 'state.json', 'no mark left behind');
    assert.equal(inBackup('find', '/backup-work/runs', '-mindepth', '2').trim(), '', 'nor any part or archive in a run\'s own folder');
  }, { timeout: 600_000 });

  test('lets the saves go at once where the collection that holds them is stopped, and within seconds where it is killed', async () => {
    // Whether the web server finds the saves held now.
    const held = () => execFileSync('docker', ['exec', `${site.name}-web-1`, 'sh', '-c', 'ls /srv/backup-control | grep -c "^saves-held-$(date +%s)$" || true'], { encoding: 'utf8' }).trim() === '1';
    // A collection for an export, in a container of its own apart from this test, which holds the
    // saves and waits there for a line on its standard input, kept open; once the web server finds
    // them held, the container's end, as `docker wait` gives it.
    const holding = async (name) => {
      execFileSync('docker', siteCompose(site.directory, ['--progress', 'quiet', 'run', '--detach', '--no-deps', '--name', name, 'collect', 'node', '/konzilo/bin/konzilo-backup.js', 'parts', '--site', '--whole', '--go']), { cwd: site.directory, env: site.env, stdio: 'pipe' });
      for (const until = Date.now() + 25_000; !held();) {
        if (Date.now() > until) assert.fail(`the collection did not hold the saves: ${execFileSync('docker', ['logs', name], { encoding: 'utf8', stdio: 'pipe' })}`);
        await wait(100);
      }
      return () => {
        const status = Number(execFileSync('docker', ['wait', name], { encoding: 'utf8' }).trim());
        execFileSync('docker', ['rm', name], { stdio: 'pipe' });
        return status;
      };
    };
    const saveTakes = async (line) => {
      const { text } = await fileOf(post);
      const started = Date.now();
      await save(post, `${text}\n${line}\n`, line);
      return Date.now() - started;
    };

    const stopped = await holding(`${site.name}-stopped`);
    execFileSync('docker', ['kill', '--signal', 'TERM', `${site.name}-stopped`], { stdio: 'pipe' });
    assert.equal(stopped(), 143, 'a stopped collection fails, as a shell has a signal end it');
    assert.equal(held(), false, 'and lets the saves go at once');
    assert.ok(await saveTakes('Saved after a stopped collection.') < 5000);

    // A collection killed lets nothing go, and its hold, written a few seconds ahead, ends by itself
    // as those seconds pass, whoever is left to take it away.
    const killed = await holding(`${site.name}-killed`);
    const killedAt = Math.floor(Date.now() / 1000);
    execFileSync('docker', ['kill', `${site.name}-killed`], { stdio: 'pipe' });
    assert.equal(killed(), 137);
    const left = execFileSync('docker', ['exec', `${site.name}-web-1`, 'ls', '/srv/backup-control'], { encoding: 'utf8' }).split('\n').map((name) => /^saves-held-(\d+)$/.exec(name)?.[1]).filter(Boolean).map(Number);
    assert.ok(left.length > 0, 'the hold left as it was');
    assert.ok(Math.max(...left) <= killedAt + HELD_AHEAD + 1, `written ${Math.max(...left) - killedAt} seconds ahead at most`);
    for (const until = Date.now() + (HELD_AHEAD + 3) * 1000; held();) {
      assert.ok(Date.now() < until, 'the hold of a killed collection ends by itself within seconds');
      await wait(200);
    }
    assert.ok(await saveTakes('Saved after a killed collection.') < 5000);
  }, { timeout: 600_000 });

  test('restores the second of an update\'s two backups, taken before a purge of a passage, making the purge again before the site opens, and says so', async () => {
    // The Admin takes the passage out of the post by hand, and then purges it from every revision.
    const { text } = await fileOf(post);
    await save(post, text.replace(`Ask ${PASSAGE} about it.`, 'Ask the office about it.'), 'Leave the contact out');
    await until('the build of the save without it', () => site.compose('exec', '-T', 'builder', 'sh', '-c', `grep -rl "${PASSAGE}" /public/current/pages || true`).trim() === '');
    // An update's first backup, taken before the purge, and its second after it: the purge waits for
    // neither, and nothing of the first is then taken, which goes before the second is collected.
    const said = [];
    const child = asking();
    const ended = new Promise((go) => child.on('close', go));
    const program = twoBackups(child, { heard(line) {
      if (line === `${BACKUP_SAYS}${NONE_KEPT}`) said.push(line);
    } });
    const first = backupTaken(await program.answer());
    assert.deepEqual(kept(), ['earlier.konzilo']);
    const asked = await service('/_konzilo/purge', { method: 'POST', body: JSON.stringify({ passage: PASSAGE, course: 'anyway' }) });
    assert.equal(asked.status, 202, JSON.stringify(asked.body));
    const purged = await until('the purge', async () => {
      const { body } = await service('/_konzilo/purge');
      return ['done', 'failed'].includes(body.purge?.state) && body.purge;
    }, 900_000);
    assert.equal(purged.state, 'done', JSON.stringify(purged));
    // The backup takes the purge in, and notes it at its destination.
    await until('the purge noted at the destination', () => inBackup('ls', '/purges-made').trim() === '');
    const noted = JSON.parse(execFileSync('docker', siteCompose(site.directory, ['run', '--rm', '--no-deps', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'purges', '1']), { cwd: site.directory, env: site.env, encoding: 'utf8' }));
    assert.equal(noted.purges.length, 1);
    assert.equal(noted.purges[0].request.passage, PASSAGE);
    program.ask(first.destination);
    const second = backupTaken(await program.answer(), first.destination);
    assert.equal(await ended, 0);
    assert.notEqual(second.snapshot, first.snapshot);
    assert.equal(said.length, 1);
    assert.deepEqual(kept(), []);

    // Another, of the deleted post, asked for as its program does not run, so that it is not made before
    // the restore, which keeps it.
    site.compose('stop', 'purge');
    const waits = await service('/_konzilo/purge', { method: 'POST', body: JSON.stringify({ path: DELETED.path, course: 'anyway' }) });
    assert.equal(waits.status, 202, JSON.stringify(waits.body));

    // The restore removes the site's volumes, what the sources' container keeps its records in
    // among them, which are read first where the run records its reach (reach.js).
    const restored = readReachAround(site.env, () => konzilo('restore', '--replace', snapshot.slice(0, 8)));
    assert.equal(restored.status, 0, restored.stderr);
    assert.equal(restored.stdout.trim(), snapshot);
    assert.match(restored.stderr, new RegExp(`konzilo: restored the site ${site.name} from the snapshot ${snapshot.slice(0, 8)} of destination 1, taken `));
    assert.match(restored.stderr, /konzilo: made again the purge of a passage, asked for by [^\n]*konzilo\)? at \d{4}-/);
    assert.doesNotMatch(restored.stderr + restored.stdout, new RegExp(PASSAGE), 'the passage is never said');
    assert.match(restored.stderr, /konzilo: keeping the purge of articles\/0d0e0f0a0b0c\.md, which [^\n]+ asked for, to be made once the site has been built/);
    site.up();
    const madeLater = await until('the purge that was asked for, made once the site is up', async () => {
      const { body } = await service('/_konzilo/purge');
      return ['done', 'failed'].includes(body?.purge?.state) && body.purge;
    }, 900_000);
    assert.deepEqual([madeLater.id, madeLater.state], [waits.body.purge.id, 'done'], JSON.stringify(madeLater));
    assert.deepEqual(clonedAnew(site, 'source', DELETED.says, { anyCase: true }).marked, []);
    for (const name of ['source', 'content']) {
      const { marked, messages } = clonedAnew(site, name, PASSAGE, { anyCase: true });
      assert.deepEqual({ marked, messages }, { marked: [], messages: 0 }, name);
    }
    assert.equal(site.compose('exec', '-T', 'builder', 'sh', '-c', `grep -rl "${PASSAGE}" /public/ || true`).trim(), '', 'nowhere on the site');
    assert.match((await fileOf(post)).text, /Ask\s+about it\./, 'the post stands, the passage taken out of it, nothing in its place');
    assert.ok((await fileOf(post)).text.includes(BETWEEN), 'what was saved between the two backups of the update');
    const uploaded = await get(`${site.origin.git}/api/v1${repository()}/media/media/between.bin`, { headers: { authorization: `token ${token}` } });
    assert.equal(createHash('sha256').update(Buffer.from(await uploaded.arrayBuffer())).digest('hex'), createHash('sha256').update(UPLOADED).digest('hex'), 'and an original uploaded between them');
  }, { timeout: 1_800_000 });

  // The Forgejo version the core pins, as an archive's manifest names it.
  function manifestForgejo() {
    return execFileSync(join(core, 'scripts/versions'), ['FORGEJO'], { encoding: 'utf8' }).trim();
  }
  // The size of the snapshot's archive, as read back above.
  function readArchiveSize() {
    return readFileSync(join(work, 'snapshot.konzilo')).length;
  }
});
