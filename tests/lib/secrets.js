// A search for secrets in every byte of a file at every depth, as a test that no secret is left
// needs it (ADR 0006): the file's own bytes, and then, layer by layer, whatever it holds: each
// member of a tar, each value of each row of a SQLite file, beside its pages, free ones among them,
// which its own bytes are, each Git object of a bundle, inflated and with its deltas resolved, each
// member of a ZIP, such as a word processor's document, each stream of a PDF deflated by
// FlateDecode, a PNG's image data, its IDAT chunks taken together, and its compressed text, and
// whatever is compressed, by gzip, zlib, Brotli or Zstandard, inflated, Brotli tried, within a
// size, on whatever no other format claims, since nothing in its bytes says it is Brotli, and an
// LFS object has no name that does. Each value is looked for as
// it was typed and as each place may store it: raw, in hex in either case, and in base64 and
// base64url at each of the three places a value may fall in a longer text of them. Written on its
// own terms, beside the core's reader of an archive, so that a fault of that reader hides nothing.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync, zstdDecompressSync } from 'node:zlib';

const BLOCK = 512;
const SQLITE = Buffer.from('SQLite format 3\0', 'latin1');
const BUNDLE = /^# v[23] git bundle\n/;
const ZIP = Buffer.from('PK\x03\x04', 'latin1');
const PDF = Buffer.from('%PDF-', 'latin1');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The most Brotli is tried on where nothing says it is Brotli, and the most it may inflate to.
const GUESSED_LARGEST = 64 * 1024 * 1024;
const INFLATED_LARGEST = 256 * 1024 * 1024;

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

// What `bytes` inflate to, by the first of the ways that takes them, or null. Brotli is tried last
// on any bytes, within a size, but on what a guess at Brotli gave, `guessed`.
function inflated(bytes, path, { guessed = false } = {}) {
  const tries = [];
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) tries.push(['gzip', gunzipSync]);
  if (bytes.length > 2 && (bytes[0] & 0x0f) === 8 && ((bytes[0] << 8) | bytes[1]) % 31 === 0) tries.push(['zlib', inflateSync]);
  if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0xfd2fb528) tries.push(['zstd', zstdDecompressSync]);
  if (/\.br$/.test(path) || (!guessed && bytes.length > 0 && bytes.length <= GUESSED_LARGEST)) {
    tries.push(['brotli', (compressed) => brotliDecompressSync(compressed, { maxOutputLength: INFLATED_LARGEST })]);
  }
  for (const [how, inflate] of tries) {
    try {
      return { how, bytes: inflate(bytes) };
    } catch {
      // Not of this kind after all.
    }
  }
  return null;
}

// Each member of the ZIP `bytes`, as { path, content }, inflated where it is deflated, by its
// central directory, which gives every member's size, a member written with its sizes after it
// among them.
function* zipMembers(bytes) {
  const end = bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end === -1 || end + 22 > bytes.length) return;
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < count && at + 46 <= bytes.length && bytes.readUInt32LE(at) === 0x02014b50; index += 1) {
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const named = bytes.readUInt16LE(at + 28);
    const extra = bytes.readUInt16LE(at + 30);
    const comment = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const path = bytes.toString('utf8', at + 46, at + 46 + named);
    at += 46 + named + extra + comment;
    if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    if (method === 0) yield { path, content: data };
    else if (method === 8) {
      try {
        yield { path, content: inflateRawSync(data, { maxOutputLength: INFLATED_LARGEST }) };
      } catch {
        // Not deflated after all: its bytes are searched as they are.
      }
    }
  }
}

// Each stream of the PDF `bytes` deflated by FlateDecode, inflated, as { index, content }, `index`
// its place among the PDF's streams, from 1.
function* pdfStreams(bytes) {
  const text = bytes.toString('latin1');
  const streams = /stream\r?\n/g;
  let index = 0;
  for (let match = streams.exec(text); match !== null; match = streams.exec(text)) {
    if (text.slice(Math.max(0, match.index - 3), match.index) === 'end') continue;
    index += 1;
    const start = match.index + match[0].length;
    const stop = text.indexOf('endstream', start);
    if (stop === -1) return;
    const dictionary = text.slice(text.lastIndexOf('<<', match.index), match.index);
    streams.lastIndex = stop + 'endstream'.length;
    if (!dictionary.includes('/FlateDecode')) continue;
    const data = bytes.subarray(start, stop);
    for (const inflate of [inflateSync, inflateRawSync]) {
      try {
        yield { index, content: inflate(data, { maxOutputLength: INFLATED_LARGEST, finishFlush: 2 }) };
        break;
      } catch {
        // The next way, or its bytes are searched as they are.
      }
    }
  }
}

// What the PNG `bytes` holds compressed, inflated, as { how, content }: its image data, the data of
// every IDAT chunk taken together, and each chunk of compressed text, zTXt and iTXt.
function* pngContents(bytes) {
  const image = [];
  const inflate = (data) => inflateSync(data, { maxOutputLength: INFLATED_LARGEST });
  for (let at = PNG.length; at + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    at += 12 + length;
    try {
      if (type === 'IDAT') image.push(data);
      else if (type === 'zTXt') yield { how: type, content: inflate(data.subarray(data.indexOf(0) + 2)) };
      else if (type === 'iTXt') {
        const keyword = data.indexOf(0);
        if (data[keyword + 1] === 1) {
          const language = data.indexOf(0, keyword + 3);
          yield { how: type, content: inflate(data.subarray(data.indexOf(0, language + 1) + 1)) };
        }
      }
    } catch {
      // Not compressed after all: its bytes are searched as they are.
    }
  }
  if (image.length > 0) {
    try {
      yield { how: 'IDAT', content: inflate(Buffer.concat(image)) };
    } catch {
      // Damaged: its bytes are searched as they are.
    }
  }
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
  const work = mkdtempSync(join(tmpdir(), `konzilo-secrets-${process.pid}-`));
  const scan = (layer, at, { guessed = false } = {}) => {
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
    if (layer.subarray(0, ZIP.length).equals(ZIP)) {
      for (const member of zipMembers(layer)) scan(member.content, `${at}/${member.path}`);
      return;
    }
    if (layer.subarray(0, PDF.length).equals(PDF)) {
      for (const stream of pdfStreams(layer)) scan(stream.content, `${at}#${stream.index}(FlateDecode)`);
      return;
    }
    if (layer.subarray(0, PNG.length).equals(PNG)) {
      for (const content of pngContents(layer)) scan(content.content, `${at}(${content.how})`);
      return;
    }
    const opened = inflated(layer, at, { guessed });
    if (opened) scan(opened.bytes, `${at}(${opened.how})`, { guessed: guessed || opened.how === 'brotli' });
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
