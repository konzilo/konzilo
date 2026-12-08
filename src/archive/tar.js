// The archive's tar: a POSIX tar, uncompressed, in the ustar format, with a pax header before a
// member whose path is too long for ustar's or whose size is too large for its field. Written
// member by member into an open file, and read member by member from a stream, so that neither
// holds an archive, or one of its parts, in memory.

import { ArchiveRefusal } from './refusal.js';

const BLOCK = 512;
const EMPTY = Buffer.alloc(BLOCK);
// The largest size ustar's field of eleven octal digits holds.
const USTAR_LARGEST = 0o77777777777;

const padding = (size) => (BLOCK - (size % BLOCK)) % BLOCK;

// ustar's header of a member, `type` '0' for a file, '5' for a folder, 'x' for a pax header.
function header({ name, prefix = '', size, type, mtime, mode = 0o644 }) {
  const block = Buffer.alloc(BLOCK);
  const put = (text, at, length) => block.write(text, at, length, 'utf8');
  const octal = (value, at, length) => put(`${value.toString(8).padStart(length - 1, '0')}\0`, at, length);
  put(name, 0, 100);
  octal(mode, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(mtime, 136, 12);
  block.fill(0x20, 148, 156);
  put(type, 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  put(prefix, 345, 155);
  const sum = block.reduce((total, byte) => total + byte, 0);
  put(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
  return block;
}

// A pax record, `<length> <key>=<value>\n`, its length counting itself.
function paxRecord(key, value) {
  const rest = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(rest);
  while (String(length).length + Buffer.byteLength(rest) !== length) length = String(length).length + Buffer.byteLength(rest);
  return `${length}${rest}`;
}

// ustar's name and prefix for `path`, or null where it fits neither.
function ustarName(path) {
  if (Buffer.byteLength(path) <= 100) return { name: path };
  for (let at = path.indexOf('/'); at !== -1; at = path.indexOf('/', at + 1)) {
    const prefix = path.slice(0, at);
    const name = path.slice(at + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100 && name !== '') return { name, prefix };
  }
  return null;
}

// The headers that go before a file's content: a pax header where ustar cannot hold its path or
// its size, then its own.
export function fileHeaders(path, size, mtime) {
  const fits = ustarName(path);
  const records = [...(fits ? [] : [paxRecord('path', path)]), ...(size > USTAR_LARGEST ? [paxRecord('size', String(size))] : [])].join('');
  // A path ustar cannot hold is the pax header's, and its own header names it in short.
  const own = header({ ...(fits ?? { name: 'long-path' }), size: Math.min(size, USTAR_LARGEST), type: '0', mtime });
  if (records === '') return [own];
  const pax = Buffer.from(records);
  return [header({ name: 'PaxHeaders/member', size: pax.length, type: 'x', mtime }), pax, Buffer.alloc(padding(pax.length)), own];
}

// The headers of a folder, its path ending in `/`, with a pax header where ustar cannot hold its
// path: what a tar that fills a volume holds, so that an empty folder, such as a bare Git
// repository's, is there after it is unpacked.
export function folderHeaders(path, mtime) {
  const named = path.endsWith('/') ? path : `${path}/`;
  const fits = ustarName(named.slice(0, -1));
  const own = header({ ...(fits ? { ...fits, name: `${fits.name}/` } : { name: 'long-path/' }), size: 0, type: '5', mtime, mode: 0o755 });
  if (fits && Buffer.byteLength(fits.name) < 100) return [own];
  const pax = Buffer.from(paxRecord('path', named));
  return [header({ name: 'PaxHeaders/member', size: pax.length, type: 'x', mtime }), pax, Buffer.alloc(padding(pax.length)), own];
}

// What follows a file's content of `size` bytes, to the end of its last block.
export const filePadding = (size) => Buffer.alloc(padding(size));

// What ends a tar: two empty blocks.
export const END = Buffer.alloc(BLOCK * 2);

const damaged = (what) => new ArchiveRefusal('damaged', `The archive is damaged: ${what}. Make it again, or take another copy of it.`);

// The bytes of a stream, taken as many at a time as the reader asks for.
class Bytes {
  constructor(stream) {
    this.chunks = stream[Symbol.asyncIterator]();
    this.held = Buffer.alloc(0);
    this.ended = false;
  }

  async fill(count) {
    while (this.held.length < count && !this.ended) {
      const { value, done } = await this.chunks.next();
      if (done) this.ended = true;
      else this.held = this.held.length === 0 ? Buffer.from(value) : Buffer.concat([this.held, value]);
    }
  }

  // `count` bytes, or null where the stream ends at once, or fewer where it ends before them.
  async take(count) {
    await this.fill(count);
    if (this.held.length === 0) return null;
    const taken = this.held.subarray(0, count);
    this.held = this.held.subarray(taken.length);
    return taken;
  }

  // The next `count` bytes, as chunks, each taken as it is read; `left` says how many are not.
  region(count) {
    const bytes = this;
    const region = {
      left: count,
      [Symbol.asyncIterator]: () => ({
        async next() {
          if (region.left === 0) return { done: true, value: undefined };
          if (bytes.held.length === 0) await bytes.fill(1);
          if (bytes.held.length === 0) throw damaged('it ends in the middle of a member');
          const piece = bytes.held.subarray(0, Math.min(region.left, bytes.held.length));
          bytes.held = bytes.held.subarray(piece.length);
          region.left -= piece.length;
          return { done: false, value: piece };
        },
        async return() {
          return { done: true, value: undefined };
        },
      }),
    };
    return region;
  }

  async skip(count) {
    for await (const piece of this.region(count)) void piece;
  }

  async close() {
    await this.chunks.return?.();
  }
}

const text = (block, at, length) => {
  const field = block.subarray(at, at + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? length : end).toString('utf8');
};

function number(block, at, length) {
  const field = block.subarray(at, at + length);
  if (field[0] & 0x80) {
    let value = 0;
    for (const [index, byte] of field.entries()) value = value * 256 + (index === 0 ? byte & 0x7f : byte);
    return value;
  }
  const digits = field.toString('latin1').replace(/[\0 ]+$/, '').trim();
  if (!/^[0-7]*$/.test(digits)) throw damaged('a member\'s header holds a number that is not one');
  return digits === '' ? 0 : Number.parseInt(digits, 8);
}

function checksumHolds(block) {
  const stored = number(block, 148, 8);
  let sum = 0;
  for (const [index, byte] of block.entries()) sum += index >= 148 && index < 156 ? 0x20 : byte;
  return sum === stored;
}

function paxRecords(bytes) {
  const records = {};
  let at = 0;
  while (at < bytes.length) {
    const space = bytes.indexOf(0x20, at);
    const length = Number.parseInt(bytes.subarray(at, space).toString('latin1'), 10);
    if (space === -1 || !(length > 0) || at + length > bytes.length) throw damaged('a pax header cannot be read');
    const record = bytes.subarray(space + 1, at + length - 1).toString('utf8');
    const equals = record.indexOf('=');
    if (equals === -1) throw damaged('a pax header cannot be read');
    records[record.slice(0, equals)] = record.slice(equals + 1);
    at += length;
  }
  return records;
}

// Each member of the tar in `stream`, in order: { path, type, size, link, content }, `type` the
// header's flag as a character, '0' a file, '5' a folder, '1' a hard link, '2' a symbolic one, and
// `content` its bytes as chunks, which the caller reads before it asks for the next member, or
// leaves, and they are skipped. The pax headers are taken into the member after them, and a
// global one is passed over. A damaged tar is refused.
export async function* tarMembers(stream) {
  const bytes = new Bytes(stream);
  try {
    let extended = {};
    for (;;) {
      const block = await bytes.take(BLOCK);
      if (block === null) throw damaged('it ends before its last block');
      if (block.length < BLOCK) throw damaged('it ends in the middle of a block');
      if (block.equals(EMPTY)) return;
      if (!checksumHolds(block)) throw damaged('a member\'s header does not match its checksum');
      const flag = String.fromCharCode(block[156]);
      const type = flag === '\0' ? '0' : flag;
      const prefix = text(block, 345, 155);
      const name = text(block, 0, 100);
      let size = number(block, 124, 12);
      if (type === 'x' || type === 'g') {
        const content = Buffer.concat(await Array.fromAsync(bytes.region(size)));
        await bytes.skip(padding(size));
        if (type === 'x') extended = paxRecords(content);
        continue;
      }
      const path = extended.path ?? (prefix === '' ? name : `${prefix}/${name}`);
      const link = extended.linkpath ?? text(block, 157, 100);
      if (extended.size !== undefined) size = Number(extended.size);
      extended = {};
      // A link, a folder, a device or a FIFO has no content of its own, whatever its header says.
      const held = '123456'.includes(type) ? 0 : size;
      const content = bytes.region(held);
      yield { path, type, size: held, link, content };
      await bytes.skip(content.left);
      await bytes.skip(padding(held));
    }
  } finally {
    await bytes.close();
  }
}
