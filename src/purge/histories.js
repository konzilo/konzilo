// What every purge does to the source and content repositories' histories (ADR 0078), whatever it
// takes from them, a deleted entry (entry.js) or a passage (passage.js): both rewritten by the
// rules it is handed (rewrite.js), the content repository's commits naming the source commit they
// publish by its new identity, the record of purges (record.js) noting the purge, who and when,
// and the push that brought each save it gave a new identity, as it was; and both pushed with a
// lease on what was read, so that a save that came meanwhile turns the push away and the purge
// starts again from what is there now, and nothing of that save is lost. The source is pushed
// first, with the record; what each push is to be is said before it, and each push once it is
// made, so that a purge stopped after the first is finished from where it was (pushContent()).
// Where Forgejo does not answer before the first, nothing is changed, and the purge ends as not made.
//
// It works on two clones it is handed, each a bare repository whose `origin` is Forgejo's.

import { IDENTITY } from '../build/repositories.js';
import { POST_IDS_FILE } from '../format/write.js';
import { MAIN } from '../source-branches.js';
import { NO_RULE, originHead, OtherRule, patiently, pushSource } from './lifted.js';
import { EVERY_REF, othersReaching } from './others.js';
import { PURGES_BRANCH, PURGES_FILE, purgeRecord, recordFile } from './record.js';
import { rewriteHistory } from './rewrite.js';

export const BRANCH = MAIN;
// A save that comes while a purge runs makes it start again, this many times at most.
const TRIES = 4;
// Blobs are read this many at a time.
const BATCH = 500;
// How long Forgejo is given to hand over a repository, and to take the content repository, whose files
// are many.
const HANDED_WITHIN = 30 * 60_000;

// Why a purge is not made: `not-deleted`, the entry is in the source as it stands; `not-found`,
// no commit of either history holds what is to go; `current`, a passage is in the current version of
// the files `paths` names; `protected`, a rule in Forgejo that whoever runs the server has made, which
// `why` names, lets nobody change the history; and `elsewhere`, what `paths` names beside `main`, as
// others.js does, would hold it still.
export class PurgeRefusal extends Error {
  constructor(reason, { paths = null, why = null } = {}) {
    super(`the purge is refused: ${reason}${why === null ? '' : `, since ${why}`}`);
    this.reason = reason;
    if (paths) this.paths = paths;
  }
}

// The bytes of each object named, by its identity, read by `cat-file --batch` a share at a time.
export async function blobsOf(git, shas) {
  const found = new Map();
  for (let from = 0; from < shas.length; from += BATCH) {
    const out = await git(['cat-file', '--batch'], { input: `${shas.slice(from, from + BATCH).join('\n')}\n` });
    let at = 0;
    while (at < out.length) {
      const end = out.indexOf(10, at);
      const [sha, kind, size] = out.subarray(at, end).toString('utf8').split(' ');
      at = end + 1;
      if (kind === 'missing') continue;
      found.set(sha, out.subarray(at, at + Number(size)));
      at += Number(size) + 1;
    }
  }
  return found;
}

// What Git wrote, as text, by `git` as gitRunner() gives it.
export const gitText = async (git, args, options) => (await git(args, options)).toString('utf8');
// No tag comes with the branches, since Git would read one before a branch of the same name; every ref
// comes below a name of its own besides (others.js).
const fetchAll = (git) => git(['fetch', '--quiet', '--force', '--prune', '--no-tags', 'origin', '+refs/heads/*:refs/heads/*', EVERY_REF], { within: HANDED_WITHIN });
const headOf = async (git, ref) => {
  try {
    return (await gitText(git, ['rev-parse', '--verify', '--quiet', `refs/heads/${ref}`])).trim();
  } catch {
    return null;
  }
};
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// The source commit a content commit publishes, by its message, among `commits`, or null.
const publishedIn = (commits) => (message) => {
  const prefix = /^Publish ([0-9a-f]{12})\b/.exec(message)?.[1];
  return prefix === undefined ? null : commits.find((commit) => commit.startsWith(prefix)) ?? null;
};

// The content's ledger, `bytes`, with each commit no one was named for of a document library entry,
// its `unnamed`, by which a build may still learn whose the entry is (intake/source-accounts.js), by
// its new identity, and without one that went: its new text, or null where none changes. `renamed`:
// each source commit whose identity changed, by its new one, or null where it went.
function unnamedCarriedOver(bytes, renamed) {
  let ledger;
  try {
    ledger = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    return null;
  }
  const changes = (commit) => Object.hasOwn(renamed, commit);
  const moved = Object.entries(ledger?.entries ?? {}).filter(([, entry]) => Array.isArray(entry?.unnamed) && entry.unnamed.some(changes));
  if (moved.length === 0) return null;
  for (const [id, { unnamed, ...entry }] of moved) {
    const now = unnamed.map((commit) => (changes(commit) ? renamed[commit] : commit)).filter((commit) => commit !== null);
    ledger.entries[id] = { ...entry, ...(now.length > 0 ? { unnamed: now } : {}) };
  }
  return `${JSON.stringify(ledger, null, 2)}\n`;
}

// Each commit of `main`, newest first, with its parents.
const linesOfMain = async (git) => (await gitText(git, ['rev-list', '--parents', BRANCH])).split('\n').filter(Boolean).map((line) => line.split(' '));
// Of the commits whose identity a rewrite changed, `changed`, a set, those none of whose parents' did: the
// first to hold what went, which whatever reaches any of them reaches too.
const firstOf = (lines, changed) => lines.filter(([commit, ...parents]) => changed.has(commit) && !parents.some((parent) => changed.has(parent))).map(([commit]) => commit);

// One attempt, from what the clones hold: the rewrites made in the clones, and what the pushes
// need.
async function attempt({ source, content, by, at, pushedBy, plan, again }) {
  const before = { source: await headOf(source.git, BRANCH), content: await headOf(content.git, BRANCH), record: await headOf(source.git, PURGES_BRANCH) };
  const planned = await plan({ before });
  const record = purgeRecord(before.record === null ? null : (await source.git(['show', `${before.record}:${PURGES_FILE}`]).catch(() => null))?.toString('utf8'));
  const oldLines = await linesOfMain(source.git);
  const oldCommits = oldLines.map(([commit]) => commit);
  const pushes = await pushedBy(oldCommits.filter((commit) => !Object.hasOwn(record.pushes, commit)));

  const rewritten = await rewriteHistory({ git: source.git, branch: BRANCH, ...planned.source });
  const newCommits = new Set((await gitText(source.git, ['rev-list', BRANCH])).split('\n').filter(Boolean));
  const shortly = new Map(oldCommits.map((commit) => [commit.slice(0, 12), rewritten.renamed.get(commit)?.slice(0, 12) ?? null]));

  // Who pushed each save as it was, by its new identity; a save that kept its own keeps what the
  // record held of it.
  // And each save whose identity changed, by its new one, or null where it went, for the service,
  // which carries over what it kept of each (ADR 0074).
  const carried = {};
  const renamed = {};
  for (const commit of oldCommits) {
    const now = rewritten.renamed.get(commit);
    const went = rewritten.gone.has(commit) || now === null || now === undefined || !newCommits.has(now);
    if (now !== commit) renamed[commit] = went ? null : now;
    if (went) continue;
    const pusher = Object.hasOwn(record.pushes, commit) ? record.pushes[commit] : pushes[commit] ?? null;
    if (now !== commit || Object.hasOwn(record.pushes, commit)) carried[now] = pusher;
  }
  const noted = { purges: [...record.purges, { at, by: { login: by.login, name: by.name ?? by.login } }], pushes: carried };
  const blob = (await gitText(source.git, ['hash-object', '-w', '--stdin'], { input: recordFile(noted) })).trim();
  const tree = (await gitText(source.git, ['mktree'], { input: `100644 blob ${blob}\t${PURGES_FILE}\n` })).trim();
  const noteCommit = (await gitText(source.git, [...IDENTITY, 'commit-tree', tree, ...(before.record ? ['-p', before.record] : []), '-m', `Purge by ${by.login}`])).trim();

  // The content repository, by its own rules, each commit naming the source commit it publishes
  // by its new identity, and its ledger those of the entries no one was named for.
  let contentHead = null;
  let contentLines = [];
  let contentChanged = new Set();
  if (before.content !== null) {
    contentLines = await linesOfMain(content.git);
    const rules = planned.content({ published: publishedIn(oldCommits) });
    const done = await rewriteHistory({
      git: content.git,
      branch: BRANCH,
      ...rules,
      reads: (path, blob) => path === POST_IDS_FILE || (rules.reads?.(path, blob) ?? true),
      change: async (path, bytes) => {
        const made = await rules.change(path, bytes);
        return path === POST_IDS_FILE ? unnamedCarriedOver(made ?? bytes, renamed) ?? made : made;
      },
      message: async (said) => {
        const named = said.replace(/^Publish ([0-9a-f]{12})\b/, (whole, prefix) => (shortly.get(prefix) ? `Publish ${shortly.get(prefix)}` : whole));
        const made = rules.message ? await rules.message(named) : null;
        return made ?? (named === said ? null : named);
      },
    });
    contentHead = done.head;
    contentChanged = new Set([...done.renamed].filter(([commit, now]) => commit !== now).map(([commit]) => commit));
  }
  // What would hold it still, beside `main`, or holds it alone.
  const sourceChanged = new Set(Object.keys(renamed));
  const elsewhere = [...new Set([
    ...planned.elsewhere ?? [],
    ...await othersReaching(source.git, 'source', sourceChanged),
    ...await othersReaching(content.git, 'content', contentChanged),
  ])].sort();
  if (elsewhere.length > 0 && !again) throw new PurgeRefusal('elsewhere', { paths: elsewhere, why: `${elsewhere.join(', ')} would hold it still, beside main, which whoever runs the server takes away (compose/README.md, "What keeps a purge from being made")` });
  if (rewritten.head === before.source && (contentHead === null || contentHead === before.content)) throw new PurgeRefusal('not-found');
  const outcome = { ...await planned.outcome(), ...(elsewhere.length > 0 ? { elsewhere } : {}) };
  const first = { source: firstOf(oldLines, sourceChanged), content: firstOf(contentLines, contentChanged) };
  return { before, source: rewritten, contentHead, noteCommit, record: noted, renamed, planned, outcome, first };
}

// Pushes the content repository's history as a purge rewrote it, `after`, over `before`, as it read
// it, with a lease on it, again where a push fails, for half a minute in all, after a wait twice as long
// each time, by `sleep(ms)`: the push of a purge that runs, and of one finished after it stopped, whose
// clone holds `after` still. One that a run before made already is done. Throws where it cannot
// be made, as where the repository stands elsewhere, which nothing but a build writes, and builds
// are held back until the purge is done.
export async function pushContent({ content, before, after, sleep = wait }) {
  if (after === null || after === before) return;
  await patiently(async () => {
    const stands = await originHead(content.git, BRANCH);
    if (stands === after) return;
    if (stands !== before) throw new Error(`the content repository stands at ${stands}, not where the purge read it`);
    await content.git(['push', '--quiet', 'origin', `--force-with-lease=refs/heads/${BRANCH}:${before}`, `${after}:refs/heads/${BRANCH}`], { within: HANDED_WITHIN });
  }, sleep);
}

// Purges what `plan` says from both repositories' histories, as `by`, { login, name }, at `at`.
// `source` and `content`: { git }, each a bare clone whose `origin` is the repository.
// `pushedBy(commits)`: who pushed each commit as Forgejo's feed has it, { [sha]: { login, name, at
// } }, a commit it has none of left out. `plan({ before })`, asked again at each attempt, with the
// heads the attempt read: { source, content, outcome }, `source` the rules the source's history is
// rewritten by, as rewriteHistory() takes them, `content({ published })` those of the content
// repository's, `published(message)` giving the source commit a content commit's message says it
// publishes, as it was, and `outcome()` what the purge gives once done beside the histories, as
// JSON, asked once both histories are rewritten in the clones, before they are pushed, and
// `elsewhere`, where it finds any, what beside `main` holds what is to go, as others.js names it, beside
// what reaches a commit that changed. `again`: whether the purge is made though something does, as at a
// restore, before anybody can take that away: `outcome` then names it, `elsewhere`.
// `noted(step, more)`: called with `planned` before the source is pushed, `more` { before, after,
// first, dropped, renamed, outcome }, the heads each branch had and is to have, `before` and `after`, {
// source, content, record }, the first commits of each history that changed, `first`, { source, content },
// the source commits that held nothing but what went, `dropped`, and
// each source commit whose identity changed, by its new one, or null where it went, `renamed`; with
// `lifting`, `source` and `settled` as pushSource() calls it (lifted.js), and with `content` once the
// content is pushed. The content repository is read as the source is, and a purge that cannot read it is
// not made: the seed makes it, so that it is there, though it holds nothing before the first build.
// `rule`: what lifts Forgejo's rule of `main` for the push, as ruleOfMain() gives it, or none where the
// repository has no such rule. A push given up on that Forgejo makes later still, which the record's
// branch tells at the next attempt, is gone on from. Gives { source: {
// before, after, renamed, gone, dropped }, content: { before, after }, record, outcome }, `gone`
// the source commits that are no more, and `dropped` those of them that held nothing else.
// Throws a PurgeRefusal where nothing is to be purged, or where `plan` throws one.
export async function purgeHistories({ source, content, by, at, pushedBy, plan, tries = TRIES, sleep = wait, noted = async () => {}, rule = NO_RULE, again = false }) {
  const earlier = [];
  for (let tried = 1; ; tried += 1) {
    await fetchAll(source.git);
    await fetchAll(content.git);
    const record = await headOf(source.git, PURGES_BRANCH);
    const late = earlier.find(({ noteCommit }) => noteCommit === record);
    const made = late ?? await attempt({ source, content, by, at, pushedBy, plan, again });
    earlier.push(made);
    const { before } = made;
    const after = { source: made.source.head, content: made.contentHead, record: made.noteCommit };
    await noted('planned', {
      before,
      after,
      first: made.first,
      dropped: [...made.source.gone],
      renamed: made.renamed,
      outcome: made.outcome,
    });
    if (late) {
      await noted('source');
    } else {
      const { pushed, failure } = await pushSource({ git: source.git, before, after, rule, noted, sleep });
      if (!pushed) {
        if (failure instanceof OtherRule) throw new PurgeRefusal('protected', { why: failure.message });
        if (tried >= tries) throw failure ?? new Error('a save came first each time the purge was to be pushed');
        continue;
      }
    }
    await pushContent({ content, before: before.content, after: made.contentHead, sleep });
    await noted('content');
    return {
      source: { before: before.source, after: made.source.head, renamed: made.source.renamed, gone: [...made.source.renamed.keys()].filter((commit) => made.source.renamed.get(commit) !== commit), dropped: [...made.source.gone] },
      content: { before: before.content, after: made.contentHead },
      record: made.record,
      outcome: made.outcome,
    };
  }
}
