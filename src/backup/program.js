// The life of the backup's program (ADR 0099): it sleeps, and wakes at each destination's times,
// as its level has them, collects the site's parts once for every destination due, writes the
// whole archive, unlocked, sends it to each, and lets go of the snapshots each level no longer
// keeps. It sends each purge made since, as its program hands it over, to the record of purges each
// destination holds, so that a restore makes it again, and lets go of what that record no longer
// needs. It says how each destination stands in `backup-control`, which the service for editors
// reads, so that an Admin is told in the editor, as at every start in its log, when the site has
// no destination or a backup failed, naming the destination and the reason, until a backup there
// succeeds, however often the program starts again meanwhile.
//
// A backup refused while a purge waits or runs, a build runs or an export collects is tried again
// a few minutes later, and says so meanwhile.

import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { momentOf } from '../format/moment.js';
import { nextTime } from './levels.js';
import { purgesFile, purgesRecord, recordWith } from './purges.js';
import { REASON } from './reasons.js';
import { ResticFailure } from './restic.js';

// How soon a backup that could not be made is tried again.
const AGAIN = 5 * 60_000;
// How long the program sleeps at most, so that it takes a purge made in good time.
const NAP = 60_000;

// The words of the warning a site with no destination gives at every start.
export const NO_DESTINATION = 'warning: the site has no backup destination, so nothing of it is backed up: name one in KONZILO_BACKUP_1, as compose/README.md says under What a server sets';

// `text` as the backup's program writes it on its standard error: each of its lines a diagnostic
// as GNU writes one, after the program's name, those of a message or a stack that runs over
// several lines too.
export const diagnostic = (text) => String(text).split('\n').map((line) => `konzilo-backup: ${line}\n`).join('');

// A failure as the state says it, at `at`: { at, reason, message }.
const failureAt = (at, error) => ({ at, reason: typeof error?.reason === 'string' ? error.reason : REASON.broke, message: String(error?.message ?? error) });

// The moment of the last thing a destination's standing says happened, its last backup or its
// failure, in ms, or -Infinity.
const lastHeard = ({ last, failing }) => Math.max(Date.parse(last?.at ?? '') || -Infinity, Date.parse(failing?.at ?? '') || -Infinity);

// `destinations`: as destinations.js gives them, the ones it takes. `refusals`: what it refused
// of the settings, { setting, says }. `timeZone`: the site's, which the levels' times are in.
// `archive()`: collects the parts and writes the archive, giving { file, at, done() }, `at` when
// its parts were collected, which dates each snapshot, and `done()` taking it away; it throws a
// CollectRefusal where it is not made. `resticFor(destination)`: restic for a destination, as
// restic.js gives it. `handedOver`: the folder the purge's program hands each purge made over in,
// a file each. `writeState(state)`: says how each destination stands. `recall()`: the state last
// written, by this program or another run of it, or null. `sweep()`: takes away what a collection
// that was stopped left behind. `going()`: whether it goes on. `log(line)` and `warn(line)`: a
// diagnostic, and a warning, which starts with `warning:`; what broke in the program's own code is
// logged as an error, which starts with `error:`, its stack beside it.
export function backupProgram({ destinations, refusals = [], timeZone, archive, resticFor, handedOver, writeState, recall = () => null, sweep = () => {}, now = () => new Date(), sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, log = console.error, warn = console.error }) {
  const standing = new Map(destinations.map((destination) => [destination.number, { next: nextTime(destination.level.times, now(), timeZone), last: null, failing: null }]));
  // Takes in what the state last written says of each destination, where it tells of a backup or
  // a failure later than this program knows of, so that a failure is told until a backup there
  // succeeds, whether this run of the program made it or another.
  const recalled = () => {
    const state = recall();
    for (const destination of destinations) {
      const told = (Array.isArray(state?.destinations) ? state.destinations : []).find((one) => one?.number === destination.number && one.destination === destination.repository);
      const own = standing.get(destination.number);
      if (told && lastHeard(told) > lastHeard(own)) Object.assign(own, { last: told.last ?? null, failing: told.failing ?? null });
    }
  };
  const shown = () => ({
    at: now().toISOString(),
    destinations: destinations.map(({ number, repository, levelName }) => {
      const { next, last, failing } = standing.get(number);
      return { number, destination: repository, level: levelName, next: next?.toISOString() ?? null, last, failing };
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

  // Sends `purge`, a purge made, to every destination's record, letting go of what each no longer
  // needs; gives whether every one took it.
  const deliver = async (purge) => {
    let every = true;
    for (const destination of destinations) {
      try {
        const restic = resticFor(destination);
        await restic.ready();
        const [oldest] = await restic.snapshots();
        const record = recordWith(purgesRecord(await restic.purges()), purge, { oldest: oldest?.time ?? null });
        await restic.sendPurges(purgesFile(record));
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
        purge = JSON.parse(readFileSync(join(handedOver, name), 'utf8'));
      } catch {
        // A file half written is read again next time, and one that is no purge is taken away.
      }
      if (destinations.length === 0 || purge === null || await deliver(purge)) rmSync(join(handedOver, name), { force: true });
    }
  };

  // Lets go of each purge a destination's record no longer needs, its oldest snapshot, by when its
  // parts were collected, now after it.
  const prune = async (restic) => {
    const [oldest] = await restic.snapshots();
    const text = await restic.purges();
    if (text === null || !oldest) return;
    const record = purgesRecord(text);
    const kept = recordWith(record, null, { oldest: oldest.time });
    if (kept.purges.length < record.purges.length) await restic.sendPurges(purgesFile(kept));
  };

  // Backs the site up to `due`, the destinations whose time has come.
  const backUp = async (due) => {
    const at = now().toISOString();
    let archived;
    try {
      log(`backing up to ${due.map(({ setting }) => setting).join(', ')}`);
      archived = await archive();
    } catch (error) {
      warn(`warning: the backup could not be made, and is tried again in a few minutes: ${error.message}`);
      for (const { number } of due) Object.assign(standing.get(number), { failing: failureAt(at, error), next: new Date(now().valueOf() + AGAIN) });
      return;
    }
    try {
      for (const destination of due) {
        const one = standing.get(destination.number);
        try {
          const restic = resticFor(destination);
          await restic.ready();
          const sent = await restic.send(archived.file, { time: archived.at });
          await restic.forget(destination.level.keep);
          await prune(restic);
          Object.assign(one, { last: { at, snapshot: sent.snapshot, added: sent.added }, failing: null });
          log(`backed up to ${destination.setting}, ${destination.repository}: the snapshot ${sent.snapshot?.slice(0, 8) ?? 'made'}, ${sent.added ?? 0} bytes added`);
        } catch (error) {
          one.failing = failureAt(at, error);
          warn(`warning: the backup to ${destination.setting}, ${destination.repository}, failed: ${error.message}`);
          if (!(error instanceof ResticFailure)) log(`error: ${error.stack ?? error}`);
        }
        one.next = nextTime(destination.level.times, now(), timeZone);
      }
    } finally {
      await archived.done();
    }
  };

  return {
    // Backs up now to `chosen`, every destination where none is named, whatever its time, and
    // gives the state.
    async now(chosen = destinations) {
      recalled();
      await backUp(chosen);
      return told();
    },

    async run() {
      recalled();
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
        const due = destinations.filter(({ number }) => standing.get(number).next !== null && standing.get(number).next <= now());
        if (due.length > 0) {
          recalled();
          await backUp(due);
          told();
          continue;
        }
        const soonest = Math.min(...destinations.map(({ number }) => standing.get(number).next?.valueOf() ?? Infinity));
        await sleep(Math.max(1000, Math.min(NAP, soonest - now().valueOf())));
      }
    },
  };
}
