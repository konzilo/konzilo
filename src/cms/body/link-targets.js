// What an internal link in the body field leads to, from the service's list of titles (ADR 0035):
// each post `{ id, language?, type, title, status, published, address, anchors }`, each term
// `{ id, language?, taxonomy, title, published, address }` and each document of the document
// library `{ id, kind: 'document', title, address }`. Words typed in the link's tooltip find
// titles, a choice writes `konzilo:<ID>`, and an address of the site's own that is a listed post's
// or term page's current address becomes one. `language` is the tag of the language being edited
// on a site in several, else null.

import { DOCUMENT } from '../../format/documents.js';
import { internalAddress, internalHref, isInternal } from '../../format/internal-link.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { isSitePath } from '../../format/site-path.js';
import { say } from '../interface-language.js';

// How an address with a scheme the format takes for a link begins: `http://` and `https://` with
// the host's slashes, `mailto:` and `tel:` without.
const WITH_HOST = ['http', 'https'];
const SCHEMES = rules.links.schemes.map((scheme) => (WITH_HOST.includes(scheme) ? `${scheme}://` : `${scheme}:`));

// Whether what is typed in the address field is an address, rather than words to search with: a
// path, a fragment, an internal link's address, or one that begins with a scheme the format takes.
// Anything else searches, "Sveltia: a guide", "Node.js" and "example.com" among it; the last is an
// address still where it is confirmed with no title chosen, as any words are.
export function isAddress(text) {
  const typed = text.trim();
  if (typed.startsWith('/') || typed.startsWith('#') || isInternal(typed)) return true;
  const lower = typed.toLowerCase();
  return SCHEMES.some((scheme) => lower.startsWith(scheme));
}

// Whether a listed entry is a document of the document library, which a link leads to with no
// heading and which is published by the post that links to it.
export const isDocument = (entry) => entry?.kind === DOCUMENT;

// Whether a listed post or term is published, else what it is: a draft, scheduled, or neither, in
// the interface language.
export function stateOf(entry) {
  if (entry.published) return say('body.linkPublished');
  if (entry.status === 'draft') return say('body.linkDraft');
  if (entry.status === 'scheduled') return say('body.linkScheduled');
  return say('body.linkNotPublished');
}

// A fragment as a heading gives its anchor: its letters as they are, not percent-encoded.
const anchorOf = (fragment) => {
  try {
    return decodeURIComponent(fragment);
  } catch {
    // A fragment that is no valid encoding is the anchor as it is.
    return fragment;
  }
};

// A text as words are matched against it: in lowercase, with its marks left out, so that "are"
// finds "Åre".
const folded = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// The listed posts and terms whose title holds every word of `query`, at most `most`: those in the
// language being edited first, then those whose title starts with what is typed, and otherwise in
// the list's order. `textsOf(entry)`: what an entry is found by, its title unless it says more,
// each word typed in one of them.
export function matchingTitles(titles, query, { language = null, most = 8, textsOf = (entry) => [entry.title] } = {}) {
  const typed = folded(query).trim();
  const words = typed.split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return [];
  const rank = (entry, texts) => (language !== null && entry.language !== undefined && entry.language !== language ? 2 : 0) + (texts.some((text) => text.startsWith(typed)) ? 0 : 1);
  return (titles ?? [])
    .map((entry, at) => ({ entry, at, texts: textsOf(entry).filter((text) => text !== undefined && text !== null).map(folded) }))
    .filter(({ texts }) => words.every((word) => texts.some((text) => text.includes(word))))
    .sort((one, other) => rank(one.entry, one.texts) - rank(other.entry, other.texts) || one.at - other.at)
    .slice(0, most)
    .map(({ entry }) => entry);
}

// The address that leads to `entry`, and to its heading `anchor` where one is given: by its ID, and
// with its language where it is another than the one being edited, or that one is not known.
export function hrefTo(entry, language, anchor = null) {
  const named = entry.language !== undefined && entry.language !== null && entry.language !== language;
  return internalHref({ id: entry.id, tag: named ? entry.language : null, fragment: anchor });
}

// What an internal link's address leads to: { id, entry, anchor }, `entry` the listed post or term,
// or null where none is listed by that ID, and `anchor` as the heading gives it; or null for any
// other address.
export function targetOf(href, titles, language) {
  const address = internalAddress(href);
  if (address === null) return null;
  const { id, tag, fragment } = address;
  const wanted = tag ?? language;
  const same = (titles ?? []).filter((entry) => entry.id === id);
  const entry = same.find((one) => one.language === undefined || wanted === null || one.language === wanted) ?? null;
  return { id, entry, anchor: fragment === null ? null : anchorOf(fragment) };
}

// A path as addresses are compared: its letters as they are, not percent-encoded, and without its
// last slash.
const pathOf = (path) => {
  let read = path;
  try {
    read = decodeURI(path);
  } catch {
    // A path that is no valid encoding is compared as it is.
  }
  return read.length > 1 ? read.replace(/\/$/, '') : read;
};

// The internal link an address of the site's own becomes, `konzilo:<ID>` with its fragment, where
// it is a path, or an address on one of the site's public `hosts`, that is a listed post's or term
// page's current address, or a listed document's with no fragment; else null, and the address
// stays as typed.
export function ownAddressHref(href, titles, { hosts = [], language = null } = {}) {
  if (typeof href !== 'string' || !titles) return null;
  let path = null;
  let fragment = '';
  if (isSitePath(href)) {
    const at = href.indexOf('#');
    [path, fragment] = at === -1 ? [href, ''] : [href.slice(0, at), href.slice(at + 1)];
    if (path.includes('?')) return null;
  } else if (/^https?:\/\//i.test(href)) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }
    if (!hosts.includes(url.host.toLowerCase()) || url.search !== '' || url.username !== '' || url.password !== '') return null;
    path = url.pathname;
    fragment = url.hash.slice(1);
  }
  if (path === null) return null;
  const wanted = pathOf(path);
  const entry = titles.find((one) => typeof one.address === 'string' && pathOf(one.address) === wanted);
  if (entry && isDocument(entry) && fragment !== '') return null;
  return entry ? hrefTo(entry, language, fragment === '' ? null : anchorOf(fragment)) : null;
}
