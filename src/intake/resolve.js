// What a reference by ID leads to now: the one place that says whether the site shows a
// post, and where. Links, menus and settings all resolve through it, so that none can
// lead elsewhere than the others. A link in body text may lead to a document of the
// document library as well, which it names as a field does, so that a published post's
// link publishes it (ADR 0035).

import { referenceParts } from '../format/internal-link.js';
import { entryDocument, nameDocument } from './documents.js';
import { nameIn, termPageKey } from './terms.js';
import { say } from './words.js';

// The page a post has now: where it is live this build, or, for a refused post that
// keeps its file, where that file answers, under the title it was published with.
export function pageOf(post, run) {
  const live = run.live?.get(post.key);
  if (live) return post.type.address === null ? null : { address: live.address, title: post.title };
  if (run.refused.has(post.key) && !post.keepsNothing && !post.notFound) {
    const previous = run.ledger.posts[post.key];
    if (previous?.path && previous.address) return { address: previous.address, title: previous.title };
  }
  return null;
}

// What a reference by ID leads to now: { address, title }, or { none: <words> } for a
// target with no page now, or { reason } for what no page can show. `language` is the
// language of what refers; a reference may name another, `<tag>/<id>`. A post is looked
// for in that language, then in each of the site's. An entry of the document library, or
// one the ledger knows a document of that is gone from it, is { document: <ID> } where
// `documents` says the reference may lead to one, as a link in body text may, else what
// no page can show: a menu entry and a setting name no document.
export function leadsTo(run, reference, language, { documents = false } = {}) {
  const { tag, id } = referenceParts(reference);
  if (run.source.documents.has(id) || Object.hasOwn(run.ledger.documents ?? {}, id)) {
    return documents ? { document: id } : { reason: say('refusal.reference-document', { id }) };
  }
  const posts = run.postsById.get(id);
  if (posts) {
    const [any] = posts;
    if (any.type.address === null) return { reason: say('refusal.reference-no-address', { title: any.title ?? id, plural: { label: any.type.plural } }) };
    const wanted = tag ?? language?.tag ?? null;
    const own = posts.find((post) => post.tag === wanted);
    const candidates = own ? [own] : tag ? [] : posts;
    for (const post of candidates) {
      const page = pageOf(post, run);
      if (page) return { ...page, otherLanguage: post.tag !== language?.tag ? post : null };
    }
    return { none: (own ?? any).title ?? id };
  }
  const term = run.termsById.get(id);
  if (term) {
    if (term.taxonomy.address === null) return { reason: say('refusal.reference-term', { term: term.label, plural: { label: term.taxonomy.plural } }) };
    // In the language asked for, a term's page there; else its text, as a term's without a page.
    const wanted = run.several ? tag ?? language?.tag ?? null : null;
    const page = run.termPages?.get(termPageKey(term.key, wanted));
    return page ? { address: page.address, title: nameIn(term, wanted) } : { none: nameIn(term, wanted) || term.label };
  }
  return { none: null };
}

// What an insert setting chooses now, `reference` the ID it holds and `type` the type without an
// address it chooses among, in `language`: { file, title }, the content file of the post as
// published, its translation in that language where it has one, else any other, with
// `otherLanguage`; { none: <title or ID> } for a post that is not published now, or gone;
// { otherType: <title> } for a post of another type, or a term, as when the setting's type has
// changed since it was chosen; or { reason } for a document. A refused post that keeps the file
// it was last published with is chosen there, as a link leads to its kept page, while that file
// is in its type's collection; a file kept from before the collection was renamed is not.
export function insertOf(run, reference, language, type) {
  const { tag, id } = referenceParts(reference);
  const posts = run.postsById.get(id);
  if (!posts) {
    const term = run.termsById.get(id);
    const named = run.source.documents.has(id) || Object.hasOwn(run.ledger.documents ?? {}, id);
    if (named) return { reason: say('refusal.reference-document', { id }) };
    if (term) return { otherType: term.label };
    return { none: id };
  }
  const [any] = posts;
  if (any.type !== type) return { otherType: any.title ?? id };
  const wanted = tag ?? language?.tag ?? null;
  const own = posts.find((post) => post.tag === wanted);
  for (const post of own ? [own] : tag ? [] : posts) {
    const live = run.live?.get(post.key);
    if (live) return { file: live.file, title: post.title, otherLanguage: post.tag !== (language?.tag ?? null) };
    const previous = run.refused.has(post.key) && !post.keepsNothing ? run.ledger.posts[post.key] : null;
    if (previous?.path?.startsWith(`${type.collection}/`)) return { file: previous.path, title: previous.title, otherLanguage: post.tag !== (language?.tag ?? null) };
  }
  return { none: (own ?? any).title ?? id };
}

// Where a link in a post's body text leads: { href, warning? }, { text: true, warning } where the
// site shows its text alone, or { reason }. A link to a document leads to its address, with no
// fragment, as a PDF's own fragments are no anchors of the site's, and the post names the
// document, as a field of kind `document` does (documents.js).
export function linkTarget(run, post, reference, fragment) {
  const target = leadsTo(run, reference, post.language, { documents: true });
  if (target.reason) return { reason: target.reason };
  if (target.document !== undefined) {
    const document = entryDocument(run, target.document);
    if (document.reason) return { reason: document.reason };
    if (fragment) return { reason: say('refusal.link-document-fragment', { fragment }) };
    nameDocument(post, document);
    return { href: document.address };
  }
  if (target.none !== undefined) {
    return { text: true, warning: target.none === null ? say('warning.link-gone') : say('warning.link-no-page', { title: target.none }) };
  }
  const { tag, id } = referenceParts(reference);
  const translated = tag !== null && target.otherLanguage && run.postsById.get(id).some((one) => one.tag === post.tag && pageOf(one, run));
  return { href: `${target.address}${fragment ? `#${fragment}` : ''}`, warning: translated ? say('warning.link-language') : undefined };
}
