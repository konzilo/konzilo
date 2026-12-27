// The archive's format (ADR 0006): an uncompressed POSIX tar, the manifest first, the
// instruction beside it, and the parts handed to the writer, read back into a folder with the
// same parts and the same manifest. No container and no network.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';

import { archiveName, FORMAT, FORMAT_STEPS, readArchive, writeArchive } from '../src/archive/index.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-format-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

let made = 0;
const fresh = (name) => join(folder, `${name}-${(made += 1)}`);

// A part given by its file on disk, as an export hands over what it copied out of a volume.
function onDisk(bytes) {
  const file = fresh('part');
  writeFileSync(file, bytes);
  return file;
}

const READER = { core: '0.32.0', forgejo: '17.0.2' };
const MOMENT = new Date('2026-12-08T09:38:05.123Z');

const SITE_PARTS = () => [
  { path: 'site.bundle', file: onDisk('# v2 git bundle\n') },
  { path: 'forgejo/forgejo.db', bytes: Buffer.from('SQLite format 3\0') },
  { path: 'forgejo/repositories/acme/source.bundle', file: onDisk('source') },
  { path: 'forgejo/repositories/acme/content.bundle', file: onDisk('content') },
  { path: 'forgejo/lfs/9f/86/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', file: onDisk(Buffer.alloc(70_000, 7)) },
  { path: 'service/service.sqlite', bytes: Buffer.alloc(0) },
];
const WHOLE_ONLY = () => [
  { path: 'forgejo/keys/app.ini', bytes: Buffer.from('[security]\nSECRET_KEY = s\n') },
  { path: 'state/instance-token', bytes: Buffer.from('token') },
];
// A page whose path is longer than a tar header's 100 characters, as a release's may be.
const LONG = `release/${'a-rather-long-slug-of-a-post/'.repeat(9)}index.html`;
const RELEASE_PARTS = () => [
  { path: 'release/index.html', bytes: Buffer.from('<!doctype html><title>Acme</title>') },
  { path: LONG, bytes: Buffer.from('<!doctype html><title>Deep</title>') },
];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const bytesOf = (part) => (part.bytes ?? readFileSync(part.file));

for (const [kind, holds, parts] of [
  ['whole', ['site', 'release'], () => [...SITE_PARTS(), ...WHOLE_ONLY(), ...RELEASE_PARTS()]],
  ['whole', ['site'], () => [...SITE_PARTS(), ...WHOLE_ONLY()]],
  ['scrubbed', ['site', 'release'], () => [...SITE_PARTS(), ...RELEASE_PARTS()]],
  ['release', ['release'], RELEASE_PARTS],
]) {
  test(`writes a ${kind} archive holding ${holds.join(' and ')} and reads it back with the same parts and manifest`, async () => {
    const given = parts();
    const file = fresh('archive');
    const written = await writeArchive(file, {
      kind, holds, site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'],
      ...(holds.includes('site') ? { visitorsLeftOnServer: false } : {}),
      instruction: (manifest) => `# The archive of ${manifest.site}\n`,
      parts: given,
    });
    assert.equal(written.format, FORMAT);
    assert.equal(written.format, 1, 'the first format');
    assert.equal(written.kind, kind);
    assert.deepEqual(written.holds, holds);
    assert.equal(written.site, 'acme');
    assert.equal(written.made, '2026-12-08T09:38:05Z', 'in UTC, to the second');
    assert.equal(written.core, '0.32.0');
    assert.equal(written.forgejo, '17.0.2');
    assert.deepEqual(written.hosts, ['localhost']);
    if (holds.includes('site')) assert.equal(written.visitorsLeftOnServer, false);
    else assert.equal(Object.hasOwn(written, 'visitorsLeftOnServer'), false, 'which means nothing for the release alone');
    const expected = [{ path: 'README.md', size: 22, sha256: sha256('# The archive of acme\n') },
      ...given.map((part) => ({ path: part.path, size: bytesOf(part).length, sha256: sha256(bytesOf(part)) }))];
    assert.deepEqual(written.parts, expected);

    const into = fresh('read');
    const read = await readArchive(file, { into, ...READER });
    assert.deepEqual(read, written);
    assert.equal(readFileSync(join(into, 'README.md'), 'utf8'), '# The archive of acme\n');
    for (const part of given) assert.deepEqual(readFileSync(join(into, part.path)), bytesOf(part), part.path);
    assert.deepEqual(JSON.parse(readFileSync(join(into, 'konzilo-archive.json'), 'utf8')), written, 'the manifest is beside the parts');
  });
}

test('is an uncompressed POSIX tar whose first member is the manifest, then the instruction', async () => {
  const file = fresh('archive');
  await writeArchive(file, {
    kind: 'release', holds: ['release'], site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['acme.example'],
    instruction: '# Acme\n', parts: RELEASE_PARTS(),
  });
  const tar = readFileSync(file);
  assert.equal(tar.length % 512, 0, 'in blocks of 512 bytes');
  const name = (at) => tar.subarray(at, at + 100).toString('utf8').replace(/\0.*$/s, '');
  assert.equal(name(0), 'konzilo-archive.json');
  assert.equal(tar.subarray(257, 263).toString('latin1'), 'ustar\0', 'a POSIX header');
  const size = Number.parseInt(tar.subarray(124, 136).toString('latin1'), 8);
  const second = 512 + Math.ceil(size / 512) * 512;
  assert.equal(name(second), 'README.md');
  assert.deepEqual(tar.subarray(-1024), Buffer.alloc(1024), 'ending in two empty blocks');
  assert.ok(tar.includes(Buffer.from('<title>Acme</title>')), 'with nothing compressed');
});

test('names its file by the site and the moment it was made, in UTC', () => {
  assert.equal(archiveName('acme', MOMENT), 'acme-20261208T093805Z.konzilo');
  assert.equal(archiveName('acme', new Date('2027-01-02T03:04:05+02:00')), 'acme-20270102T010405Z.konzilo');
});

test('says that visitors\' data was left on the server', async () => {
  const file = fresh('archive');
  const written = await writeArchive(file, {
    kind: 'scrubbed', holds: ['site'], visitorsLeftOnServer: true, site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2',
    hosts: ['localhost'], instruction: '# Acme\n', parts: SITE_PARTS(),
  });
  assert.equal(written.visitorsLeftOnServer, true);
  assert.equal((await readArchive(file, { into: fresh('read'), ...READER })).visitorsLeftOnServer, true);
});

test('writes into a folder that does not exist yet, and nowhere else', async () => {
  const file = fresh('archive');
  await writeArchive(file, {
    kind: 'release', holds: ['release'], site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'],
    instruction: '# Acme\n', parts: RELEASE_PARTS(),
  });
  const existing = fresh('existing');
  mkdirSync(existing);
  await assert.rejects(readArchive(file, { into: existing, ...READER }), { name: 'ArchiveRefusal', code: 'exists', message: /exists already, and an archive is read into a folder of its own/ });
});

test('reads an archive from a stream, as one that is unlocked on its way in is', async () => {
  const file = fresh('archive');
  const written = await writeArchive(file, {
    kind: 'release', holds: ['release'], site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'],
    instruction: '# Acme\n', parts: RELEASE_PARTS(),
  });
  // In pieces of 100 bytes, so that no header comes whole.
  const bytes = readFileSync(file);
  const pieces = () => Readable.from(Array.from({ length: Math.ceil(bytes.length / 100) }, (_, index) => bytes.subarray(index * 100, (index + 1) * 100)));
  const into = fresh('read');
  assert.deepEqual(await readArchive(pieces, { into, ...READER }), written);
  assert.equal(readFileSync(join(into, LONG), 'utf8'), '<!doctype html><title>Deep</title>');
});

test('opens with the standard tar command, the long path and all', { skip: spawnSync('tar', ['--version']).status !== 0 && 'no tar here' }, async () => {
  const file = fresh('archive');
  await writeArchive(file, {
    kind: 'release', holds: ['release'], site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'],
    instruction: '# Acme\n', parts: RELEASE_PARTS(),
  });
  const listed = spawnSync('tar', ['-tf', file], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(listed.stdout.trim().split('\n'), ['konzilo-archive.json', 'README.md', 'release/index.html', LONG]);
});

test('brings an archive of an older format forward by its numbered steps, in order', async () => {
  const file = fresh('archive');
  await writeArchive(file, {
    kind: 'scrubbed', holds: ['site'], visitorsLeftOnServer: false, site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2',
    hosts: ['localhost'], instruction: '# Acme\n', parts: [{ path: 'site.bundle', bytes: Buffer.from('bundle') }],
  });
  const taken = [];
  // Format 2 moves the site's bundle into a folder of its own; format 3 lists a second host.
  const steps = [
    async ({ manifest, folder: where }) => {
      taken.push(manifest.format);
      mkdirSync(join(where, 'code'));
      renameSync(join(where, 'site.bundle'), join(where, 'code', 'site.bundle'));
      return { ...manifest, parts: manifest.parts.map((part) => (part.path === 'site.bundle' ? { ...part, path: 'code/site.bundle' } : part)) };
    },
    async ({ manifest }) => {
      taken.push(manifest.format);
      return { ...manifest, hosts: [...manifest.hosts, 'acme.localhost'] };
    },
  ];
  const into = fresh('read');
  const read = await readArchive(file, { into, ...READER, steps });
  assert.deepEqual(taken, [1, 2]);
  assert.equal(read.format, 3);
  assert.deepEqual(read.hosts, ['localhost', 'acme.localhost']);
  assert.equal(readFileSync(join(into, 'code', 'site.bundle'), 'utf8'), 'bundle');
  assert.deepEqual(JSON.parse(readFileSync(join(into, 'konzilo-archive.json'), 'utf8')), read);

  const parent = fresh('parent');
  mkdirSync(parent);
  const failing = [steps[0], async () => { throw new Error('a step that fails'); }];
  await assert.rejects(readArchive(file, { into: join(parent, 'read'), ...READER, steps: failing }), /a step that fails/);
  assert.deepEqual(readdirSync(parent), [], 'a step that fails leaves nothing written');
});

test('has no steps while format 1 is the only one', () => {
  assert.deepEqual(FORMAT_STEPS, []);
});

test('writes no archive that breaks its kind, over a file that exists, or from a part that changes meanwhile, and leaves no file behind', async () => {
  const base = { holds: ['site'], visitorsLeftOnServer: false, site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], instruction: '# Acme\n' };
  const secret = fresh('archive');
  await assert.rejects(writeArchive(secret, { ...base, kind: 'scrubbed', parts: [{ path: 'state/instance-token', bytes: Buffer.from('t') }] }), /only a whole one holds/);
  const release = fresh('archive');
  await assert.rejects(writeArchive(release, { ...base, kind: 'whole', parts: [{ path: 'release/index.html', bytes: Buffer.from('x') }] }), /which it says it does not hold/);
  const outside = fresh('archive');
  await assert.rejects(writeArchive(outside, { ...base, kind: 'whole', parts: [{ path: '../x', bytes: Buffer.from('x') }] }), /cannot hold a part/);
  for (const file of [secret, release, outside]) assert.throws(() => readFileSync(file), { code: 'ENOENT' });

  const existing = fresh('archive');
  writeFileSync(existing, 'mine');
  await assert.rejects(writeArchive(existing, { ...base, kind: 'whole', parts: [] }), { code: 'EEXIST' });
  assert.equal(readFileSync(existing, 'utf8'), 'mine');

  // A part whose file grows between its digest and its copy into the tar.
  const growing = onDisk('before');
  const changed = fresh('archive');
  await assert.rejects(writeArchive(changed, { ...base, kind: 'whole', instruction: () => { writeFileSync(growing, 'after, and longer'); return '# Acme\n'; }, parts: [{ path: 'site.bundle', file: growing }] }), /site\.bundle changed while the archive was written/);
  assert.throws(() => readFileSync(changed), { code: 'ENOENT' });
});

// A part may be taken from an archive written before, where it lies the same there (ADR 0099), read
// from that file and not laid out anew.
const ARCHIVED = { kind: 'whole', holds: ['site'], visitorsLeftOnServer: false, site: 'acme', made: MOMENT, core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], instruction: '# An archive\n' };
test('takes a part from within an archive written before, by where that one says it lies, and is read alone once that one is gone', async () => {
  const given = [...SITE_PARTS(), ...WHOLE_ONLY()];
  const first = fresh('archive');
  const places = new Map();
  const manifest = await writeArchive(first, { ...ARCHIVED, parts: given, placed: (path, at) => places.set(path, at) });
  assert.deepEqual([...places.keys()], given.map(({ path }) => path), 'where each part handed over begins');

  const second = fresh('archive');
  const anew = { path: 'service/service.sqlite', bytes: Buffer.from('a message') };
  const within = manifest.parts.filter(({ path }) => places.has(path) && path !== anew.path).map(({ path, size, sha256: digest }) => ({ path, within: { file: first, at: places.get(path), size, sha256: digest } }));
  await writeArchive(second, { ...ARCHIVED, parts: [...within, anew] });
  rmSync(first);
  const into = fresh('read');
  await readArchive(second, { into, ...READER });
  for (const part of given) assert.deepEqual(readFileSync(join(into, part.path)), Buffer.from(part.path === anew.path ? anew.bytes : bytesOf(part)), part.path);
});

test('writes no archive from a part that is no longer the same within the one before it, or lies past its end', async () => {
  const first = fresh('archive');
  const places = new Map();
  const manifest = await writeArchive(first, { ...ARCHIVED, parts: [...SITE_PARTS(), ...WHOLE_ONLY()], placed: (path, at) => places.set(path, at) });
  const { size, sha256: digest } = manifest.parts.find(({ path }) => path === 'site.bundle');
  const from = (at) => ({ path: 'site.bundle', within: { file: first, at, size, sha256: digest } });
  for (const [what, at] of [['another place', places.get('site.bundle') + 1], ['past the end', 1 << 30]]) {
    const file = fresh('archive');
    await assert.rejects(writeArchive(file, { ...ARCHIVED, parts: [from(at)] }), /site\.bundle changed while the archive was written/, what);
    assert.throws(() => readFileSync(file), { code: 'ENOENT' });
  }
});
