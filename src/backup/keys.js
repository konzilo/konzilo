// The keys of a backup destination (ADR 0099). A restic repository holds a key for each passphrase
// that opens it, and one configuration, which a key's master key opens. Two restics that make one
// destination at once each write both, and the later configuration stays: the destination then holds
// a key that the site's backup key opens and that opens nothing further, a wrong key. restic takes
// the keys in the order the destination lists them, and gives up at a wrong one, though the next
// would do, so that such a destination opens or not by the order of a list, and a copy of it on
// another disk may not open where it did.
//
// So the key that does open it is found, and the wrong one taken away, but only
//
// - where it opens by the backup's key and then does not open the configuration: one the backup's
//   key does not open is an owner's own, and one that opens it as well does no harm;
// - by a call that another key has opened the configuration for, which restic itself then refuses to
//   take away, so that what stays is proved to open the destination in the call that removes;
// - once it is as old as a maker may take over its configuration, since one that is not done yet
//   would write it over the one that opens now; the destination is meanwhile used by the right key;
// - and last, after what was written by it, so that a stop halfway leaves the sign that there is more
//   to do.
//
// What the wrong key wrote before the other configuration came, nothing reads any longer: restic
// needs the configuration to read by a key. A lock, an index or a snapshot of that kind makes every
// later backup fail, and only where it does is it taken away, by restic's own repairs.

import { createDecipheriv, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

// How long a restic that makes a repository may take from its key to its configuration, in ms: it
// tries again for a quarter of an hour where the destination does not answer.
export const MAKING_ENDS_WITHIN = 30 * 60_000;

const HEX = [...'0123456789abcdef'];
// How many characters of a key's ID are tried where the wrong key begins alike.
const DEEPEST = 4;

// The key that opened by the password and then not the configuration, as restic's failure names it,
// or null.
export const wrongKeyIn = ({ status, said }) => (status === 0 ? null : /config or key ([0-9a-f]{64}) is damaged: ciphertext verification failed/.exec(said)?.[1] ?? null);
// Whether what restic could not read is written by another key than the one that opens the
// configuration: its bytes are the ones its name was made of, and do not open.
const isUnreadable = ({ status, said }) => status !== 0 && /ciphertext verification failed/.test(said);

// The key restic opens the destination by where it is told to try the one whose ID begins with
// `start` first: { id, opens, keys }, `opens` whether it opens the configuration, and then every key
// there, each { id, created }. restic goes on to the others where none begins so, more than one
// does, or the password does not open it, so that `id` may begin otherwise. `call`: restic, as
// restic.js calls it, and `failure(done)` the error of a call that failed.
async function openedBy(start, { call, failure }) {
  const done = await call(['key', 'list', '--json', '--no-lock'], { hint: start });
  const id = wrongKeyIn(done);
  if (id !== null) return { id, opens: false };
  if (done.status !== 0) throw failure(done);
  const keys = JSON.parse(done.out).map(({ id: one, current, created }) => ({ id: one, current, created: Date.parse(`${created.replace(' ', 'T')}Z`) }));
  return { id: keys.find(({ current }) => current).id, opens: true, keys };
}

// The ID of the key that opens the configuration, where restic tried `wrong` first, which does not,
// or null where none is found. restic lists no key of a destination that does not open, so `listed()`
// gives the IDs otherwise, or null where they cannot be had; each is then tried by its whole ID.
export async function rightKey(wrong, { listed, ...restic }) {
  const ids = await listed();
  // A list the wrong key is not in is of something else.
  if (!ids?.includes(wrong)) return guessedKey(wrong, restic);
  for (const id of ids) {
    if (id !== wrong && (await openedBy(id, restic)).opens) return id;
  }
  return null;
}

// The same with no list: by each first character of an ID, by further ones where the wrong key's own
// hides another that begins alike, and then by each two, since two others that begin alike hide each
// other, which restic says nothing of.
async function guessedKey(wrong, restic) {
  const starts = [...HEX];
  for (const start of starts) {
    const { id, opens } = await openedBy(start, restic);
    if (opens) return id;
    if (id === wrong && id.startsWith(start) && start.length < DEEPEST) starts.push(...HEX.map((next) => start + next));
  }
  for (const start of HEX.flatMap((first) => HEX.map((next) => first + next))) {
    if (starts.includes(start)) continue;
    const { id, opens } = await openedBy(start, restic);
    if (opens) return id;
  }
  return null;
}

// Each key but `right`, the one that opens the configuration, and those of `known` that the backup's
// key opens and that does not open the configuration, { key, created }, its ID and when it was made.
// What is no such key is added to `known`, since it is none for as long as `right` opens it.
export async function wrongKeys(right, known, restic) {
  const { keys } = await openedBy(right, restic);
  const wrong = [];
  for (const { id, created } of keys) {
    if (id === right || known.has(id)) continue;
    const opened = await openedBy(id, restic);
    if (opened.id === id && !opened.opens) wrong.push({ key: id, created });
    else known.add(id);
  }
  return wrong;
}

// Takes out of the way what a wrong key wrote and the next backup would fail at, and tells
// `onLost(snapshot)` of each snapshot before it goes. `call`: restic by the right key, with no wait
// for another's lock; `work`: the same with one, which throws where restic fails.
export async function clearUnreadable({ call, work, failure, onLost }) {
  const listed = async (what) => {
    const done = await call(['list', what, '--no-lock']);
    if (done.status !== 0) throw failure(done);
    return done.out.split('\n').filter(Boolean);
  };
  // No restic takes a lock while one is there that it cannot read, so that where there are none but
  // such, no other run holds any that `--remove-all` would take from it.
  const locks = await listed('locks');
  const unreadable = [];
  for (const id of locks) if (isUnreadable(await call(['cat', 'lock', id, '--no-lock']))) unreadable.push(id);
  if (locks.length > 0 && unreadable.length === locks.length) await work(['unlock', '--remove-all', '--quiet']);
  // A backup of nothing, which reads the index as the next one would.
  const indexed = await call(['backup', '--dry-run', '--quiet', '--force', '--stdin', '--stdin-filename', 'nothing'], { words: 'nothing' });
  if (isUnreadable(indexed)) await work(['repair', 'index', '--quiet']);
  else if (indexed.status !== 0) throw failure(indexed);
  const gone = new Set();
  for (;;) {
    const done = await call(['snapshots', '--json', '--no-lock']);
    if (done.status === 0) return;
    const id = isUnreadable(done) ? /failed to load snapshot ([0-9a-f]+)/.exec(done.said)?.[1] : undefined;
    if (id === undefined || gone.has(id)) throw failure(done);
    gone.add(id);
    onLost(id);
    await work(['repair', 'snapshots', '--quiet', '--forget', id]);
  }
}

// Whether `password`, the backup's key as restic reads it from its file, opens the key whose file
// holds `text`: whether what the key keeps, encrypted by AES-256 in counter mode under the first 32
// bytes scrypt makes of the password, a nonce first and an authenticator last, reads as a master key.
export async function opensKey(text, password) {
  try {
    const { kdf, N, r, p, salt, data } = JSON.parse(text);
    if (kdf !== 'scrypt') return false;
    const made = await promisify(scrypt)(password, Buffer.from(salt, 'base64'), 64, { N, r, p, maxmem: 256 * N * r });
    const bytes = Buffer.from(data, 'base64');
    const read = createDecipheriv('aes-256-ctr', made.subarray(0, 32), bytes.subarray(0, 16)).update(bytes.subarray(16, -16));
    return typeof JSON.parse(read.toString('utf8')).encrypt === 'string';
  } catch {
    return false;
  }
}
