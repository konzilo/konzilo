// `konzilo export` (ADR 0006, ADR 0099), with the project's collection of the parts stood in for:
// an archive whose parts came back without one it cannot be without is refused, as one whose
// collection was stopped before its end would leave out, and nothing is written; and one whose
// collection left out the release in use, built before the last purge, holds the site alone, or,
// of the release alone, is refused, saying why; and one made after another, as an update's second is,
// asks the collection for what has changed since alone, and is whole by itself.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline';
import { PassThrough, Readable, Writable } from 'node:stream';
import { after, test } from 'node:test';

import { ExportRefusal, exportSite } from '../src/archive/export.js';
import { folderTar } from '../src/archive/files.js';
import { readArchive } from '../src/archive/index.js';
import { coreVersion } from '../src/archive/version.js';
import { noteCollection } from '../src/backup/beyond.js';
import { collectParts } from '../src/backup/collect.js';
import { diagnostic, WITHOUT_RELEASE } from '../src/backup/diagnostics.js';
import { collectionFor } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { ORIGINAL, sha256, siteVolumes } from './lib/site-volumes.mjs';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-export-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' } });
const site = join(folder, 'acme');
mkdirSync(site);
git(site, 'init', '-q', '-b', 'main');
writeFileSync(join(site, 'site-description.json'), '{}\n');
git(site, 'add', '.');
git(site, 'commit', '-q', '-m', 'The site');

// The parts the collection hands back, each path with its text.
function partsFolder(parts) {
  const into = mkdtempSync(join(folder, 'parts-'));
  for (const [path, text] of Object.entries(parts)) {
    mkdirSync(join(into, path, '..'), { recursive: true });
    writeFileSync(join(into, path), text);
  }
  return into;
}

// Docker, its collection a child that writes the tar of `parts`, says `said` on its standard
// error, and ends with `status`.
function dockerHanding(parts, status = 0, said = '') {
  return {
    project: () => ({ site: 'acme', forgejo: '17.0.3', hosts: ['localhost'] }),
    collect() {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stderr = new PassThrough();
      // It ends once it has written the whole tar, as a program does.
      child.stdout = Readable.from((async function* written() {
        yield* folderTar(partsFolder(parts));
        setImmediate(() => {
          child.stderr.end(said);
          child.emit('close', status);
        });
      })());
      return child;
    },
  };
}

const WHOLE = { 'site.bundle': 'bundle', 'forgejo/forgejo.db': 'db', 'service/service.sqlite': 'db', 'state/instance-token': 'token', 'release/pages/index.html': '<!doctype html>' };

test('refuses an archive whose parts lack one it cannot be without, and writes nothing', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  const { 'service/service.sqlite': left, ...without } = WHOLE;
  assert.ok(left);
  await assert.rejects(exportSite({ folder: site, file: target, holds: ['site', 'release'], kind: 'whole', docker: dockerHanding(without) }), (error) => error instanceof ExportRefusal && /without service\/service\.sqlite/.test(error.message));
  assert.deepEqual(readdirSync(target), []);
});

test('refuses an archive whose collection was stopped, whatever it handed back', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  await assert.rejects(exportSite({ folder: site, file: target, holds: ['site', 'release'], kind: 'whole', docker: dockerHanding(WHOLE, 143) }), /Collecting the site's parts failed \(143\)/);
  assert.deepEqual(readdirSync(target), []);
});

test('answers a collection that ended before it was written to by its status, as any other of its failures, and writes nothing', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  const gone = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' });
  const docker = {
    ...dockerHanding({}),
    collect() {
      // It says that it holds the saves, and has ended before the line it waits for is written.
      const child = new EventEmitter();
      child.stdin = new Writable({ write: (chunk, encoding, done) => done(gone()), final: (done) => done(gone()) });
      child.stderr = new PassThrough();
      child.stdout = Readable.from([]);
      child.stderr.write('konzilo-backup: held\n');
      setTimeout(() => {
        child.stderr.end('Fatal: the saves could not be held\n');
        child.emit('close', 1);
      }, 20);
      return child;
    },
  };
  await assert.rejects(exportSite({ folder: site, file: target, holds: ['site', 'release'], kind: 'whole', docker }), /Collecting the site's parts failed \(1\): Fatal: the saves could not be held/);
  assert.deepEqual(readdirSync(target), []);
});

const LEFT_OUT = 'konzilo-backup: without the release in use: it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew\n';

test('writes the site without the release in use where the collection left it out, its manifest holding the site alone, and says why', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  const { 'release/pages/index.html': release, ...withoutRelease } = WHOLE;
  assert.ok(release);
  const said = [];
  const exported = await exportSite({ folder: site, file: target, holds: ['site', 'release'], kind: 'whole', docker: dockerHanding(withoutRelease, 0, LEFT_OUT), log: (line) => said.push(line) });
  assert.deepEqual(exported.manifest.holds, ['site']);
  assert.equal(exported.withoutRelease, 'it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew', 'why, for whoever exported it');
  assert.ok(said.includes('the archive leaves out the release in use: it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew'), said.join('\n'));
});

test('refuses an archive of the release alone where the collection left it out, saying why, and writes nothing', async () => {
  const target = mkdtempSync(join(folder, 'target-'));
  await assert.rejects(exportSite({ folder: site, file: target, holds: ['release'], kind: 'release', docker: dockerHanding({}, 0, LEFT_OUT) }), (error) => error instanceof ExportRefusal && error.message === 'the release in use is not exported: it was built before the purge done at 2026-12-17T04:00:00Z, and may hold what the purge took; the site\'s next build makes it anew. Export it once that build is done');
  assert.deepEqual(readdirSync(target), []);
});

// The bytes of a database whose schema is at the version `at`, with the tables `sql` makes.
function databaseAt(at, sql = '') {
  const file = join(mkdtempSync(join(folder, 'database-')), 'data.sqlite');
  const database = new DatabaseSync(file);
  database.exec(`${sql};PRAGMA user_version = ${at}`);
  database.close();
  return readFileSync(file);
}

test('names, as what made its data, the release an update that did not finish had moved the data to, so that none that cannot read it takes it', async () => {
  const server = join(folder, 'server', 'site');
  mkdirSync(join(folder, 'server'));
  git(folder, 'clone', '-q', site, server);
  const forgejo = (version) => databaseAt(0, `CREATE TABLE version (id INTEGER, version INTEGER);INSERT INTO version VALUES (1, ${version})`);
  const mark = (state) => writeFileSync(join(folder, 'server', 'update-unfinished'), `${JSON.stringify({ at: '2026-12-17T12:00:00Z', from: 'a'.repeat(40), to: 'b'.repeat(40), inUse: coreVersion(), version: '98.7.6', moved: true, repository: false, hosts: [], backup: { destination: 1, snapshot: 'c'.repeat(64) }, data: { forgejo: { version: 305 }, service: 23 }, ...state })}\n`);
  const madeBy = async (parts, holds = ['site']) => {
    const { manifest } = await exportSite({ folder: server, file: mkdtempSync(join(folder, 'target-')), holds, kind: holds.includes('site') ? 'whole' : 'release', docker: dockerHanding(parts) });
    return manifest.core;
  };
  const parts = (moved = {}) => ({ 'site.bundle': 'bundle', 'state/instance-token': 'token', 'forgejo/forgejo.db': forgejo(moved.forgejo ?? 305), 'service/service.sqlite': databaseAt(moved.service ?? 23) });
  assert.equal(await madeBy(parts({ service: 24 })), coreVersion(), 'with no update');
  mark();
  assert.equal(await madeBy(parts()), coreVersion(), 'where nothing moved');
  assert.equal(await madeBy(parts({ service: 24 })), '98.7.6');
  assert.equal(await madeBy(parts({ forgejo: 306 })), '98.7.6');
  // Data whose version cannot be read may have moved.
  const { 'release/pages/index.html': page, ...unread } = WHOLE;
  assert.equal(await madeBy(unread), '98.7.6');
  assert.equal(await madeBy({ 'release/pages/index.html': page }, ['release']), coreVersion(), 'the release alone holds no data');
});

test('writes an archive for the account that makes it alone to read, whoever\'s the site is, since a whole one left unlocked holds every secret', async () => {
  const { file } = await exportSite({ folder: site, file: mkdtempSync(join(folder, 'target-')), holds: ['site', 'release'], kind: 'whole', docker: dockerHanding(WHOLE) });
  const { mode, uid } = statSync(file);
  assert.deepEqual([mode & 0o777, uid], [0o600, process.getuid()]);
});

test('refuses an archive this account cannot write where it is to go, before it collects anything, saying where it can go', { skip: process.getuid() === 0 && 'root writes in every folder' }, async () => {
  const closed = mkdtempSync(join(folder, 'closed-'));
  chmodSync(closed, 0o555);
  const collected = [];
  const docker = { ...dockerHanding(WHOLE), collect: (...args) => collected.push(args) };
  const exporting = (file) => exportSite({ folder: site, file, holds: ['site', 'release'], kind: 'whole', docker, made: new Date('2026-12-26T12:00:00Z') });
  try {
    for (const [file, name] of [[closed, 'acme-20261226T120000Z.konzilo'], [join(closed, 'live.konzilo'), 'live.konzilo']]) {
      await assert.rejects(exporting(file), (error) => error instanceof ExportRefusal && error.message === `this account cannot write in ${closed}, where the archive is to go. Name a file in a folder of its own, such as ${join(homedir(), name)}, last on the command line`);
    }
    await assert.rejects(exporting(join(closed, 'none', 'live.konzilo')), (error) => error instanceof ExportRefusal && error.message === `the archive is to be written in ${join(closed, 'none')}, and there is no such folder`);
    assert.deepEqual(collected, []);
  } finally {
    chmodSync(closed, 0o755);
  }
});

// Docker, its collection the project's own (src/backup/collect.js) of the volumes `volumes`, as the
// backup's program makes one for an export: told, with `--beyond`, in the first line of its standard
// input what the archive before holds, and saying in the tar what it left out. `asked` gathers what
// it was told, and `sent` the paths it sent back.
function dockerCollecting(volumes, { asked = [], sent = [] } = {}) {
  return {
    project: () => ({ site: 'acme', forgejo: '17.0.3', hosts: ['localhost'] }),
    collect(args) {
      const child = new EventEmitter();
      Object.assign(child, { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
      const lines = createInterface({ input: child.stdin })[Symbol.asyncIterator]();
      (async () => {
        const earlier = args.includes('--beyond') ? JSON.parse((await lines.next()).value) : null;
        asked.push(earlier);
        const into = mkdtempSync(join(folder, 'collected-'));
        const collected = await collectParts({ into, work: `${into}-work`, collection: collectionFor('export'), folders: volumes.folders, earlier, settle: 0, log: (line) => child.stderr.write(diagnostic(line)), async onHeld() {
          child.stderr.write('konzilo-backup: held\n');
          assert.equal((await lines.next()).value, 'go');
        } });
        sent.push(collected.parts.map(({ path }) => path));
        if (args.includes('--beyond')) await noteCollection(into, collected);
        if (collected.withoutRelease) child.stderr.write(diagnostic(`${WITHOUT_RELEASE}${collected.withoutRelease}`));
        Readable.from(folderTar(into)).pipe(child.stdout).on('finish', () => {
          child.stderr.end();
          child.emit('close', 0);
        });
      })().catch((error) => {
        child.stderr.end(`${error.stack}\n`);
        child.stdout.end();
        child.emit('close', 1);
      });
      return child;
    },
  };
}

test('writes an archive after another from what has changed alone, whole by itself once the first is gone', async () => {
  const volumes = siteVolumes(join(folder, 'volumes-of-acme'));
  const sent = [];
  const asked = [];
  const docker = dockerCollecting(volumes, { sent, asked });
  const target = mkdtempSync(join(folder, 'target-'));
  const options = { folder: site, holds: ['site', 'release'], kind: 'whole', docker };
  const first = await exportSite({ ...options, file: join(target, 'first.konzilo'), beyond: { earlier: null } });
  assert.equal(first.left.file, first.file);
  const uploaded = volumes.upload('uploaded between the two');
  const second = await exportSite({ ...options, file: join(target, 'second.konzilo'), beyond: { earlier: first.left } });
  assert.deepEqual(asked.map((one) => one && Object.keys(one)), [null, ['madeOf', 'parts']]);
  assert.ok(sent[0].includes('site.bundle') && sent[0].includes(`forgejo/lfs/${sha256(ORIGINAL)}`));
  assert.deepEqual(sent[1], ['forgejo/forgejo.db', 'forgejo/keys/app.ini', `forgejo/lfs/${uploaded}`, 'service/service.sqlite', 'state/instance-token']);
  rmSync(first.file);

  const into = join(target, 'read');
  const manifest = await readArchive(second.file, { into, core: coreVersion(), forgejo: '17.0.3' });
  assert.equal(readFileSync(join(into, 'forgejo/lfs', uploaded), 'utf8'), 'uploaded between the two');
  assert.equal(readFileSync(join(into, 'forgejo/lfs', sha256(ORIGINAL)), 'utf8'), ORIGINAL);
  assert.equal(readFileSync(join(into, 'release/pages/index.html'), 'utf8'), '<!doctype html>');
  const paths = ({ parts }) => parts.map(({ path }) => path).sort();
  assert.deepEqual(paths(manifest), [...paths(first.manifest), `forgejo/lfs/${uploaded}`].sort(), 'with nothing of how it was collected');
  assert.equal(statSync(second.file).mode & 0o777, 0o600);
});

test('lets the archive before go before the parts come, where a purge since leaves nothing of it to take, so that the site is on the disk no more times than for one', async () => {
  const volumes = siteVolumes(join(folder, 'volumes-with-a-purge'));
  volumes.save({ 'secret.md': '# Words to purge\n' });
  const oid = volumes.upload('an original to purge');
  const sent = [];
  const target = mkdtempSync(join(folder, 'target-'));
  const options = { folder: site, holds: ['site', 'release'], kind: 'whole', docker: dockerCollecting(volumes, { sent }) };
  const first = await exportSite({ ...options, file: join(target, 'first.konzilo'), beyond: { earlier: null } });
  const there = [];
  const onHeld = async () => there.push(existsSync(first.file));
  volumes.upload('uploaded between the two');
  await exportSite({ ...options, file: join(target, 'after-an-upload.konzilo'), beyond: { earlier: first.left }, onHeld });
  volumes.purge({ path: 'secret.md', oid, at: '2026-12-17T05:00:00.000Z', control: buildControl(volumes.folders.control) });
  const second = await exportSite({ ...options, file: join(target, 'second.konzilo'), beyond: { earlier: first.left }, onHeld });
  assert.deepEqual(there, [true, false]);
  assert.ok(sent[2].includes('site.bundle') && sent[2].includes(`forgejo/lfs/${sha256(ORIGINAL)}`), 'all of it anew');
  assert.equal(readFileSync(second.file).includes('an original to purge'), false);
});

test('asks nothing of the kind for an export of a person\'s own', async () => {
  const asked = [];
  const plain = dockerHanding(WHOLE);
  const collect = (args) => {
    asked.push(args);
    return plain.collect(args);
  };
  const { left } = await exportSite({ folder: site, file: mkdtempSync(join(folder, 'target-')), holds: ['site', 'release'], kind: 'whole', docker: { ...plain, collect } });
  assert.deepEqual(asked, [['parts', '--site', '--release', '--whole', '--go']]);
  assert.equal(left, undefined);
});
