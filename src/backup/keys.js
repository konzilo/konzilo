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
//
// The same is found where a destination's configuration was replaced long after it was made, as where
// a storage showed itself empty for a while and was made anew, or one destination's files were copied
// into another's. The wrong key and what it wrote are then every backup from before, which the earlier
// configuration, put back, reads. So nothing at all is taken away but where what goes is shown to be of
// one making: the keys made within as long as a making may take, a few snapshots at the most, written
// within a day, and neither one of them nor an index older than the later key by more than two
// clocks may be apart (whyKept()).

import { createDecipheriv, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

import { momentOf } from '../format/moment.js';

// How long a restic that makes a repository may take from its key to its configuration, in ms: it
// tries again for a quarter of an hour where the destination does not answer.
export const MAKING_ENDS_WITHIN = 30 * 60_000;
// How many snapshots may go with a wrong key: a restic that made the destination as another did sends
// one backup by it, or notes a purge or two, before each later call goes by the right key.
export const MOST_LOST = 3;
// How long after its keys were made what is found in a destination may be of its making, in ms: a first
// backup may take hours, and whoever was stopped starts again within minutes. After that it may have
// been in use.
export const MADE_WITHIN = 24 * 60 * 60_000;
// How far a storage's clock may be behind the clock of whoever made the keys, in ms, whole seconds
// among it.
const CLOCKS_APART = 5 * 60_000;

const HEX = [...'0123456789abcdef'];
// How many characters of a key's ID are tried where the wrong key begins alike.
const DEEPEST = 4;

// The key that opened by the password and then not the configuration, as restic's failure names it,
// or null.
export const wrongKeyIn = ({ status, said }) => (status === 0 ? null : /config or key ([0-9a-f]{64}) is damaged: ciphertext verification failed/.exec(said)?.[1] ?? null);
// Whether what restic could not read is written by another key than the one that opens the
// configuration: its bytes are the ones its name was made of, and do not open.
export const isUnreadable = (done) => done.status !== 0 && wrongKeyIn(done) === null && /ciphertext verification failed/.test(done.said);

// The keys restic lists in `out`, each { id, current, created }, `current` the one it opened by.
export const keysIn = (out) => JSON.parse(out).map(({ id, current, created }) => ({ id, current, created: Date.parse(`${created.replace(' ', 'T')}Z`) }));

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
  const keys = keysIn(done.out);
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

// What a wrong key wrote and the next backup would fail at: { locks, others, index, snapshots }, the
// IDs of the locks and of the snapshots the right key does not read, of these no more than one above
// MOST_LOST, whether there are `others` among the locks, and whether it reads no index. `call`: restic
// by the right key, with no wait for another's lock. Nothing is changed.
export async function unreadableIn({ call, failure }) {
  const listed = async (what) => {
    const done = await call(['list', what, '--no-lock']);
    if (done.status !== 0) throw failure(done);
    return done.out.split('\n').filter(Boolean);
  };
  const unread = async (what, ids, enough = Infinity) => {
    const found = [];
    for (const id of ids) if (found.length < enough && isUnreadable(await call(['cat', what, id, '--no-lock']))) found.push(id);
    return found;
  };
  // Whether restic reads all that `args` needs.
  const reads = async (args, how) => {
    const done = await call(args, how);
    if (done.status !== 0 && !isUnreadable(done)) throw failure(done);
    return done.status === 0;
  };
  const all = await listed('locks');
  const locks = await unread('lock', all);
  // A backup of nothing, which reads the index as the next one would.
  const index = !(await reads(['backup', '--dry-run', '--quiet', '--force', '--stdin', '--stdin-filename', 'nothing'], { words: 'nothing' }));
  const snapshots = await reads(['snapshots', '--json', '--no-lock']) ? [] : await unread('snapshot', await listed('snapshots'), MOST_LOST + 1);
  return { locks, others: all.length > locks.length, index, snapshots };
}

// Why nothing is taken away of the wrong keys `wrong`, each { created }, and of what they wrote, as
// unreadableIn() gives it, since a person may want it: it may be backups from before the
// configuration was replaced; or null where all of it is shown to be of the making of the
// destination. `right`: the key that opens the configuration, { created }, and `times(type)`: when each
// file of a type was written, by its ID, where the storage says so.
export async function whyKept({ wrong, right, unread: { index, snapshots }, times }) {
  if (wrong.some(({ created }) => Math.abs(created - right.created) > MAKING_ENDS_WITHIN)) return `the key that opens the destination was made at another time, ${momentOf(new Date(right.created))}, so that the two are not of one making`;
  if (snapshots.length > MOST_LOST) return `more than ${MOST_LOST} snapshots were written by it, which is more than a site sends as it makes a destination`;
  const later = Math.max(right.created, ...wrong.map(({ created }) => created));
  const written = snapshots.length > 0 ? await times('snapshots') : new Map();
  const moments = [...snapshots.map((id) => written.get(id)), ...(index ? await indexTimes(times) : [])];
  if (moments.includes(undefined)) return 'when what it wrote was written cannot be told from here, so that it may be older than the keys';
  if (moments.some((at) => at < later - CLOCKS_APART)) return 'a snapshot or an index there is older than the keys';
  if (snapshots.some((id) => written.get(id) > later + MADE_WITHIN)) return 'it wrote a snapshot more than a day after the keys were made, so that the destination may have been in use by it';
  return null;
}
// When each index was written: of them all, since restic names none it could not read; or an
// undefined one where the storage says of none.
async function indexTimes(times) {
  const written = [...(await times('index')).values()];
  return written.length > 0 ? written : [undefined];
}

// Takes away what whyKept() let go, `unread` as unreadableIn() gives it, and tells `onLost(snapshot)`
// of each snapshot before it goes. `work`: restic by the right key, with a wait for another's lock,
// which throws where restic fails; `remove(path)`: takes a file of the destination's away, or null
// where its files are not reached.
export async function clearUnreadable({ locks, others, index, snapshots }, { work, remove, onLost }) {
  // By their names, since another run may have got a lock of its own meanwhile, which `--remove-all`
  // would take from it. Where that is all there is, no restic got one before the look at them, since
  // none does beside one it cannot read.
  if (remove) for (const id of locks) await remove(`locks/${id}`);
  else if (locks.length > 0 && !others) await work(['unlock', '--remove-all', '--quiet']);
  if (index) await work(['repair', 'index', '--quiet']);
  for (const id of snapshots) {
    onLost(id.slice(0, 8));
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
