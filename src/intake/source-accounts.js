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
// - A source's account changes nothing else: a post not its source's or of a type its source does
//   not write, a dataset editors write, a term, a setting, a menu or an image. Such a change is held
//   as a Reviewer's is. A document and its entry in the document library are left to it, since the
//   files a source attaches to its posts are documents.
//
// A source taken out of the site description holds nothing: its posts are posts like any other,
// whose mark stays in their files, and its account, which stays so that the History names it, may
// still change the posts its source wrote, and nothing else: it makes no new post.

import { DATASETS_FOLDER } from '../format/datasets.js';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER } from '../format/documents.js';
import { sourceOfAccount, sourceOfPost } from '../format/source-post.js';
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

// Why the change to a post's source file is refused by who made it, or null. `post`: as the intake
// reads it, { path, key, fields, hash, type, gone }. `ledger`: the ledger before, normalised.
export function sourcePostProblem(post, { changes, ledger, site }) {
  const change = changes?.[post.path];
  if (!change) return null;
  const accepted = ledger.posts[post.key];
  if (!post.gone && post.hash === accepted?.source) return null;
  const by = sourceOfAccount(change.by);
  const marked = post.gone ? null : sourceOfPost(post.fields);
  const holder = [marked, accepted?.fromSource ?? null].find((name) => name && Object.hasOwn(site.sources, name) && name !== by);
  if (holder) return say(post.gone ? 'refusal.source-post-gone' : 'refusal.source-post', { by: change.by ?? say('about.someone'), source: sourceNamed(site, holder) });
  if (by === null) return null;
  // A post a version of which was accepted is the source's where that version was its source's,
  // whatever the change marks it as, so that an account cannot take over another's post by marking
  // it; a post never accepted, where its source is still declared and the post bears its mark, so
  // that the account of a source taken out makes no new post.
  const declared = Object.hasOwn(site.sources, by);
  const marks = post.gone || marked === by;
  const own = marks && (typeof accepted?.source === 'string' ? accepted.fromSource === by : declared);
  const writes = !declared || site.sources[by].types.includes(post.type.name);
  return own && writes ? null : say('refusal.source-account', { by: change.by, file: post.path });
}

// Why the change to a dataset's source file, at `path`, is refused by who made it, or null:
// `dataset` as the site description declares it, `change` who last changed the file.
export function sourceDatasetProblem(dataset, change, path, site) {
  if (!change) return null;
  const by = sourceOfAccount(change.by);
  if (dataset.source === null) return by === null ? null : say('refusal.source-account', { by: change.by, file: path });
  if (by === dataset.source) return null;
  return say('refusal.source-dataset', { by: change.by ?? say('about.someone'), source: sourceNamed(site, dataset.source), file: path });
}

// The declared source that holds a post the intake read, by its mark or its last accepted version's,
// or null.
export function sourceHolding(post, { ledger, site }) {
  const marked = post.gone ? null : sourceOfPost(post.fields);
  return [marked, ledger.posts[post.key]?.fromSource ?? null].find((name) => name && Object.hasOwn(site.sources, name)) ?? null;
}
