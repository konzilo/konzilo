// Locking an archive (ADR 0006): the tar locked whole in the `age` format, to a key pair's public
// half, an X25519 recipient, or by a passphrase through scrypt, so that a server that makes
// backups holds the public half alone, and the standard `age` command opens either. A locked file
// is read as a stream, its header first, so that a wrong key or passphrase is refused before
// anything is taken from it, and to its end, so that a change anywhere in it is found.

import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';

import { Decrypter, Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';

import { ArchiveRefusal } from './refusal.js';

// What a locked archive's file ends in, after `.konzilo`.
export const LOCKED_EXTENSION = '.age';

const MAGIC = 'age-encryption.org/v1\n';
// The most of a header read to tell how a file is locked: far more than one stanza takes.
const HEADER_LARGEST = 64 * 1024;

// A new key pair: { publicKey, secretKey }, `age1…` and `AGE-SECRET-KEY-1…`, as `age-keygen`
// makes one.
export async function makeKeyPair() {
  const secretKey = await generateX25519Identity();
  return { publicKey: await identityToRecipient(secretKey), secretKey };
}

// The lines of an age file of keys that hold one: neither blank nor a comment.
const keyLines = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));

// The secret keys in `text`, a file of them as `age-keygen` writes one, named `file` in a refusal.
export function identitiesIn(text, file) {
  const lines = keyLines(text);
  if (lines.some((line) => line.startsWith('age1'))) throw new ArchiveRefusal('identity', `${file} holds a public key, which locks an archive. The secret key, AGE-SECRET-KEY-1…, opens it`);
  if (lines.length === 0 || lines.some((line) => !line.startsWith('AGE-SECRET-KEY-'))) throw new ArchiveRefusal('identity', `${file} holds no secret key that age reads, a line AGE-SECRET-KEY-1…, as age-keygen writes it`);
  return lines;
}

// What is wrong with `recipient` as a public key an archive is locked to, or null.
export function recipientFault(recipient) {
  if (recipient.startsWith('AGE-SECRET-KEY-')) return 'it is a secret key, which opens an archive and stays where archives are opened. Lock to its public key, age1…, as age-keygen -y prints it';
  try {
    new Encrypter().addRecipient(recipient);
    return null;
  } catch {
    return 'it is no public key that age reads, age1…, as age-keygen prints it';
  }
}

// The public keys in `text`, a file of them as age reads one, named `file` in a refusal.
export function recipientsIn(text, file) {
  const lines = keyLines(text);
  if (lines.length === 0) throw new ArchiveRefusal('recipient', `${file} holds no public key, a line age1…, as age-keygen prints it`);
  for (const line of lines) {
    const fault = recipientFault(line);
    if (fault) throw new ArchiveRefusal('recipient', `${file} holds a line that cannot lock an archive: ${fault}`);
  }
  return lines;
}

// How the archive in `file` is locked, from its header: { by: 'key' }, { by: 'passphrase' }, or
// null where it is not locked.
export async function lockOn(file) {
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(HEADER_LARGEST), position: 0 });
    const head = buffer.subarray(0, bytesRead).toString('latin1');
    if (!head.startsWith(MAGIC)) return null;
    const kinds = head.slice(MAGIC.length).split('\n').filter((line) => line.startsWith('-> ')).map((line) => line.split(' ')[1]);
    return { by: kinds.includes('scrypt') ? 'passphrase' : 'key' };
  } finally {
    await handle.close();
  }
}

// What writes an archive's bytes locked by `lock`, { recipients } or { passphrase }, into the file
// `handle` is open on: { write(bytes), end(), abort(error) }.
export async function lockedWriter(handle, lock) {
  const encrypter = new Encrypter();
  if (lock.passphrase !== undefined) encrypter.setPassphrase(lock.passphrase);
  else for (const recipient of lock.recipients) encrypter.addRecipient(recipient);
  const { readable, writable } = new TransformStream();
  const locked = await encrypter.encrypt(readable);
  const writer = writable.getWriter();
  const drained = (async () => {
    for await (const chunk of locked) await handle.write(chunk);
  })();
  // Waited for by end(), or its failure is the one a write throws.
  drained.catch(() => {});
  return {
    write: (bytes) => writer.write(bytes).catch(async (error) => {
      await drained;
      throw error;
    }),
    async end() {
      await writer.close();
      await drained;
    },
    async abort(error) {
      await writer.abort(error).catch(() => {});
      await drained.catch(() => {});
    },
  };
}

// What an archive locked to a key pair, read without its secret key, is refused with.
export const LOCKED_TO_KEY = 'this archive is locked to a key pair, and opens with its secret key: give the file that holds it with --identity';
const LOCKED_BY_PASSPHRASE = 'this archive is locked by a passphrase, and opens with it, typed when konzilo asks for it';
const damaged = () => new ArchiveRefusal('damaged', 'the archive is damaged: a part of it does not match what it was locked with. Make it again, or take another copy of it');

// The bytes of the archive in `file`, unlocked by `unlock`, { identities } or { passphrase }, where
// it is locked: { chunks, finish(), close() }. `chunks` gives them; `finish()`, once the tar is
// read, reads what follows it to the file's end, so that a change there is found too; `close()`
// lets go of the file. A locked file without its key, or with a wrong one, is refused here, before
// any byte is given.
export async function archiveBytes(file, unlock) {
  const lock = await lockOn(file);
  if (lock === null) {
    const stream = createReadStream(file);
    return { chunks: stream, finish: async () => {}, close: async () => stream.destroy() };
  }
  const decrypter = new Decrypter();
  if (lock.by === 'passphrase') {
    if (typeof unlock?.passphrase !== 'string') throw new ArchiveRefusal('locked', LOCKED_BY_PASSPHRASE);
    decrypter.addPassphrase(unlock.passphrase);
  } else {
    if (!(unlock?.identities?.length > 0)) throw new ArchiveRefusal('locked', LOCKED_TO_KEY);
    for (const identity of unlock.identities) decrypter.addIdentity(identity);
  }
  const source = Readable.toWeb(createReadStream(file));
  let plain;
  try {
    plain = await decrypter.decrypt(source);
  } catch {
    await source.cancel().catch(() => {});
    throw lock.by === 'passphrase'
      ? new ArchiveRefusal('wrong-passphrase', 'this archive does not open with the passphrase given: the passphrase is wrong, or the archive\'s beginning is damaged')
      : new ArchiveRefusal('wrong-key', 'this archive does not open with the secret key given: it is locked to another key, or its beginning is damaged');
  }
  const reader = plain.getReader();
  let done = false;
  const next = async () => {
    try {
      const read = await reader.read();
      done = read.done;
      return read;
    } catch {
      done = true;
      throw damaged();
    }
  };
  // A reader that stops early leaves the rest for finish() or close(), rather than cancelling it.
  const chunks = {
    [Symbol.asyncIterator]: () => ({ next, return: async () => ({ done: true, value: undefined }) }),
  };
  return {
    chunks,
    async finish() {
      while (!done) await next();
    },
    async close() {
      if (!done) await reader.cancel().catch(() => {});
      reader.releaseLock();
    },
  };
}
