// The life of the purge's program (ADR 0078): it sleeps until the service asks for a purge, holds
// the builds back, waits for a build that runs to end, purges, says how it went, lets the builds
// go on and asks for one, so that the release in use is made anew from what is left. A purge of an
// entry that is done names the entry, whose share links the service deletes, and the addresses it
// had, which the service takes out of its counts of addresses not found, and then writes the state
// again without either (ADR 0040); a purge of a passage changes no address, and names none. Either
// names each save whose identity it changed by its new one, which the service carries who pushed it
// over to (ADR 0074). A purge that stopped or broke once it had begun to push the source is unfinished
// (control.js): the builds stay held back, as the history is half rewritten, or may be, no other purge
// is made, and once the service asks for it to be finished, by its name, it goes on from the first step
// it had not taken, as it was asked for. Between purges it answers the service's search for a passage, which holds no
// build back. A purge waits while a backup or an
// export collects the site's parts, which hold the builds by the same mark, since it rewrites the
// refs and objects a collection bundles (ADR 0099); one stopped before it ended is taken over. A
// purge done notes when, before it lets the builds go on, so that a collection tells a release in
// use built before it, which may hold what it took, and takes none until the build it asks for has
// made the release anew. A purge does not begin while an update has a claim on the builds, from
// before the update holds what people save until its new version's first build is made
// (src/trial/claim.js), since that build waits for a purge, and the version would not be up in time;
// it begins once the claim has ended. Nor does one begin before the site's first build has been
// made, for the same reason, as one kept where a backup has taken the place of the site's data meets
// it (control.js). One that holds the builds already goes on, as the update waits for it. The
// program takes a purge up once it holds the builds and none runs, and until then the service may
// take it back, as when an Admin stops it; the program then lets the builds go, and makes nothing of
// it. One it was making as it was stopped, and that the service has given up on since, it does not make
// as it starts again, and says so. As it starts, and between purges, it sees to what a purge left that
// was stopped, or gave up on a Forgejo that did not answer, as it lifted Forgejo's rule of the source's
// `main`, and to that rule itself (forgejo.js); a purge that turns out by that to have changed nothing is
// then said not to have been made.

import { HOLDER, holderOf } from '../backup/marks.js';
import { isUnfinished, progressOf } from './control.js';
import { PurgeRefusal } from './histories.js';

// How often it sees to Forgejo's rule and what a purge left, at most, in ms, and how long it is before it
// says again what it could not.
const SEEN_TO_EVERY = 10_000;
const SAID_EVERY = 10 * 60_000;

// `control`: as build/record.js gives it, for the builds. `purgeControl`: as control.js gives it,
// for what the service asks. `purge(request, progress)`: the purge itself, `progress` as
// control.js's progressOf() gives it, which throws where it cannot be made, and gives, of an
// entry, { addresses } as entry.js does, and of a passage, { changed }, how much it changed, and of
// both { renamed }, each save whose identity changed, by its new one, or null where it went.
// `search(request)`: the files and revisions that hold the passage a request names, as passage.js
// finds them. `made(purge)`: hands the backup each purge once it is done, { id, at, done, by,
// request }, for each destination's record of purges, which a restore makes again (ADR 0099).
// `seeTo(progress)`: what is done as the program starts, before anything else, and every ten seconds
// between purges, `progress` that of a purge under way, or null: Forgejo's rule of the source's `main`
// seen to, and what a purge left that had it lifted, as forgejo.js's mainKept() does, which throws where
// it cannot be done yet. `clear(id)`: takes away the clones of every purge but `id`, or of all where it is
// null, as those of one the program was at as it was stopped, and that is not made.
export async function purgeOnRequest({ control, purgeControl, purge, search = async () => null, seeTo = async () => {}, clear = () => {}, made: handOver = () => {}, every = 1000, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, now = () => new Date(), warn = console.error }) {
  const holder = () => holderOf(control.buildsHeldBy(), now().valueOf());
  // Holds the builds for a purge, at once where nothing holds them, and over its own mark; a
  // collection's that was stopped it takes away, where it still says what was read, and then takes
  // them as where none holds them, so that a collection that took it over in between keeps it; gives
  // false where a collection that runs holds them, as no purge may meanwhile, where the site has not
  // been built yet, or where an update has a claim on them, which is looked for once more when they
  // are taken, as an update that has claimed them looks whether they are.
  const tookBuilds = () => {
    const read = control.buildsHeldBy();
    const holding = holderOf(read, now().valueOf());
    if (holding === HOLDER.collection) return false;
    if (holding === HOLDER.purge) {
      control.holdBuilds();
      return true;
    }
    if (control.isUpdating() || control.recordAt() === null) return false;
    if (holding === HOLDER.left) control.releaseBuildsIf(read);
    if (!control.takeBuilds()) return false;
    if (!control.isUpdating()) return true;
    control.releaseBuilds();
    return false;
  };
  const say = (state) => purgeControl.writePurgeState({ ...state, at: now().toISOString() });
  const cleared = () => {
    try {
      clear(purgeControl.progress()?.id ?? null);
    } catch (error) {
      warn(`What a purge that is not made left could not be taken away: ${error.message}`);
    }
  };
  let seenTo = -Infinity;
  let said = { what: null, at: -Infinity };
  const sawTo = async () => {
    const time = now().valueOf();
    if (time - seenTo < SEEN_TO_EVERY) return;
    seenTo = time;
    const under = purgeControl.progress();
    try {
      await seeTo(under === null ? null : progressOf(purgeControl, under));
      said = { what: null, at: -Infinity };
    } catch (error) {
      if (error.message !== said.what || time - said.at >= SAID_EVERY) {
        said = { what: error.message, at: time };
        warn(`What Forgejo is to keep of the source could not be seen to, and is tried again: ${error.stack ?? error.message}`);
      }
    }
    // One left unfinished only since it was not known whether it had changed anything, and had not.
    if (isUnfinished(under) && !isUnfinished(purgeControl.progress()) && purgeControl.purgeRequest() === null) {
      say({ id: under.id, state: 'failed', reason: 'broke' });
      purgeControl.takeProgress(under.id);
      cleared();
      if (holder() === HOLDER.purge) control.releaseBuilds();
    }
  };
  await sawTo();
  // One the program was at as it was stopped, whose request the service has taken back since, is not
  // made, and is said to have ended, as no other is begun while it is said to run.
  const stopped = purgeControl.purgeState();
  if (stopped?.state === 'running' && purgeControl.purgeRequest() === null) {
    if (isUnfinished(purgeControl.progress())) {
      say({ id: stopped.id, state: 'unfinished' });
    } else {
      say({ id: stopped.id, state: 'failed', reason: 'broke' });
      purgeControl.takeProgress(stopped.id);
    }
  }
  cleared();
  // A program stopped after its purge, before it let the builds go on, lets them go as it starts,
  // unless the purge is unfinished, or a collection holds them; one stopped while it purged purges
  // again.
  if (purgeControl.purgeRequest() === null && !isUnfinished(purgeControl.progress()) && holder() === HOLDER.purge) control.releaseBuilds();
  // A search asked for, answered: whether there was one.
  const searched = async () => {
    const request = purgeControl.searchRequest();
    if (request === null) return false;
    purgeControl.takeSearchRequest();
    if (typeof request.id !== 'string' || typeof request.passage !== 'string') return true;
    try {
      purgeControl.answerSearch({ id: request.id, found: await search(request) });
    } catch (error) {
      warn(`A search for a passage broke: ${error.stack ?? error.message}`);
      purgeControl.answerSearch({ id: request.id, failed: true });
    }
    return true;
  };
  while (going()) {
    if (purgeControl.purgeRequest() === null) {
      if (await searched()) continue;
      await sawTo();
      if (purgeControl.purgeRequest() === null) await sleep(every);
      continue;
    }
    if (!tookBuilds()) {
      await sleep(every);
      continue;
    }
    while (control.isBuilding() && going() && purgeControl.purgeRequest() !== null) await sleep(every);
    if (!going()) break;
    const request = purgeControl.takeUpPurge();
    if (request === null) {
      if (!isUnfinished(purgeControl.progress())) control.releaseBuilds();
      continue;
    }
    const { id } = request;
    // The purge an unfinished one left, which is finished as it was asked for; another waits.
    const kept = purgeControl.progress();
    if ((isUnfinished(kept) && kept.id !== id) || (request.finish === true && kept?.id !== id)) {
      say({ id, state: 'failed', reason: isUnfinished(kept) ? 'unfinished' : 'broke' });
      purgeControl.takePurgeRequest(id);
      if (!isUnfinished(kept)) control.releaseBuilds();
      continue;
    }
    const progress = progressOf(purgeControl, kept?.id === id ? kept : { id, request, steps: [] });
    say({ id, state: 'running' });
    let left = false;
    try {
      const made = await purge(progress.request, progress);
      const addresses = Array.isArray(made?.addresses) ? made.addresses.filter((one) => typeof one === 'string') : [];
      const renamed = made?.renamed !== null && typeof made?.renamed === 'object' && Object.keys(made.renamed).length > 0 ? made.renamed : null;
      const { path, collection, kind } = progress.request;
      const done = now().toISOString();
      control.notePurged(done);
      say({ id, state: 'done', ...(made?.changed ? { changed: made.changed } : {}), ...(typeof path === 'string' ? { entry: { path, collection, kind } } : {}), ...(addresses.length > 0 ? { addresses } : {}), ...(renamed ? { renamed } : {}) });
      try {
        handOver({ id, at: progress.request.at, done, by: progress.request.by, request: progress.request });
      } catch (error) {
        warn(`The purge of ${progress.request.path ?? 'a passage'} could not be handed to the backup, so a restore of a backup made before it would not make it again: ${error.message}`);
      }
      purgeControl.takeProgress(id);
    } catch (error) {
      const what = progress.request.path ?? 'a passage';
      if (progress.unfinished) {
        left = true;
        warn(`The purge of ${what} is unfinished, ${progress.has('source') ? 'its source pushed' : 'and whether its source was pushed is not known'}: ${error.stack ?? error.message}`);
        say({ id, state: 'unfinished' });
      } else {
        const reason = error instanceof PurgeRefusal ? error.reason : 'broke';
        warn(`The purge of ${what} was not made: ${error.stack ?? error.message}`);
        say({ id, state: 'failed', reason, ...(error.paths ? { paths: error.paths } : {}) });
        purgeControl.takeProgress(id);
      }
    } finally {
      purgeControl.takePurgeRequest(id);
      // The build asked for before the builds go, so that the builder takes it before anything
      // else, a share link's build from the checkouts as they were among them.
      if (!left) {
        control.request();
        control.releaseBuilds();
      }
    }
  }
}
