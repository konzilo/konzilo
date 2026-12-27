// A folder as a tar and back, as an export takes a volume out of a throwaway container and an
// import puts one in: files, empty folders and hard links come back as they were, and a member
// outside the folder or a symbolic link is refused.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';

import { extractTar, folderTar } from '../src/archive/files.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-files-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const LONG = `${'a-folder-with-a-long-name/'.repeat(8)}objects/pack/pack-0123456789abcdef0123456789abcdef01234567.pack`;

test('a folder written as a tar comes back whole, its empty folders and long paths among it', async () => {
  const from = join(folder, 'from');
  mkdirSync(join(from, 'repository.git/refs/tags'), { recursive: true });
  mkdirSync(join(from, 'repository.git/objects/info'), { recursive: true });
  writeFileSync(join(from, 'repository.git/HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(join(from, 'large'), Buffer.alloc(70_000, 9));
  writeFileSync(join(from, 'empty'), '');
  mkdirSync(join(from, LONG, '..'), { recursive: true });
  writeFileSync(join(from, LONG), 'pack');
  const to = join(folder, 'to');
  await extractTar(Readable.from(folderTar(from)), to);
  assert.equal(readFileSync(join(to, 'repository.git/HEAD'), 'utf8'), 'ref: refs/heads/main\n');
  assert.ok(statSync(join(to, 'repository.git/refs/tags')).isDirectory(), 'the empty folder');
  assert.deepEqual(readdirSync(join(to, 'repository.git/objects/info')), []);
  assert.deepEqual(readFileSync(join(to, 'large')), Buffer.alloc(70_000, 9));
  assert.equal(readFileSync(join(to, 'empty'), 'utf8'), '');
  assert.equal(readFileSync(join(to, LONG), 'utf8'), 'pack');
});

test('the tar a system\'s own tar reads, as a throwaway container\'s does', async () => {
  const from = join(folder, 'system-from');
  mkdirSync(join(from, 'state/people'), { recursive: true });
  writeFileSync(join(from, 'state/people/anna-totp'), 'KEY\n');
  const file = join(folder, 'system.tar');
  const chunks = [];
  for await (const chunk of folderTar(from)) chunks.push(chunk);
  writeFileSync(file, Buffer.concat(chunks));
  const listed = spawnSync('tar', ['-tf', file], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(listed.stdout.trim().split('\n'), ['state/', 'state/people/', 'state/people/anna-totp']);
});

test('reads a system\'s tar with a hard link as a copy of the file it names', async () => {
  const from = join(folder, 'linked');
  mkdirSync(join(from, 'pages'), { recursive: true });
  writeFileSync(join(from, 'pages/report.pdf'), '%PDF');
  linkSync(join(from, 'pages/report.pdf'), join(from, 'pages/same.pdf'));
  const made = spawnSync('tar', ['-cf', '-', '-C', from, '.'], { maxBuffer: 1 << 24 });
  assert.equal(made.status, 0);
  const to = join(folder, 'linked-to');
  await extractTar(Readable.from([made.stdout]), to);
  assert.equal(readFileSync(join(to, 'pages/same.pdf'), 'utf8'), '%PDF');
  assert.equal(readFileSync(join(to, 'pages/report.pdf'), 'utf8'), '%PDF');
});

test('refuses a symbolic link', async () => {
  const from = join(folder, 'symbolic');
  mkdirSync(from);
  symlinkSync('/etc/passwd', join(from, 'passwd'));
  const made = spawnSync('tar', ['-cf', '-', '-C', from, '.'], { maxBuffer: 1 << 24 });
  await assert.rejects(extractTar(Readable.from([made.stdout]), join(folder, 'symbolic-to')), /passwd/);
});
