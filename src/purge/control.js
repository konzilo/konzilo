// What the service for editors and the purge's program share, in a folder only the two of them
// mount (ADR 0078), so that no other program, the builder that runs the site's code least of all,
// can ask for a purge or read a passage: the purge the service asks for, and one that waits for forms
// before it does, how the program says it stands, its progress step by step, and a search for a passage
// with its answer, each taken as soon as it is read. Written whole and then moved into place, so that a
// reader never meets half a file. The folder is kept where a backup takes the place of the site's data,
// with the purge that is asked for and not made alone (keepAsked()).
//
// A purge asked for lies in one file until the program takes it up, which moves it to another, where
// it stays until the purge has ended, so that a program that starts again finds it. The service may
// take it back until then, by removing the first: of a move and a removal of one file, one alone
// finds it, whichever comes first, so that a purge is stopped or made, and never both.

import { mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const REQUEST = 'purge-request.json';
const TAKEN_UP = 'purge-taken-up.json';
const WAITING = 'purge-waiting.json';
const STATE = 'purge-state.json';
const PROGRESS = 'purge-progress.json';
const SEARCH_REQUEST = 'passage-search.json';
const SEARCH_ANSWER = 'passage-found.json';

// Whether a purge, by its progress as progressOf() keeps it, or null, has begun to change the source's
// history and is not done: its source is pushed, or it was lifting Forgejo's rule of `main` to push it,
// from which on it is not known, until all is seen to, what became of either (lifted.js).
export const isUnfinished = (progress) => progress?.steps?.includes('source') === true || Boolean(progress?.lifting);

// The name the service gives a purge or a search, which names the program's folder for it.
export const isPurgeId = (id) => typeof id === 'string' && /^[0-9a-z-]{1,64}$/.test(id);

// `folder`: the folder, or null for none, where what is written is kept in memory alone, as for a
// service with no purge's program beside it.
export function purgeControl(folder) {
  const place = (name) => join(folder, name);
  const kept = new Map();
  const write = (name, value) => {
    if (folder === null) return void kept.set(name, JSON.stringify(value));
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${place(name)}.new`, `${JSON.stringify(value)}\n`);
    renameSync(`${place(name)}.new`, place(name));
  };
  const read = (name) => {
    try {
      return JSON.parse(folder === null ? kept.get(name) ?? 'null' : readFileSync(place(name), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  };
  const take = (name) => (folder === null ? void kept.delete(name) : rmSync(place(name), { force: true }));
  // A file that names a purge or a search, or null where it names none by a name it may have.
  const named = (name) => {
    const value = read(name);
    return isPurgeId(value?.id) ? value : null;
  };
  // Takes a file where it names `id` alone, so that one written for another since stays.
  const takeIf = (name, id) => {
    if (read(name)?.id === id) take(name);
  };
  // Whether `change` found its file, which another process may have taken first.
  const found = (change) => {
    try {
      change();
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  };
  const moved = (from, to) => {
    if (folder !== null) return found(() => renameSync(place(from), place(to)));
    if (!kept.has(from)) return false;
    kept.set(to, kept.get(from));
    return kept.delete(from);
  };
  const removed = (name) => (folder === null ? kept.delete(name) : found(() => unlinkSync(place(name))));
  return {
    // The purge the service asks for, in place of any before it, whether the program has taken it up
    // or not; and taken away by its name alone, once it has ended or is given up on.
    askPurge(request) {
      take(TAKEN_UP);
      write(REQUEST, request);
    },
    // Each looks for one asked for first, and then for one taken up, so that one the program takes up
    // in between is not missed.
    purgeRequest: () => named(REQUEST) ?? named(TAKEN_UP),
    takePurgeRequest(id) {
      takeIf(REQUEST, id);
      takeIf(TAKEN_UP, id);
    },
    // The program takes the purge asked for up, and is given it, as it is again where it had; null
    // where none is asked for any more.
    takeUpPurge() {
      if (named(TAKEN_UP) === null) moved(REQUEST, TAKEN_UP);
      return named(TAKEN_UP);
    },
    purgeTakenUp: (id) => read(TAKEN_UP)?.id === id,
    // The service takes the purge `id` back: whether it did, which it does not once the program has
    // taken it up.
    takePurgeBack: (id) => read(REQUEST)?.id === id && removed(REQUEST),

    // The purge that waits for the forms that are open, which the service has not asked the program
    // for yet, with what it needs to wait on where it starts again; and taken away by its name alone.
    keepWaiting: (purge) => write(WAITING, purge),
    waitingPurge: () => named(WAITING),
    takeWaiting: (id) => takeIf(WAITING, id),

    // What stands in the folder where a backup takes the place of the site's data: the purge asked for
    // that is not done, as it was asked for first, which the program then makes over the histories the
    // backup holds, and which this gives, or null; and one that waits for forms. One that was refused is
    // not kept, nor one the service gave up on, whose request it took back and which nobody waits for any
    // more, unless that one has begun to change the source since, which leaves it unfinished.
    // What else is said there is of the data that went, how far a purge under way had come above all. The
    // same again where it was stopped, as what it goes by goes last.
    keepAsked() {
      const request = named(REQUEST) ?? named(TAKEN_UP);
      const progress = named(PROGRESS);
      const state = named(STATE);
      const unfinished = isUnfinished(progress) ? progress.request : null;
      const first = request === null || request.finish === true ? unfinished : request;
      const asked = isPurgeId(first?.id) && !(['done', 'failed'].includes(state?.state) && state.id === first.id) ? first : null;
      if (asked === null) take(REQUEST);
      else write(REQUEST, asked);
      for (const name of [TAKEN_UP, PROGRESS, STATE, SEARCH_REQUEST, SEARCH_ANSWER]) take(name);
      return asked;
    },

    // How the purge's program says a purge stands.
    purgeState: () => named(STATE),
    writePurgeState: (state) => write(STATE, state),

    // How far the program has come with a purge, step by step, from before its first push until it is
    // done, so that one stopped or broken since is finished where it was.
    progress: () => named(PROGRESS),
    writeProgress: (progress) => write(PROGRESS, progress),
    takeProgress: (id) => takeIf(PROGRESS, id),

    // A search for a passage, and the program's answer.
    askSearch: (request) => write(SEARCH_REQUEST, request),
    searchRequest: () => read(SEARCH_REQUEST),
    takeSearchRequest: () => take(SEARCH_REQUEST),
    answerSearch: (answer) => write(SEARCH_ANSWER, answer),
    searchAnswer: () => read(SEARCH_ANSWER),
    takeSearchAnswer: () => take(SEARCH_ANSWER),
  };
}

// A purge's progress, `kept`, { id, request, steps, planned, lifting }, as `control` keeps it: {
// request, planned, lifting, has(step), did(step, more), keep(more) }, `did` writing that a step is
// taken, with what more it learned, before it gives, and `keep` what it learned alone. `lifting`:
// { rule }, Forgejo's rule of `main` that the purge has lifted, or null in it where none stood, from
// before it lifts it until all is as it should after its push (lifted.js), and else null. The steps, in the order a purge takes them: what it will push,
// `planned`; the source pushed, `source`; the content pushed, `content`; what went let go by
// Forgejo, `collected`; its archives removed, `archives`; and the build log without what went,
// `log`. Once it has begun to push the source, a purge that has not taken the last is unfinished.
export function progressOf(control, kept) {
  let held = { ...kept, steps: [...kept.steps] };
  const keep = async (more) => {
    held = { ...held, ...more };
    control.writeProgress(held);
  };
  return {
    request: held.request,
    get planned() {
      return held.planned ?? null;
    },
    get lifting() {
      return held.lifting ?? null;
    },
    get unfinished() {
      return isUnfinished(held);
    },
    keep,
    has: (step) => held.steps.includes(step),
    did: (step, more = {}) => keep({ ...more, steps: held.steps.includes(step) ? held.steps : [...held.steps, step] }),
  };
}
