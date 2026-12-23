// The life of the backup's program (ADR 0099): it sleeps, and wakes at each destination's times,
// as its level has them, collects the site's parts once for every destination due, writes the
// whole archive, unlocked, sends it to each, and lets go of the snapshots each level no longer
// keeps. It notes each purge made since, as its program hands it over, in the record of purges each
// destination holds, so that a restore makes it again, and lets go of what that record no longer
// needs, keeping the invariant of ADR 0099 however many runs of it send at once: a purge is in a
// destination's record, or handed over and not yet taken away, from the moment it is done until
// no snapshot older than it remains there. It says how each destination stands in
// `backup-control`, which the service for editors reads, so that an Admin is told in the editor,
// as at every start in its log, when the site has no destination or a backup failed, naming the
// destination and the reason, until a backup there succeeds, however often the program starts
// again meanwhile.
//
// A backup refused while a purge waits or runs, a build runs or an export collects is tried again
// a few minutes later, and says so meanwhile, apart from a failure, which stands beside it until a
// backup to the destination succeeds.
//
// A time that passed while no program ran, or whose backup was stopped before it was made, is made
// up for once the program runs again, by one backup however many times passed, as anacron and
// systemd's `Persistent=` do: a few minutes after it starts, as anacron waits too, so that a site
// that was just started or updated makes its first build first, which a collection holds back. One
// the program was killed in the middle of, as no signal says, is made up for once: killed again, it
// has failed, so that a server short of memory is not kept at it all day.
//
// While an update holds the site (update-hold.js) no backup begins at its time.
//
// It says too when each destination's next backup after the last one tried is due, and since when
// one runs, by which the site's status address tells one overdue (service/status-address.js), also
// where the program is gone, or was down as the time passed.

import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { momentOf } from '../format/moment.js';
import { nextTime } from './levels.js';
import { purgeMade } from './purges.js';
import { REASON, WAITED_FOR } from './reasons.js';
import { ResticFailure } from './restic.js';

// How soon a backup that could not be made is tried again, and one that was missed is made up for.
const AGAIN = 5 * 60_000;
// How long the program sleeps at most, so that it takes a purge made in good time.
const NAP = 60_000;

// The words of the warning a site with no destination gives at every start.
export const NO_DESTINATION = 'warning: the site has no backup destination, so nothing of it is backed up: name one in KONZILO_BACKUP_1, as compose/README.md says under What a server sets';

// A failure as the state says it, at `at`: { at, reason, message }, with `untried` where the program
// could not start, so that no backup was tried.
const failureAt = (at, error) => ({ at, reason: typeof error?.reason === 'string' ? error.reason : REASON.broke, message: String(error?.message ?? error) });

// When a destination's standing last changed by a backup or a failure, in ms, or -Infinity: a backup
// that only waited for something else to end is neither.
const lastHeard = ({ last, failing }) => Math.max(Date.parse(last?.at ?? '') || -Infinity, Date.parse(failing?.at ?? '') || -Infinity);
// The moment of the last backup to it that was tried, whether it went through or failed.
const lastTried = ({ last, failing }) => lastHeard({ last, failing: failing?.untried ? null : failing });

// What a state says of a destination's last try, { last, failing, waiting }: one an earlier release
// wrote says a backup that only waited as a failure.
const triesOf = ({ last = null, failing = null, waiting = null }) => (WAITED_FOR.has(failing?.reason) ? { last, failing: null, waiting: failing } : { last, failing, waiting });

// `destinations`: as destinations.js gives them, the ones it takes. `refusals`: what it refused
// of the settings, { setting, says }. `timeZone`: the site's, which the levels' times are in.
// `archive()`: collects the parts and writes the archive, giving { file, at, done() }, `at` when
// its parts were collected, which dates each snapshot, and `done()` taking it away; it throws a
// CollectRefusal where it is not made. `resticFor(destination)`: restic for a destination, as
// restic.js gives it. `handedOver`: the folder the purge's program hands each purge made over in,
// a file each. `collectingSince()`: when the earliest archive any run of the program has collected,
// or is collecting, and not yet sent to every destination due began to be collected, or null.
// `writeState(state)`: says how each destination stands. `recall()`: the state last
// written, by this program or another run of it, or null. `sweep()`: takes away what a collection
// that was stopped left behind. `updating()`: whether an update holds the site. `keepsEach()`: whether
// an update that took a backup has not ended, which the site may be brought back from, so that no
// snapshot is let go. `going()`: whether it goes on. `log(line)` and `warn(line)`: a diagnostic, and a warning, which starts with `warning:`;
// what broke in the program's own code is logged as an error, which starts with `error:`, its stack
// beside it.
export function backupProgram({ destinations, refusals = [], timeZone, archive, resticFor, handedOver, collectingSince = () => null, writeState, recall = () => null, sweep = () => {}, updating = () => false, keepsEach = () => false, now = () => new Date(), sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, log = console.error, warn = console.error }) {
  // `since`: when the destination was first told of at its level's times; `trying`: since when a
  // backup to it runs, or null; `waiting`: why the last try since the last backup or failure only
  // waited, as a failure is said, or null; `killed`: whether the program was killed in the middle of
  // the last try, which it makes up for once; `again`: whether `next` is no time of the level's, but
  // such a one, or another try.
  const standing = new Map(destinations.map((destination) => [destination.number, { since: now().toISOString(), next: nextTime(destination.level.times, now(), timeZone), trying: null, last: null, failing: null, waiting: null, killed: false, again: false }]));
  // What `state`, as recall() gives it, says of `destination`, where it is the same place, and whether
  // that is at the same times.
  const toldOf = (state, destination) => (Array.isArray(state?.destinations) ? state.destinations : []).find((one) => one?.number === destination.number && one.destination === destination.repository);
  const sameTimes = (told, { level }) => String(told.times) === String(level.times);
  // Takes in what the state last written says of each destination, where it tells of a backup or
  // a failure later than this program knows of, so that a failure is told until a backup there
  // succeeds, whether this run of the program made it or another; and since when it has been one, at
  // the same times, so that a time that passed while no program ran is still due.
  const recalled = () => {
    const state = recall();
    for (const destination of destinations) {
      const told = toldOf(state, destination);
      const own = standing.get(destination.number);
      if (!told) continue;
      const { last, failing, waiting } = triesOf(told);
      if (lastHeard({ last, failing }) > lastHeard(own)) Object.assign(own, { last, failing });
      own.waiting = [own.waiting, waiting].filter((one) => Date.parse(one?.at) > lastHeard(own)).sort((one, other) => Date.parse(other.at) - Date.parse(one.at))[0] ?? null;
      if (sameTimes(told, destination) && Date.parse(told.since) < Date.parse(own.since)) own.since = told.since;
    }
  };
  // When the backup after the last one tried is due at the destination, which may have passed, or null.
  const dueAt = ({ number, level }) => {
    const { last, failing, since } = standing.get(number);
    return nextTime(level.times, Math.max(lastTried({ last, failing }), Date.parse(since)), timeZone);
  };
  // Takes up, as the program starts, what the one before it left to be done: a time that has passed
  // since the last try, or another try of one that failed, that was to come before the level's next
  // time.
  const resumed = () => {
    const state = recall();
    const soon = new Date(now().valueOf() + AGAIN);
    recalled();
    for (const destination of destinations) {
      const told = toldOf(state, destination);
      if (!told) continue;
      const one = standing.get(destination.number);
      if (told.trying && told.killed) {
        Object.assign(one, { failing: failureAt(now().toISOString(), new Error('the backup\'s program was killed twice running as it backed the site up, as where the server is short of memory')), waiting: null });
        continue;
      }
      one.killed = Boolean(told.trying || told.killed);
      const due = dueAt(destination);
      const missed = due !== null && due <= now();
      if (!missed && !(one.failing && sameTimes(told, destination) && Date.parse(told.next) < one.next)) continue;
      Object.assign(one, { next: soon, again: true });
      if (missed) log(`the backup to ${destination.setting}, ${destination.repository}, due at ${momentOf(due)}, was not made, and is made at ${momentOf(soon)}`);
    }
  };
  const shown = () => ({
    at: now().toISOString(),
    destinations: destinations.map((destination) => {
      const { number, repository, levelName, level: { times } } = destination;
      const { since, next, trying, last, failing, waiting, killed } = standing.get(number);
      return { number, destination: repository, level: levelName, times, since, next: next?.toISOString() ?? null, due: dueAt(destination)?.toISOString() ?? null, trying, last, failing, waiting, killed };
    }),
    refused: refusals,
  });
  // Says how each destination stands, with what another run said since, and gives it.
  const told = () => {
    recalled();
    const state = shown();
    writeState(state);
    return state;
  };

  // Notes `purge`, a purge made, in every destination's record, a snapshot of its own that changes
  // nothing another run writes; gives whether every one took it.
  const deliver = async (purge) => {
    let every = true;
    for (const destination of destinations) {
      try {
        const restic = resticFor(destination);
        await restic.ready();
        await restic.notePurge(purge);
      } catch (error) {
        every = false;
        warn(`warning: the purge made at ${purge?.done ?? 'an unknown moment'} could not be noted at the destination ${destination.setting}, ${destination.repository}, and is tried again: ${error.message}`);
      }
    }
    return every;
  };

  // Each purge its program handed over: sent to each destination, and taken away once every one
  // has it, or at once where there is none, since nothing then needs it.
  const takeHandedOver = async () => {
    let files;
    try {
      files = readdirSync(handedOver).filter((name) => name.endsWith('.json')).sort();
    } catch {
      return;
    }
    for (const name of files) {
      let purge = null;
      try {
        purge = purgeMade(JSON.parse(readFileSync(join(handedOver, name), 'utf8')));
      } catch {
        // A file half written is read again next time, and one that is no purge is taken away.
      }
      if (destinations.length === 0 || purge === null || await deliver(purge)) rmSync(join(handedOver, name), { force: true });
    }
  };

  // Lets go of each purge a destination's record no longer needs: one done before its oldest
  // snapshot's parts were collected, and before any archive a run has yet to send began to be, as
  // that archive may come to the destination after this one, older than the purge.
  const prune = async (restic) => {
    const [oldest] = await restic.snapshots();
    if (!oldest) return;
    await restic.forgetPurges(new Date(Math.min(Date.parse(oldest.time), collectingSince()?.valueOf() ?? Infinity)));
  };

  // Backs the site up to `due`, the destinations whose time has come, and lets go of the snapshots
  // their levels no longer keep, but where `keep` says that every one stays until the next backup.
  const backUp = async (due, { keep = false } = {}) => {
    const at = now().toISOString();
    let archived;
    try {
      log(`backing up to ${due.map(({ setting }) => setting).join(', ')}`);
      archived = await archive();
    } catch (error) {
      warn(`warning: the backup could not be made, and is tried again in a few minutes: ${error.message}`);
      const why = failureAt(at, error);
      for (const { number } of due) Object.assign(standing.get(number), WAITED_FOR.has(why.reason) ? { waiting: why } : { failing: why, waiting: null }, { next: new Date(now().valueOf() + AGAIN), again: true, killed: false });
      return;
    }
    let kept = false;
    try {
      for (const destination of due) {
        const one = standing.get(destination.number);
        try {
          const restic = resticFor(destination);
          await restic.ready();
          const sent = await restic.send(archived.file, { time: archived.at });
          if (keepsEach()) kept = true;
          else if (!keep) await restic.forget(destination.level.keep);
          await prune(restic);
          Object.assign(one, { last: { at, snapshot: sent.snapshot, added: sent.added }, failing: null, waiting: null });
          log(`backed up to ${destination.setting}, ${destination.repository}: the snapshot ${sent.snapshot?.slice(0, 8) ?? 'made'}, ${sent.added ?? 0} bytes added`);
        } catch (error) {
          Object.assign(one, { failing: failureAt(at, error), waiting: null });
          warn(`warning: the backup to ${destination.setting}, ${destination.repository}, failed: ${error.message}`);
          if (!(error instanceof ResticFailure)) log(`error: ${error.stack ?? error}`);
        }
        Object.assign(one, { next: nextTime(destination.level.times, now(), timeZone), again: false, killed: false });
      }
      if (kept && !keep) log('every snapshot stays, since an update of the site has not ended, and the site may be brought back from the one it took');
    } finally {
      await archived.done();
    }
  };

  return {
    // Backs up now to `chosen`, every destination where none is named, whatever its time, letting go
    // of no snapshot where `keep` says so, and gives the state, in which a backup that only waited
    // has failed, since whoever asked for it now has none.
    async now(chosen = destinations, { keep = false } = {}) {
      recalled();
      await backUp(chosen, { keep });
      const state = told();
      return { ...state, destinations: state.destinations.map((one) => ({ ...one, failing: one.waiting ?? one.failing })) };
    },

    // Says that the program cannot start for `error`, a failure at each destination, since none is
    // backed up until it does.
    cannotStart(error) {
      recalled();
      for (const one of standing.values()) Object.assign(one, { failing: { ...failureAt(now().toISOString(), error), untried: true }, waiting: null });
      told();
    },

    // Says, as a signal stops the program, that no backup of its runs any longer, so that one it was
    // making is told from one it was killed in the middle of.
    stopped() {
      for (const one of standing.values()) one.trying = null;
      told();
    },

    async run() {
      resumed();
      if (destinations.length === 0 && refusals.length === 0) warn(NO_DESTINATION);
      for (const { setting, says } of refusals) warn(`warning: ${setting} is not accepted, so it backs nothing up: ${says}`);
      for (const destination of destinations) {
        const { next, failing } = standing.get(destination.number);
        const nextShown = next ? momentOf(next) : 'no time';
        log(`backs up to ${destination.setting}, ${destination.repository}, at the ${destination.levelName} level, next at ${nextShown}`);
        if (failing) warn(`warning: the last backup to ${destination.setting}, ${destination.repository}, failed at ${momentOf(failing.at)}, and the next is at ${nextShown}: ${failing.message}`);
      }
      told();
      while (going()) {
        sweep();
        await takeHandedOver();
        const isDue = ({ number }) => standing.get(number).next !== null && standing.get(number).next <= now();
        if (destinations.some(isDue) && !updating()) {
          recalled();
          // Another run may have made meanwhile what was to be made up for or tried again.
          for (const destination of destinations.filter(isDue)) {
            const one = standing.get(destination.number);
            if (one.again && !one.failing && dueAt(destination) > now()) Object.assign(one, { next: dueAt(destination), again: false });
          }
          const due = destinations.filter(isDue);
          if (due.length === 0) {
            told();
            continue;
          }
          const trying = (since) => {
            for (const { number } of due) standing.get(number).trying = since;
            told();
          };
          trying(now().toISOString());
          await backUp(due);
          trying(null);
          continue;
        }
        const soonest = Math.min(...destinations.map(({ number }) => standing.get(number).next?.valueOf() ?? Infinity));
        await sleep(Math.max(1000, Math.min(NAP, soonest - now().valueOf())));
      }
    },
  };
}
