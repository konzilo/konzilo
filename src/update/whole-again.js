// How a server's site stands over an update of it that has not finished (ADR 0013): whether it is
// whole all the same, as the update timer looks at each tick (update-timer.js), and what is said of an
// update that a fault of the server's own stopped once it had begun to switch the site. It is whole on
// the update's new version, or on the version before, where bringing that back has begun. `docker
// compose up` gives a version up as soon as one container of it is slow, and Docker brings all but the
// builder up again by itself after a restart of the server, so that a site which could not be brought
// back may be well a minute later. Nothing is waited for or stopped by the look, since a site that
// answers in part serves somebody.

import { Refusal } from '../archive/refusal.js';
import { isFull } from '../trial/room.js';
import { lastWords, UpdateFailure, UpdateRefusal } from './refusals.js';
import { finishUpdate, lostOf, newlyDown, noteFailed, onlyBack, shownBackup, stillDownSaid } from './stopped-update.js';

// The versions the site of `server` may stand whole on over the update `state`: { release, at, since,
// finished }, the folder of its Compose files, the moment since which the programs that read the site's
// files are to be made, or null, and whether it is the update's new version. The version before is one
// only where the data is known to be such as it reads, by what bringing it back marked while the site
// was stopped: that it had not moved, or that the backup is all in. Asked while that version runs, the
// data may say what that version has written. And its files are to be back.
function candidates(server, state) {
  const { version, inUse, moved, stopped = false, unmoved = false, backIn = null } = state;
  const at = server.coreOf(version);
  const back = stopped && server.inUse() === inUse && (backIn ? backIn.done : unmoved) && (!moved || server.git.head() === state.from);
  return [
    ...(!onlyBack(server, state) && server.composeFiles(at).some(Boolean) ? [{ release: version, at, since: moved ? state.at : null, finished: true }] : []),
    ...(back ? [{ release: inUse, at: server.core, since: null, finished: false }] : []),
  ];
}

// How the site of `server` stands over the update `state`, as far as its containers and hosts tell: the
// one of candidates() that it is whole on, with `lacking` empty, and what of it was down before the
// update already in `still`, which only the version before may lack; else the last of them, with what
// it lacks in `lacking`, as notUp() gives it (up.js); or null where there is none.
async function standing(server, state) {
  let seen = null;
  for (const one of candidates(server, state)) {
    const down = await server.notUp(one.at, { since: one.since, within: 0 });
    let lacking = one.finished ? down : newlyDown(state, down);
    const still = lacking.length === 0 ? down : [];
    if (lacking.length === 0) {
      const answers = await server.answering();
      lacking = (state.hosts ?? server.hosts()).filter((name) => !answers.includes(name)).map((name) => ({ said: `${name} does not answer`, again: false }));
    }
    seen = { ...one, lacking, still };
    if (lacking.length === 0) return seen;
  }
  return seen;
}

// Whether settleWhole() may end the update that has not finished on the server of `server`, by what may
// be asked while another command changes the site.
export async function looksWhole(server) {
  try {
    const state = server.unfinishedUpdate();
    return Boolean(state) && (await standing(server, state))?.lacking.length === 0;
  } catch {
    // Docker does not say, and the update says why as it is tried.
    return false;
  }
}

// Ends the update that has not finished on the server of `server` where the site is whole all the same,
// by a command that holds the site: gives the version it runs, the update finished, or the version
// before back and the new one recorded as one that failed; or null where it is not whole, which `log`
// says why. `start`: whether the builder is started, where that is all it lacks, since Docker does not
// start it again once the server has restarted; it is then for a later look to find it up.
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
    if (start && seen?.lacking.length > 0 && seen.lacking.every(({ again }) => again)) {
      server.startBuilder(seen.at);
      log('starting the builder again, which Docker does not once the server has restarted');
    }
  } catch (error) {
    return lacks(lastWords(error));
  }
  if (!seen) return lacks('its data is not known to be such as the version before the update reads');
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
  if (state.version !== release && !server.failedReleases().includes(state.version)) noteFailed(server, state.version, log, { files: state.to, why: tried });
  if (state.repository) server.git.unname();
  server.unmarkUpdate();
  log(`${tried}, and Konzilo ${release}, the version before it, runs again: every container of it is up${stillDownSaid(seen.still)}, each host that answered before the update answers again, and the data is such as it reads; the backup taken before the update is ${shownBackup(state.backup)}`);
  return release;
}

// How the site of `server` stands over the update `state`, a sentence.
async function standsSaid(server, state) {
  try {
    const seen = await standing(server, state);
    if (seen?.lacking.length === 0) return `Konzilo ${seen.release} runs on the site${stillDownSaid(seen.still)}`;
    return server.runs() ? 'Some of the site runs, and not all of it' : 'Nothing of the site runs';
  } catch (error) {
    return `How the site stands could not be read: ${lastWords(error).replace(/\.$/, '')}`;
  }
}

// What the update on the server of `server` that `error` ended is to end with. Only where no update is
// marked as unfinished does the site run as before: a full disk there refuses as `room`, wherever it was
// met, but what a backup's destination says of its own, and any other fault is told as the one it is.
// While one is, a refusal is `unfinished`, whatever it is about, and a fault, of the disk or of anything
// else, a failure by the same name, which says how the site stands.
export async function endOf(server, error) {
  const isRefusal = error instanceof UpdateRefusal;
  const isFault = !(error instanceof Refusal);
  if (!isRefusal && !isFault) return error;
  const full = isFull(error.message) && (isFault || error.what === 'release');
  let state;
  try {
    state = server.unfinishedUpdate();
  } catch {
    return error;
  }
  if (state === null) return full ? new UpdateRefusal(`the server's disk is full, so nothing is updated: ${lastWords(error)}`, { what: 'room' }) : error;
  if (isRefusal) return Object.assign(error, { what: 'unfinished' });
  const why = lastWords(error).replace(/\.$/, '');
  const failure = new UpdateFailure(`the update to Konzilo ${state.version}, at ${state.to.slice(0, 8)}, did not finish${full ? ', since the server\'s disk is full' : ''}: ${why}. ${await standsSaid(server, state)}. Once ${full ? 'there is room' : 'that is put right'}, konzilo start goes on from the mark the update left, ${server.updateMark}`, { broughtBack: false, why, what: 'unfinished' });
  if (!full) failure.cause = error;
  return failure;
}
