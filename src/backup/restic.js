// A backup destination as restic writes it (ADR 0099): a restic repository, encrypted by restic's
// own key, which the backup's key opens, made at the first backup that finds none. Each backup
// hands it the archive whole and unlocked, by its standard input, under the site's name, so that a
// snapshot stores only what changed since the last; its level's counts let go of the snapshots it
// no longer keeps, and their data with them. Beside its snapshots it holds the record of purges a
// restore makes again (purges.js), a snapshot for each purge, so that noting one writes what no
// other run writes, and no run reads, changes and writes back what another may write at once.
//
// restic reaches a destination of rclone's through rclone, which it starts itself, and one over
// SFTP through ssh, by the backup's SSH key and the server's list of known hosts alone. What reaches
// a destination comes from its access file, the KEY=value lines restic and rclone read, and nothing
// else of the backup's environment.
//
// restic locks a repository while it works in it, and one that is killed leaves its lock, which every
// later call that lets go of a snapshot, and after a killed one of those every call, waits for in
// vain. So a restic that runs as the program is stopped by a signal is ended by it too, and takes its
// lock away; and one left all the same, as by a power cut, is taken away once it is half an hour old,
// as restic's `unlock` does, a restic that runs renewing its own every few minutes.
//
// restic locks nothing while it makes a repository. Two that make one within the same few seconds,
// as the backup's program noting a purge and a backup asked for by hand may, each find none, and
// each say that they made it; but it then holds a key of each and the configuration of one, and does
// not open where restic tries the other's key first (keys.js). So the runs of the program make one
// each in turn, by a lock of their own. Two sites that share a destination have no lock in common,
// and a restic whose program was killed goes on without it, so that one just made is looked at once
// more before it is used, once whoever began beside it is done; and every backup counts the keys
// first, and mends a destination that holds a wrong one.

import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { lockOnceFree } from '../file-lock.js';
import { momentOf } from '../format/moment.js';
import { saidWithout } from './destinations.js';
import { Unreadable } from './diagnostics.js';
import { clearUnreadable, isUnreadable, keysIn, MADE_WITHIN, MAKING_ENDS_WITHIN, opensKey, rightKey, unreadableIn, whyKept, wrongKeyIn, wrongKeys } from './keys.js';
import { forgetArguments } from './levels.js';
import { PlaceFailure, placeOf } from './place.js';
import { purgeMade, recordWith } from './purges.js';
import { asVariables } from './rclone.js';
import { REASON } from './reasons.js';

// The tags a destination's snapshots go by: the archives, and each purge of the record of purges.
export const ARCHIVE_TAG = 'konzilo-archive';
export const PURGE_TAG = 'konzilo-purge';
// The file a purge's snapshot holds, by the purge's identity.
const purgeFile = (id) => `purge-${id}.json`;
// How long a call waits for another's lock on the repository, in ms, and as restic writes a duration:
// as long as a lock nobody renews stands before restic counts it as left behind.
const LOCK_WAIT = 30 * 60_000;
const RETRY_LOCK = `${LOCK_WAIT / 60_000}m`;
// The file in restic's cache, which the program's runs on a server share, that one has locked while it
// makes a repository.
const MAKING = 'making-lock';
// The status restic ends with where it waited for that long in vain, and where there is no repository.
const LOCKED = 11;
const NONE = 10;
// How long after it is made a repository is looked at once more, in ms: restic takes a second or two
// from its look for one to its configuration, and one that began beside this has written its own by
// then.
const SETTLES = 10_000;
// How often a repository somebody else makes is looked for, in ms, and how long one no key was found
// to open is taken to be so still, since looking for a key makes some tens of calls.
const LOOKS = 5000;
const STAYS_SHUT = 60 * 60_000;
// How many times a repository that holds keys alone is made anew before it is given up: more than
// once where another run does the same beside this one.
const ANEW = 3;
// How long a restic that is ended may take to let its lock go, in ms: within the ten seconds Docker
// gives the program (compose/compose.yaml, `stop_grace_period`).
const ENDS_WITHIN = 8000;

// Why a destination was not written, by its reason (reasons.js), and what restic said.
export class ResticFailure extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

// Where a person reads what to do with a destination whose configuration was replaced.
const GUIDE = 'compose/README.md says under Backing a site up how the backups from before are read again, and how the site is backed up meanwhile';

// The reason restic's failure says, by its exit status and what it wrote.
function resticFailure(status, said) {
  const last = said.trim().split('\n').filter(Boolean).at(-1) ?? `restic ended with ${status}`;
  if (status === 12) return new ResticFailure(REASON.key, last);
  if (status === NONE) return new ResticFailure(REASON.none, last);
  if (isUnreadable({ status, said })) return new ResticFailure(REASON.foreign, `${last}: something there is damaged, or was written by another key than the one that opens the destination. ${GUIDE}`);
  if (/dial tcp|no such host|connection refused|i\/o timeout|network is unreachable|connection reset|could not resolve|Connection timed out|ssh: (?:connect|Could not resolve)|Host key verification failed/i.test(said)) return new ResticFailure(REASON.unreachable, last);
  return new ResticFailure(REASON.restic, last);
}

// Why no backup is made beside what a wrong key wrote, which stays.
class Kept extends ResticFailure {}

// The moment `time` to the second, in UTC, as restic's `--time` takes it.
const secondOf = (time) => new Date(time).toISOString().slice(0, 19).replace('T', ' ');

// Readies the home folder `home` for ssh: the backup's SSH key, `sshKey`, copied where only its
// user reads it, as ssh asks, and the server's list of known hosts, `knownHosts`, the one ssh
// takes, every other host refused. The key is read before anything is made, so that one that is
// not there leaves nothing behind; one that cannot be read throws an Unreadable.
export async function readySsh({ home, sshKey, knownHosts }) {
  const key = await readFile(sshKey).catch((error) => {
    throw error.path ? new Unreadable(error) : error;
  });
  const ssh = join(home, '.ssh');
  await mkdir(ssh, { recursive: true, mode: 0o700 });
  await writeFile(join(ssh, 'id'), key, { mode: 0o600 });
  await chmod(join(ssh, 'id'), 0o600);
  await writeFile(sshConfigIn(home), `Host *\n  IdentityFile ${join(ssh, 'id')}\n  IdentitiesOnly yes\n  UserKnownHostsFile ${knownHosts}\n  StrictHostKeyChecking yes\n  BatchMode yes\n  ServerAliveInterval 30\n`, { mode: 0o600 });
}

// The file of ssh's settings readySsh() writes in the home folder `home`.
export const sshConfigIn = (home) => join(home, '.ssh', 'config');

// The calls of restic's that run, for the program that makes them to end as a signal stops it: { end() },
// which ends each by the same signal, and settles once they have ended, or after `within` ms. From then
// on none begins, and what one ended with is never given, so that nothing is said of it.
export function resticCalls() {
  const running = new Set();
  let ended = false;
  return {
    hasEnded: () => ended,
    began(child) {
      const over = new Promise((go) => child.on('close', go)).then(() => running.delete(one));
      const one = { child, over };
      running.add(one);
    },
    async end(within = ENDS_WITHIN) {
      ended = true;
      for (const { child } of running) child.kill('SIGTERM');
      let bound;
      await Promise.race([Promise.all([...running].map(({ over }) => over)), new Promise((go) => {
        bound = setTimeout(go, within);
      })]);
      clearTimeout(bound);
    },
  };
}

// restic for the destination `repository`, by the file of the backup's key, `key`, with the access
// `variables`, its cache in `cache` and its home in `home`, for the site `site`. ssh reads its own
// settings from the home folder its user has in the system's list of users, whatever `HOME` says,
// so an SFTP destination's ssh is told readySsh()'s file. `running`: the calls, as resticCalls()
// gives them, this one's are among. `onWait({ atMost })`: told before a call waits for another's lock
// on the repository, or for another run that makes one, for how long at the most, in ms, with
// `making: true` where it is no run of the program's own.
//
// `onKeys(told)`: told of a key the repository holds, { key, created, … }, its ID and when it was
// made, by what is done of it: of a wrong one, `lost`, the ID of a snapshot only it could have read,
// before that goes; `removed: true`, that the key is gone; or `stays`, why it is left for now, or
// `forGood: true` with it; and `alone: true`, of one that was all the repository held, once the
// repository is made anew. `written`: whether the site has been backed up there before. `known`:
// what one run of the program knows of the repository's keys, an object of its own for each
// destination, which its calls keep. `settles`: how long after it is made a repository is looked at
// once more, in ms. `command` and `rclone`: the programs run as restic and rclone.
export function resticOf({ repository, key, variables = {}, cache, home, site, running = resticCalls(), onWait = () => {}, onKeys = () => {}, written = false, known = {}, settles = SETTLES, command = 'restic', rclone = 'rclone' }) {
  const given = asVariables(repository, variables);
  const environment = {
    PATH: process.env.PATH,
    HOME: home,
    RESTIC_REPOSITORY: given.repository,
    RESTIC_PASSWORD_FILE: key,
    RESTIC_CACHE_DIR: cache,
    // The time zone restic reads a snapshot's `--time` in, and says when a key was made.
    TZ: 'UTC',
    ...given.variables,
    // rclone reads its remotes from the access file alone, never from a file of its own, whatever
    // the access file says.
    RCLONE_CONFIG: '/dev/null',
  };
  known.fine ??= new Set();
  // The key restic is to try first, where it is known that it would try a wrong one.
  let first = null;
  // Runs `program` with `args`, its standard input from the stream `input()` gives, where given, and
  // its standard output to `output`, a stream, where given; gives { status, out, said, fed }, `fed`
  // the error that cut its standard input off, or null.
  const run = (program, args, { input = null, output = null, env = environment } = {}) => new Promise((resolve, reject) => {
    if (running.hasEnded()) return;
    const child = spawn(program, args, { env, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    running.began(child);
    const out = [];
    const said = [];
    child.stdout.on('data', (chunk) => (output ? output.write(chunk) : out.push(chunk)));
    child.stderr.on('data', (chunk) => said.push(chunk));
    child.on('error', reject);
    const fed = input ? pipeline(input(), child.stdin).then(() => null, (error) => error) : Promise.resolve(null);
    child.on('close', async (status) => {
      const done = { status, out: Buffer.concat(out).toString('utf8'), said: Buffer.concat(said).toString('utf8'), fed: await fed };
      if (!running.hasEnded()) resolve(done);
    });
  });
  // Runs restic so, trying the key `hint` first, where given. Where `waits`, it waits for another's
  // lock on the repository.
  const options = [...(repository.startsWith('sftp:') ? ['-o', `sftp.args=-F${sshConfigIn(home)}`] : [])];
  const call = (args, { waits = false, hint = first, words = null, input = words === null ? null : () => Readable.from([words]), output } = {}) => run(command, [...(waits ? ['--retry-lock', RETRY_LOCK] : []), ...options, ...(hint ? ['--key-hint', hint] : []), ...args], { input, output });
  const failure = ({ status, said }) => resticFailure(status, saidWithout(given.repository, said));
  const files = placeOf(given.repository, { variables: given.variables, sshConfig: sshConfigIn(home), run: async (args, more) => {
    const done = await run(rclone, args, { env: { ...environment, ...more } });
    return { ...done, said: saidWithout(given.repository, done.said) };
  } });
  // The IDs of the repository's keys, as its files say them, or null where they are not reached.
  const keysListed = async () => {
    try {
      return await files?.keys() ?? null;
    } catch (error) {
      if (!(error instanceof PlaceFailure)) throw error;
      return null;
    }
  };
  // The same, by the key that opens the repository where restic tried one first that does not.
  const once = async (args, how) => {
    const done = await call(args, how);
    const wrong = wrongKeyIn(done);
    if (wrong === null) return done;
    const shut = known.shut?.key === wrong && Date.now() - known.shut.at < STAYS_SHUT;
    first = shut ? null : await rightKey(wrong, { call, failure, listed: keysListed });
    if (first === null) {
      if (!shut) known.shut = { key: wrong, at: Date.now() };
      throw new ResticFailure(REASON.damaged, `none of its keys was found to open its configuration, not ${wrong.slice(0, 8)}, which the backup's key opens, so nothing there can be read, and nothing there was changed: give the destination a new, empty place`);
    }
    return call(args, { ...how, hint: first });
  };
  // The same, and again where another has the repository locked, as the backup at its time and one
  // asked for by `konzilo-backup now` may send to it at once, and one prunes what the other reads: it
  // then waits, which restic itself says nothing of here, and tries once more where it waited in vain,
  // once the locks left behind are away.
  const unlock = () => once(['unlock', '--quiet']);
  const restic = async (args, how) => {
    const free = await once(args, how);
    if (free.status !== LOCKED) return free;
    onWait({ atMost: LOCK_WAIT });
    const done = await once(args, { ...how, waits: true });
    if (done.status !== LOCKED) return done;
    await unlock();
    return once(args, { ...how, waits: true });
  };
  const must = async (args, options) => {
    const done = await restic(args, options);
    if (done.status !== 0) throw failure(done);
    if (done.fed) throw new ResticFailure(REASON.cut, `what restic was handed was cut off: ${done.fed.message}`);
    return done.out;
  };
  // restic's JSON lines, the last of each kind it wrote.
  const lines = (text) => text.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const name = `${site}.konzilo`;
  // The snapshots of the record of purges, each { id, time, paths }.
  const purgeSnapshots = async () => JSON.parse(await must(['snapshots', '--json', '--tag', PURGE_TAG, '--host', site]) || '[]');
  // Opens the repository, taking away any lock left behind, and gives whether there is one.
  const opens = async () => {
    const done = await unlock();
    if (done.status !== 0 && done.status !== NONE) throw failure(done);
    return done.status === 0;
  };

  // Whether any of the locks `ids`, which the right key does not read, may be of a restic that still
  // runs, which renews its own every few minutes: none is that was written, or first seen here, as long
  // ago as a lock nobody renews stands.
  const isRenewed = async (ids) => {
    if (ids.length === 0) return false;
    const since = await files?.times('locks') ?? new Map();
    const now = Date.now();
    known.locks ??= new Map();
    for (const id of ids) if (!known.locks.has(id)) known.locks.set(id, now);
    return ids.some((id) => now - Math.min(since.get(id) ?? Infinity, known.locks.get(id)) < LOCK_WAIT);
  };

  // Takes away each wrong key the repository holds, by the key that opens it, and what it wrote that
  // the next backup would fail at, where a person could want none of it (whyKept()); or says why it
  // stays, the backup going on by the right key; or throws where what it wrote keeps any from being
  // made.
  const mend = async () => {
    const ids = (await must(['list', 'keys', '--no-lock'])).split('\n').filter(Boolean);
    if (ids.length < 2 || ids.every((id) => known.fine.has(id))) return;
    const right = keysIn(await must(['key', 'list', '--json', '--no-lock'])).find(({ current }) => current);
    // What was found of the others holds for as long as the same key opens the configuration.
    if (known.right !== right.id) known.fine.clear();
    known.right = right.id;
    const wrong = await wrongKeys(right.id, known.fine, { call, failure });
    known.fine.add(right.id);
    if (wrong.length === 0) return;
    first = right.id;
    const stay = (why, more = {}) => wrong.forEach((one) => onKeys({ ...one, stays: why, ...more }));
    // Leaves all as it is, for `why`, until the next backup or, where `forGood`, for a person.
    const leave = (why, { locks, index, snapshots }, { forGood = false } = {}) => {
      if (locks.length === 0 && !index && snapshots.length === 0) return stay(why, forGood ? { forGood } : {});
      const [{ key: id, created }] = wrong;
      throw new Kept(forGood ? REASON.foreign : REASON.restic, `it holds the key ${id.slice(0, 8)}, made at ${momentOf(new Date(created))}, which opens nothing there now, and what was written by it, beside which no backup can be made: ${why}. Nothing there was changed${forGood ? `: ${GUIDE}` : ', and the next backup tries again'}`);
    };
    try {
      const unread = await unreadableIn({ call, failure });
      if (wrong.some(({ created }) => Date.now() - created < MAKING_ENDS_WITHIN)) return leave(`it is less than ${MAKING_ENDS_WITHIN / 60_000} minutes old, so that whoever made it may not be done`, unread);
      if (repository.startsWith('rclone:') && (await files.files({ deep: false })).filter((path) => path === 'config').length > 1) return leave('the destination holds two configurations, as a storage does that keeps two files of one name, so that either key may be the one that opens it', unread, { forGood: true });
      const why = await whyKept({ wrong, right, unread, times: async (type) => await files?.times(type) ?? new Map() });
      if (why !== null) return leave(why, unread, { forGood: true });
      if (await isRenewed(unread.locks)) return leave('a lock written by it is still renewed, or was a moment ago, so that somebody may still write by it', unread);
      await clearUnreadable(unread, { work: must, remove: files && removeFile, onLost: (snapshot) => onKeys({ ...wrong[0], lost: snapshot }) });
      // What was written by it since would be out of reach once it is gone.
      if (unread.locks.length > 0 || unread.index || unread.snapshots.length > 0) {
        const more = await unreadableIn({ call, failure });
        if (more.locks.length > 0 || more.index || more.snapshots.length > 0) return stay('more was written by it meanwhile');
      }
      for (const one of wrong) {
        // Not once another holds the repository: the right key serves until the next backup.
        const done = await call(['key', 'remove', one.key]);
        if (done.status === LOCKED) return onKeys({ ...one, stays: 'another program works in the destination' });
        // Another run of the program may have taken it away meanwhile.
        if (done.status !== 0 && !/no matching ID found/.test(done.said)) throw failure(done);
        onKeys({ ...one, removed: true });
      }
      // It opens now whichever key restic tries first.
      if ((await call(['list', 'keys', '--no-lock'], { hint: null })).status === 0) first = null;
    } catch (error) {
      if (error instanceof Kept || !(error instanceof ResticFailure || error instanceof PlaceFailure)) throw error;
      stay(error.message);
    }
  };
  // Takes the file `path` of the repository's away, which another run may have done first.
  const removeFile = (path) => files.remove(path).catch(async (error) => {
    if (!(error instanceof PlaceFailure) || (await files.files()).includes(path)) throw error;
  });

  // Makes the repository where there is none; leaves it to another that makes it at the same time; and
  // where one was stopped as it did, so that keys are all it holds, takes them away and makes it anew.
  const make = async () => {
    const until = Date.now() + MAKING_ENDS_WITHIN + LOOKS;
    const gone = new Map();
    let anew = 0;
    let waits = false;
    for (;;) {
      const done = await once(['init', '--quiet']);
      if (done.status === 0 || await opens()) return gone.forEach((one) => onKeys({ ...one, alone: true }));
      if (!/repository already contains (?:keys|snapshots)/.test(done.said)) throw failure(done);
      const { held, young } = await keysAlone();
      if (young <= 0) {
        if ((anew += 1) > ANEW) throw failure(done);
        for (const one of held) {
          gone.set(one.key, one);
          // One another run took away first is gone all the same; one still there is met again.
          await files.remove(`keys/${one.key}`).catch((error) => {
            if (!(error instanceof PlaceFailure)) throw error;
            if (anew === ANEW) throw new ResticFailure(REASON.restic, error.message);
          });
        }
        continue;
      }
      if (Date.now() > until) throw leftHalfway(`a key that is still less than ${MAKING_ENDS_WITHIN / 60_000} minutes old by the clock of whoever made it`);
      if (!waits) onWait({ atMost: young, making: true });
      waits = true;
      await new Promise((go) => setTimeout(go, Math.min(LOOKS, young)));
    }
  };
  const leftHalfway = (holds) => new ResticFailure(REASON.damaged, `it holds no configuration, without which nothing there can be read, and ${holds}, so nothing there was changed: empty it where the rest is gone for good, or give the destination a new, empty place`);
  // The keys of a repository that holds nothing else, { held, young }, each { key, created } and how
  // long whoever made the last of them may still take to write a configuration, in ms, none where it
  // is not above 0. Throws where it holds anything else, a key the backup's key does not open among it,
  // or where its keys may be of a repository that was in use.
  const keysAlone = async () => {
    if (files === null) throw leftHalfway('what else it holds cannot be told from here');
    const password = (await readFile(key, 'utf8')).trim();
    const read = [];
    let paths;
    try {
      paths = await files.files();
      for (const path of paths) read.push(/^keys\/[0-9a-f]{64}$/.test(path) ? { key: path.slice('keys/'.length), text: await files.read(path) } : null);
    } catch (error) {
      if (!(error instanceof PlaceFailure)) throw error;
      throw leftHalfway(`what else it holds could not be read, ${error.message}`);
    }
    const others = read.filter((one) => one === null).length;
    if (others > 0) throw leftHalfway(`${others === 1 ? 'a file' : `${others} files`} beside its keys`);
    const held = [];
    for (const { key: id, text } of read) {
      if (!(await opensKey(text, password))) throw leftHalfway(`a key, ${id.slice(0, 8)}, that the backup's key does not open`);
      held.push({ key: id, created: Date.parse(JSON.parse(text).created) });
    }
    const last = Math.max(...held.map(({ created }) => created));
    // The rest of it may be on a disk or a server that is away for now, and come back.
    if (written && held.length > 0) throw leftHalfway('a key, and the site has been backed up there, so that the rest may be missing for a while only');
    if (held.length > 0 && Date.now() - last > MADE_WITHIN) throw leftHalfway('a key that was made more than a day ago, so that the rest may be missing for a while only');
    return { held, young: last + MAKING_ENDS_WITHIN - Date.now() };
  };

  return {
    // Looks at the repository, where there is one, and gives whether there is: opens it, taking away
    // any lock left behind, and any wrong key it holds.
    async look() {
      if (!(await opens())) return false;
      await mend();
      return true;
    },
    // The same, and makes it where there is none: gives `opened` or `made`.
    async ready() {
      if (await this.look()) return 'opened';
      await mkdir(cache, { recursive: true });
      const making = await lockOnceFree(join(cache, MAKING), { atMost: LOCK_WAIT, onWait: () => onWait({ atMost: LOCK_WAIT }) });
      if (making === null) throw new ResticFailure(REASON.restic, `another run of the backup's program has been making a repository for ${LOCK_WAIT / 60_000} minutes`);
      try {
        // Another run may have made it meanwhile.
        if (await this.look()) return 'opened';
        await make();
        await new Promise((go) => setTimeout(go, settles));
        await this.look();
        return 'made';
      } finally {
        making.release();
      }
    },
    // Sends the archive in the file `file`, its snapshot taken at `time`, when its parts were
    // collected, so that a purge is told from it by that moment (purges.js), and gives { snapshot,
    // added }, its snapshot's ID and how many bytes it added to the repository. A snapshot of less
    // than the whole archive, as a read cut off leaves it, is let go, and the send fails.
    async send(file, { time }) {
      const at = secondOf(time);
      const out = await must(['backup', '--json', '--quiet', '--tag', ARCHIVE_TAG, '--host', site, '--time', at, '--stdin', '--stdin-filename', name], { input: () => createReadStream(file) });
      const summary = lines(out).findLast((line) => line.message_type === 'summary') ?? {};
      const { size } = await stat(file);
      if (summary.total_bytes_processed !== size) {
        if (summary.snapshot_id) await must(['forget', '--quiet', '--prune', summary.snapshot_id]);
        throw new ResticFailure(REASON.cut, `restic read ${summary.total_bytes_processed ?? 'none'} of the archive's ${size} bytes, so the snapshot it saved is let go`);
      }
      return { snapshot: summary.snapshot_id ?? null, added: summary.data_added ?? null };
    },
    // Lets go of the snapshots the counts `keep` do not keep, and of their data.
    forget: (keep) => must(['forget', '--quiet', '--tag', ARCHIVE_TAG, '--host', site, ...forgetArguments(keep), '--prune']),
    // The archives' snapshots, oldest first, each { id, time }, or those of every site the repository
    // holds any of, each with the name of its own, `site`.
    async snapshots({ everySite = false } = {}) {
      const out = await must(['snapshots', '--json', '--tag', ARCHIVE_TAG, ...(everySite ? [] : ['--host', site])]);
      return JSON.parse(out || '[]').map(({ id, short_id: short, time, hostname }) => ({ id, short, time, ...(everySite ? { site: hostname } : {}) })).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    },
    // Writes the archive the snapshot `id` holds into `output`, a stream.
    dump: (id, output) => must(['dump', '--quiet', id, `/${name}`], { output }),
    // Notes the purge `made`, as purges.js reads one, in the record: a snapshot of its own, its file
    // named by the purge's identity, dated when it was done, to the second; none where the
    // destination holds one of it already.
    async notePurge(made) {
      const purge = purgeMade(made);
      if (purge === null) return;
      if ((await purgeSnapshots()).some(({ paths }) => paths?.[0] === `/${purgeFile(purge.id)}`)) return;
      await must(['backup', '--quiet', '--tag', PURGE_TAG, '--host', site, '--time', secondOf(purge.done), '--stdin', '--stdin-filename', purgeFile(purge.id)], { input: () => Readable.from([`${JSON.stringify(purge)}\n`]) });
    },
    // The record of purges the repository holds, { purges }, as purges.js reads it, each purge once.
    async purges() {
      let record = { purges: [] };
      const read = new Set();
      for (const { id, paths } of await purgeSnapshots()) {
        const [path] = paths ?? [];
        if (!path || read.has(path)) continue;
        read.add(path);
        try {
          record = recordWith(record, JSON.parse(await must(['dump', '--quiet', id, path])));
        } catch (error) {
          // One let go since it was listed says nothing.
          if (!(error instanceof ResticFailure)) throw error;
          if ((await purgeSnapshots()).some((one) => one.id === id)) throw error;
        }
      }
      return record;
    },
    // Lets go of each purge the record no longer needs: one done before the second the oldest archive
    // there was collected in, and before the second of `since()`, a moment asked for once that is
    // read, or null; none where there is no archive. By its snapshot's ID alone, so that one another
    // run notes meanwhile stays; where another run let one of them go first, which fails the whole
    // call, it lets go of those still there. One listing says both the archives and the purges.
    async forgetPurges(since = () => null) {
      for (let tries = 2; ; tries -= 1) {
        const listed = JSON.parse(await must(['snapshots', '--json', '--tag', ARCHIVE_TAG, '--tag', PURGE_TAG, '--host', site]) || '[]').map(({ id, time, tags }) => ({ id, at: Date.parse(time), purge: tags.includes(PURGE_TAG) }));
        const archives = listed.filter(({ purge }) => !purge).map(({ at }) => at);
        if (archives.length === 0) return;
        const bound = Math.floor(Math.min(...archives, since()?.valueOf() ?? Infinity) / 1000) * 1000;
        const ids = listed.filter(({ purge, at }) => purge && at < bound).map(({ id }) => id);
        if (ids.length === 0) return;
        const done = await restic(['forget', '--quiet', '--prune', ...ids]);
        if (done.status === 0) return;
        if (tries === 1) throw failure(done);
      }
    },
  };
}
