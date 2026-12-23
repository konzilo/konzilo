// What the update timer remembers between two ticks (update-timer.js), in a file beside the site's
// folder that only the account reads, since it names the site's Admins:
//
//   said       what it has said once in the journal of a site it leaves alone, or null
//   told       { waiting, major, units }: the release and the major the Admins were told of last, as
//              timerChoice() takes them, and the timer's units the server lacked then
//   refused    how the update of the release in use is refused, and
//   down       how bringing the version before back fails, both as timer-standing.js has them, or null
//   restoring  since when a restore or an import has not finished, { since, told }, `told` when the
//              Admins were told of it last, or null; or null
//   silent     since when the release address has not answered, { since, tries, told }, or null
//   quiet      until when it asks to be left alone, or null
//   node       the Node of the release that the launcher's is older than, as the journal said last
//   admins     the site's Admins, as Forgejo named them last
//   mails      those to send, each { kind, subject, text, language, at, tries, only, sending }, `only`
//              those it is still to reach, or null for every Admin, and `sending` how many times
//              running it was about to be sent with nothing noted since, as where the server went down
//
// Where the disk takes no file, as when it is full, the notes are kept in the folder systemd gives the
// timer in the server's memory, `spare`, until the disk takes them again or the server starts anew: so
// a mail about that very disk is sent, and not at every tick.

import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { writeWhole } from '../launcher/files.js';

const HOUR = 60 * 60_000;

const NONE = Object.freeze({ said: null, told: {}, refused: null, down: null, restoring: null, silent: null, quiet: null, node: null, admins: [], mails: [] });

// `notes` as they can be true at the moment `now`, though the server's clock was wrong as they were
// written, as before it has asked what time it is: what began in the time to come began now, and what
// is waited for longer than any wait lasts is waited for no more.
function madeTrue(notes, now) {
  const begun = (at) => Math.min(at, now);
  const until = (at) => (at > now + HOUR ? 0 : at);
  const { refused, down, restoring, silent, quiet, mails } = notes;
  return {
    ...notes,
    refused: refused && {
      ...refused,
      since: begun(refused.since),
      tries: Object.fromEntries(Object.entries(refused.tries).map(([version, { many, next }]) => [version, { many, next: until(next) }])),
      told: Object.fromEntries(Object.entries(refused.told).map(([key, one]) => [key, { ...one, at: begun(one.at) }])),
    },
    down: down && { ...down, next: until(down.next), told: down.told && begun(down.told) },
    restoring: restoring && { ...restoring, since: begun(restoring.since), told: restoring.told && begun(restoring.told) },
    silent: silent && { ...silent, since: begun(silent.since) },
    quiet: quiet && until(quiet),
    mails: mails.map((mail) => ({ ...mail, at: begun(mail.at) })),
  };
}

// The timer's notes in `file`, or `spare`, null where there is no such folder: { read, write }.
// read(now) gives them, those of a site that has none yet where there are none or they cannot be
// read: what it told of may then be told once more. write(notes) keeps them, where they are others
// than were read or written last, and gives why the disk did not take them, null where it did;
// it throws where nothing did.
export function timerNotes({ file, spare = null }) {
  let last = JSON.stringify(NONE);
  const put = (at, text) => {
    // What a write that was stopped half way left, which may name the Admins.
    for (const left of readdirSync(dirname(at)).filter((name) => name.startsWith(`${basename(at)}.new-`))) rmSync(join(dirname(at), left), { force: true });
    writeWhole(at, `${text}\n`, { mode: 0o600 });
  };
  return {
    read(now) {
      for (const at of [spare, file].filter(Boolean)) {
        try {
          const notes = { ...NONE, ...JSON.parse(readFileSync(at, 'utf8')) };
          last = JSON.stringify(notes);
          return madeTrue(notes, now);
        } catch {
          // None there, or half of them.
        }
      }
      last = JSON.stringify(NONE);
      return structuredClone(NONE);
    },
    write(notes) {
      const text = JSON.stringify(notes);
      const spared = spare !== null && existsSync(spare);
      if (text === last && !spared) return null;
      try {
        put(file, text);
        if (spared) rmSync(spare, { force: true });
        last = text;
        return null;
      } catch (error) {
        if (spare === null) throw error;
        if (text !== last || !spared) put(spare, text);
        last = text;
        return error;
      }
    },
  };
}
