// How the update timer goes on where an update does not go through (ADR 0013): how long it waits
// before it tries again, when the site's Admins are told of it, and when it gives a site up to a
// person. Pure functions of what it noted at the ticks before (timer-notes.js), since a mail every
// five minutes is read by nobody, and a site that is stopped every five minutes serves nobody.

import { compareVersions } from '../launcher/pick.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// How long an update may be refused for what may pass by itself, such as a registry that does not
// answer, before the Admins are told: a day, but for the hour by which a tick of the next night's
// window may come before this one's did.
const ALMOST_A_DAY = 23 * HOUR;

// How long after the Admins were told of what still stands in the way they are told again.
const MONTH = 30 * 24 * HOUR;

// What refuses an update until a person puts it right, by the refusal's name (refusals.js), which the
// Admins are told of at once.
const FOR_A_PERSON = ['room', 'files', 'unfinished'];

// How many trials running may end with no clear cause, each a refusal by the name `trial`, whatever
// its words, before the Admins are told: the release may be at fault as well as the server, and
// nothing else tells of it, since such an end is not recorded as the release's.
const UNCLEAR = 3;

// How many tries running to bring a site back may end alike before it is left to a person.
const ALIKE = 3;

// How long after the attempt `many` the next is made: from five minutes, twice as long each time, to
// an hour, less a minute, since no two ticks are as far apart.
const waitAfter = (many) => Math.min(5 * 2 ** (many - 1), 60) * MINUTE - MINUTE;

// What tells one reason from another: its name, else its words without what changes from one time to
// the next, such as a size or a moment.
const plain = (words) => words.replace(/[0-9a-f]{7,}|\d+/g, '#');

// The notes of a refused update after one more refusal, { from, since, reason, running, tries, told },
// and whether the Admins are to be told of it: `refused` those before, or null where none was refused
// since the site took the release `from`, which it runs; `error` the refusal; `version` the release
// refused, whose next try alone waits, so that a patch is not held up by a minor; and `patch` whether
// it is one of the minor in use. The day a refusal may last untold is counted from the first since
// the last update that went through, whatever their reasons, since reasons that take turns keep the
// site as it is as well as one. A person's reason is told of once, and all that may pass once
// together: and anew after a month, or when a newer patch waits, which may be one for security.
export function refusedAgain(refused, { from, error, version, patch, now }) {
  const before = refused ?? { from, since: now, reason: null, running: 0, tries: {}, told: {} };
  const reason = error.what ?? plain(error.message);
  const running = before.reason === reason ? before.running + 1 : 1;
  const many = (before.tries[version]?.many ?? 0) + 1;
  const person = FOR_A_PERSON.includes(error.what);
  const unclear = error.what === 'trial';
  const stands = person || (unclear && running >= UNCLEAR) || now - before.since >= ALMOST_A_DAY;
  const key = person || unclear ? error.what : 'passing';
  const last = before.told[key];
  const newer = patch && (!last?.patch || compareVersions(version, last.patch) > 0);
  const tell = stands && (!last || newer || now - last.at >= MONTH);
  return {
    refused: {
      ...before,
      reason,
      running,
      tries: { ...before.tries, [version]: { many, next: now + waitAfter(many) } },
      told: tell ? { ...before.told, [key]: { at: now, patch: patch ? version : last?.patch ?? null } } : before.told,
    },
    tell,
  };
}

// The notes of a site that could not be brought back after one more try, { mark, said, alike, many,
// next, told, left }: `down` those before, or null; `mark` the update's, whose own notes they are;
// and `said` what stopped it. `left` once ALIKE tries running have ended alike, or where the site
// `answers` in part, which one more try would stop: it is then a person's.
export function downAgain(down, { mark, said, answers, now }) {
  const before = down?.mark === mark ? down : { said: null, alike: 0, many: 0, left: false };
  const alike = before.said !== null && plain(before.said) === plain(said) ? before.alike + 1 : 1;
  const many = before.many + 1;
  return { mark, said, alike, many, next: now + waitAfter(many), told: true, left: before.left || answers || alike >= ALIKE };
}
