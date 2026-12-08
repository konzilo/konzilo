// The search for secrets at every depth (tests/lib/secrets.js), which the test that a scrubbed
// archive holds none stands on: it finds a value as typed, in hex and in base64 or base64url
// wherever it falls, in a tar's member, a SQLite file's free page, a Git object a bundle holds
// deflated or as a delta, and a compressed member, and finds nothing where none is.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';

import { secretsIn } from './lib/secrets.js';
import { tar } from './lib/tar.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-secret-search-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const SECRET = 'planted-secret-4711-harbour';
const found = (bytes) => secretsIn(bytes, { planted: SECRET }).map(({ how, where }) => `${how} ${where}`);

test('finds a value as typed, in hex, and in base64 and base64url at each place it may fall', () => {
  assert.deepEqual(found(Buffer.from(`before ${SECRET} after`)), ['raw ']);
  assert.deepEqual(found(Buffer.from(`x${Buffer.from(SECRET).toString('hex').toUpperCase()}x`)), ['hex ']);
  for (const before of ['', 'a', 'ab', 'abc']) {
    assert.ok(found(Buffer.from(Buffer.from(`${before}${SECRET}~~~`).toString('base64'))).includes('base64 '), `after ${before.length}`);
  }
  const url = Buffer.from(Buffer.from(`??${SECRET}??`).toString('base64url'));
  assert.ok(found(url).includes('base64url '));
  assert.deepEqual(found(Buffer.from('nothing of it here, not even planted-secret')), []);
});

test('finds it in a tar\'s member by its path, and inflated in a compressed member at any depth', () => {
  const inner = tar([{ name: 'deep/value.gz', body: gzipSync(Buffer.from(SECRET)) }]);
  const bytes = tar([
    { name: 'plain.txt', body: 'nothing' },
    { name: 'pages/index.html.br', body: brotliCompressSync(Buffer.from(`<p>${SECRET}</p>`)) },
    { name: 'inner.tar.gz', body: gzipSync(inner) },
    { name: 'blob.z', body: deflateSync(Buffer.from(Buffer.from(SECRET).toString('base64'))) },
  ]);
  const where = found(bytes);
  for (const one of ['raw /pages/index.html.br(brotli)', 'raw /inner.tar.gz(gzip)/deep/value.gz(gzip)', 'base64 /blob.z(zlib)']) assert.ok(where.includes(one), `${one} in ${where.join(', ')}`);
  assert.ok(!where.some((one) => one.startsWith('raw /inner') && !one.endsWith('(gzip)')), 'compressed, where it is not inflated');
});

test('finds it in a SQLite file\'s rows and in its free pages, where a row deleted left it', () => {
  const file = join(folder, 'free.sqlite');
  const database = new DatabaseSync(file);
  database.exec('PRAGMA secure_delete = OFF; CREATE TABLE kept (value TEXT); CREATE TABLE gone (value TEXT)');
  database.prepare('INSERT INTO kept VALUES (?)').run(`{"key":"${Buffer.from(SECRET).toString('base64url')}"}`);
  database.prepare('INSERT INTO gone VALUES (?)').run(`${SECRET}${'.'.repeat(5000)}`);
  database.exec('DELETE FROM gone');
  database.close();
  const where = found(readFileSync(file));
  assert.ok(where.includes('raw '), 'in a free page');
  assert.ok(where.includes('base64url [kept.value]'), 'in a row');
  assert.ok(!where.some((one) => one.includes('[gone.')), 'not in any row');
});

test('finds it in a Git object a bundle holds deflated, and in one stored as a delta', () => {
  const repository = join(folder, 'repository');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: repository, stdio: 'pipe' });
  execFileSync('git', ['init', '--quiet', repository]);
  const lines = Array.from({ length: 400 }, (_, index) => `line ${index} of the long file`);
  writeFileSync(join(repository, 'long.txt'), lines.join('\n'));
  git('add', '.');
  git('commit', '--quiet', '-m', 'first');
  lines[200] = `line 200 holds ${SECRET}`;
  writeFileSync(join(repository, 'long.txt'), lines.join('\n'));
  git('commit', '--quiet', '-am', 'second');
  git('rm', '--quiet', 'long.txt');
  git('commit', '--quiet', '-m', 'gone');
  git('bundle', 'create', '--quiet', join(folder, 'all.bundle'), '--all');
  const bundle = readFileSync(join(folder, 'all.bundle'));
  assert.ok(!bundle.includes(Buffer.from(SECRET)), 'deflated in the bundle');
  const where = found(bundle);
  assert.equal(where.length, 1);
  assert.match(where[0], /^raw \{[0-9a-f]{40}\}$/);
});
