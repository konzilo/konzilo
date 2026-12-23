// The site's status address (ADR 0003, ADR 0031): the one address on the admin host that anyone may
// read, for a monitor of the site's choosing to ask, `200` and `ok` where every check holds, and
// `503` with the name of each check that fails, a line each, where one does not. It names nothing of
// the content: what it answers is made of the names below alone.
//
// What fails is a pure function of what the site's programs record of its builds, its schedule and
// its backups, and of which programs answer. Each check but a refusal's has a time to come right by
// itself, so that a start, an update or a restore, while which programs start one after another and
// the site is built anew, looks like no fault unless it takes longer than one should.

export const STATUS_ADDRESS = '/_konzilo/health';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// How long a program has not answered when it counts as down, longer than one takes to start again.
const DOWN_AFTER = MINUTE;
// How long a scheduled moment has passed without a run when it is late: the service asks for the
// build at the start of each minute.
const MOMENT_LATE_AFTER = 5 * MINUTE;
// How long the time of a destination's backup has passed without one when it is overdue: one held
// back by a build, a purge or an export is tried again every few minutes; and how long one that began
// before then may run, as a first one of a large site to a slow destination does. One that began
// later does not make it less overdue, so that the check fails until a backup has been made.
const BACKUP_LATE_AFTER = HOUR;
const BACKUP_RUNS_AT_MOST = 24 * HOUR;

// Whether the moment `since`, in ms or as a text, or null, is longer than `ms` before `now`.
const longer = (since, ms, now) => since !== null && since !== undefined && now - new Date(since).valueOf() > ms;

// When the builder started, where it has recorded no build since, else null: it prepares the site's
// code, and then makes its first build.
const yetToBuild = ({ started, last }) => (started !== null && !(Date.parse(last?.at) >= started) ? started : null);

// Since when a build runs or is asked for, by its mark, but from the builder's last start where that
// is later: what a site that was stopped left behind is taken up as it starts again.
const taken = ({ started }, mark) => (mark === null ? null : Math.max(mark, started ?? 0));

// Each check, in the order an answer names them, with whether it fails.
const CHECKS = Object.freeze({
  // The last build's line holds a refusal, or why it made no release.
  'build-refused': ({ builds }) => builds.last?.outcome === 'failed',
  'program-down': ({ programs, now }) => Object.values(programs).some((since) => since !== null && now - since >= DOWN_AFTER),
  // A build that runs, one asked for that has not begun, whatever holds it, or a builder's first, for
  // twice as long as a command of it may take, since a build whose command took too long runs once
  // more; or no build has made a release yet, so that visitors have no site.
  'build-late': ({ builds, now }) => !builds.released || [taken(builds, builds.building), taken(builds, builds.asked), yetToBuild(builds)].some((since) => longer(since, 2 * builds.limit, now)),
  // Not while a build runs or is held back, or the builder has just started: the moment then goes out
  // with the next, and one that takes too long is `build-late`.
  'schedule-late': ({ builds, now }) => longer(builds.last?.next, MOMENT_LATE_AFTER, now) && [builds.building, builds.held, yetToBuild(builds)].every((since) => since === null),
  'backup-late': ({ backup, now }) => backup.destinations.some(({ due, trying }) => longer(due, BACKUP_LATE_AFTER, now) && (!trying || longer(due, BACKUP_LATE_AFTER, Date.parse(trying)) || longer(trying, BACKUP_RUNS_AT_MOST, now))),
  // Until a backup there succeeds, and so where a setting of a destination is not accepted, so that
  // nothing is backed up there. One that only waits for a build, a purge or an export has not failed.
  'backup-failed': ({ backup }) => backup.destinations.some(({ failing }) => failing) || backup.refused.length > 0,
});

// The name of each check, what a monitor rests on (docs/public-api.md).
export const CHECK_NAMES = Object.freeze(Object.keys(CHECKS));

// The names of the checks that fail at `now`, in ms, none where all is well. `builds`: how they
// stand, as record.js gives it, { last: { at, outcome, next } or null, asked, building, held,
// started, limit }, the last five in ms, with `released`, whether a release is in use. `programs`:
// each program asked, with since when it has not answered, in ms, or null while it does. `backup`:
// what the backup's program last said of the destinations (backup-shown.js), or null; one with no
// destination has nothing overdue (ADR 0099).
export function failingChecks({ now, builds, programs, backup }) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const told = { destinations: list(backup?.destinations), refused: list(backup?.refused) };
  return CHECK_NAMES.filter((name) => CHECKS[name]({ now, builds, programs, backup: told }));
}

// What the address answers where the checks `failing` fail.
export const statusText = (failing) => (failing.length === 0 ? ['ok'] : failing).map((line) => `${line}\n`).join('');

// How long a program asked for its health may take to answer.
const ANSWERS_WITHIN = 5000;

// Which programs answer, by asking each for its health now and then, whoever asks for the status
// meanwhile. `addresses`: each program's name with the address of its health. `within`: how long
// one may take to answer, in ms.
export function programWatch({ addresses, get = fetch, now = Date.now, within = ANSWERS_WITHIN }) {
  const since = Object.fromEntries(Object.keys(addresses).map((name) => [name, null]));
  const answers = async (address) => {
    try {
      const answer = await get(address, { signal: AbortSignal.timeout(within) });
      await answer.body?.cancel();
      return answer.ok;
    } catch {
      return false;
    }
  };
  let looking = null;
  return {
    // Each program, with the first time in a row it did not answer, in ms, or null.
    since: () => ({ ...since }),
    // Asks each once, one look at a time.
    look() {
      looking ??= Promise.all(Object.entries(addresses).map(async ([name, address]) => {
        const at = now();
        since[name] = await answers(address) ? null : since[name] ?? at;
      })).finally(() => {
        looking = null;
      });
      return looking;
    },
  };
}

// How long an answer holds, in ms, so that however often it is asked for the site is looked at once.
const HOLDS = 1000;
const METHODS = 'GET, HEAD';

// The answer to a request at the status address, which anyone may make: `failing()` the names of the
// checks that fail, as failingChecks() gives them; `now()` the moment, in ms. Plain text, kept by no
// one, with nothing in it but what statusText() says; the admin host's own headers the web server
// adds.
export function statusAnswer({ failing, now = Date.now }) {
  let held = null;
  return (incoming, outgoing) => {
    incoming.resume();
    const headers = { 'cache-control': 'no-store' };
    if (!METHODS.split(', ').includes(incoming.method)) {
      outgoing.writeHead(405, { ...headers, allow: METHODS, 'content-length': 0 });
      return outgoing.end();
    }
    const at = now();
    if (held === null || Math.abs(at - held.at) >= HOLDS) held = { at, failing: failing() };
    const text = statusText(held.failing);
    outgoing.writeHead(held.failing.length === 0 ? 200 : 503, { ...headers, 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(text) });
    return outgoing.end(text);
  };
}
