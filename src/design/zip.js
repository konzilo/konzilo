// A zip, as a design and its files travel in one (ADR 0100): written, and read, by Node alone.
//
// A zip comes from whoever has the file, so reading one takes nothing on trust: a file that would be
// written outside the zip's folder, a link, a locked zip, more files or more bytes than a design has,
// and any part that does not agree with the rest refuse it whole, each by a name of the catalogues.
// What is read stays in memory, below a limit that what the zip says of itself cannot move.

import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

// The most files a design comes with, and the most bytes they are unpacked. The largest typefaces
// are a few megabytes a file.
export const MOST_FILES = 500;
export const MOST_UNPACKED = 50 * 1024 * 1024;
// The most entries read at all: folders, and what macOS adds, come beside the files.
const MOST_ENTRIES = 4 * MOST_FILES;

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const [LOCAL_SIZE, CENTRAL_SIZE, END_SIZE] = [30, 46, 22];
const [STORED, DEFLATED] = [0, 8];
const LOCKED = 0x1;
const NAMED_IN_UTF8 = 0x800;

// A zip that is refused, `refusal` its reason by a name of the catalogues with its values.
export class ZipRefusal extends Error {
  constructor(name, values = {}) {
    super(name);
    this.name = 'ZipRefusal';
    this.refusal = { name, values };
  }
}
const refuse = (name, values) => {
  throw new ZipRefusal(name, values);
};
const damaged = () => refuse('refusal.design-zip-damaged');
const tooMany = () => refuse('refusal.design-zip-many', { most: MOST_FILES });
const tooLarge = () => refuse('refusal.design-zip-large', { most: MOST_UNPACKED / 1024 / 1024 });

/** Whether bytes are a zip, by their first ones: an entry's header, or the end of an empty zip. */
export const isZip = (bytes) => bytes.length >= 4 && [LOCAL, END].includes(bytes.readUInt32LE(0));

// The end record, which stands last, before a comment of its own at most.
function endOf(bytes) {
  for (let at = bytes.length - END_SIZE; at >= 0 && at >= bytes.length - END_SIZE - 0xffff; at -= 1) {
    if (bytes.readUInt32LE(at) === END && at + END_SIZE + bytes.readUInt16LE(at + 20) === bytes.length) return at;
  }
  return damaged();
}

// A name as its bytes say it: in UTF-8, which macOS writes without saying so, or as an older program
// writes one, a byte a character.
function nameOf(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return bytes.toString('latin1');
  }
}

// Whether a name is a path down from the zip's folder, on any system.
const isBelow = (name) => !/[\\\x00-\x1f\x7f]/.test(name) && !/^[A-Za-z]:/.test(name)
  && name.replace(/\/$/, '').split('/').every((part) => part !== '' && part !== '.' && part !== '..');

// The kind of file a Unix program says an entry is, by the mode it had there: a file or a folder, or
// none, where the program that wrote the zip says nothing.
const KIND = 0o170000;
const [FILE, FOLDER] = [0o100000, 0o040000];

// What macOS adds of its own.
const isOfMacOS = (name) => name.startsWith('__MACOSX/') || name.split('/').at(-1) === '.DS_Store';

/**
 * The files of a zip.
 * @param {Buffer} bytes The zip.
 * @returns {Map<string, Buffer>} Each file's bytes by its path from the zip's folder, in the zip's
 *   order, without its folders and without what macOS adds of its own.
 * @throws {ZipRefusal} Where it is no whole zip, or one that Konzilo does not take.
 */
export function unzip(bytes) {
  if (bytes.length < END_SIZE) damaged();
  const end = endOf(bytes);
  const [disk, startDisk, here, count] = [4, 6, 8, 10].map((at) => bytes.readUInt16LE(end + at));
  if (count > MOST_ENTRIES) tooMany();
  const size = bytes.readUInt32LE(end + 12);
  const start = bytes.readUInt32LE(end + 16);
  if (disk !== 0 || startDisk !== 0 || here !== count || start + size !== end) damaged();

  const entries = [];
  const names = new Set();
  const folders = new Set();
  let at = start;
  for (let read = 0; read < count; read += 1) {
    if (at + CENTRAL_SIZE > end || bytes.readUInt32LE(at) !== CENTRAL) damaged();
    const [flags, method] = [8, 10].map((one) => bytes.readUInt16LE(at + one));
    const [crc, packed, unpacked] = [16, 20, 24].map((one) => bytes.readUInt32LE(at + one));
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((one) => bytes.readUInt16LE(at + one));
    const kind = bytes.readUInt16LE(at + 40) & KIND;
    const local = bytes.readUInt32LE(at + 42);
    const called = bytes.subarray(at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength);
    at += CENTRAL_SIZE + nameLength + extraLength + commentLength;
    if (at > end) damaged();
    const name = nameOf(called);
    if (!isBelow(name)) refuse('refusal.design-zip-outside', { file: name });
    if (kind !== 0 && kind !== FILE && kind !== FOLDER) refuse('refusal.design-zip-link', { file: name });
    if (isOfMacOS(name)) continue;
    const isFolder = name.endsWith('/');
    const parts = name.split('/').slice(0, -1);
    parts.forEach((_, index) => folders.add(parts.slice(0, index + 1).join('/')));
    if (isFolder) continue;
    if (names.has(name)) refuse('refusal.design-zip-twice', { file: name });
    names.add(name);
    if (names.size > MOST_FILES) tooMany();
    if (flags & LOCKED) refuse('refusal.design-zip-locked');
    if (method !== STORED && method !== DEFLATED) refuse('refusal.design-zip-packing', { file: name });
    entries.push({ name, called, method, crc, packed, unpacked, local });
  }
  if (at !== end) damaged();
  for (const name of names) if (folders.has(name)) refuse('refusal.design-zip-twice', { file: name });
  if (entries.reduce((sum, { unpacked }) => sum + unpacked, 0) > MOST_UNPACKED) tooLarge();

  const files = new Map();
  let left = MOST_UNPACKED;
  for (const { name, called, method, crc, packed, unpacked, local } of entries) {
    if (local + LOCAL_SIZE > start || bytes.readUInt32LE(local) !== LOCAL) damaged();
    const from = local + LOCAL_SIZE + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    if (from + packed > start || !bytes.subarray(local + LOCAL_SIZE, local + LOCAL_SIZE + bytes.readUInt16LE(local + 26)).equals(called)) damaged();
    const held = bytes.subarray(from, from + packed);
    const content = method === STORED ? Buffer.from(held) : inflated(held, left);
    if (content.length !== unpacked || crc32(content) !== crc) damaged();
    left -= content.length;
    files.set(name, content);
  }
  return files;
}

// A file's bytes, unpacked, `most` of them at most, whatever its headers say.
function inflated(packed, most) {
  try {
    return inflateRawSync(packed, { maxOutputLength: Math.max(1, most) });
  } catch (error) {
    return error.code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : damaged();
  }
}

/**
 * A zip of files.
 * @param {{ name: string, content: Buffer | string }[]} files Each file by its path in the zip.
 * @param {{ date?: Date }} [options] The moment each file is dated, in UTC.
 * @returns {Buffer} The zip, its names in UTF-8, without ZIP64, so below 4 GB.
 */
export function zipFiles(files, { date = new Date() } = {}) {
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  const day = ((Math.max(1980, date.getUTCFullYear()) - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, content } of files) {
    const called = Buffer.from(name, 'utf8');
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const packed = deflateRawSync(bytes, { level: 9 });
    const local = Buffer.alloc(LOCAL_SIZE);
    local.writeUInt32LE(LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(NAMED_IN_UTF8, 6);
    local.writeUInt16LE(DEFLATED, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(called.length, 26);
    const central = Buffer.alloc(CENTRAL_SIZE);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    locals.push(local, called, packed);
    centrals.push(central, called);
    offset += local.length + called.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
