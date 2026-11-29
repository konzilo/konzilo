// What an internal link in the body field leads to, from the service's list of titles (ADR 0035):
// each post `{ id, language?, type, title, status, published, address, anchors }` and each term
// `{ id, language?, taxonomy, title, published, address }`. Words typed in the link's tooltip find
// titles, a choice writes `konzilo:<ID>`, and an address of the site's own that is a listed post's
// or term page's current address becomes one. `language` is the tag of the language being edited
// on a site in several, else null.

const INTERNAL = 'konzilo:';

// Whether what is typed in the address field is an address, rather than words to search with: a
// path, a fragment, anything with a scheme, or a host's name with what follows it.
export function isAddress(text) {
  const typed = text.trim();
  if (typed === '') return false;
  if (/^[/#.?]/.test(typed) || /^[a-z][a-z0-9+.-]*:/i.test(typed)) return true;
  return /^[^\s/]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(typed) && !/\s/.test(typed);
}

// A text as words are matched against it: in lowercase, with its marks left out, so that "are"
// finds "Åre".
const folded = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// The listed posts and terms whose title holds every word of `query`, at most `most`: those in the
// language being edited first, then those whose title starts with what is typed, and otherwise in
// the list's order.
export function matchingTitles(titles, query, { language = null, most = 8 } = {}) {
  const typed = folded(query).trim();
  const words = typed.split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return [];
  const rank = (entry) => (language !== null && entry.language !== undefined && entry.language !== language ? 2 : 0) + (folded(entry.title).startsWith(typed) ? 0 : 1);
  return (titles ?? [])
    .map((entry, at) => ({ entry, at, title: folded(entry.title) }))
    .filter(({ title }) => words.every((word) => title.includes(word)))
    .sort((one, other) => rank(one.entry) - rank(other.entry) || one.at - other.at)
    .slice(0, most)
    .map(({ entry }) => entry);
}

// The address that leads to `entry`, and to its heading `anchor` where one is given: by its ID, and
// with its language where it is another than the one being edited, or that one is not known.
export function internalHref(entry, language, anchor = null) {
  const named = entry.language !== undefined && entry.language !== null && entry.language !== language;
  return `${INTERNAL}${named ? `${entry.language}/` : ''}${entry.id}${anchor ? `#${anchor}` : ''}`;
}

// What an internal link's address leads to: { id, entry, anchor }, `entry` the listed post or term,
// or null where none is listed by that ID; or null for any other address.
export function targetOf(href, titles, language) {
  if (typeof href !== 'string' || !href.startsWith(INTERNAL)) return null;
  const [reference, ...fragment] = href.slice(INTERNAL.length).split('#');
  const parts = reference.split('/');
  const id = parts.at(-1);
  const named = parts.length > 1 ? parts[0] : null;
  const wanted = named ?? language;
  const same = (titles ?? []).filter((entry) => entry.id === id);
  const entry = same.find((one) => one.language === undefined || wanted === null || one.language === wanted) ?? null;
  return { id, entry, anchor: fragment.length > 0 ? fragment.join('#') : null };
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
// page's current address; else null, and the address stays as typed.
export function ownAddressHref(href, titles, { hosts = [], language = null } = {}) {
  if (typeof href !== 'string' || !titles) return null;
  let path = null;
  let fragment = '';
  if (href.startsWith('/') && !href.startsWith('//')) {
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
  return entry ? internalHref(entry, language, fragment === '' ? null : fragment) : null;
}
