// The list of titles an editor chooses an internal link from (ADR 0035): each post of a type
// with an address, each term of a taxonomy with one, and each document of the document library,
// drafts and scheduled posts among them, since a link may lead to a post before it is published,
// and a document is published by the post that links to it. A post of a type without an address,
// a term of a taxonomy without one and an image library entry are left out, since a link to them
// is refused.
//
// What each one is called, and a post's status and headings, are read from the source repository
// as its branch stands (source-files.js), so that a save is in the list at the next request. Whether the site shows one now, and where, is what the last build wrote, by
// its record (build/record.js), so that a listed address is the one the build resolved
// (intake/resolve.js), never one worked out beside it.

import { headingAnchorOf } from '../format/body.js';
import { breadcrumbOf } from '../format/article-parts.js';
import { DOCUMENT, documentAddress, entryOriginals, entrySlug, entryTitle, originalType } from '../format/documents.js';
import { labelLeadingTo, menuFile } from '../format/menus.js';
import { placesIn } from '../format/places.js';
import { postHead, textOf } from '../format/post-status.js';
import { otherAddressesIn } from '../intake/post-file.js';
import { postParts } from '../intake/source.js';
import { reader as siteReader } from '../intake/reader.js';
import { sourceFiles } from './source-files.js';

// The text of a part of Markdown's tree, its marks left out.
const plain = (nodes) => nodes.map((node) => (typeof node.value === 'string' && node.type !== 'html' ? node.value : plain(node.children ?? []))).join('');

// The anchors of a body's headings, in their order, each { anchor, text }: those a heading gives
// itself as the format writes it, an empty raw <a> with its id before its text (content-format.md,
// *Headings*), which a link may lead to. A heading in a container is one too, and a line in a code
// block is none.
export function headingAnchors(body, reader = siteReader) {
  const found = [];
  const walk = (node) => {
    if (node.type === 'heading') {
      const anchor = headingAnchorOf(node.children ?? []);
      if (anchor) found.push({ anchor, text: plain(node.children.slice(2)).replace(/\s+/g, ' ').trim() });
      return;
    }
    for (const child of node.children ?? []) walk(child);
  };
  try {
    walk(reader.tree(body));
  } catch {
    // A body the reader cannot read offers no heading.
  }
  return found;
}

// What a post's source file says of it: { title, status, breadcrumb, anchors, others },
// `breadcrumb` its own name in breadcrumbs, or null, and `others` its other addresses as its source
// gives them, each { address, answer }, none where it gives them in a form the intake refuses.
function postIn(text) {
  const { fields = {}, body = '' } = postParts(text);
  return {
    ...postHead(fields),
    breadcrumb: textOf(fields.breadcrumb),
    anchors: headingAnchors(body),
    others: otherAddressesIn({ fields }).list ?? [],
  };
}

// What a term's source file says of it: { title }, its name.
function termIn(text) {
  try {
    const { name } = JSON.parse(text);
    return { title: textOf(name) };
  } catch {
    return { title: null };
  }
}

// What a menu's source file says of it: its entries, none where it cannot be read.
function menuIn(text) {
  try {
    const items = JSON.parse(text)?.items;
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

// What an entry of the document library says of its document: { title, address }, its title in
// `locales`' first that has one, the site's main language first, else its ID, and the address it
// is published at, by its slug and the type its original's name ends in, or null where it has no
// slug or no such original. An entry the library would refuse is listed still, and a link to it
// refused when its post is published.
function documentIn(text, locales) {
  let entry;
  try {
    entry = JSON.parse(text);
  } catch {
    return { title: null, address: null };
  }
  const slug = entrySlug(entry);
  const [original] = entryOriginals(entry);
  const type = original === undefined ? null : originalType(original);
  return { title: entryTitle(entry?.title, locales)?.text ?? null, address: slug === null || type === null ? null : documentAddress(slug, type) };
}

// Where a source file of `site` (as checked) stands among those the list reads, `several` whether
// the site is in several languages: a post or a term a link may lead to, { id, language, type } or
// { id, language, taxonomy }, a document, { id, document: true }, `language` its tag on a site in
// several, else null; with `every`, a post of any type too, which a field of the type `post` may
// choose (ADR 0088), and a menu's file, { menu, language, at }, `at` the menu's place among those
// the site description declares, from which a post's name in breadcrumbs is read; or null for any
// other file, a post of a type and a term of a taxonomy without an address among them.
function filesListed(site, { every = false, several }) {
  const placed = placesIn(site);
  const menus = new Map(every ? Object.values(site.menus ?? {}).flatMap(({ name }, at) => (several ? site.languages.map(({ tag }) => tag) : [null]).map((language) => [menuFile(name, language), { menu: name, language, at }])) : []);
  return (path) => {
    if (menus.has(path)) return menus.get(path);
    const place = placed(path);
    if (place?.entry) return { id: place.entry, document: true };
    if (place?.post && (every || site.types[place.post.type].address != null)) return place.post;
    if (place?.term && site.taxonomies[place.term.taxonomy].address != null) return place.term;
    return null;
  };
}

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `site()`: the site description in use, as checked.
// `record()`: the last build's record, or null while no build has finished.
export function titleList({ ask, site, record }) {
  const files = sourceFiles(ask);
  const read = (placed, locales) => files({
    placed,
    // An entry's title depends on the site's languages, which a new site description may change.
    keyOf: ({ version, place }) => (place.document ? `${version}:${locales.join(',')}` : version),
    said: (bytes, { place }) => {
      const text = bytes?.toString('utf8') ?? '';
      return place.type ? postIn(text) : place.document ? documentIn(text, locales) : place.menu ? menuIn(text) : termIn(text);
    },
  });

  // Each post, term and document a link may lead to, by `shown(path, place, said, { language,
  // built, described, labelFor })`, in the order of their files: `language` { language }, the
  // entry's tag, on a site in several, else {}; `built` the last build's record; `described` the
  // site description; and, with `every`, which lists each post of any type, `labelFor(id,
  // language)` the label of the menu entry that leads to the post by its ID in its language
  // (labelLeadingTo()), else ''.
  const entries = async (shown, { every = false } = {}) => {
    const described = site();
    const several = described.languages.length > 1;
    const main = described.languages.find((language) => language.main) ?? described.languages[0];
    const wanted = await read(filesListed(described, { every, several }), [main, ...described.languages].filter(Boolean).map(({ locale }) => locale));
    const built = record();
    const menus = wanted.filter(({ place }) => place.menu).sort((a, b) => a.place.at - b.place.at);
    const labelFor = (id, language) => labelLeadingTo(menus.filter(({ place }) => place.language === language).map(({ said }) => said), id);
    return wanted
      .filter(({ place }) => !place.menu)
      .sort((a, b) => (a.path < b.path ? -1 : 1))
      .map(({ path, place, said }) => shown(path, place, said, { language: several ? { language: place.language } : {}, built, described, labelFor }));
  };

  return {
    // The list: each post { id, language?, type, title, status, published, address, anchors },
    // each term { id, language?, taxonomy, title, published, address } and each document { id,
    // kind: 'document', title, address }, in the order of their files. `language` is there on a
    // site in several languages alone; `title` is a post's working name, a term's name and a
    // document's title, else its ID; `status` the post's own; `published` whether the site shows
    // it now, and `address` its public address while it does, else null. A document's `address` is
    // the one it is published at once a published post names it, which its slug gives. With
    // `every`, a post of a type without an address is listed too, with no address and no headings,
    // which a field of the type `post` chooses among, and a link never leads to; and each post
    // gains `breadcrumb`, the name such a field shows it by, its name in breadcrumbs by the site's
    // one rule (breadcrumbOf()): its own where its type has one, else the label of the menu entry
    // that leads to it, else its title.
    list: ({ every = false } = {}) => entries((path, place, said, { language, built, described, labelFor }) => {
      if (place.document) return { id: place.id, kind: DOCUMENT, title: said.title ?? place.id, address: said.address };
      if (place.type) {
        const about = built?.posts?.[path];
        const published = about?.shown === true;
        const type = described.types[place.type];
        const anchors = type.address == null ? [] : said.anchors;
        const title = said.title ?? place.id;
        const listed = { id: place.id, ...language, type: place.type, title, status: said.status, published, address: published ? about.address ?? null : null, anchors };
        if (!every) return listed;
        const own = type.fields.some(({ kind }) => kind === 'breadcrumb') ? said.breadcrumb : null;
        return { ...listed, breadcrumb: breadcrumbOf({ breadcrumb: own, title }, labelFor(place.id, place.language)) };
      }
      const address = built?.terms?.[path] ?? null;
      return { id: place.id, ...language, taxonomy: place.taxonomy, title: said.title ?? place.id, published: address !== null, address };
    }, { every }),

    // Each post's title, its working name, else its ID, by its source file, a Map, which the *Share
    // links* page names a link's post by (ADR 0032).
    postTitles: async () => new Map((await entries((path, place, said) => (place.type ? [path, said.title ?? place.id] : null))).filter(Boolean)),

    // What the Redirects page lists of them (ADR 0036): { posts, terms }, each as list() gives it
    // but a post's headings, with `collection`, the folder of its form, and `old`, the automatic
    // old addresses the last build wrote for it, and a post's `others`, its other addresses as its
    // source holds them now, each { address, answer }.
    async addresses() {
      const all = await entries((path, place, said, { language, built, described }) => {
        if (place.document) return {};
        if (place.type) {
          const about = built?.posts?.[path];
          const published = about?.shown === true;
          return { id: place.id, ...language, type: place.type, collection: described.types[place.type].collection, title: said.title ?? place.id, status: said.status, published, address: published ? about.address ?? null : null, others: said.others, old: published ? about.oldAddresses ?? [] : [], lapsed: about?.lapsed ?? [] };
        }
        const address = built?.terms?.[path] ?? null;
        return { id: place.id, ...language, taxonomy: place.taxonomy, collection: described.taxonomies[place.taxonomy].collection, title: said.title ?? place.id, published: address !== null, address, old: address === null ? [] : built?.termOldAddresses?.[path] ?? [] };
      });
      return { posts: all.filter((one) => one.type), terms: all.filter((one) => one.taxonomy) };
    },
  };
}
