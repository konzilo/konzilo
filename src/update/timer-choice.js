// What the update timer on a server takes at a tick, and what it tells the site's Admins of (ADR
// 0013): a pure function of the releases the release address lists, the release in use, the timer's
// mode, the clock, its window, the releases that failed on the site and what the Admins have been
// told. A patch is taken at once; a minor only in the window, by default at night, when nobody
// writes, and while it waits it holds no patch back; a new major never, since the site's design is
// checked against it first. Below 1.0.0 the minor is the major (src/launcher/pick.js), so there a
// later patch is all it takes.

import { compareMajors, compareVersions, majorOf, releaseToTake } from '../launcher/pick.js';

// The modes the timer runs in, as the setting names them: it takes and tells; it tells, and takes
// nothing; and it does not run, and asks nothing. The first is the one where none is set.
export const MODES = Object.freeze(['take', 'tell', 'off']);

const TIME = /^(\d{1,2}):([0-5]\d)$/;

// The minute of the day of `text`, `HH:MM`, 24:00 the last one, or null.
function minuteOf(text) {
  const [, hours, minutes] = TIME.exec(text) ?? [];
  const minute = Number(hours) * 60 + Number(minutes);
  return minute <= 24 * 60 ? minute : null;
}

// The shortest window, in minutes: two ticks, so that one is within it wherever the server's own
// second falls.
const SHORTEST = 10;

// The window `text` names, `03:00-05:00`, in minutes of the day, { from, to }, `to` before `from`
// where it passes midnight; or null where it names none, or one that may hold no tick.
export function windowOf(text) {
  const times = String(text).split(/[-–]/).map((time) => minuteOf(time.trim()));
  if (times.length !== 2 || times.includes(null)) return null;
  const [from, to] = times;
  if (from === 24 * 60 || (to >= from ? to - from : to - from + 24 * 60) < SHORTEST) return null;
  return { from, to };
}

// Whether the minute of the day `minute` is in the window, its end left out.
const within = ({ from, to }, minute) => (from < to ? minute >= from && minute < to : minute >= from || minute < to);

// What to take and what to tell, { take, waits, major }: `take` the release to take now, { version,
// bound }, `bound` as src/launcher/pick.js takes it, or null; `waits`, in the mode `tell`, the
// release that waits and nobody has been told of; and `major` the newest release of a newer major
// nobody has been told of, or null, each a version.
//
// `releases`: the versions the address lists. `inUse`: the release in use. `named`: the major the
// site's files name. `mode`: one of MODES. `minute`: the minute of the day, in the server's time.
// `window`: as windowOf() gives it. `failures`: the releases that failed on the site, as the store's
// failuresOf() gives them, and `files` the commit of the site's files now. `told`: what the Admins
// have been told of last, { waiting, major }, a release and a major.
export function timerChoice({ releases, inUse, named, mode, minute, window, failures, files, told }) {
  if (mode === 'off') return { take: null, waits: null, major: null };
  const current = majorOf(inUse);
  const newest = releaseToTake({ releases, major: null, inUse: null });
  const known = [current, named, ...(told.major ? [told.major] : [])];
  const major = newest && known.every((one) => compareMajors(majorOf(newest), one) > 0) ? newest : null;
  // Files that name another major than the release in use wait for a person's own update.
  if (named !== current) return { take: null, waits: null, major };

  const newer = (bound) => {
    const version = releaseToTake({ releases, major: named, inUse, bound });
    return version !== null && compareVersions(version, inUse) > 0 ? { version, bound } : null;
  };
  if (mode === 'tell') {
    const waits = newer(null)?.version ?? null;
    return { take: null, waits: waits && (!told.waiting || compareVersions(waits, told.waiting) > 0) ? waits : null, major };
  }
  const failed = ({ version }) => failures.some((one) => one.version === version && (one.files === null || one.files === files));
  const take = [within(window, minute) ? newer(null) : null, newer('minor')].find((one) => one !== null && !failed(one)) ?? null;
  return { take, waits: null, major };
}
