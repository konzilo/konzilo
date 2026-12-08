// The archive (ADR 0006): the one file that moves a site, written from the parts handed to it and
// read back into them, with no container and no network. The export and the import, the locking
// and the scrub build on it; what each part holds, and where it comes from, is theirs.
//
// An archive is a POSIX tar, uncompressed: its manifest first (manifest.js), then its instruction,
// `README.md`, then its parts in the order they were handed over. Its file is named
// `<site>-<UTC moment>.konzilo`. One that holds the site may be locked whole, in the `age` format,
// to a key pair or by a passphrase (lock.js), its file then ending in `.age`. A reading checks it
// whole, its lock first where it is locked, then the manifest's format and versions, then every
// member, before it takes anything from it, and a refusal leaves nothing written.

import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { checkedManifest, FORMAT, FORMAT_STEPS, formatOf, INSTRUCTION, MANIFEST, manifestFault, manifestFrom, pathFault } from './manifest.js';
import { archiveBytes, lockedWriter } from './lock.js';
import { ArchiveRefusal } from './refusal.js';
import { END, fileHeaders, filePadding, tarMembers } from './tar.js';

export { ArchiveRefusal } from './refusal.js';
export { FORMAT, FORMAT_STEPS, INSTRUCTION, KINDS, MANIFEST } from './manifest.js';

export const EXTENSION = '.konzilo';
export { LOCKED_EXTENSION } from './lock.js';

// The largest manifest a reading takes, far above one of a site's with every LFS object listed.
const MANIFEST_LARGEST = 64 * 1024 * 1024;

// The moment `made`, in UTC, to the second, as the manifest has it, `2026-12-08T09:38:05Z`.
const momentOf = (made) => `${new Date(made).toISOString().slice(0, 19)}Z`;

// The name of the file of the archive of `site` made at `made`: `acme-20261208T093805Z.konzilo`,
// the moment in UTC in ISO 8601's basic form, which every file system takes.
export const archiveName = (site, made) => `${site}-${momentOf(made).replaceAll(/[-:]/g, '')}${EXTENSION}`;

const sha256 = () => createHash('sha256');

// A part's bytes, as chunks, from the file or the bytes it was handed with.
const chunksOf = (part) => (part.bytes !== undefined ? [part.bytes] : createReadStream(part.file));

async function measure(part) {
  const hash = sha256();
  let size = 0;
  for await (const chunk of chunksOf(part)) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { path: part.path, size, sha256: hash.digest('hex') };
}

// Writes the archive into `file`, which must not exist, and gives its manifest.
//
// `kind`: `whole`, `scrubbed` or `release`. `holds`: `['site']`, `['release']` or both.
// `visitorsLeftOnServer`: where it holds the site, whether visitors' data was left on the server.
// `site`, `made` (a Date, now where none is given), `core`, `forgejo` and `hosts`: as the manifest
// has them. `instruction`: the text of `README.md`, or a function that makes it from the manifest
// with the parts handed over. `parts`: each { path, file } or { path, bytes }, its path in the
// archive and its bytes, from a file on disk or as they are. A file is read twice, once for its
// digest and once into the tar, and one that changes between them fails the writing. `lock`,
// where it holds the site: { recipients }, the public keys `age1…` it is locked to, or
// { passphrase }, or nothing where it is left unlocked. Whatever fails leaves no file behind.
export async function writeArchive(file, { kind, holds, visitorsLeftOnServer, site, made = new Date(), core, forgejo, hosts, instruction, parts, lock }) {
  for (const part of parts) {
    if (pathFault(part.path) !== null || part.path === MANIFEST || part.path === INSTRUCTION) throw new TypeError(`An archive cannot hold a part at ${JSON.stringify(part.path)}`);
    if ((part.file === undefined) === (part.bytes === undefined)) throw new TypeError(`The part ${part.path} needs a file or bytes`);
  }
  if (lock && !holds?.includes('site')) throw new TypeError('The release alone holds only what visitors see, and is never locked');
  const head = {
    format: FORMAT, kind, holds, ...(holds?.includes('site') ? { visitorsLeftOnServer } : {}), site, made: momentOf(made), core, forgejo, hosts,
  };
  const measured = [];
  for (const part of parts) measured.push(await measure(part));
  const words = Buffer.from(typeof instruction === 'function' ? instruction({ ...head, parts: measured }) : instruction, 'utf8');
  const written = { path: INSTRUCTION, bytes: words };
  const manifest = { ...head, parts: [await measure(written), ...measured] };
  const fault = manifestFault(manifest);
  if (fault) throw new TypeError(`An archive cannot be written so: ${fault}`);

  const mtime = Math.floor(Date.parse(manifest.made) / 1000);
  const handle = await open(file, 'wx');
  let sink = null;
  try {
    sink = lock ? await lockedWriter(handle, lock) : { write: (bytes) => handle.write(bytes), end: async () => {}, abort: async () => {} };
    const put = async (bytes) => {
      if (bytes.length > 0) await sink.write(bytes);
    };
    const add = async (part, expected) => {
      for (const bytes of fileHeaders(part.path, expected.size, mtime)) await put(bytes);
      const hash = sha256();
      let size = 0;
      for await (const chunk of chunksOf(part)) {
        size += chunk.length;
        if (size > expected.size) break;
        hash.update(chunk);
        await put(chunk);
      }
      if (size !== expected.size || hash.digest('hex') !== expected.sha256) throw new Error(`${part.path} changed while the archive was written`);
      await put(filePadding(size));
    };
    const json = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await add({ path: MANIFEST, bytes: json }, await measure({ path: MANIFEST, bytes: json }));
    await add(written, manifest.parts[0]);
    for (const [index, part] of parts.entries()) await add(part, measured[index]);
    await put(END);
    await sink.end();
    await handle.sync();
    await handle.close();
  } catch (error) {
    await sink?.abort(error);
    await handle.close().catch(() => {});
    await rm(file, { force: true });
    throw error;
  }
  return manifest;
}

const refusal = (code, message) => new ArchiveRefusal(code, message);

// What a link, a device or another member that is no file is called in a refusal.
const MEMBER_KINDS = { 1: 'a hard link', 2: 'a symbolic link', 3: 'a character device', 4: 'a block device', 6: 'a FIFO' };

// The bytes of `source`, a file's path, unlocked by `unlock` where it is locked, or a function
// that gives a stream of them, as archiveBytes() gives them.
async function bytesOf(source, unlock) {
  if (typeof source !== 'function') return archiveBytes(source, unlock);
  const stream = await source();
  return { chunks: stream, finish: async () => {}, close: async () => stream.destroy?.() };
}

// One pass over the archive, checking it whole, and handing each part's chunks to `take`, where
// given, as they are checked; gives the manifest as written.
async function pass(source, reader, take) {
  const bytes = await bytesOf(source, reader.unlock);
  try {
    const manifest = await members(bytes.chunks, reader, take);
    await bytes.finish();
    return manifest;
  } finally {
    await bytes.close();
  }
}

async function members(stream, reader, take) {
  let manifest = null;
  let expected = null;
  const seen = new Set();
  for await (const member of tarMembers(stream)) {
    const { path, type, size, link } = member;
    if (manifest === null) {
      if (path !== MANIFEST || type !== '0') throw refusal('not-an-archive', `This is not a Konzilo archive: its first member is ${path}, not ${MANIFEST}.`);
      if (size > MANIFEST_LARGEST) throw refusal('manifest', `The archive's manifest, ${MANIFEST}, is ${size} bytes, too large to be one.`);
      manifest = manifestFrom(Buffer.concat(await Array.fromAsync(member.content)).toString('utf8'), reader);
      expected = new Map(manifest.parts.map((part) => [part.path, part]));
      continue;
    }
    const where = pathFault(path.replace(/\/$/, '') || '/');
    if (where === 'absolute') throw refusal('absolute', `The archive holds ${path}, an absolute path, which no archive Konzilo writes holds. Nothing of it is read.`);
    if (where === 'outside') throw refusal('outside', `The archive holds ${path}, which lies outside the archive's root. Nothing of it is read.`);
    if (type === '1' || type === '2') throw refusal('link', `The archive holds ${path}, ${MEMBER_KINDS[type]} to ${link}, and an archive Konzilo writes holds no links. Nothing of it is read.`);
    if (type === '3' || type === '4') throw refusal('device', `The archive holds ${path}, ${MEMBER_KINDS[type]}, which no archive Konzilo writes holds. Nothing of it is read.`);
    if (type === '5') continue;
    if (type !== '0') throw refusal('kind', `The archive holds ${path}, ${MEMBER_KINDS[type] ?? `a member of the kind ${JSON.stringify(type)}`}, which no archive Konzilo writes holds. Nothing of it is read.`);
    const part = expected.get(path);
    if (part === undefined) throw refusal(path === MANIFEST ? 'twice' : 'unlisted', path === MANIFEST ? `The archive holds its manifest, ${MANIFEST}, twice. Nothing of it is read.` : `The archive holds ${path}, which its manifest does not name. Nothing of it is read.`);
    if (seen.has(path)) throw refusal('twice', `The archive holds ${path} twice. Nothing of it is read.`);
    seen.add(path);
    if (size !== part.size) throw refusal('size', `${path} in the archive is ${size} bytes, where its manifest says ${part.size}: the archive is damaged. Make it again, or take another copy of it.`);
    const hash = sha256();
    const sink = take ? await take(path) : null;
    try {
      for await (const chunk of member.content) {
        hash.update(chunk);
        if (sink) await sink.write(chunk);
      }
    } finally {
      await sink?.close();
    }
    if (hash.digest('hex') !== part.sha256) throw refusal('digest', `${path} in the archive does not match its SHA-256 in the manifest: the archive is damaged. Make it again, or take another copy of it.`);
  }
  if (manifest === null) throw refusal('not-an-archive', 'This is not a Konzilo archive: it holds nothing.');
  const missing = manifest.parts.filter((part) => !seen.has(part.path)).map((part) => part.path);
  if (missing.length > 0) throw refusal('missing', `The archive lacks ${missing.join(', ')}, which its manifest names: it is incomplete. Make it again, or take another copy of it.`);
  return manifest;
}

const readerOf = ({ core, forgejo, steps = FORMAT_STEPS, unlock }) => {
  if (typeof core !== 'string' || typeof forgejo !== 'string') throw new TypeError('A reading of an archive needs the versions of the core and of the Forgejo it pins');
  return { core, forgejo, steps, format: formatOf(steps), unlock };
};

// Checks the archive in `source`, a file's path or a function that gives a stream of its bytes, as
// a reading does, and writes nothing; gives its manifest as written, or refuses it. `unlock`, as
// readArchive() takes it.
export async function checkArchive(source, options) {
  const reader = readerOf(options);
  return checkedOlder(await pass(source, reader), reader);
}

// A manifest of the reader's own format is checked whole at once; an older one once it is brought
// forward.
const checkedOlder = (manifest, reader) => (manifest.format === reader.format ? checkedManifest(manifest) : manifest);

// Reads the archive in `source`, a file's path or a function that gives a stream of its bytes,
// into the folder `into`, which must not exist: its manifest, `konzilo-archive.json`, beside every
// part at its path. `core` and `forgejo` are the reader's versions, of the core and of the Forgejo
// it pins. `unlock`: where the file is locked, { identities }, the secret keys `AGE-SECRET-KEY-1…`
// it may be locked to, or { passphrase }. An archive of an older format is brought forward by `steps`, FORMAT_STEPS unless others
// are given. Gives the manifest, of the reader's format; a refusal, or any failure, leaves nothing
// written.
export async function readArchive(source, { into, ...options }) {
  const reader = readerOf(options);
  if (await stat(into).then(() => true, () => false)) throw new Error(`${into} already exists, and an archive is read into a folder of its own`);
  const staging = join(dirname(into), `.${basename(into)}.reading-${randomBytes(6).toString('hex')}`);
  await mkdir(staging);
  try {
    let manifest = checkedOlder(await pass(source, reader, async (path) => {
      const target = join(staging, path);
      await mkdir(dirname(target), { recursive: true });
      return open(target, 'wx').then((handle) => ({ write: (chunk) => handle.write(chunk), close: () => handle.close() }));
    }), reader);
    for (let format = manifest.format; format < reader.format; format += 1) {
      manifest = { ...(await reader.steps[format - 1]({ manifest, folder: staging })), format: format + 1 };
    }
    checkedManifest(manifest);
    await writeFile(join(staging, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
    await rename(staging, into);
    return manifest;
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}
