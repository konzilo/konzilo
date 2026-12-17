// The life of the backup's program (ADR 0099): it sleeps, and wakes at each destination's times,
// as its level has them, collects the site's parts once for every destination due, writes the
// whole archive, unlocked, sends it to each, and lets go of the snapshots each level no longer
// keeps. It sends each purge made since, as its program hands it over, to the record of purges each
// destination holds, so that a restore makes it again, and lets go of what that record no longer
// needs. It says how each destination stands in `backup-control`, which the service for editors
// reads, so that an Admin is told in the editor, as at every start in its log, when the site has
// no destination or a backup failed, naming the destination and the reason.
//
// A backup refused while a purge waits or runs, a build runs or an export collects is tried again
// a few minutes later, and says so meanwhile.

import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { nextTime } from './levels.js';
import { purgesFile, purgesRecord, recordWith } from './purges.js';
import { ResticFailure } from './restic.js';

// How soon a backup that could not be made is tried again.
const AGAIN = 5 * 60_000;
// How long the program sleeps at most, so that it takes a purge made in good time.
const NAP = 60_000;

// The words of the warning a site with no destination gives at every start.
export const NO_DESTINATION = 'warning: the site has no backup destination, so nothing of it is backed up: name one in KONZILO_BACKUP_1, as compose/README.md says under What a server sets';

// What a failure is said by in the state, { reason, message }.
const failureOf = (error) => ({ reason: typeof error?.reason === 'string' ? error.reason : 'broke', message: String(error?.message ?? error) });

// `destinations`: as destinations.js gives them, the ones it takes. `refusals`: what it refused
// of the settings, { setting, says }. `timeZone`: the site's, which the levels' times are in.
// `archive()`: collects the parts and writes the archive, giving { file, at, done() }, `at` when
// its parts were collected, which dates each snapshot, and `done()` taking it away; it throws a
// CollectRefusal where it is not made. `resticFor(destination)`: restic for a
// destination, as restic.js gives it. `made`: the folder the purge's program hands each purge made
// over in, a file each. `writeState(state)`: says how each destination stands. `sweep()`: takes
// away what a collection that was stopped left behind. `going()`: whether it goes on.
export function backupProgram({ destinations, refusals = [], timeZone, archive, resticFor, made, writeState, sweep = () => {}, now = () => new Date(), sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, log = console.log, warn = console.error }) {
  const standing = new Map(destinations.map((destination) => [destination.number, { next: nextTime(destination.level.times, now(), timeZone), last: null, failing: null }]));
  const shown = () => ({
    at: now().toISOString(),
    destinations: destinations.map(({ number, repository, levelName }) => {
      const { next, last, failing } = standing.get(number);
      return { number, destination: repository, level: levelName, next: next?.toISOString() ?? null, last, failing };
    }),
    refused: refusals,
  });

  // Sends `made`, a purge made, to every destination's record, letting go of what each no longer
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
        warn(`the purge made at ${purge?.done ?? 'an unknown moment'} could not be noted at the destination ${destination.setting}, ${destination.repository}, and is tried again: ${error.message}`);
      }
    }
    return every;
  };

  // Each purge its program handed over: sent to each destination, and taken away once every one
  // has it, or at once where there is none, since nothing then needs it.
  const takeMade = async () => {
    let files;
    try {
      files = readdirSync(made).filter((name) => name.endsWith('.json')).sort();
    } catch {
      return;
    }
    for (const name of files) {
      let purge = null;
      try {
        purge = JSON.parse(readFileSync(join(made, name), 'utf8'));
      } catch {
        // A file half written is read again next time, and one that is no purge is taken away.
      }
      if (destinations.length === 0 || purge === null || await deliver(purge)) rmSync(join(made, name), { force: true });
    }
  };

  // Lets go of each purge a destination's record no longer needs, its oldest snapshot now after it.
  const prune = async (restic) => {
    const [oldest] = await restic.snapshots();
    const text = await restic.purges();
    if (text === null || !oldest) return;
    const record = purgesRecord(text);
    const kept = recordWith(record, null, { oldest: oldest.time });
    if (kept.purges.length < record.purges.length) await restic.sendPurges(purgesFile(kept));
  };

  // Backs the site up to `due`, the destinations whose time has come, and gives what it did, each
  // { number, outcome, … } as the state says it.
  const backUp = async (due) => {
    const at = now().toISOString();
    let made;
    try {
      log(`backing up to ${due.map(({ setting }) => setting).join(', ')}`);
      made = await archive();
    } catch (error) {
      warn(`warning: the backup could not be made, and is tried again in a few minutes: ${error.message}`);
      for (const { number } of due) {
        const held = standing.get(number);
        held.failing = { at, ...failureOf(error) };
        held.next = new Date(now().valueOf() + AGAIN);
      }
      return;
    }
    try {
      for (const destination of due) {
        const held = standing.get(destination.number);
        try {
          const restic = resticFor(destination);
          await restic.ready();
          const sent = await restic.send(made.file, { time: made.at });
          await restic.forget(destination.level.keep);
          await prune(restic);
          held.last = { at, snapshot: sent.snapshot, added: sent.added };
          held.failing = null;
          log(`backed up to ${destination.setting}, ${destination.repository}: the snapshot ${sent.snapshot?.slice(0, 8) ?? 'made'}, ${sent.added ?? 0} bytes added`);
        } catch (error) {
          held.failing = { at, ...failureOf(error) };
          warn(`warning: the backup to ${destination.setting}, ${destination.repository}, failed: ${error.message}`);
          if (!(error instanceof ResticFailure)) warn(error.stack ?? '');
        }
        held.next = nextTime(destination.level.times, now(), timeZone);
      }
    } finally {
      await made.done();
    }
  };

  return {
    // Backs up now to `chosen`, every destination where none is named, whatever its time, and
    // gives the state.
    async now(chosen = destinations) {
      await backUp(chosen);
      writeState(shown());
      return shown();
    },

    async run() {
      if (destinations.length === 0 && refusals.length === 0) warn(NO_DESTINATION);
      for (const { setting, says } of refusals) warn(`warning: ${setting} is not taken, so it backs nothing up: ${says}`);
      for (const destination of destinations) log(`backs up to ${destination.setting}, ${destination.repository}, at the ${destination.levelName} level, next at ${standing.get(destination.number).next?.toISOString()}`);
      writeState(shown());
      while (going()) {
        sweep();
        await takeMade();
        const due = destinations.filter(({ number }) => standing.get(number).next !== null && standing.get(number).next <= now());
        if (due.length > 0) {
          await backUp(due);
          writeState(shown());
          continue;
        }
        const soonest = Math.min(...destinations.map(({ number }) => standing.get(number).next?.valueOf() ?? Infinity));
        await sleep(Math.max(1000, Math.min(NAP, soonest - now().valueOf())));
      }
    },
  };
}
