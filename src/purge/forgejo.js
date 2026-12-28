// A purge in the site's Forgejo (ADR 0078), by the instance's account, which alone may rewrite the
// source repository's history, write the record of purges and have Forgejo let go of what no ref
// reaches any more (ADR 0007): both repositories cloned anew, rewritten and pushed, without a
// deleted entry (entry.js) or a passage (passage.js); then Forgejo's own collection of what is
// unreachable, until no commit that is gone answers, and of the LFS objects no commit names, of
// both repositories, until none that went answers; the archives Forgejo keeps of a repository's files, which may hold what
// went, removed; and the build log without what went. Each step is recorded once it is taken, from
// before the first push on, and a purge stopped or broken since is finished, when it is run again,
// from the first step it had not taken, its clones kept until then. What Forgejo does not answer is
// asked again for a while, each time with a time it is given. And the search for
// a passage an Admin is shown before its purge, in the source cloned anew. Nothing of the clones
// stays once a purge is done, or refused, or broken before its first push.

import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { coreVersion } from '../archive/version.js';
import { addPushers, eventsAfter } from '../build/pushers.js';
import { clearLocks } from '../checkout-git.js';
import { accountName, gitEnvironment, INSTANCE_ACCOUNT } from '../forgejo.js';
import { isPurgeId } from './control.js';
import { purgeEntry } from './entry.js';
import { pushContent } from './histories.js';
import { originHead, patiently, ruleOfMain, settle } from './lifted.js';
import { EVERY_REF, hasOthers } from './others.js';
import { findPassage, headHolding, passageBeside, passageMatcher, publishedBefore, purgePassage } from './passage.js';
import { gitRunner } from './rewrite.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

const PAGE = 50;
// How long Forgejo is given to let go of what a purge made unreachable, and how often it is asked
// again. An LFS object is let go only a minute after it came, which compose.yaml sets, so that an
// upload whose commit is on its way is never taken.
const LET_GO_WITHIN = 5 * 60_000;
const ASK_AGAIN = 15_000;
const LOOK = 2000;
// How long Forgejo is given to answer its API; `askWithin` below.
const ASK_WITHIN = 60_000;
// How long it is given to hand a search the source; the service waits a minute for an answer.
const SEARCHED_WITHIN = 5 * 60_000;
// The depth by which Git fetches every commit, also into a clone that holds the newest alone.
const EVERY_COMMIT = 2 ** 31 - 1;
// Of the commits that went, Forgejo is asked about this many at most each time.
const MOST_LOOKED_AT = 20;

// Where a purge keeps its clone of `source` or `content`, in its own folder.
const cloneIn = (folder, name) => join(folder, `${name}.git`);
// Git tidies nothing up in a clone, which is gone once the purge is done, so that none works there once a
// command has ended: whoever takes the clone up again may take away what one that was killed left locked.
const UNTIDIED = { 'gc.auto': '0', 'maintenance.auto': 'false' };

// `asking()`, given up on `within` so many ms, its answer's reading among them.
const inTime = async (asking, within) => {
  const { promise: late, reject } = Promise.withResolvers();
  const timer = setTimeout(() => reject(new Error(`Forgejo did not answer within ${within / 1000} s`)), within);
  try {
    return await Promise.race([asking(AbortSignal.timeout(within)), late]);
  } finally {
    clearTimeout(timer);
  }
};
const jsonOr = (text) => {
  try {
    return text === '' ? null : JSON.parse(text);
  } catch {
    return text.slice(0, 200);
  }
};

// Forgejo's rule of the source's `main`, as lifted.js lifts it and puts it back, by its API.
const ruleOf = ({ forgejo, repository, token, holds, get, sleep, now, warn, askWithin, every = false }) => ruleOfMain({
  every,
  repository,
  holds,
  sleep,
  now,
  warn,
  call: (method, path, body) => inTime(async (signal) => {
    const answer = await get(`${forgejo}/api/v1${path}`, { method, signal, headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: answer.status, body: jsonOr(await answer.text()) };
  }, askWithin),
});

// What a purge notes as it pushes the source (lifted.js), in its progress.
const notedIn = (progress) => (step, more) => {
  if (step === 'lifting') return progress.keep({ lifting: more });
  if (step === 'settled') return progress.keep({ lifting: null });
  return progress.did(step, step === 'planned' ? { planned: more } : {});
};

// `forgejo`: its peer address. `repository`: the source's, `<organisation>/source`. `token`: the
// instance's account's, which may write every repository and run Forgejo's own tasks. `work`: a
// folder of the program's own. `control`: as build/record.js gives it, whose build log loses each
// line that names what went. `holds`: the folder it holds what people save in, `backup-control`, as
// it lifts the rule of `main` (hold.js), or null where the site is not open. `again`: whether each
// purge is made again in a site restored from a backup made before it (ADR 0099), from the current
// versions too, whatever rule holds for `main`, and though something beside `main` holds what goes, which
// it then names.
export function forgejoPurge({ forgejo, repository, token, work, holds: heldIn = null, control = null, again = false, user = INSTANCE_ACCOUNT, get = fetch, sleep = wait, now = Date.now, warn = console.error, askWithin = ASK_WITHIN }) {
  const organisation = repository.split('/')[0];
  const contentRepository = `${organisation}/content`;
  const rule = ruleOf({ forgejo, repository, token, holds: heldIn, get, sleep, now, warn, askWithin, every: again });
  // What `read(answer)` gives of Forgejo's answer.
  const api = (method, path, { allow = [], read = () => null } = {}) => inTime(async (signal) => {
    const answer = await get(`${forgejo}/api/v1${path}`, { method, signal, headers: { authorization: `token ${token}` } });
    if (!answer.ok && !allow.includes(answer.status)) throw new Error(`Forgejo answered ${answer.status} to ${method} ${path.split('?')[0]}`);
    return read(answer);
  }, askWithin);
  const task = (name) => api('POST', `/admin/cron/${name}`);
  // Whether Forgejo still holds a commit.
  const holds = (of, commit) => api('GET', `/repos/${of}/git/commits/${commit}?stat=false&verification=false&files=false`, { allow: [404, 422], read: async (answer) => {
    await answer.arrayBuffer();
    return answer.ok;
  } });
  // Whether Forgejo still holds an LFS object, { oid, size }, in the repository `of`, as its batch
  // API says to whoever may read it: an object it does not hold is answered with an error of 404.
  const holdsObject = (of) => ({ oid, size }) => inTime(async (signal) => {
    const answer = await get(`${forgejo}/${of}.git/info/lfs/objects/batch`, {
      method: 'POST',
      signal,
      headers: { authorization: `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`, accept: 'application/vnd.git-lfs+json', 'content-type': 'application/vnd.git-lfs+json' },
      body: JSON.stringify({ operation: 'download', transfers: ['basic'], objects: [{ oid, size }] }),
    });
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} about an LFS object`);
    const [object] = (await answer.json()).objects ?? [];
    return object?.error?.code !== 404;
  }, askWithin);
  // Runs a task of Forgejo's own until `left()` gives nothing, asking it again now and then, as
  // it runs in the background and a call while it runs is let go. A question Forgejo does not answer
  // is asked again as long.
  const until = async (name, left) => {
    const deadline = now() + LET_GO_WITHIN;
    let waited = 0;
    let asked = -Infinity;
    for (;;) {
      let failed = null;
      try {
        if ((await left()).length === 0) return;
        if (now() - asked >= ASK_AGAIN) {
          await task(name);
          asked = now();
        }
      } catch (error) {
        failed = error;
      }
      if (now() > deadline || waited > LET_GO_WITHIN) throw new Error(`Forgejo's ${name} left what the purge took${failed === null ? '' : `: ${failed.message}`}`, { cause: failed });
      waited += LOOK;
      await sleep(LOOK);
    }
  };
  const filter = async (list, test) => (await Promise.all(list.map(async (one) => [one, await test(one)]))).filter(([, kept]) => kept).map(([one]) => one);

  // `request`: the purge, as the service asked for it. `progress`: its progress, as control.js's
  // progressOf() gives it. Gives what the purge gives once done beside the histories: of an entry,
  // { paths, sourceObjects, contentObjects, addresses }, as entry.js does; of a passage, { changed }; and of both,
  // `renamed`, each source commit whose identity changed, by its new one, or null where it went.
  return async (request, progress) => {
    if (!isPurgeId(request.id)) throw new Error('the purge has no name the program takes');
    const folder = join(work, request.id);
    if (progress.planned === null) rmSync(folder, { recursive: true, force: true });
    const home = join(folder, 'home');
    mkdirSync(home, { recursive: true });
    const environment = gitEnvironment({ user, token, home, to: forgejo, settings: UNTIDIED });
    const cloneOf = async (name, of) => {
      const at = cloneIn(folder, name);
      const git = gitRunner(at, environment);
      clearLocks(at);
      if (!existsSync(at)) {
        mkdirSync(at);
        await git(['init', '--quiet', '--bare', '--initial-branch=main']);
        await git(['remote', 'add', 'origin', `${forgejo}/${of}.git`]);
      }
      return { git };
    };
    const passage = typeof request.passage === 'string' ? request.passage : null;
    let done = false;
    try {
      const source = await cloneOf('source', repository);
      const content = await cloneOf('content', contentRepository);
      const noted = notedIn(progress);
      // One stopped before it said that it pushed the source may have, also one of a version that lifted no
      // rule, so that it is unfinished until that is known.
      if (progress.planned !== null && !progress.has('source') && progress.lifting === null) await progress.keep({ lifting: { rule: null } });
      if (progress.lifting !== null) await settle({ git: source.git, progress, rule, noted, sleep });
      if (!progress.has('source')) {
        // Who pushed each commit, as the feed recorded it, read with the source as it was.
        const pushedBy = async (commits) => {
          const events = await eventsAfter(0, (page) => api('GET', `/repos/${repository}/activities/feeds?limit=${PAGE}&page=${page}`, { read: (answer) => answer.json() }));
          const known = {};
          const commitsOf = async (after, before) => {
            try {
              return (await source.git(['rev-list', after, ...(before ? [`^${before}`] : [])])).toString('utf8').split('\n').filter(Boolean);
            } catch {
              return [];
            }
          };
          await addPushers(known, events, commitsOf, ({ act_user: account, created }) => ({ login: account.login, name: accountName(account), at: created }));
          return Object.fromEntries(commits.filter((commit) => Object.hasOwn(known, commit)).map((commit) => [commit, known[commit]]));
        };
        const given = { source, content, by: request.by, at: request.at, pushedBy, sleep, noted, rule };
        if (passage === null) await purgeEntry({ ...given, entry: request, again });
        else await purgePassage({ ...given, passage, again });
      } else if (!progress.has('content')) {
        const { before, after } = progress.planned;
        await pushContent({ content, before: before.content, after: after.content, sleep });
        await progress.did('content');
      }
      const { before, after, first = { source: [], content: [] }, dropped, outcome } = progress.planned;

      // What went, let go by Forgejo: the commits that are no more, of both repositories, by the
      // heads that were, the first saves that held it and those that held nothing else, and the LFS
      // objects no commit of either names now. Where something beside `main` holds it still, Forgejo is
      // asked to let go of the rest, and not whether it has.
      const takesObjects = outcome.sourceObjects?.length > 0 || outcome.contentObjects?.length > 0;
      if (!progress.has('collected') && outcome.elsewhere?.length > 0) {
        for (const name of ['git_gc_repos', ...(takesObjects ? ['gc_lfs'] : [])]) await patiently(() => task(name), sleep);
        await progress.did('collected');
      }
      if (!progress.has('collected')) {
        const goneOf = (of, commits) => [...new Set(commits)].slice(0, MOST_LOOKED_AT).map((commit) => [of, commit]);
        const gone = [
          ...goneOf(repository, [...(after.source !== before.source ? [before.source] : []), ...first.source, ...dropped]),
          ...(after.content !== null && after.content !== before.content ? goneOf(contentRepository, [before.content, ...first.content]) : []),
        ];
        await until('git_gc_repos', () => filter(gone, ([of, commit]) => holds(of, commit)));
        if (takesObjects) {
          await until('gc_lfs', async () => [
            ...await filter(outcome.sourceObjects ?? [], holdsObject(repository)),
            ...await filter(outcome.contentObjects ?? [], holdsObject(contentRepository)),
          ]);
        }
        await progress.did('collected');
      }
      if (!progress.has('archives')) {
        await patiently(() => task('delete_repo_archives'), sleep);
        await progress.did('archives');
      }
      if (!progress.has('log')) {
        if (passage === null) control?.scrubLog((line) => (outcome.paths ?? []).some((path) => line.includes(path)));
        else control?.scrubLog(passageMatcher(passage).holds);
        await progress.did('log');
      }
      done = true;
      return { ...outcome, renamed: progress.planned.renamed ?? {} };
    } finally {
      if (done || !progress.unfinished) rmSync(folder, { recursive: true, force: true });
    }
  };
}

// Takes away what purges and searches that ended, or were given up on, left in `work`, but for the clones
// of the purge `id`, which goes on, or none where it is null.
export const clonesLeft = (work) => (id) => {
  if (!existsSync(work)) return;
  for (const name of readdirSync(work)) if (name !== id) rmSync(join(work, name), { recursive: true, force: true });
};

// How long after an update has let go of the builds the rule of `main` is made in a site an earlier
// version ran. That version may be brought back meanwhile by an update that knew of no claim, which
// looks whether the site answers for three minutes, and could make no purge with the rule there.
const RULED_AFTER = 10 * 60_000;

// What the purge's program sees to between purges, `progress` being what progressOf() gives of a purge
// under way, or null. One that was lifting the rule of `main` as it was stopped, or gave up on a Forgejo that
// did not answer, has the rule put back and what it left put right, each asked for once, so that it
// throws where Forgejo does not answer, to be called again. And where no rule of `main` stands, as in a
// site an earlier version ran, it is made, once no update has claimed the builds for ten minutes, all of
// them after this version, `version`, has built the site: so an update has passed, and the version before
// it is not brought back (ADR 0013). Then it looks no more until the program starts again, since only
// whoever runs the server can take the rule away. `control`: as build/record.js gives it; the other options
// are forgejoPurge()'s.
export function mainKept({ forgejo, repository, token, work, holds = null, control, version = coreVersion(), user = INSTANCE_ACCOUNT, get = fetch, sleep = wait, now = Date.now, warn = console.error, askWithin = ASK_WITHIN }) {
  const rule = ruleOf({ forgejo, repository, token, holds, get, sleep, now, warn, askWithin });
  let stands = false;
  let passed = null;
  return async (progress) => {
    if (progress?.lifting) {
      const folder = join(work, progress.request.id);
      const at = cloneIn(folder, 'source');
      const git = existsSync(at) ? gitRunner(at, gitEnvironment({ user, token, home: join(folder, 'home'), to: forgejo, settings: UNTIDIED })) : null;
      clearLocks(at);
      return settle({ git, progress, rule, noted: notedIn(progress), sleep, once: true });
    }
    if (stands) return;
    if (control.isUpdating() || !control.builtBy(version)) {
      passed = null;
      return;
    }
    passed ??= now();
    if (now() - passed < RULED_AFTER) return;
    await rule.keep();
    stands = true;
  };
}

// The search for a passage in the site's Forgejo (ADR 0078): the source cloned anew, by the
// instance's account, and every file and revision that holds the passage found in it
// (passage.js), with the files of the content repository's head that hold it, `published`; and where
// neither does, those whose old versions still do, `publishedBefore`, as a purge that did not reach
// the content repository leaves them, whose whole history it reads only then, since the source shows
// them otherwise. `elsewhere` names what beside `main` holds it, in either repository (others.js), and
// keeps it from being purged. Nothing of the clones stays. `forgejo`, `repository`, `token` and `work` as
// forgejoPurge() takes them.
export function forgejoSearch({ forgejo, repository, token, work, user = INSTANCE_ACCOUNT, askWithin = ASK_WITHIN }) {
  return async (request) => {
    if (!isPurgeId(request.id)) throw new Error('the search has no name the program takes');
    const folder = join(work, `search-${request.id}`);
    rmSync(folder, { recursive: true, force: true });
    const home = join(folder, 'home');
    mkdirSync(home, { recursive: true });
    const environment = gitEnvironment({ user, token, home, to: forgejo });
    // `main` of a repository, its newest commit alone, or, by default, every one.
    const fetchMain = (git, depth = EVERY_COMMIT, ref = '+refs/heads/main:refs/heads/main') => git(['fetch', '--quiet', '--no-tags', `--depth=${depth}`, 'origin', ref], { within: SEARCHED_WITHIN });
    // What beside `main` holds the passage, which is fetched only where there is any.
    const besideIn = async (git, name) => {
      if (git === null || !await hasOthers(git, { within: askWithin })) return [];
      await fetchMain(git, EVERY_COMMIT, EVERY_REF);
      return passageBeside(git, name, request.passage);
    };
    const fetched = async (name, of, depth) => {
      const git = gitRunner(join(folder, name), environment);
      mkdirSync(join(folder, name));
      await git(['init', '--quiet', '--bare', '--initial-branch=main']);
      const at = `${forgejo}/${of}.git`;
      await git(['remote', 'add', 'origin', at]);
      // A content repository no build has written yet publishes nothing.
      if (await originHead(git, 'main') === null) return null;
      await fetchMain(git, depth);
      return git;
    };
    try {
      const source = await fetched('source.git', repository);
      const found = await findPassage({ git: source, passage: request.passage });
      const content = await fetched('content.git', `${repository.split('/')[0]}/content`, 1);
      const published = content === null ? [] : await headHolding(content, request.passage);
      const elsewhere = [...await besideIn(source, 'source'), ...await besideIn(content, 'content')];
      if (found.counted.files > 0 || found.counted.messages > 0 || published.length > 0) return { ...found, published, elsewhere };
      if (content === null) return { ...found, published, publishedBefore: { paths: [], count: 0 }, elsewhere };
      await fetchMain(content);
      return { ...found, published, publishedBefore: await publishedBefore(content, request.passage), elsewhere };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
}
