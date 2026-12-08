// A search for secrets in every byte of a file at every depth, as a test that no secret is left
// needs it (ADR 0006): the file's own bytes, and then, layer by layer, whatever it holds: each
// member of a tar, each value of each row of a SQLite file, beside its pages, free ones among them,
// which its own bytes are, each Git object of a bundle, inflated and with its deltas resolved, and
// whatever is compressed, by gzip, zlib, Brotli or Zstandard, inflated. Each value is looked for as
// it was typed and as each place may store it: raw, in hex in either case, and in base64 and
// base64url at each of the three places a value may fall in a longer text of them. Written on its
// own terms, beside the core's reader of an archive, so that a fault of that reader hides nothing.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { brotliDecompressSync, gunzipSync, inflateSync, zstdDecompressSync } from 'node:zlib';

const BLOCK = 512;
const SQLITE = Buffer.from('SQLite format 3\0', 'latin1');
const BUNDLE = /^# v[23] git bundle\n/;

// What a value of `alphabet`'s base64 shows of `bytes` wherever they fall in a longer run of
// bytes: for each of the three places, the characters that the bytes alone decide.
function base64Forms(bytes, alphabet) {
  const forms = [];
  for (const before of [0, 1, 2]) {
    const total = before + bytes.length;
    const text = Buffer.concat([Buffer.alloc(before), bytes]).toString(alphabet).replace(/=+$/, '');
    const form = text.slice(before === 0 ? 0 : 4, Math.floor(total / 3) * 4);
    if (form.length >= 8) forms.push(form);
  }
  return forms;
}

// Each form `value` may be stored in, as { how, bytes }.
export function formsOf(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  const hex = bytes.toString('hex');
  return [
    { how: 'raw', bytes },
    { how: 'hex', bytes: Buffer.from(hex) },
    { how: 'hex', bytes: Buffer.from(hex.toUpperCase()) },
    ...base64Forms(bytes, 'base64').map((form) => ({ how: 'base64', bytes: Buffer.from(form) })),
    ...base64Forms(bytes, 'base64url').map((form) => ({ how: 'base64url', bytes: Buffer.from(form) })),
  ];
}

const octal = (field) => Number.parseInt(field.toString('latin1').replace(/[\0 ]+$/, '').trim() || '0', 8);
const isTar = (bytes) => bytes.length >= BLOCK && bytes.toString('latin1', 257, 262) === 'ustar';

// Each file a tar holds, as { path, content }, its pax and GNU names taken in.
function* tarMembers(bytes) {
  let at = 0;
  let long = null;
  while (at + BLOCK <= bytes.length) {
    const head = bytes.subarray(at, at + BLOCK);
    if (head.every((byte) => byte === 0)) break;
    const size = octal(head.subarray(124, 136));
    const type = String.fromCharCode(head[156]);
    const content = bytes.subarray(at + BLOCK, at + BLOCK + size);
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'x') {
      long = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(content.toString('utf8'))?.[1] ?? null;
      continue;
    }
    if (type === 'L') {
      long = content.toString('utf8').replace(/\0+$/, '');
      continue;
    }
    const prefix = head.toString('utf8', 345, 500).replace(/\0.*$/s, '');
    const name = head.toString('utf8', 0, 100).replace(/\0.*$/s, '');
    const path = long ?? (prefix ? `${prefix}/${name}` : name);
    long = null;
    if (type === '0' || type === '\0' || type === '7') yield { path, content };
  }
}

// What `bytes` inflate to, by the first of the ways that takes them, or null.
function inflated(bytes, path) {
  const tries = [];
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) tries.push(['gzip', gunzipSync]);
  if (bytes.length > 2 && (bytes[0] & 0x0f) === 8 && ((bytes[0] << 8) | bytes[1]) % 31 === 0) tries.push(['zlib', inflateSync]);
  if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0xfd2fb528) tries.push(['zstd', zstdDecompressSync]);
  if (/\.br$/.test(path)) tries.push(['brotli', brotliDecompressSync]);
  for (const [how, inflate] of tries) {
    try {
      return { how, bytes: inflate(bytes) };
    } catch {
      // Not of this kind after all.
    }
  }
  return null;
}

// Every value of every row of the SQLite file `bytes`, as bytes.
function* sqliteValues(bytes, work) {
  const file = join(work, `database-${Math.random().toString(36).slice(2)}.sqlite`);
  writeFileSync(file, bytes);
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name);
    for (const table of tables) {
      const statement = database.prepare(`SELECT * FROM "${table.replaceAll('"', '""')}"`);
      statement.setReadBigInts(true);
      for (const row of statement.iterate()) {
        for (const [column, value] of Object.entries(row)) {
          if (value instanceof Uint8Array) yield { where: `${table}.${column}`, bytes: Buffer.from(value) };
          else if (typeof value === 'string') yield { where: `${table}.${column}`, bytes: Buffer.from(value, 'utf8') };
        }
      }
    }
  } finally {
    database.close();
    rmSync(file, { force: true });
  }
}

// Every Git object of the bundle `bytes`, each inflated, with its deltas resolved, by Git itself.
function* bundleObjects(bytes, work) {
  const repository = mkdtempSync(join(work, 'bundle-'));
  const file = join(repository, 'the.bundle');
  writeFileSync(file, bytes);
  const git = (args, options = {}) => execFileSync('git', args, { cwd: repository, maxBuffer: 1 << 30, ...options });
  try {
    git(['init', '--quiet', '--bare', '.']);
    git(['bundle', 'unbundle', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    const listed = git(['cat-file', '--batch-all-objects', '--batch-check=%(objectname)'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    const all = git(['cat-file', '--batch'], { input: `${listed.join('\n')}\n` });
    let at = 0;
    while (at < all.length) {
      const end = all.indexOf(0x0a, at);
      const [name, , size] = all.toString('latin1', at, end).split(' ');
      const content = all.subarray(end + 1, end + 1 + Number(size));
      at = end + 1 + Number(size) + 1;
      yield { where: name, bytes: content };
    }
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
}

// Where each of `secrets`, { name: value }, lies in `bytes`, at every depth, as a list of
// { name, how, where }, `where` the path to it through each layer: none where no secret is left.
export function secretsIn(bytes, secrets, { where = '' } = {}) {
  const needles = Object.entries(secrets).flatMap(([name, value]) => formsOf(value).map((form) => ({ name, ...form })));
  const found = [];
  const work = mkdtempSync(join(tmpdir(), 'konzilo-secrets-'));
  const scan = (layer, at) => {
    for (const needle of needles) if (layer.includes(needle.bytes)) found.push({ name: needle.name, how: needle.how, where: at });
    if (isTar(layer)) {
      for (const member of tarMembers(layer)) scan(member.content, `${at}/${member.path}`);
      return;
    }
    if (layer.subarray(0, SQLITE.length).equals(SQLITE)) {
      for (const value of sqliteValues(layer, work)) scan(value.bytes, `${at}[${value.where}]`);
      return;
    }
    if (BUNDLE.test(layer.toString('latin1', 0, 20))) {
      for (const object of bundleObjects(layer, work)) scan(object.bytes, `${at}{${object.where}}`);
      return;
    }
    const opened = inflated(layer, at);
    if (opened) scan(opened.bytes, `${at}(${opened.how})`);
  };
  try {
    scan(bytes, where);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return found;
}

// Where each of `secrets` lies in the file `file`, as secretsIn() gives it.
export const secretsInFile = (file, secrets) => secretsIn(readFileSync(file), secrets, { where: file.split('/').at(-1) });
