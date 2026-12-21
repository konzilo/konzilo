// What the role check goes by, asked of Forgejo at each build: who the Admins and the Reviewers
// are, and who pushed each commit (ADR 0008). What it has learned of old commits it keeps, since
// a commit's pusher never changes, and it asks only for what has happened since.
//
// The feed writes a push down a moment after it, from a queue that may fall behind. A build waits
// a moment for its new commits, and a commit still unnamed then is waited for on: a change only an
// Admin may make, or only the feed reader or a data source, last made by it, is held at the version
// last accepted (src/intake/unconfirmed.js), the builder asks the feed again about every 15 seconds
// between builds, and asks for a build once the feed names it, or once it has waited ten minutes,
// after which it is refused. The pushes it waits for are kept in its folder, so that a restart goes
// on waiting for them.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { organisationTeams } from '../forgejo.js';
import { addPushers, eventsAfter, headOf } from './pushers.js';
import { PUSHES_WAITING } from './roles-folder.js';

const PAGE = 50;
// The organisation's teams of Admins and of Reviewers (ADR 0008).
export const ADMINS_TEAM = 'admins';
const REVIEWERS_TEAM = 'reviewers';

// How long a push is waited for, from when a build first read it: ten minutes, as long as a
// command of a build may take by default, by which time a feed seen up to a minute behind has
// named any push it has not lost (ADR 0008).
export const UNCONFIRMED_FOR = 10 * 60_000;
// How often the feed is asked again between builds about a push that is waited for.
const AGAIN_EVERY = 15_000;
// How many of the pushes a build read a build's record names, those waited for first.
const PUSHES_NAMED = 10;
// The branch the source's checkout follows, as the feed names a push of it.
const BRANCHES = new Set(['main', 'refs/heads/main']);

// `token`: a credential that may read the organisation's teams and every account's pushes.
// `instance`: the account the core itself pushes with, which counts as an Admin and is never a
// Reviewer. `folder`: where it keeps what it has learned. `settled`: how long a build may wait for
// a new commit to show in the feed, which Forgejo writes a moment after the push. `carried()`: who
// pushed each save a purge rewrote, as the record of purges carried it over, { [sha]: { login } or
// null }, which goes before the feed, where the purge's own push names the instance's account
// (ADR 0078). `purgedAt()`: when the last purge was done, or null before a first. `now()`: the
// clock, and `every`: how often the feed is asked again between builds.
export function forgejoRoles({ forgejo, repository, token, instance, folder, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), settled = 15_000, step = 500, get = fetch, carried = async () => ({}), purgedAt = () => null, now = () => new Date(), every = AGAIN_EVERY }) {
  const asked = async (path) => {
    const answer = await get(`${forgejo}/api/v1${path}`, { headers: { authorization: `token ${token}` } });
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} to ${path}`);
    return answer.json();
  };
  const organisation = repository.split('/')[0];
  const known = join(folder, 'pushers-known.json');
  // The pushes waited for, by their commit: { seen, named, over }, `seen` when a build first read
  // it, `named` when the feed was found to name it since, and `over` once it has waited its time.
  const waitingFile = join(folder, PUSHES_WAITING);
  const readJson = (file, otherwise) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : otherwise);
  const keep = (file, value) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };

  // A push of the branch the checkout follows whose commit the checkout does not hold yet, as one
  // made after the build fetched it, which is read once the checkout holds it, since the commits it
  // brought cannot be told before: none made longer ago than a push is waited for, nor before the
  // last purge was done, which history since has left behind, a purge's rewrite among it, whose
  // saves the record of purges names.
  const unread = async (event, source) => {
    const head = headOf(event);
    if (head === null || !source.holds || (event.ref_name !== undefined && !BRANCHES.has(event.ref_name))) return false;
    const made = Date.parse(event.created ?? '');
    if (!(now() - made < UNCONFIRMED_FOR)) return false;
    if (made < Date.parse(await purgedAt() ?? '')) return false;
    return !await source.holds(head);
  };

  // What the feed says since the last look, oldest first, up to the first push the checkout does
  // not hold yet, which the next look reads again.
  const learn = async (held, source) => {
    const events = [...await eventsAfter(held.last, (page) => asked(`/repos/${repository}/activities/feeds?limit=${PAGE}&page=${page}`))].sort((a, b) => a.id - b.id);
    let upTo = events.length;
    for (let at = 0; at < events.length; at += 1) {
      if (await unread(events[at], source)) {
        upTo = at;
        break;
      }
    }
    const read = events.slice(0, upTo);
    await addPushers(held.commits, read, source.commitsOf);
    held.last = Math.max(held.last, ...read.map(({ id }) => id));
  };

  const files = { admins: join(folder, 'admins.json'), reviewers: join(folder, 'reviewers.json'), pushers: join(folder, 'pushers.json'), unconfirmed: join(folder, 'unconfirmed.json') };
  return {
    // The files the last read wrote, which a share link's build goes by as the public build before
    // it did (ADR 0032), or null where there are none.
    held: () => (Object.values(files).every((file) => existsSync(file)) ? files : null),

    // Writes the lists of Admins and Reviewers, who pushed what and the commits still waited for
    // where the intake reads them, and gives those files, with `knows(commit)`, whether it is known
    // who pushed a commit, and `pushes`: of the commits waited for and those new, `awaited`, for
    // which it waits a moment, each { commit, seen, named }, `named` null for one the feed has not
    // named, `waiting` for one still waited for, `over` for one that has waited its time, and `late`
    // for one a build before this one waited for. A commit that never shows stays unknown, and so is
    // no Admin's, no machine account's, and no Reviewer's either.
    async read({ source, awaited }) {
      mkdirSync(folder, { recursive: true });
      const started = now().toISOString();
      const held = readJson(known, { last: 0, commits: {} });
      const waiting = readJson(waitingFile, {});
      const askedAbout = [...new Set([...Object.keys(waiting), ...awaited])];
      // When each commit asked about was found named in this read.
      const found = {};
      const look = async () => {
        await learn(held, source);
        const at = now().toISOString();
        for (const commit of askedAbout) if (!found[commit] && Object.hasOwn(held.commits, commit)) found[commit] = at;
      };
      await look();
      for (let waited = 0; waited < settled && awaited.some((commit) => !Object.hasOwn(held.commits, commit)); waited += step) {
        await sleep(step);
        await look();
      }
      keep(known, held);
      const teams = organisationTeams({ forgejo, organisation, token, get });
      keep(files.admins, [instance, ...await teams.members(ADMINS_TEAM)]);
      keep(files.reviewers, (await teams.members(REVIEWERS_TEAM)).filter((login) => login !== instance));
      const pushers = { ...held.commits };
      const purged = await carried();
      for (const [commit, pusher] of Object.entries(purged)) {
        if (pusher) pushers[commit] = pusher.login;
        else delete pushers[commit];
      }
      keep(files.pushers, pushers);

      // A save a purge rewrote is the record of purges' to name, and the feed never names it. A push
      // named or over stays among those waited for until the build that read it says what still
      // waits (waitOn()), so that a read for another purpose, as a migration step's check, leaves
      // that build its times.
      const at = now();
      const kept = {};
      const pushes = [];
      for (const commit of askedAbout.filter((one) => !Object.hasOwn(purged, one))) {
        const was = waiting[commit];
        const seen = was?.seen ?? started;
        const late = was ? { late: true } : {};
        let push;
        if (Object.hasOwn(held.commits, commit)) push = { commit, seen, named: was?.named ?? found[commit], ...late };
        else if (at - Date.parse(seen) >= UNCONFIRMED_FOR) push = { commit, seen, named: null, over: true };
        else push = { commit, seen, named: null, waiting: true };
        pushes.push(push);
        if (was || push.waiting) kept[commit] = { seen, ...(push.named ? { named: push.named } : {}), ...(push.over ? { over: true } : {}) };
      }
      keep(waitingFile, kept);
      keep(files.unconfirmed, pushes.filter(({ waiting: open }) => open).map(({ commit }) => commit));
      return { ...files, knows: (commit) => Object.hasOwn(pushers, commit), pushes: pushes.slice(0, PUSHES_NAMED) };
    },

    // Waits on no more of the pushes than `commits`, those a change waits on that only an Admin, the
    // feed reader or a data source may make, as the intake said of the build's read, so that a push
    // no such change waits on, as one a newer save of the same file has superseded, asks for no
    // build once it is named; and lets go of those named or over, which that build has read.
    waitOn(commits) {
      const kept = new Set(commits);
      keep(waitingFile, Object.fromEntries(Object.entries(readJson(waitingFile, {})).filter(([commit]) => kept.has(commit))));
    },

    // The feed asked again between builds about the pushes waited for, as buildOnRequest() takes
    // it, { due(), run() }: due about every `every` while one is neither named nor over, and
    // asking for one build, `request()`, where the feed has named one since, or one has waited its
    // time, which that build then reads. One that cannot ask is said, and asks again next time.
    recheck({ source, request, warn = console.error }) {
      let looked = null;
      const open = (waiting) => Object.values(waiting).some(({ named, over }) => !named && !over);
      return {
        due: () => open(readJson(waitingFile, {})) && (looked === null || now() - looked >= every),
        async run() {
          looked = now().getTime();
          const waiting = readJson(waitingFile, {});
          const held = readJson(known, { last: 0, commits: {} });
          try {
            await learn(held, source);
          } catch (error) {
            warn(`The feed could not be asked again who pushed what: ${error.message}`);
            return;
          }
          keep(known, held);
          const at = now();
          let changed = false;
          for (const [commit, push] of Object.entries(waiting)) {
            if (push.named || push.over) continue;
            if (Object.hasOwn(held.commits, commit)) push.named = at.toISOString();
            else if (at - Date.parse(push.seen) >= UNCONFIRMED_FOR) push.over = true;
            else continue;
            changed = true;
          }
          if (!changed) return;
          keep(waitingFile, waiting);
          request();
        },
      };
    },
  };
}
