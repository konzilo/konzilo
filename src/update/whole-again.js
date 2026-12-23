// Whether a server's site is whole though an update of it has not finished (ADR 0013), as the update
// timer looks at each tick (update-timer.js): on the update's new version, or on the version before,
// where bringing that back has begun. `docker compose up` gives a version up as soon as one container
// of it is slow, and Docker brings all but the builder up again by itself after a restart of the
// server, so that a site which could not be brought back may be well a minute later. Nothing is
// waited for or stopped by it, since a site that answers in part serves somebody.

import { restoreChoice } from './choice.js';
import { lastWords } from './refusals.js';
import { finishUpdate, lostOf, noteFailed, onlyBack, partsSaid, startedAgain } from './stopped-update.js';

// The versions the site of `server` may stand whole on over the update `state`: { release, at, since,
// finished }, the folder of its Compose files, the moment since which the programs that read the site's
// files are to be made, or null, and whether it is the update's new version.
function candidates(server, state) {
  const { version, inUse, moved, stopped = false, backIn = null } = state;
  const at = server.coreOf(version);
  // Nothing of the version before is started until its files are back, and a site a backup is half
  // taken into is nobody's.
  const back = stopped && server.inUse() === inUse && (!backIn || backIn.done) && (!moved || server.git.head() === state.from);
  return [
    ...(!onlyBack(server, state) && server.composeFiles(at).some(Boolean) ? [{ release: version, at, since: moved ? state.at : null, finished: true }] : []),
    ...(back ? [{ release: inUse, at: server.core, since: null, finished: false }] : []),
  ];
}

// How the site of `server` stands over the update `state`, as far as its containers and hosts tell: the
// one of candidates() that it is whole on, with `lacking` empty; else the last of them, with what it
// lacks in `lacking`, { said, again } each, as notUp() gives them (up.js); or null where there is none.
async function standing(server, state) {
  let seen = null;
  for (const one of candidates(server, state)) {
    let lacking = await server.notUp(one.at, { since: one.since, within: 0 });
    if (lacking.length === 0) {
      const answers = await server.answering();
      lacking = (state.hosts ?? server.hosts()).filter((name) => !answers.includes(name)).map((name) => ({ said: `${name} does not answer`, again: false }));
    }
    seen = { ...one, lacking };
    if (lacking.length === 0) return seen;
  }
  return seen;
}

// Whether all that `seen`, as standing() gives it, lacks is what Docker does not start again by itself.
const startable = (seen) => seen !== null && seen.lacking.length > 0 && seen.lacking.every(({ again }) => again);

// Whether settleWhole() may end the update that has not finished on the server of `server`, by what may
// be asked while another command changes the site.
export async function looksWhole(server, { start = false } = {}) {
  const state = server.unfinishedUpdate();
  try {
    const seen = state && await standing(server, state);
    return Boolean(seen) && (seen.lacking.length === 0 || (start && startable(seen)));
  } catch {
    // Docker does not say, and the update says why as it is tried.
    return false;
  }
}

// Ends the update that has not finished on the server of `server` where the site is whole all the same,
// its data such as the version it runs reads, by a command that holds the site: gives that version, the
// update finished, or the version before back and the new one recorded as one that failed; or null
// where it is not whole, and nothing is changed, which `log` says why. `start`: whether what Docker does
// not start again by itself, once the server has restarted, is started first where that is all it lacks.
export async function settleWhole(server, { log = () => {}, start = false } = {}) {
  const state = server.unfinishedUpdate();
  if (!state) return null;
  const lacks = (...phrases) => {
    log(`the site is not whole: ${phrases.join('; ')}`);
    return null;
  };
  let seen;
  try {
    seen = await standing(server, state);
    if (start && startable(seen)) {
      log(startedAgain(seen.lacking, `Konzilo ${seen.release}`));
      server.up(seen.at);
      seen = await standing(server, state);
    }
  } catch (error) {
    return lacks(lastWords(error));
  }
  if (!seen) return lacks('neither the new version nor the one before it stands');
  if (seen.lacking.length > 0) return lacks(...seen.lacking.map(({ said }) => said));
  const { release, finished } = seen;
  const tried = `an update to Konzilo ${state.version}, at ${state.to.slice(0, 8)}, begun on this server, did not finish`;
  if (finished) {
    const lost = await lostOf(server, seen.at, state.proven, log);
    if (lost.length > 0) return lacks(...lost);
    finishUpdate(server, state, log);
    log(`${tried}, but came up: every container of it is up, and each host that answered before the update answers again. The update is finished, and the site stays on it, with everything saved since`);
    return release;
  }
  let after;
  try {
    after = server.dataVersions();
  } catch (error) {
    return lacks(`how far forward Forgejo's and the service's data has moved could not be read: ${lastWords(error)}`);
  }
  const { restore, moved } = restoreChoice({ before: state.data, after });
  if (restore) return lacks(`${partsSaid(moved)} data has moved forward, which Konzilo ${release} cannot read`);
  if (state.version !== release && !server.failedReleases().includes(state.version)) noteFailed(server, state.version, log, { files: state.to, why: tried });
  if (state.repository) server.git.unname();
  server.unmarkUpdate();
  log(`${tried}, and Konzilo ${release}, the version before it, runs again: every container of it is up, each host that answered before the update answers again, and it reads the site's data`);
  return release;
}
