// A purge in the site's Forgejo (ADR 0078), by the instance's account, which alone may rewrite the
// source repository's history, write the record of purges and have Forgejo let go of what no ref
// reaches any more (ADR 0007): both repositories cloned anew, rewritten and pushed, without a
// deleted entry (entry.js) or a passage (passage.js); then Forgejo's own collection of what is
// unreachable, until no commit that is gone answers, and of the LFS objects no commit names, of
// both repositories, until none that went answers; the archives Forgejo keeps of a repository's files, which may hold what
// went, removed; and the build log without what went. Each step is recorded once it is taken, from
// before the first push on, and a purge stopped or broken after that push is finished, when it is
// run again, from the first step it had not taken, its clones kept until then. And the search for
// a passage an Admin is shown before its purge, in the source cloned anew. Nothing of the clones
// stays once a purge is done, or refused, or broken before its first push.

import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { addPushers, eventsAfter } from '../build/pushers.js';
import { accountName, gitEnvironment, INSTANCE_ACCOUNT } from '../forgejo.js';
import { isPurgeId } from './control.js';
import { purgeEntry } from './entry.js';
import { pushContent, pushedAlready } from './histories.js';
import { bringBack, ruleOfMain } from './lifted.js';
import { findPassage, headHolding, passageMatcher, purgePassage } from './passage.js';
import { gitRunner } from './rewrite.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

const PAGE = 50;
// How long Forgejo is given to let go of what a purge made unreachable, and how often it is asked
// again. An LFS object is let go only a minute after it came, which compose.yaml sets, so that an
// upload whose commit is on its way is never taken.
const LET_GO_WITHIN = 5 * 60_000;
const ASK_AGAIN = 15_000;
const LOOK = 2000;
// Of the commits that went, Forgejo is asked about this many at most each time.
const MOST_LOOKED_AT = 20;

// Where a purge keeps its clone of `source` or `content`, in its own folder.
const cloneIn = (folder, name) => join(folder, `${name}.git`);

// Forgejo's rule of the source's `main`, as lifted.js lifts it and puts it back, by its API.
const ruleOf = ({ forgejo, repository, token, holds, get, sleep, warn }) => ruleOfMain({
  repository,
  holds,
  sleep,
  warn,
  async call(method, path, body) {
    const answer = await get(`${forgejo}/api/v1${path}`, { method, headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await answer.text();
    return { status: answer.status, body: text === '' ? null : JSON.parse(text) };
  },
});

// `forgejo`: its peer address. `repository`: the source's, `<organisation>/source`. `token`: the
// instance's account's, which may write every repository and run Forgejo's own tasks. `work`: a
// folder of the program's own. `control`: as build/record.js gives it, whose build log loses each
// line that names what went. `holds`: the folder it holds what people save in, `backup-control`, as
// it lifts the rule of `main` (hold.js), or null where the site is not open. `again`: whether each
// purge is made again in a site restored from a backup made before it (ADR 0099), from the current
// versions too.
export function forgejoPurge({ forgejo, repository, token, work, holds: heldIn = null, control = null, again = false, user = INSTANCE_ACCOUNT, get = fetch, sleep = wait, now = Date.now, warn = console.error }) {
  const organisation = repository.split('/')[0];
  const contentRepository = `${organisation}/content`;
  const rule = ruleOf({ forgejo, repository, token, holds: heldIn, get, sleep, warn });
  const api = async (method, path, { allow = [] } = {}) => {
    const answer = await get(`${forgejo}/api/v1${path}`, { method, headers: { authorization: `token ${token}` } });
    if (!answer.ok && !allow.includes(answer.status)) throw new Error(`Forgejo answered ${answer.status} to ${method} ${path.split('?')[0]}`);
    return answer;
  };
  const task = (name) => api('POST', `/admin/cron/${name}`);
  // Whether Forgejo still holds a commit.
  const holds = async (of, commit) => {
    const answer = await api('GET', `/repos/${of}/git/commits/${commit}?stat=false&verification=false&files=false`, { allow: [404, 422] });
    await answer.arrayBuffer();
    return answer.ok;
  };
  // Whether Forgejo still holds an LFS object, { oid, size }, in the repository `of`, as its batch
  // API says to whoever may read it: an object it does not hold is answered with an error of 404.
  const holdsObject = (of) => async ({ oid, size }) => {
    const answer = await get(`${forgejo}/${of}.git/info/lfs/objects/batch`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`, accept: 'application/vnd.git-lfs+json', 'content-type': 'application/vnd.git-lfs+json' },
      body: JSON.stringify({ operation: 'download', transfers: ['basic'], objects: [{ oid, size }] }),
    });
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} about an LFS object`);
    const [object] = (await answer.json()).objects ?? [];
    return object?.error?.code !== 404;
  };
  // Runs a task of Forgejo's own until `left()` gives nothing, asking it again now and then, as
  // it runs in the background and a call while it runs is let go.
  const until = async (name, left) => {
    const deadline = now() + LET_GO_WITHIN;
    let asked = -Infinity;
    for (;;) {
      if ((await left()).length === 0) return;
      if (now() > deadline) throw new Error(`Forgejo's ${name} left what the purge took`);
      if (now() - asked >= ASK_AGAIN) {
        await task(name);
        asked = now();
      }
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
    const environment = gitEnvironment({ user, token, home, to: forgejo });
    const cloneOf = async (name, of) => {
      const at = cloneIn(folder, name);
      const git = gitRunner(at, environment);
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
      if (progress.lifting) {
        await settle({ git: source.git, planned: progress.planned, rule });
        await progress.keep({ lifting: false });
      }
      if (!progress.has('source') && await pushedAlready(source, progress.planned)) await progress.did('source');
      if (!progress.has('source')) {
        // Who pushed each commit, as the feed recorded it, read with the source as it was.
        const pushedBy = async (commits) => {
          const events = await eventsAfter(0, async (page) => (await api('GET', `/repos/${repository}/activities/feeds?limit=${PAGE}&page=${page}`)).json());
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
        const noted = (step, more) => {
          if (step === 'lifting' || step === 'settled') return progress.keep({ lifting: step === 'lifting' });
          return progress.did(step, step === 'planned' ? { planned: more } : {});
        };
        const given = { source, content, by: request.by, at: request.at, pushedBy, sleep, noted, rule };
        if (passage === null) await purgeEntry({ ...given, entry: request, again });
        else await purgePassage({ ...given, passage, again });
      } else if (!progress.has('content')) {
        const { before, after } = progress.planned;
        await pushContent({ content, before: before.content, after: after.content, sleep });
        await progress.did('content');
      }
      const { before, after, dropped, outcome } = progress.planned;

      // What went, let go by Forgejo: the commits that are no more, of both repositories, by the
      // heads that were and the saves that held nothing else, and the LFS objects no commit of
      // either names now.
      if (!progress.has('collected')) {
        const gone = [
          ...[...new Set([...(after.source !== before.source ? [before.source] : []), ...dropped])].slice(0, MOST_LOOKED_AT).map((commit) => [repository, commit]),
          ...(after.content !== null && after.content !== before.content ? [[contentRepository, before.content]] : []),
        ];
        await until('git_gc_repos', () => filter(gone, ([of, commit]) => holds(of, commit)));
        if (outcome.sourceObjects?.length > 0 || outcome.contentObjects?.length > 0) {
          await until('gc_lfs', async () => [
            ...await filter(outcome.sourceObjects ?? [], holdsObject(repository)),
            ...await filter(outcome.contentObjects ?? [], holdsObject(contentRepository)),
          ]);
        }
        await progress.did('collected');
      }
      if (!progress.has('archives')) {
        await task('delete_repo_archives');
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
      if (done || !progress.has('source')) rmSync(folder, { recursive: true, force: true });
    }
  };
}

// Puts right what a program stopped while it had the rule of `main` lifted left, `planned` what its
// purge was to push: the rule put back, and `main` brought back to where the purge had put it, or, where
// it had not pushed, to where it read it, if something was pushed over it by force meanwhile.
async function settle({ git, planned, rule }) {
  await rule.keep();
  const commit = await pushedAlready({ git }, planned) ? planned.after.source : planned.before.source;
  await rule.lifted((open) => bringBack({ git, commit, open }));
}

// What the purge's program does as it starts, before anything else, `progress` being what
// control.js keeps of a purge under way, or null: whatever became of the program before it, the rule of
// `main` is there, and what a purge stopped while it was lifted left is put right. It waits for a
// Forgejo that does not answer yet, as where the machine has just started. The options are
// forgejoPurge()'s.
export function mendAfterStop({ forgejo, repository, token, work, holds = null, user = INSTANCE_ACCOUNT, get = fetch, sleep = wait, warn = console.error }) {
  const rule = ruleOf({ forgejo, repository, token, holds, get, sleep, warn });
  return async (progress) => {
    await rule.keep();
    if (!progress?.lifting || !progress.planned) return false;
    const folder = join(work, progress.id);
    const at = cloneIn(folder, 'source');
    if (!existsSync(at)) return false;
    await settle({ git: gitRunner(at, gitEnvironment({ user, token, home: join(folder, 'home'), to: forgejo })), planned: progress.planned, rule });
    return true;
  };
}

// The search for a passage in the site's Forgejo (ADR 0078): the source cloned anew, by the
// instance's account, and every file and revision that holds the passage found in it
// (passage.js), with the files of the content repository's head that hold it, `published`, which
// it reads alone; nothing of the clones stays. `forgejo`, `repository`, `token` and `work` as
// forgejoPurge() takes them.
export function forgejoSearch({ forgejo, repository, token, work, user = INSTANCE_ACCOUNT }) {
  return async (request) => {
    if (!isPurgeId(request.id)) throw new Error('the search has no name the program takes');
    const folder = join(work, `search-${request.id}`);
    rmSync(folder, { recursive: true, force: true });
    const home = join(folder, 'home');
    mkdirSync(home, { recursive: true });
    const environment = gitEnvironment({ user, token, home, to: forgejo });
    const fetched = async (name, of, depth = []) => {
      const git = gitRunner(join(folder, name), environment);
      mkdirSync(join(folder, name));
      await git(['init', '--quiet', '--bare', '--initial-branch=main']);
      await git(['fetch', '--quiet', '--no-tags', ...depth, `${forgejo}/${of}.git`, '+refs/heads/main:refs/heads/main']);
      return git;
    };
    try {
      const found = await findPassage({ git: await fetched('source.git', repository), passage: request.passage });
      let content = null;
      try {
        content = await fetched('content.git', `${repository.split('/')[0]}/content`, ['--depth=1']);
      } catch {
        // A content repository no build has written yet publishes nothing.
      }
      return { ...found, published: content === null ? [] : await headHolding(content, request.passage) };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
}
