// An update on a server that was stopped before it had passed, or whose previous version could not be
// brought back (ADR 0013), as the next command meets it by the mark it left: `konzilo start` and
// `konzilo update` finish one whose new version came up all the same (up.js), and else bring the
// previous version back, but refuse where that would put the backup taken before it in place of what
// people have saved since, unless told that it may go, or lose files changed by hand; and an import
// or a restore ends it. An update whose new version does not come up brings the previous one back by
// the same steps.

import { dirname, join } from 'node:path';

import { WAIT_FOR_OTHER } from '../backup/limits.js';
import { shownAccount } from '../launcher/owner.js';
import { compareVersions } from '../launcher/pick.js';
import { shellWord } from '../launcher/shell-word.js';
import { restoreChoice } from './choice.js';
import { lastWords, UpdateFailure, UpdateRefusal } from './refusals.js';
import { checkImages } from './release-images.js';
import { gitOf } from './site-git.js';
import { STARTING } from './up.js';
import { forgetUnfinishedUpdate, unfinishedUpdate } from './update-mark.js';
import { way } from './way.js';

// Whether the update `state`, as markUpdate() marked it, had passed before it stopped, on a site
// that runs the release `inUse`: the release it took is the one in use, or an import or a restore
// has taken a later one since, which runs the files the update took as well.
const hadPassed = (state, inUse) => state.version !== state.inUse && compareVersions(inUse, state.version) >= 0;

// Ends the update begun on the server in the site's folder `folder` that has not finished, where
// there is one, as an import or a restore by the release `running` has made the site anew after it:
// puts the previous files back, where the folder is still at the update's and it had not passed,
// since they were made for the version it was to start, or, where they were changed by hand, says
// so and how a person does; lets the repository it named go; has `failed(version)` record the
// release it took as one that did not come up on the site; and takes its mark away.
export function endUnfinishedUpdate(folder, { running, log = () => {}, failed = () => {}, git = gitOf(folder) }) {
  const state = unfinishedUpdate(folder);
  if (!state) return;
  if (hadPassed(state, running)) {
    if (state.repository) git.follow();
  } else {
    if (state.moved && state.to !== state.from && git.head() === state.to) {
      const changes = git.changes().map((line) => line.slice(3));
      if (changes.length === 0) {
        git.reset(state.from);
        log(`brought the site's files back to ${state.from.slice(0, 8)}, as they were before the update to Konzilo ${state.version}, which did not finish`);
      } else {
        log([
          `the site's files stay as the update to Konzilo ${state.version}, which did not finish, left them, at ${state.to.slice(0, 8)}, since these were changed by hand: ${changes.join(', ')}. The site runs Konzilo ${running}. To go back to the files it ran before the update, with those changes kept aside, run:`,
          '  git stash',
          `  git reset --hard ${state.from}`,
          '  konzilo start',
          'The changes come back by git stash pop',
        ].join('\n'));
      }
    }
    if (state.repository) git.unname();
  }
  if (![state.inUse, running].includes(state.version)) failed(state.version);
  forgetUnfinishedUpdate(folder);
}

// The backup `backup` is, said.
export const shownBackup = (backup) => (backup.file ? `the archive ${backup.file}` : `the snapshot ${backup.snapshot.slice(0, 8)} of backup destination ${backup.destination}`);

// The mark of a restore on the server of `server` that has not finished, or null: but for one the
// bringing back of the previous version left, taking the update's backup in, which the update's
// mark, `begun`, says, and which bringing it back takes in again.
export const restoreLeft = (server, begun) => (begun?.backIn && !begun.backIn.done ? null : server.restoreUnfinished());

// Forgejo's and the service's data, those of `moved` that moved forward, said.
export const partsSaid = (moved) => moved.map((part) => (part === 'forgejo' ? 'Forgejo\'s' : 'the service\'s')).join(' and ');

// Waits until each of `hosts`, those of `server` that answered before an update, answers again, which
// `log` says first: the words of each that does not.
export function untilAnswered(server, hosts, log) {
  if (hosts.length > 0) log('waiting until each host that answered before the update answers again, for 3 minutes at most');
  return server.untilAnswering(hosts);
}

// `command` as it is typed on the server of `server`, with the key it checks releases by, where that
// is another than the server's own.
const keyed = (server, command) => (server.ownKey ? `${command} --key ${shellWord(server.ownKey)}` : command);

// Whether the update `state` on the server of `server` can only be brought back from, though its new
// version's containers are up, as where a person started them again: where it failed there, or bringing
// the previous version back has come as far as the site's files or its data.
export const onlyBack = (server, state) => Boolean(state.failed || state.backIn || (state.stopped && !server.git.contains(state.to, server.git.head())));

// Finishes the update `state` on the server of `server`, whose new version is up: records its release,
// unless it had passed, has the folder follow the repository it named, takes its mark away, and lets
// its backup go.
export function finishUpdate(server, state, log) {
  if (!hadPassed(state, server.inUse()) && state.version !== state.inUse) server.record(state.version);
  if (state.repository) server.git.follow();
  server.unmarkUpdate();
  letGoOf(server, state.backup, log);
}

// What whatIsDown() gives of a new version whose files are nowhere to be had, which nothing finishes.
const NO_FILES = ['neither the release store nor the release address holds its files any longer'];

// What of the new version of the update `state`, as markUpdate() marked it, is down on the server of
// `server`, asked as an update asks it, a phrase each, nothing where all of it is up; or null where
// it can only be brought back from. Where all that is down is what Docker does not start again by
// itself, the builder, as a restart of the server leaves it, the new version is started again first,
// since only its own build tells whether it builds, which `log` says. Its files are taken again first
// where the store no longer holds them, and where they cannot be, `opening` what is said of the
// update, `command` refuses, but where `replace` says that what was saved since may be lost.
async function whatIsDown(server, state, { log, opening, command, replace }) {
  if (onlyBack(server, state)) return null;
  let held;
  try {
    held = await server.holds(state.version);
  } catch (error) {
    if (!(error instanceof UpdateRefusal)) throw error;
    if (replace) return [error.message];
    throw new UpdateRefusal(`${opening}. Whether that version is up cannot be told without its files, which the release store no longer holds, and they could not be taken again: ${error.message.replace(/\.$/, '')}. Nothing is changed. Once that is put right, run ${command} again`);
  }
  if (!held) return NO_FILES;
  log(`${opening}: looking whether that version is up all the same, once no container of it is still starting, for ${STARTING / 60_000} minutes at most`);
  const at = server.coreOf(state.version);
  const look = () => server.notUp(at, { since: state.moved ? state.at : null });
  let down = await look();
  if (down.length > 0 && down.every(({ again }) => again)) {
    log(`${down.map(({ said }) => said).join('; ')}, which Docker starts no more by itself once the server has restarted: starting Konzilo ${state.version}, at ${state.to.slice(0, 8)}, again, which waits until every container is up`);
    try {
      server.up(at);
      down = await look();
    } catch (error) {
      const failing = server.failing(at);
      down = failing.length > 0 ? failing : [{ said: lastWords(error) }];
    }
  }
  if (down.length > 0) return down.map(({ said }) => said);
  const silent = await untilAnswered(server, state.hosts ?? server.hosts(), log);
  return silent.length > 0 ? silent : lostOf(server, at, state.proven, log);
}

// What of the posts the trial proved, `proven`, null where it proved none, the first build by the
// release in `at` lost on the server of `server`, a phrase each. Where that cannot be looked at, which
// says nothing of the site, `log` says so, and nothing counts as lost.
export async function lostOf(server, at, proven, log) {
  if (!proven) return [];
  try {
    return await server.trial.lost(at, proven, log);
  } catch (error) {
    log(`whether the first build lost a post could not be looked at, so the new version stays: ${lastWords(error)}`);
    return [];
  }
}

// What of `lacking`, as notUp() gives it of the version before the update `state` (up.js), was not
// down before the update already.
export const newlyDown = ({ down = [] }, lacking) => lacking.filter(({ service }) => !down.includes(service));

// That `lacking`, all of it down before the update, still is, said after that the site runs, or
// nothing where none of it is.
export const stillDownSaid = (lacking) => (lacking.length > 0 ? ` but for what was down before the update and still is (${lacking.map(({ said }) => said).join('; ')})` : '');

// What of the version before the update `state`, by its Compose files at `previous`, is down as it was
// before the update, as notUp() gives it, where it did not come up as `docker compose up` has it, but
// nothing more is down than was; or null where more is, or where nothing says what is.
async function downAsBefore(server, state, previous) {
  if (!state.down?.length) return null;
  try {
    const lacking = await server.notUp(previous);
    return newlyDown(state, lacking).length === 0 ? lacking : null;
  } catch {
    return null;
  }
}

// Lets go of the backup `backup` of an update that has passed, on the server of `server`, which
// stays updated where that fails.
export const letGoOf = (server, backup, log) => noteDown(() => server.forget(backup), `the backup taken before the update, ${shownBackup(backup)}, could not be let go of${backup.file ? ', and holds every secret of the site, so remove it by hand' : ''}`, log);

// Whether Forgejo's or the service's data has moved since the update `state` began on the server of
// `server`, so that the previous version cannot read it, or may have, where that cannot be read.
export function hasMoved(server, state) {
  try {
    return restoreChoice({ before: state.data, after: server.dataVersions() }).restore;
  } catch {
    return true;
  }
}

// Throws an UpdateFailure, the site as `left` says, where bringing the previous version back over the
// update `state` would lose what people may have saved, as lossRefused() asks about it, `command` as
// it is named.
export function askedFirst(server, state, { command, ...asking }) {
  try {
    lossRefused(server, state, { ...asking, command: keyed(server, command) });
  } catch (error) {
    if (!(error instanceof UpdateRefusal)) throw error;
    throw new UpdateFailure(error.message, { broughtBack: false });
  }
}

// Refuses, for `command`, to bring the site's files back to those before the update `state`, which
// `opening` says of, where that would lose what a person has made of them since: changes no commit
// holds, or commits on the update's own files. Commits on the previous version's files, such as a
// repair of it, stay: whether the files are to be brought back at all.
function filesGoBack(server, state, { opening, command }) {
  if (!state.moved) return false;
  const { git } = server;
  const { from, to, inUse } = state;
  const lost = `${opening}. Bringing Konzilo ${inUse}, at ${from.slice(0, 8)}, back would lose`;
  const changes = git.changes();
  if (changes.length > 0) throw new UpdateRefusal(`${lost} what was changed by hand in the site's files since: ${changes.map((line) => line.slice(3)).join(', ')}. Nothing is changed. ${way('To set those changes aside, and go on, run:', 'git stash', command)}\nThe changes come back by git stash pop`);
  const head = git.head();
  if (head === from || head === to) return true;
  if (git.contains(from, head) && !git.contains(to, head)) return false;
  throw new UpdateRefusal(`${lost} the commits made in the site's folder since, up to ${head.slice(0, 8)}. Nothing is changed. ${way('To keep them on a branch of their own, and go on, run:', 'git branch <name>', `git reset --hard ${to}`, command)}`);
}

// Refuses, for `command`, to bring the previous version back over the update `state` on the server of
// `server` where that would take the backup in over what people may have saved since: where the data
// had moved forward, or where taking the backup in had begun, and not finished, on a site that has
// run since. Not where the backup is taken in already, whole, nor where the site's web server has not
// been up since the new version was stopped, since nothing is saved then (opened-since.js), unless
// the update's hold of the saves did not stand until then, `state.unheld`; where that cannot be
// told, it refuses, and says why it cannot. `opening` is what is said of the update, `left` how it
// leaves the site, and `down` what of its new version is not up, or null where it failed, which
// nothing finishes, as nothing does one whose files are nowhere to be had. It says each way on, with
// the commands of each as they are typed. Where it does not refuse, it gives whether people may have
// saved since all the same, over data that had not moved as it was read.
function lossRefused(server, state, { opening, command, down, left = 'Nothing is changed' }) {
  const { backIn = null, stopped = false, unheld = false, web = null, at, inUse, version } = state;
  const wasStopped = stopped || Boolean(backIn);
  const opened = (wasStopped ? server.openedSince(web) : null) ?? (unheld ? { told: true, why: 'what they save was not held all the while' } : null);
  if (backIn?.done || (wasStopped && !opened)) return false;
  const since = opened ? ` ${opened.told ? 'People may have saved on the site since' : 'Whether people have saved on the site since cannot be told'}: ${opened.why}.` : '';
  const refused = (why, ...first) => new UpdateRefusal([
    `${opening}. ${left}. ${why}`,
    ...first,
    ...(down && down !== NO_FILES ? [['To finish the update, and keep everything, put right what is not up, such as by konzilo compose start where a container has only stopped, and run:', command]] : []),
    [`To bring Konzilo ${inUse} back, and let go of what was saved, run:`, `${command} --replace`],
    keptWay(server, state),
  ].map((part) => (Array.isArray(part) ? way(...part) : part)).join('\n\n'));
  // A site a restore left half replaced says nothing by its data.
  if (backIn) throw refused(`The backup taken before the update, at ${at}, was being taken in again when that stopped.${since} Bringing Konzilo ${inUse}, the version before, back puts that backup in place of everything on the site.`);
  let after;
  try {
    after = server.dataVersions();
  } catch (error) {
    throw refused(`How far forward Forgejo's and the service's data has moved could not be read: ${lastWords(error).replace(/\.$/, '')}.${since} Where it has moved, Konzilo ${inUse}, the version before, cannot read it, and bringing that back puts the backup taken before the update, at ${at}, in place of everything saved on the site after it.`, ['To have it read again, put that right, and run:', command]);
  }
  const { restore, moved } = restoreChoice({ before: state.data, after });
  if (!restore) return true;
  const parts = partsSaid(moved);
  throw refused(`${parts[0].toUpperCase()}${parts.slice(1)} data has moved forward, which Konzilo ${inUse}, the version before, cannot read, so bringing that back puts the backup taken before the update, at ${at}, in place of everything saved on the site after it.${since}`);
}

// The way to keep what was saved on the site of `server` since the update `state` moved its data,
// where that update cannot be finished: an archive of the site as it stands, whose data only a
// release from the update's on reads (export.js), the version before brought back, a later release
// taken once it is out, as the update was asked, and that archive, which is to go then.
function keptWay(server, { at, inUse, version, asked = [] }) {
  const start = keyed(server, 'konzilo start');
  const file = shellWord(join(dirname(server.folder), `kept-${at.replaceAll(/[-:]/g, '')}.konzilo`));
  return [
    way(
      `To bring Konzilo ${inUse} back, and keep what was saved for a later release, run in turn:`,
      `konzilo export --whole --unlocked ${file}`,
      `${start} --replace`,
      `${[keyed(server, 'konzilo update'), ...asked.map(shellWord)].join(' ')}  # once a release after Konzilo ${version} is out`,
      `konzilo import --replace ${file}`,
      start,
    ),
    `The import then takes the place of what is saved on the site meanwhile. Then remove ${file}, which holds every secret of the site.`,
  ].join('\n');
}

// Does `work(freeing)`, which finishes the update begun on the server of `server` that did not finish, or
// brings the version before back, with the site's builds claimed for it anew, since the claim the update
// had went with it: a purge that waited for that may hold them, which the version's first build would
// wait for, and count as one that did not come up. A purge is waited for only where its program runs,
// since it ends by that alone; what else holds them ends by itself. `freeing()` lets the claim go before
// `work` has ended. Nothing is claimed where there is no such update, or it had passed, which waits for
// no build, nor over a site a restore left half replaced, whose volumes are made anew.
export async function claimedToFinish(server, log, work) {
  const state = server.unfinishedUpdate();
  if (!state || hadPassed(state, server.inUse()) || (state.backIn && !state.backIn.done)) return work(async () => {});
  const claim = await server.trial.claim(log, { atMost: WAIT_FOR_OTHER, purges: server.purges() });
  try {
    return await work(claim.end);
  } finally {
    await claim.end();
  }
}

// The update begun on the server of `server` that did not finish, where there is one, as `command`,
// `konzilo start` or `konzilo update`, meets it. One that had passed, the release it took recorded,
// is finished, its backup let go and its mark taken away, null given. So is one that was stopped
// before it had passed, but came up, its release recorded: { finished: true, state }, the mark's
// state, the site running it as it is. Else { finished: false, state, opening, resetsFiles }, which
// bringBack() is to bring the previous version back from, what its words open with, and whether it
// brings the files back; or a refusal, nothing changed, where that would lose what was saved or
// changed since, what was saved lost only where `replace` says that it may be. The release of one to
// be brought back is recorded as one that did not come up on the site, whatever stopped it.
export async function resumeUpdate(server, { log, command: name, replace }) {
  const state = server.unfinishedUpdate();
  if (!state) return null;
  const command = keyed(server, name);
  const tried = `Konzilo ${state.version}, at ${state.to.slice(0, 8)}`;
  const passed = hadPassed(state, server.inUse());
  const opening = state.failed ? `${tried}, did not come up on this server, and bringing the previous version back did not finish` : `an update to ${tried}, begun on this server, did not finish`;
  const down = passed ? [] : await whatIsDown(server, state, { log, opening, command, replace });
  if (down?.length === 0) {
    finishUpdate(server, state, log);
    if (passed) {
      log(`an update to ${tried}, begun on this server, had passed before it stopped: the site runs it`);
      return null;
    }
    log(`an update to ${tried}, begun on this server, was stopped before it had passed, but came up: every container of it is up${state.hosts?.length === 0 ? '' : ', and each host that answered before the update answers again'}. The update is finished, and the site stays on it, with everything saved since`);
    return { finished: true, state };
  }
  const resetsFiles = filesGoBack(server, state, { opening, command: replace ? `${command} --replace` : command });
  await checkImages(server, { log });
  const why = down ? `${opening}, and its new version is not up: ${down.join('; ').replace(/\.$/, '')}` : opening;
  // What was not held is not asked about again, once it is said that it may be lost.
  const unheld = !replace && lossRefused(server, state, { opening: why, command, down });
  log(`${why}: bringing Konzilo ${state.inUse}, at ${state.from.slice(0, 8)}, back`);
  if (state.version !== state.inUse) noteFailed(server, state.version, log, { files: state.to, why });
  return { finished: false, state: { ...state, unheld }, opening, resetsFiles };
}

// Writes down, by `write`, what bringing the previous version back goes on without, and says where it
// cannot, as on a disk an update's images have filled, `unwritten` what is not written down.
export function noteDown(write, unwritten, log) {
  try {
    write();
  } catch (error) {
    log(`${unwritten}: ${lastWords(error)}`);
  }
}

// Records that `version` failed on the site of `server`, where it can, by its trial or as it was
// started, `by`, `files` the commit of the site's files it was tried with, and `why`, where they are
// known.
export const noteFailed = (server, version, log, { files = null, by = 'start', why = null } = {}) => noteDown(() => server.recordFailed(version, { files, by, why }), by === 'start' ? `that Konzilo ${version} did not come up on this site could not be recorded, so a later import or restore may take it again` : `that Konzilo ${version} failed its trial could not be recorded, so it is tried again`, log);

// Brings the previous version back, as the update `state`, as markUpdate() marked it, left the
// site, `opening` what a failure's words open with: stops the new version, by the Compose files of
// the release in `next`, the previous one's where it is not given, and marks that it has, and how
// its web server then stands, by which a later start tells whether anything was saved from then on
// (opened-since.js); asks `held()`, where the update held people's saves, whether it did until then,
// and where it did not, and `state.unheld` says that nobody has said yet that what they saved may be
// lost, ends there where it would be, by a failure that says how to go on with `command`; reads how
// far forward Forgejo's and the service's data moved since `state.data`, and marks where they had
// not, `state.unmoved`, since a release that opens moved data may write down its own count, so that
// only a reading made while the site is stopped tells; puts the previous commit back where
// `resetsFiles` says so, as where the update had moved the site's files, and the folder's
// repository; takes the backup in again where the data had moved, marked in
// `state.backIn`, { moved, done }, the parts that moved and whether it is all in, since a project
// it is half taken into says nothing of its data; starts the previous version, which is back where
// nothing is down but what was before the update, `state.down`, and takes the mark away; then gives
// `closing` what is said of the version that runs again. A step that fails leaves the mark, so that
// the next start or update tries again, and throws an UpdateFailure that says which, and the commands
// that finish it by hand. `freeing()` is called before the backup is taken in, which makes the site's
// volumes anew, so that nothing of the update's own has one still.
export async function bringBack(server, state, { log, opening, closing, command, next = server.core, resetsFiles = state.moved, held = async () => false, freeing = async () => {} }) {
  const { git } = server;
  const { from, inUse, backup, moved, data } = state;
  const previous = server.core;
  const was = `Konzilo ${inUse}, at ${from.slice(0, 8)}`;
  // Each step of bringing it back, which where it fails says so, and the commands, from its own on,
  // that finish it by hand, by Konzilo's command, which runs the release in use, the previous one;
  // the backup taken in again where it is not known whether the data moved, which takes the mark
  // away too.
  const byHand = {
    stop: 'konzilo compose stop',
    back: `git reset --hard ${from}`,
    restore: backup.file ? `konzilo import --replace ${backup.file}` : `konzilo restore --replace --destination ${backup.destination} ${backup.snapshot}`,
    up: 'konzilo start',
  };
  const account = shownAccount(server.owner());
  const again = `tries again from the mark the update left, ${server.updateMark}`;
  const stepBack = async (doing, run, left) => {
    try {
      return await run();
    } catch (error) {
      throw new UpdateFailure(`${opening}; and bringing ${was}, back failed as it ${doing}: ${lastWords(error).replace(/\.$/, '')}. Once that is put right, konzilo start ${again}. Or finish it by hand, as ${account} in the site's folder: ${left.map((step) => byHand[step]).join(', then ')}`, { broughtBack: false, why: lastWords(error) });
    }
  };
  // The mark as it stands from here on. How the web server stands is read each time anew, since what
  // was saved before that was let go of; and it is one write with whether what was saved was held, so
  // that no mark there ever says that nothing can have been saved where that is not known.
  let now = { ...state, stopped: true, web: null };
  await stepBack('stopped the new version', () => {
    server.stop(next);
    noteDown(() => {
      now.web = server.webStopped();
    }, 'how the web server stands, now that it is stopped, could not be read, so where this is stopped too, a later start may ask about what was saved since the update', log);
    noteDown(() => server.markUpdate(now), `that Konzilo ${state.version} is stopped could not be marked, so where this is stopped too, a later start may ask about what was saved since the update`, log);
  }, ['stop', 'back', 'restore', 'up']);
  const stood = await held();
  const asks = state.unheld && !stood;
  if (asks) askedFirst(server, now, { opening, command, down: null, left: 'The new version is stopped, and nothing else is changed' });
  if (state.unheld && stood) {
    now = { ...now, unheld: false };
    noteDown(() => server.markUpdate(now), 'that what people saved was held until the new version was stopped could not be marked, so where this is stopped too, a later start may ask about it', log);
  }
  let { backIn = null } = state;
  if (!backIn) {
    // Where it asked, and went on, it read that nothing had moved.
    const choice = asks ? { restore: false } : restoreChoice({ before: data, after: await stepBack('read how far forward Forgejo\'s and the service\'s data had moved', () => server.dataVersions(previous), ['back', 'restore', 'up']) });
    if (choice.restore) backIn = { moved: choice.moved, done: false };
    else noteDown(() => server.markUpdate({ ...now, unheld: false, unmoved: true }), 'that the data had not moved could not be marked, so where this is stopped, or fails, the update timer does not take the site as it is, though it comes up by itself', log);
  }
  await stepBack('brought the previous commit back', () => {
    if (resetsFiles) git.reset(from);
    if (state.repository) git.unname();
  }, ['back', ...(backIn ? ['restore'] : []), 'up']);
  const parts = backIn && partsSaid(backIn.moved);
  // What is lost where it was not held all the while, as where this is a later start or update.
  const lost = !stood && state.at ? `what was saved after it was taken, at ${state.at},` : null;
  if (backIn && !backIn.done) {
    log(`taking the backup in again, ${shownBackup(backup)}, since ${parts} data had moved forward, which Konzilo ${inUse} cannot read${lost ? `: ${lost} is lost` : ''}`);
    await stepBack('took the backup in again', async () => {
      const { unmoved, ...taken } = now;
      server.markUpdate({ ...taken, backIn });
      await freeing();
      await server.restore(backup, log);
      server.markUpdate({ ...taken, backIn: { ...backIn, done: true } });
    }, ['restore', 'up']);
  }
  log(`starting ${was}, again, which waits until every container is up`);
  // What is still down as it was before the update, which starting it cannot put right.
  let lacking = [];
  try {
    server.up(previous, { recreate: moved });
  } catch (error) {
    lacking = await downAsBefore(server, state, previous);
    if (lacking === null) {
      const still = server.failing(previous).map(({ said }) => said);
      const why = (still.length > 0 ? still : [lastWords(error)]).join('; ').replace(/\.$/, '');
      throw new UpdateFailure(`${opening}, and Konzilo ${inUse} did not come up again either: ${why}. The backup taken before the update is ${shownBackup(backup)}. Once that is put right, run ${byHand.up}, as ${account} in the site's folder, which ${again}`, { broughtBack: false, why });
    }
  }
  server.unmarkUpdate();
  return closing(`${was}, runs again${stillDownSaid(lacking)}${backIn ? `, with the site as the backup taken before the update held it, since ${parts} data had moved forward${lost ? `, so that ${lost} is gone` : ''}${backup.withoutRelease ? ', but with no release in use, which the backup left out, so that the site answers only once a build has made one' : ''}` : ', with its data as it was, which had not moved forward'}; the backup taken before the update is ${shownBackup(backup)}`);
}
