// The search for secrets at every depth (tests/lib/secrets.js), which the test that a scrubbed
// archive holds none stands on: it finds a value as typed, in hex and in base64 or base64url
// wherever it falls, in a tar's member, a SQLite file's free page, a Git object a bundle holds
// deflated or as a delta, a compressed member, a ZIP's member, a PDF's deflated stream, a PNG's
// image data and compressed text, and Brotli no name says is there, and finds nothing where none
// is.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { brotliCompressSync, crc32, deflateRawSync, deflateSync, gzipSync } from 'node:zlib';

import { secretsIn } from './lib/secrets.js';
import { tar } from './lib/tar.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-secret-search-${process.pid}-`));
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

// A ZIP of `members`, each { name, body, deflated }, as a word processor's document is one, with
// sizes in a data descriptor after each member, as a writer that streams leaves them.
function zip(members) {
  const locals = [];
  const central = [];
  let at = 0;
  for (const { name, body, deflated = true } of members) {
    const plain = Buffer.from(body);
    const data = deflated ? deflateRawSync(plain) : plain;
    const named = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x08, 6);
    head.writeUInt16LE(deflated ? 8 : 0, 8);
    head.writeUInt16LE(named.length, 26);
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc32(plain), 4);
    descriptor.writeUInt32LE(data.length, 8);
    descriptor.writeUInt32LE(plain.length, 12);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x08, 8);
    entry.writeUInt16LE(deflated ? 8 : 0, 10);
    entry.writeUInt32LE(crc32(plain), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(plain.length, 24);
    entry.writeUInt16LE(named.length, 28);
    entry.writeUInt32LE(at, 42);
    const local = Buffer.concat([head, named, data, descriptor]);
    locals.push(local);
    central.push(Buffer.concat([entry, named]));
    at += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(members.length, 8);
  end.writeUInt16LE(members.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, directory, end]);
}

test('finds it in a ZIP\'s member, deflated or stored, by its name', () => {
  const docx = zip([{ name: '[Content_Types].xml', body: '<Types/>' }, { name: 'word/document.xml', body: `<w:t>${SECRET}</w:t>` }, { name: 'stored.txt', body: `plain ${SECRET}`, deflated: false }]);
  const where = found(tar([{ name: 'forgejo/lfs/4f2a', body: docx }]));
  for (const one of ['raw /forgejo/lfs/4f2a/word/document.xml', 'raw /forgejo/lfs/4f2a/stored.txt']) assert.ok(where.includes(one), `${one} in ${where.join(', ')}`);
});

test('finds it in a PDF\'s stream deflated by FlateDecode', () => {
  const content = deflateSync(Buffer.from(`BT /F1 12 Tf (${SECRET}) Tj ET`));
  const pdf = Buffer.concat([
    Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Length 5 >>\nstream\nplain\nendstream\nendobj\n2 0 obj\n<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`),
    content,
    Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'),
  ]);
  assert.ok(!pdf.includes(Buffer.from(SECRET)), 'deflated in the PDF');
  assert.deepEqual(found(pdf), ['raw #2(FlateDecode)']);
});

// A PNG's chunk of `type` holding `data`.
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, sum]);
}

test('finds it in a PNG\'s image data, its IDAT chunks taken together, and in its compressed text', () => {
  const image = deflateSync(Buffer.concat([Buffer.alloc(40), Buffer.from(SECRET), Buffer.alloc(40)]));
  const half = Math.floor(image.length / 2);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.alloc(13)),
    chunk('zTXt', Buffer.concat([Buffer.from('Comment\0\0'), deflateSync(Buffer.from(`note: ${SECRET}`))])),
    chunk('IDAT', image.subarray(0, half)),
    chunk('IDAT', image.subarray(half)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  assert.deepEqual(found(png).sort(), ['raw (IDAT)', 'raw (zTXt)']);
});

test('finds it in Brotli that no name says is there, as an LFS object with none, and leaves alone what is no Brotli', () => {
  const page = brotliCompressSync(Buffer.from(`<main>${'<p>The harbour at dusk.</p>'.repeat(80)}<p>${SECRET}</p></main>`));
  assert.ok(!page.includes(Buffer.from(SECRET)), 'compressed in the object');
  const where = found(tar([{ name: 'forgejo/lfs/9c1e', body: page }, { name: 'forgejo/lfs/77aa', body: Buffer.from('nothing compressed here at all') }]));
  assert.deepEqual(where, ['raw /forgejo/lfs/9c1e(brotli)']);
});
