// An Admin's purge as the service keeps it (ADR 0078), beside the locks, since what
// it waits for is the tabs that hold them: from the moment it is asked for, no form may be opened;
// it waits for the forms open to close, or, run anyway, tells their tabs to reload, waits a moment
// for them, and lets go what they still hold; it then asks the purge's own program, in the folder
// the two share, and once that says the purge is done, or failed, opens the forms again, and every
// tab that saw it coming loads again, as what it read of the source may be gone. A purge whose
// program had begun to push the source and then stopped or broke is unfinished: the forms stay shut,
// also where the service starts again, until an Admin asks the program to finish it and it is done. A
// purge is of a deleted entry or of a passage; a passage is kept only until the program is asked,
// and no one is told it. One that waits for forms is written down with the locks it waits on, in the
// folder the two share, so that a service that starts again, as an update has it do, goes on waiting.
// What a purge that is done leaves to forget, whichever it was and whenever
// it ended, is handed to `onDone` once: the deleted entry and the addresses it had, which its program
// names and which are then kept no longer, the saves it gave new identities, which its program names
// too, and the rest, which a passage's purge leaves too. One that is given up on, as its program does
// not say in time how it went, may be made all the same, by a program that had begun: it is then told
// as it ended, by its ID, no other is begun until then, and the forms shut again where it pushes the
// source. The search
// for a passage an Admin is shown first is asked of the program too, one at a time, and its answer
// taken as soon as it is read.
//
// A purge is in one of these states:
//   waiting     for the forms open to close, `forms`
//   warning     the tabs that held a form, `tabs`, are told to reload, and are waited for a moment
//   running     the purge's program is asked, and is waited for
//   unfinished  its program had begun to push the source, and then stopped or broke
// and then done, or failed, with its `reason`, among them `unanswered`, where it had begun and was
// given up on, and `not-begun`, or stopped, which is kept to tell until the next. One the
// program is asked for may have to wait first, for an update, a backup, an export or a build
// (purge/waits.js), and until the program has taken it up everyone is told that it waits, and for which.
// An Admin may stop a purge until then.

import { randomUUID } from 'node:crypto';

import { isUnfinished } from '../purge/control.js';

const COURSES = new Set(['anyway', 'wait']);
// How long the tabs told to reload are waited for, and how long the purge's program is, for a
// purge and for a search, which is looked for this often.
const RELOAD_WITHIN = 20_000;
const ANSWERED_WITHIN = 30 * 60_000;
const SEARCH_WITHIN = 60_000;
const LOOK_EVERY = 250;
// How many purges that have ended are told of.
const ENDED = 10;
// How long after it was asked for a purge that waits for forms is taken up by a service that starts
// again: nobody expects one from longer ago to begin.
const TAKEN_UP_WITHIN = 24 * 60 * 60_000;

// `table`: the locks, as locks.js gives them. `control`: what the service shares with the purge's
// program, as purge/control.js gives it. `heldUpBy()`: what a purge the program is asked for has to wait
// for, as purge/waits.js says it, or null. `keepsWaits()`: whether a purge that waits for forms may be
// written down, so that a service that starts again goes on waiting: not before a builder of this version
// has built the site, since an update that is undone comes mostly before that, and a version that knows of
// no such file would leave it, with the passage in it, where nobody looks (ADR 0078).
// `onDone(addresses, renamed, entry)`: what else is to forget once a purge is done, `addresses`
// those the entry had, and `renamed` the new identity of each save the purge rewrote, { [old]: new,
// or null where it went }, as its program names them, and `entry` the deleted entry, { path,
// collection, kind }, where the purge was of one, else null; should it break, it is said and leaves
// the purge done.
export function purgeKeeper({ table, control, heldUpBy = () => null, keepsWaits = () => true, now = () => new Date(), reloadWithin = RELOAD_WITHIN, answeredWithin = ANSWERED_WITHIN, searchWithin = SEARCH_WITHIN, lookEvery = LOOK_EVERY, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), onDone = () => {}, warn = console.error }) {
  let current = null;
  // The last purges that have ended, the newest last, each as ended() gives it, or { id, state:
  // 'stopped' }.
  const over = [];
  const last = () => over.at(-1) ?? null;
  const hasEnded = (one) => {
    const known = over.findIndex(({ id }) => id === one.id);
    if (known !== -1) over[known] = one;
    else if (over.push(one) > ENDED) over.shift();
  };
  // The search that waits for the program's answer, and those after it.
  let searching = Promise.resolve();
  let awaited = null;

  const formsOpen = () => table.list().map(({ form, name, since }) => ({ form, name, since: since.toISOString() }));
  const become = (next) => {
    current = next;
    table.changed();
  };
  // Whether the program's progress says the purge `id` has begun to push its source, and is not done.
  const begunToPush = (id) => {
    const progress = control.progress();
    return progress?.id === id && isUnfinished(progress);
  };
  // Whether the program has taken the purge `id` up, or had, where it says how it stands.
  const takenUp = (id) => control.purgeTakenUp(id) || control.purgeState()?.id === id;
  // What the purge the program is asked for waits for, or null where it has begun, or waits for
  // nothing but the program's next look; and what it was when the tabs were last told.
  const waitsFor = () => (current?.state === 'running' && !takenUp(current.id) ? heldUpBy() : null);
  let toldToWait = null;
  const standing = () => {
    const held = waitsFor();
    return held === null ? { state: current.state } : { state: 'waiting', waitsFor: held };
  };
  // What a request of the program's says is to be purged, and the other way about: the deleted entry, or
  // null for a passage.
  const subjectOf = ({ entry, passage }) => (entry ? { path: entry.path, collection: entry.collection, kind: entry.kind } : { passage });
  const entryOf = (request) => (typeof request?.passage === 'string' ? null : { path: request?.path, collection: request?.collection, kind: request?.kind });
  const run = () => {
    const { id, entry, passage, by, at } = current;
    table.clear();
    control.askPurge({ id, ...subjectOf({ entry, passage }), by, at });
    control.takeWaiting(id);
    become({ ...current, passage: null, state: 'running', since: now().getTime() });
  };
  // What a purge that is done, as its program said it, `said`, leaves to forget, once: the state it
  // wrote then says it is forgotten, and names neither the entry nor its addresses, nor the saves'
  // new identities.
  const forget = (said) => {
    try {
      const renamed = said.renamed !== null && typeof said.renamed === 'object' && !Array.isArray(said.renamed) ? said.renamed : {};
      onDone(Array.isArray(said.addresses) ? said.addresses.filter((one) => typeof one === 'string') : [], renamed, said.entry ?? (current?.id === said.id ? current.entry ?? null : null));
    } catch (error) {
      warn(`What a purge leaves to forget could not be forgotten: ${error.message}`);
    }
    try {
      const { entry, addresses, renamed, ...rest } = said;
      control.writePurgeState({ ...rest, forgotten: true });
    } catch (error) {
      warn(`A purge's state could not be written as forgotten: ${error.message}`);
    }
  };
  const ended = (id, state) => (state.state === 'failed'
    ? { id, state: 'failed', reason: state.reason ?? 'broke', ...(Array.isArray(state.paths) ? { paths: state.paths } : {}) }
    : { id, state: 'done', ...(state.changed ? { changed: state.changed } : {}) });
  const finish = (state) => {
    hasEnded(ended(current.id, state));
    current = null;
    table.open();
  };
  // A purge nobody waits for that has begun to push the source, as the program's progress says, and is
  // not done: the program is still at it, or it is unfinished; or null.
  const halfMade = () => {
    const progress = control.progress();
    const said = control.purgeState();
    if (!isUnfinished(progress) || (said?.id === progress.id && said.state === 'done')) return null;
    const making = said?.id === progress.id && said.state === 'running';
    return { id: progress.id, entry: entryOf(progress.request), passage: null, state: making ? 'running' : 'unfinished', since: now().getTime() };
  };
  // How a purge begins to wait, by its course, for the tabs that hold `held`, the locks.
  const waitingBy = (course, held) => ({ course, state: course === 'wait' ? 'waiting' : 'warning', tabs: new Set(held.map(({ tab }) => tab)), since: now().getTime() });
  const what = ({ entry }) => (entry ? { path: entry.path } : { passage: true });
  // Writes the purge that waits for the forms open down, once, where it may be.
  let written = null;
  const writeWait = () => {
    if (!['waiting', 'warning'].includes(current?.state) || written === current.id) return;
    const held = table.list();
    if (held.length === 0 || !keepsWaits()) return;
    const { id, by, at, course } = current;
    control.keepWaiting({ id, ...subjectOf(current), by, at, course, held });
    written = id;
  };

  // A purge asked for before the service last started, which its program may be making still, or
  // one left unfinished, its request from what the program keeps of it.
  const pending = control.purgeRequest();
  const kept = control.progress();
  // One that ended before then is told of too, as while the service was stopped, to whoever saw it.
  const before = control.purgeState();
  if (['done', 'failed'].includes(before?.state)) hasEnded(ended(before.id, before));
  // One said to run that nobody asks for was given up on.
  if (before?.state === 'running' && pending === null) hasEnded(ended(before.id, { state: 'failed', reason: 'unanswered' }));
  if (pending !== null) {
    const entry = entryOf(pending.finish === true && kept?.id === pending.id ? kept.request : pending);
    current = { id: pending.id, entry, passage: null, by: pending.by, at: pending.at, state: 'running', since: now().getTime() };
    table.shut();
  } else {
    current = halfMade();
    if (current !== null) table.shut();
  }
  // One that waited for the forms open then, which their tabs hold still, or let go in a while where
  // they have gone meanwhile. One from too long ago is told as never begun.
  const waited = control.waitingPurge();
  if (waited !== null && current === null && now().getTime() - Date.parse(waited.at) < TAKEN_UP_WITHIN) {
    const { id, by, at, course, held } = waited;
    current = { id, entry: entryOf(waited), passage: waited.passage ?? null, by, at, ...waitingBy(course, held) };
    written = id;
    table.restore(held);
    table.shut();
  } else if (waited !== null) {
    control.takeWaiting(waited.id);
    if (current?.id !== waited.id) hasEnded(ended(waited.id, { state: 'failed', reason: 'not-begun' }));
  }

  // One search, asked of the program, and waited for: { found }, { failed } where it broke, or
  // { busy } where it did not answer in time, as while it purges.
  const searchOnce = async (passage) => {
    if (current?.state === 'running') return { busy: true };
    const id = randomUUID();
    awaited = id;
    try {
      control.takeSearchAnswer();
      control.askSearch({ id, passage });
      for (let waited = 0; ; waited += lookEvery) {
        const answer = control.searchAnswer();
        if (answer?.id === id) {
          control.takeSearchAnswer();
          return answer.failed ? { failed: true } : { found: answer.found };
        }
        if (waited >= searchWithin) {
          if (control.searchRequest()?.id === id) control.takeSearchRequest();
          return { busy: true };
        }
        await sleep(lookEvery);
      }
    } finally {
      awaited = null;
    }
  };

  return {
    // Who has which form open: { form, name, since }.
    formsOpen,
    // Whether a purge waits, runs or is unfinished, while which nothing else may save.
    holds: () => current !== null,
    // What an Admin is told of the purge that runs, `path` its entry's, or `passage` where it is
    // of one, which is not told, and `waitsFor`, where it waits for that and for no form;
    // or of the last that ended, with what it `changed`, or why it failed and, where a
    // current file holds its passage, which `paths` do, or that it was stopped; or null.
    forAdmin() {
      if (current === null) return last();
      return { id: current.id, ...standing(), ...what(current), forms: ['waiting', 'warning'].includes(current.state) ? formsOpen() : [] };
    },
    // The last purges that have ended, the newest last, as an Admin is told of the last: a dialog
    // that shows one hears how it ended by its ID, though another has been asked for since.
    ended: () => [...over],
    // What a tab is told: { id, state, waitsFor, reload } of a purge that runs, `waitsFor` as an
    // Admin is, and `reload` where the tab is one told to reload before it runs, or { id, state } of
    // the last that ended.
    forTab(tab) {
      if (current === null) return last() && { id: last().id, state: last().state };
      return { id: current.id, ...standing(), reload: current.state === 'warning' && current.tabs.has(tab) };
    },

    // Starts the purge of `entry`, { path, collection, kind }, or of `passage`, as `by`, { login,
    // name }, by `course`, `anyway` or `wait`: { purge } as an Admin is told of it, or { busy }
    // where another has not ended, one given up on whose program is still at it among them.
    start({ entry = null, passage = null, by, course }) {
      if (!COURSES.has(course)) throw new Error(`no such course: ${course}`);
      if ((entry === null) === (passage === null)) throw new Error('a purge is of an entry or of a passage');
      if (current !== null || control.purgeState()?.state === 'running') return { busy: true };
      table.shut();
      const held = table.list();
      current = { id: randomUUID(), entry, passage, by, at: now().toISOString(), ...waitingBy(course, held) };
      table.changed();
      this.step();
      return { purge: this.forAdmin() };
    },

    // Stops a purge its program has not taken up, whose request is taken back, and opens the forms
    // again: whether it did. One the program takes up meanwhile is not stopped, nor one that is
    // unfinished.
    cancel() {
      if (current === null || current.state === 'unfinished') return false;
      if (current.state === 'running' && (takenUp(current.id) || !control.takePurgeBack(current.id))) return false;
      control.takeWaiting(current.id);
      hasEnded({ id: current.id, state: 'stopped' });
      current = null;
      table.open();
      return true;
    },

    // Asks the purge's program to finish the purge that is unfinished, by its name: { purge } as an
    // Admin is told of it, or null where none is.
    finish() {
      if (current?.state !== 'unfinished') return null;
      control.askPurge({ id: current.id, finish: true });
      become({ ...current, state: 'running', since: now().getTime() });
      return { purge: this.forAdmin() };
    },

    // The files and revisions that hold `passage`, as the purge's program finds them, one search
    // at a time: { found }, { failed }, or { busy }.
    search(passage) {
      const asked = searching.then(() => searchOnce(passage));
      searching = asked.catch(() => {});
      return asked;
    },

    // Takes the purge on where it can go: once the forms are closed, or the tabs told to reload
    // have, or after a while; and once its program says it has ended, or is unfinished. What a
    // purge that is done leaves to forget is forgotten, whenever it ended. A purge whose program says
    // nothing in time, counted from the end of what it waits for, is given up on, and its request taken
    // back, so that the program does not make it with the forms open; unless it has begun to push the
    // source, which leaves it unfinished. One its program had begun is told as it ended after all, once it
    // does, and is taken on again where it pushes the source. An answer to a search no one waits for any
    // more is taken, as it holds the text around the passage.
    step() {
      const said = control.purgeState();
      if (said?.state === 'done' && said.forgotten !== true) forget(said);
      if (['done', 'failed'].includes(said?.state) && over.some(({ id, reason }) => id === said.id && reason === 'unanswered')) {
        hasEnded(ended(said.id, said));
        table.changed();
      }
      const stale = control.searchAnswer();
      if (stale !== null && stale.id !== awaited) control.takeSearchAnswer();
      const waits = waitsFor();
      if (waits !== toldToWait) {
        toldToWait = waits;
        table.changed();
      }
      if (current === null) {
        const half = halfMade();
        if (half === null) return;
        table.shut();
        table.clear();
        become(half);
        return;
      }
      writeWait();
      const { id, state, since } = current;
      if (state === 'waiting' && table.list().length === 0) run();
      else if (state === 'warning') {
        const holding = new Set(table.list().map(({ tab }) => tab));
        if (![...current.tabs].some((tab) => holding.has(tab)) || now().getTime() - since >= reloadWithin) run();
      } else if (['running', 'unfinished'].includes(state) && said?.id === id && ['done', 'failed'].includes(said.state)) {
        finish(said);
      } else if (state === 'running' && said?.id === id && said.state === 'unfinished' && control.purgeRequest()?.id !== id) {
        // Its program says so and then takes the request, which one asked to be finished has again.
        become({ ...current, state: 'unfinished' });
      } else if (waits !== null) {
        current = { ...current, since: now().getTime() };
      } else if (state === 'running' && now().getTime() - since >= answeredWithin) {
        const begun = !control.takePurgeBack(id);
        control.takePurgeRequest(id);
        if (begunToPush(id)) become({ ...current, state: 'unfinished' });
        else finish({ state: 'failed', reason: begun ? 'unanswered' : 'not-begun' });
      }
    },
  };
}
