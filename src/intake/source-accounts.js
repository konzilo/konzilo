// What a data source's machine account may change, and who may change what a source wrote (ADR 0008,
// ADR 0079). Each source the site description declares pushes with an account of its own,
// `source-<name>`, which the build knows by who pushed each commit, as it knows a Reviewer:
//
// - A post made from a source, whose source file marks it as the source's, or whose last accepted
//   version did, is changed, made or deleted by that source's account alone. A change by anyone
//   else, which is not back at what was last accepted, is held, and visitors still see the version
//   the source last left.
// - A dataset whose declaration names a source is changed by that source's account alone, and one
//   changed by anyone else keeps its last file.
// - A document its source attaches to its posts: the account adds documents, and changes or
//   deletes an entry of the document library, and an original an entry names, only where the
//   entry's version last accepted was its own, which the ledger's `entries` remember. A change to
//   any other is held, and the posts that name the document are refused, naming the account.
// - A source's account changes nothing else: a post not its source's or of a type its source does
//   not write, a dataset editors write, a term, a setting, a menu or an image. Such a change is held
//   as a Reviewer's is.
//
// A source taken out of the site description holds nothing: its posts are posts like any other,
// whose mark stays in their files, and its account, which stays so that the History names it, may
// still change the posts and the documents its source wrote, and nothing else: it makes no new
// post and adds no document.

import { DATASETS_FOLDER } from '../format/datasets.js';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, entryOriginals } from '../format/documents.js';
import { sourceOfAccount, sourceOfPost } from '../format/source-post.js';
import { notTheirs } from './unconfirmed.js';
import { say } from './words.js';

// `changes` as intake() takes them, each change by a source's account given `oversteps` where its
// path is no post's, no dataset's and no document's, which no source writes; the rest are checked
// where the posts and the datasets are.
export function withSourceAccounts(changes, site) {
  if (!changes) return changes;
  const collections = new Set(Object.values(site.types).map((type) => type.collection));
  const written = (path) => {
    const folder = path.split('/')[0];
    return (collections.has(folder) && path.endsWith('.md')) || folder === DATASETS_FOLDER || folder === DOCUMENT_LIBRARY_FOLDER || folder === DOCUMENTS_FOLDER;
  };
  let marked = null;
  for (const [path, change] of Object.entries(changes)) {
    if (sourceOfAccount(change?.by) === null || written(path)) continue;
    marked ??= { ...changes };
    marked[path] = { ...change, oversteps: true };
  }
  return marked ?? changes;
}

// A change that is never meant, a Reviewer's or a source's account's beyond what its source writes,
// and so held whatever it changed (ADR 0008): the change, or null.
export const heldChange = (change) => (change?.reviewer === true || change?.oversteps === true ? change : null);

// Why a change heldChange() holds is refused, naming who made it and the file.
export const heldReason = (change, path) => (change.oversteps === true
  ? say('refusal.source-account', { by: change.by, file: path })
  : say('refusal.reviewer', { by: change.by ?? say('about.someone'), file: path }));

// A source as a refusal names it, by its label as the editor shows it.
const sourceNamed = (site, name) => ({ field: site.sources[name].label });

// Why the change to a post's source file is refused by who made it, as a refusal's details, or
// null; one whose pusher the feed has not named yet waits (unconfirmed.js). `post`: as the intake
// reads it, { path, key, fields, hash, type, gone }. `ledger`: the ledger before, normalised.
export function sourcePostProblem(post, { changes, ledger, site }) {
  const change = changes?.[post.path];
  if (!change) return null;
  const accepted = ledger.posts[post.key];
  if (!post.gone && post.hash === accepted?.source) return null;
  const by = sourceOfAccount(change.by);
  const marked = post.gone ? null : sourceOfPost(post.fields);
  const holder = [marked, accepted?.fromSource ?? null].find((name) => name && Object.hasOwn(site.sources, name) && name !== by);
  if (holder) {
    const source = sourceNamed(site, holder);
    return notTheirs(change, post.gone ? 'refusal.source-post-gone' : 'refusal.source-post', { values: { source }, from: { source } });
  }
  if (by === null) return null;
  // A post a version of which was accepted is the source's where that version was its source's,
  // whatever the change marks it as, so that an account cannot take over another's post by marking
  // it; a post never accepted, where its source is still declared and the post bears its mark, so
  // that the account of a source taken out makes no new post.
  const declared = Object.hasOwn(site.sources, by);
  const marks = post.gone || marked === by;
  const own = marks && (typeof accepted?.source === 'string' ? accepted.fromSource === by : declared);
  const writes = !declared || site.sources[by].types.includes(post.type.name);
  return own && writes ? null : { reason: say('refusal.source-account', { by: change.by, file: post.path }) };
}

// Why the change to a dataset's source file, at `path`, is refused by who made it, as
// sourcePostProblem() gives a post's, or null: `dataset` as the site description declares it,
// `change` who last changed the file.
export function sourceDatasetProblem(dataset, change, path, site) {
  if (!change) return null;
  const by = sourceOfAccount(change.by);
  if (dataset.source === null) return by === null ? null : { reason: say('refusal.source-account', { by: change.by, file: path }) };
  if (by === dataset.source) return null;
  const source = sourceNamed(site, dataset.source);
  return notTheirs(change, 'refusal.source-dataset', { values: { source, file: path }, from: { source } });
}

// The declared source that holds a post the intake read, by its mark or its last accepted version's,
// or null.
export function sourceHolding(post, { ledger, site }) {
  const marked = post.gone ? null : sourceOfPost(post.fields);
  return [marked, ledger.posts[post.key]?.fromSource ?? null].find((name) => name && Object.hasOwn(site.sources, name)) ?? null;
}

// The declared sources whose last run the site does not show, by name, in order (ADR 0079): one a
// post or a dataset of which no one is yet known to have pushed, since a run is one push, and one a
// dataset of which the source itself left as no build takes it, so that its rows are an earlier
// run's. A post refused for what it holds is one of its source's posts, and says nothing of the
// rest. `run`: the intake's, once it is over; `datasets`: what became of each, as readDatasets()
// gives them.
export function sourcesBehind(run, datasets) {
  const { changes, refused, site, source } = run;
  const unnamed = new Set(['refusal.source-post-unconfirmed', 'refusal.source-post-gone-unconfirmed']);
  const posts = source.posts.filter((post) => refused.get(post.key)?.some(({ name }) => unnamed.has(name))).map((post) => sourceHolding(post, run));
  const own = (file, writer) => typeof changes?.[file]?.by !== 'string' || sourceOfAccount(changes[file].by) === writer;
  const rows = datasets.filter(({ state }) => state === 'refused').map(({ name, file }) => ({ file, writer: site.datasets[name].source })).filter(({ file, writer }) => writer !== null && own(file, writer)).map(({ writer }) => writer);
  return [...new Set([...posts, ...rows])].sort();
}

// Whether the entry `id` of the document library is the source `by`'s to change: its version last
// accepted was its own, or, an entry the ledger does not know, which the account adds, its source
// is still declared.
function entryOwn(id, by, { ledger, site }) {
  const accepted = ledger.entries?.[id];
  return accepted ? accepted.fromSource === by : Object.hasOwn(site.sources, by);
}

// Why the change to the document library's entry `id`, at `path`, is refused by who made it, or
// null: `hash`, its file's now, null where it is gone. A file back at what was last accepted is no
// change, whoever touched it last, and one gone that the ledger never knew holds nothing.
export function sourceEntryProblem(id, path, hash, { changes, ledger, site }) {
  const change = changes?.[path];
  const by = sourceOfAccount(change?.by);
  if (by === null) return null;
  const accepted = ledger.entries?.[id];
  if (accepted ? hash === accepted.source : hash === null) return null;
  return entryOwn(id, by, { ledger, site }) ? null : say('refusal.source-account', { by: change.by, file: path });
}

// Why the change to a document's original, at `path`, is refused by who made it, or null: an
// original is a source's to change where every entry that names it is. `entries`: the document
// library's entries in the source, as readSource() gives them.
export function sourceOriginalProblem(path, { changes, ledger, site, entries }) {
  const change = changes?.[path];
  const by = sourceOfAccount(change?.by);
  if (by === null) return null;
  const name = path.slice(DOCUMENTS_FOLDER.length + 1);
  const naming = [...entries.values()].filter((entry) => entryOriginals(entry.value).includes(name));
  return naming.every((entry) => entryOwn(entry.id, by, { ledger, site })) ? null : say('refusal.source-account', { by: change.by, file: path });
}

// The ledger's `entries`: each entry of the document library by its ID, { source, fromSource },
// the hash of its file last accepted and the source whose account changed it last, where one did.
// An entry held keeps what it had, and so does one taken away by a change held; one taken away
// otherwise is forgotten. One whose last change, or deletion, no one is known to have made keeps
// what it had too, or stays unknown, though the change goes live: whose it is waits until Forgejo's
// feed names who pushed it, so that a document a source added is the source's however late the feed
// is, and an Editor's stays an Editor's (ADR 0008).
export function entriesLedger({ source, ledger, changes, site }) {
  const before = ledger.entries ?? {};
  const entries = {};
  const pathOf = (id) => `${DOCUMENT_LIBRARY_FOLDER}/${id}.json`;
  const unnamed = (path) => Boolean(changes?.[path]) && typeof changes[path].by !== 'string';
  for (const [id, entry] of Object.entries(before)) {
    if (source.documents.has(id)) continue;
    if (heldChange(changes?.[pathOf(id)]) || unnamed(pathOf(id)) || sourceEntryProblem(id, pathOf(id), null, { changes, ledger, site })) entries[id] = entry;
  }
  for (const entry of source.documents.values()) {
    const previous = before[entry.id];
    if (entry.held || (unnamed(entry.path) && entry.hash !== previous?.source)) {
      if (previous) entries[entry.id] = previous;
      continue;
    }
    const fromSource = previous && entry.hash === previous.source ? previous.fromSource : sourceOfAccount(changes?.[entry.path]?.by);
    entries[entry.id] = { source: entry.hash, ...(fromSource ? { fromSource } : {}) };
  }
  return entries;
}
