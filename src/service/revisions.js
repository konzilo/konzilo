// A form's revisions (ADR 0074): each commit that changed its file, read from the source
// repository's history, newest first, with the file as that commit left it, and with the moment and
// the account of the push that brought it as Forgejo's feed recorded them. What a commit says of
// its author anyone who writes can make up, so it names no one (ADR 0008). Nothing of a file is
// stored beside the history: what has been purged from it is in no revision. What the service
// learns of who pushed what it keeps in its data (pushes.js), since a commit's pusher never
// changes, so that a save keeps its account when Forgejo forgets it, as after the account is
// deleted, and a restart asks the feed only for what is new. The same history, and the same
// pushes, give the deleted posts, terms and library entries (deleted.js, ADR 0077). A save a
// purge rewrote was pushed anew by the instance's account, so the feed names the purge's push; the
// record of purges, which only that account writes, names the push that brought it as it was, and
// is kept over the feed's word; and once a purge is done, each save whose identity it changed
// keeps what was kept of it before (ADR 0078).
//
// The save that brings a coming version that went out into its post's own file is the version
// writer's (ADR 0098), and says nothing of who wrote what it holds. Its message says which coming
// version went out, when, and who saved it last, so the revision it makes of the post's file is
// given with that, the account by its name as the coming version's own history has it. A message
// is read only of a commit Forgejo recorded the version writer's push of, since anyone may write
// its words.

import { addPushers, eventsAfter } from '../build/pushers.js';
import { accountName, commitsFrom } from '../forgejo.js';
import { savedIn, VERSION_WRITER } from '../format/version-save.js';
import { PURGES_BRANCH, PURGES_FILE, purgeRecord } from '../purge/record.js';
import { reachedIn, STEPS_RECORD } from '../migrations/steps.js';
import { BRANCH, deletions } from './deleted.js';
import { pushRecord } from './pushes.js';
import { forwardTexts } from './steps.js';
import { openStore } from './store.js';

// The feed is asked for this many events at a time.
const PAGE = 50;
// A form's revisions are shown this many at a time, newest first.
export const REVISIONS_AT_ONCE = 20;
// Forgejo records a push in the feed a moment after it, so the push of a commit made this lately is
// waited for, this long at most, looking again at each step.
const LATELY = 120_000;
const SETTLED = 10_000;
const STEP = 500;
// The record of purges is looked at again after this long at most.
const RECORD_HOLDS = 5000;

// A file in the source, as a form names it: a path below the repository's root, with no part that
// leads elsewhere.
export const isSourcePath = (path) => typeof path === 'string'
  && path.length > 0
  && path.length <= 512
  && !path.includes('\\')
  && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

const encodedPath = (path) => path.split('/').map(encodeURIComponent).join('/');

// `token`: a credential that can read the source. `pushesToken`: one that can read who pushed each
// commit, the feed and a push's commits, which shows a private account's pushes only to the
// instance's account. `store`: the service's data, as store.js opens it, which keeps who pushed
// each commit, else a store in memory alone. `perPage`: how many revisions an answer holds.
// `steps`: the site's migration steps, as siteSteps() of steps.js gives them, which bring a
// revision, and a deleted entry's last revision, from before a step to the shape of the code in
// use, so that it compares and restores field by field with what the code reads (ADR 0091); none
// where the service runs none.
export function sourceHistory({ forgejo, repository, token, pushesToken = token, store = null, get = fetch, perPage = REVISIONS_AT_ONCE, steps = null, warn = console.error, now = () => new Date(), sleep = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  const repo = `${forgejo}/api/v1/repos/${repository}`;
  const ask = async (path, credential = token) => {
    const answer = await get(`${repo}${path}`, { headers: { authorization: `token ${credential}` } });
    if (!answer.ok) throw Object.assign(new Error(`Forgejo answered ${answer.status} to ${path.split('?')[0]}`), { status: answer.status });
    return answer;
  };
  const LIST = 'stat=false&verification=false&files=false';

  // Each commit's push: { login, name, at }, or null where Forgejo had no record of its account.
  const known = pushRecord(store ?? openStore(':memory:'));
  // Whether Forgejo holds a commit.
  const holds = async (commit) => {
    try {
      await (await ask(`/git/commits/${encodeURIComponent(commit)}?${LIST}`, pushesToken)).text();
      return true;
    } catch (error) {
      if ([404, 422].includes(error.status)) return false;
      throw error;
    }
  };
  // A push whose commits Forgejo can no longer list brought none the history still has: one it
  // answers 404 or 422 for, or one whose head before it is gone, as the head a purge started from,
  // which Forgejo answers with a failure of its own. Any other failure is thrown, so that the feed
  // is looked at again from where it was, and the push's account is not lost.
  const commitsOf = async (after, before) => {
    try {
      return (await commitsFrom((path) => ask(path, pushesToken), after, before)).map(({ sha }) => sha);
    } catch (error) {
      if ([404, 422].includes(error.status) || (before !== null && !await holds(before))) return [];
      throw error;
    }
  };
  const whom = ({ act_user: user, created }) => ({ login: user.login, name: accountName(user), at: created });
  // One look at the feed at a time, each from where the last left off.
  let learning = Promise.resolve();
  const learn = () => {
    learning = learning.catch(() => {}).then(async () => {
      const last = known.last();
      const events = await eventsAfter(last, async (page) => (await ask(`/activities/feeds?limit=${PAGE}&page=${page}`, pushesToken)).json());
      if (events.length === 0) return;
      known.learnt(await addPushers({}, events, commitsOf, whom), Math.max(last, ...events.map(({ id }) => id)));
    });
    return learning;
  };

  // The record of purges (ADR 0078), as its branch stands, looked at again after a moment.
  const record = { head: undefined, held: purgeRecord(null), at: -Infinity };
  const purges = async () => {
    if (now().getTime() - record.at < RECORD_HOLDS) return record.held;
    let head = null;
    try {
      head = (await (await ask(`/branches/${PURGES_BRANCH}`)).json())?.commit?.id ?? null;
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    if (head !== record.head) {
      record.held = head === null ? purgeRecord(null) : purgeRecord(await textAt(PURGES_FILE, head));
      known.fromPurges(record.held.pushes);
      record.head = head;
    }
    record.at = now().getTime();
    return record.held;
  };

  // The file at a commit, or null where the commit removed it.
  const textAt = async (path, commit) => {
    try {
      return await (await ask(`/raw/${encodedPath(path)}?ref=${encodeURIComponent(commit)}`)).text();
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  };

  // The moment and the account of each commit's push, { [sha]: { moment, account } }, `account`
  // { login, name } or null where none is kept of it, and `moment` the push's, else the commit's
  // own `date`: the feed learned first, unless `learnt` says it is, and a commit made lately
  // waited for a moment, unless `wait` says not to.
  const saved = async (commits, { learnt = false, wait = true } = {}) => {
    if (!learnt) await learn();
    await purges();
    const shas = commits.map(({ sha }) => sha);
    let pushes = known.of(shas);
    const awaited = () => commits.some(({ sha, date }) => !Object.hasOwn(pushes, sha) && now().getTime() - Date.parse(date ?? '') < LATELY);
    for (let waited = 0; wait && waited < SETTLED && awaited(); waited += STEP) {
      await sleep(STEP);
      await learn();
      pushes = known.of(shas);
    }
    return Object.fromEntries(commits.map(({ sha, date }) => {
      const push = pushes[sha] ?? null;
      return [sha, { moment: push?.at ?? date ?? null, account: push ? { login: push.login, name: push.name } : null }];
    }));
  };

  const removed = deletions({ ask: (path) => ask(path), textAt, saved });

  // The account `login` that saved the coming version at `version` last before the version
  // writer's save `commit` removed its file, { login, name }, its name as the push of its newest
  // save of that file has it, else its login, as where that file's history cannot be read; kept
  // once it is found, since a commit never changes.
  const savers = new Map();
  const saverOf = async (version, commit, login) => {
    const key = `${commit}:${version}`;
    if (savers.has(key)) return savers.get(key);
    let found;
    try {
      const before = (await (await ask(`/commits?sha=${encodeURIComponent(commit)}&path=${encodeURIComponent(version)}&limit=${perPage}&page=1&${LIST}`)).json()).filter(({ sha }) => sha !== commit);
      const pushes = await saved(before.map(({ sha, commit: one }) => ({ sha, date: one?.committer?.date ?? one?.author?.date ?? null })), { learnt: true, wait: false });
      found = before.map(({ sha }) => pushes[sha].account).find((account) => account?.login === login);
    } catch (error) {
      // The revisions are given all the same, the account by its login.
      warn(`Who saved the coming version ${version} last could not be read: ${error.message}`);
    }
    if (found) savers.set(key, found);
    return found ?? { login, name: login };
  };
  // What the version writer's save `commit`, by its `message`, did with the file at `path`:
  // { wentOut: { at, by } } where it brought a coming version into it, a post's file, `at` the
  // moment the version went out and `by` the account that saved the version last, { login, name },
  // or null where the message names none; { withPost: true } where it removed it, a coming
  // version's file, since its post was deleted; else nothing.
  const writtenBy = async (path, commit, message) => {
    const said = savedIn(message);
    const brought = said.brought.find(({ post, out }) => post === path && !Number.isNaN(Date.parse(out)));
    if (brought) return { wentOut: { at: brought.out, by: brought.by === null ? null : await saverOf(brought.version, commit, brought.by) } };
    return said.gone.includes(path) ? { withPost: true } : {};
  };

  // The step each commit had brought the source through, by its record (ADR 0091), learned once,
  // since a commit never changes; one whose record names no step is taken as needing none.
  const recorded = (text) => {
    try {
      return reachedIn(text);
    } catch {
      return Infinity;
    }
  };
  const reached = new Map();
  const reachedAt = (commit) => {
    if (!reached.has(commit)) {
      reached.set(commit, textAt(STEPS_RECORD, commit).then(recorded, (error) => {
        reached.delete(commit);
        throw error;
      }));
    }
    return reached.get(commit);
  };
  const forward = forwardTexts({ steps, reachedAt, warn });

  return {
    // A page of the revisions of the file at `path`, newest first: { revisions, more }, each
    // { commit, moment, account, text }, as saved() gives the moment and the account, and the text
    // in the shape of the code in use; one the version writer saved with what writtenBy() says
    // of it.
    async revisions(path, { page = 1 } = {}) {
      // Forgejo answers 404 for a file no commit of the branch holds, as one purged (ADR 0078).
      const [shown] = await Promise.all([
        ask(`/commits?path=${encodeURIComponent(path)}&limit=${perPage}&page=${page}&${LIST}`).then((answer) => answer.json(), (error) => {
          if (error.status === 404) return [];
          throw error;
        }),
        learn(),
      ]);
      const pushes = await saved(shown.map(({ sha, commit }) => ({ sha, date: commit?.committer?.date ?? commit?.author?.date ?? null })), { learnt: true });
      const revisions = await Promise.all(shown.map(async ({ sha, commit }) => ({
        commit: sha,
        ...pushes[sha],
        text: await textAt(path, sha),
        ...(pushes[sha].account?.login === VERSION_WRITER ? await writtenBy(path, sha, commit?.message) : {}),
      })));
      const texts = await forward(revisions.map(({ commit, text }) => ({ path, text, commit })));
      return { revisions: revisions.map((revision, at) => ({ ...revision, text: texts[at] })), more: shown.length === perPage };
    },

    // Who pushed each of `commits`, { sha, date }, { [sha]: { moment, account } }, as saved() gives
    // them, one made lately waited for a moment only where `wait` says so.
    accountsOf: (commits, { wait = false } = {}) => saved(commits, { wait }),

    // The latest save of each file of `paths`, { [path]: { moment, account, settled } }, the moment
    // and the account as saved() gives them, a file no commit of the branch holds left out. A save
    // made lately is not waited for: `settled` is false where Forgejo may still record its account.
    async lastSaves(paths) {
      const latest = [];
      for (const path of paths) {
        const [one] = await (await ask(`/commits?path=${encodeURIComponent(path)}&limit=1&page=1&${LIST}`)).json();
        if (one) latest.push({ path, sha: one.sha, date: one.commit?.committer?.date ?? one.commit?.author?.date ?? null });
      }
      const pushes = await saved(latest, { wait: false });
      return Object.fromEntries(latest.map(({ path, sha, date }) => [path, { ...pushes[sha], settled: pushes[sha].account !== null || !(now().getTime() - Date.parse(date ?? '') < LATELY) }]));
    },

    // A page of the deleted posts, terms and library entries, newest deletion first, as
    // deleted.js lists them, with the moment and the account of the push that deleted each.
    // The last revision of each is in the shape of the code in use, as a revision is.
    async deleted({ page = 1, collection = null, deletable }) {
      const found = await removed.list({ page, perPage, collection, deletable });
      const texts = await forward(found.deleted.map(({ path, last }) => ({ path, text: last?.text ?? null, commit: last?.commit })));
      return { ...found, deleted: found.deleted.map((row, at) => (row.last ? { ...row, last: { ...row.last, text: texts[at] } } : row)) };
    },

    // The deleted entry at `path`, { path, collection, kind }, or null.
    deletedOne: (path, deletable) => removed.find(path, { deletable }),

    // The step the source had been brought through at `commit`, or as its branch stands now where
    // it is null, by its record (ADR 0091): Infinity where the record names no step.
    reached: async (commit = null) => (commit === null ? recorded(await textAt(STEPS_RECORD, BRANCH)) : reachedAt(commit)),

    // Learns from the feed what is new, and keeps it, as before an account is deleted, after which
    // Forgejo's feed no longer names it.
    learn,

    // The record of purges, { purges, pushes } (ADR 0078).
    purges,
    // Looks at the record of purges again at the next call, as after a purge, and gives each save
    // the purge rewrote, `renamed`, { [old sha]: new sha, or null where it went }, what was kept of
    // it before.
    purgesChanged(renamed = {}) {
      known.carryOver(renamed);
      record.at = -Infinity;
    },
  };
}
