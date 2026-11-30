// The list of titles an editor chooses an internal link from (ADR 0035): each post of a type
// with an address, each term of a taxonomy with one, and each document of the document library,
// drafts and scheduled posts among them, since a link may lead to a post before it is published,
// and a document is published by the post that links to it. A post of a type without an address,
// a term of a taxonomy without one and an image library entry are left out, since a link to them
// is refused.
//
// What each one is called, and a post's status and headings, are read from the source repository
// as its branch stands, so that a save is in the list at the next request: the branch's latest
// commit is asked for each time, and where it has moved the tree is read again, and only the files
// whose version is new. What each file says is kept in memory alone, by its version, which never
// changes under it. Whether the site shows one now, and where, is what the last build wrote, by
// its record (build/record.js), so that a listed address is the one the build resolved
// (intake/resolve.js), never one worked out beside it.

import { branchHead, filesAt } from '../forgejo.js';
import { headingAnchorOf } from '../format/body.js';
import { DOCUMENT, DOCUMENT_LIBRARY_FOLDER, documentAddress } from '../format/documents.js';
import { POST_STATUSES, DRAFT } from '../format/post-status.js';
import { otherAddressesIn } from '../intake/post-file.js';
import { postParts } from '../intake/source.js';
import { reader as siteReader } from '../intake/reader.js';

// The branch the editor saves to.
const BRANCH = 'main';
// Forgejo gives this many files' contents in one answer at most.
const BLOBS_AT_ONCE = 30;

// A title of digits alone is a number to YAML, and still the title.
const textOf = (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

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

// What a post's source file says of it: { title, status, anchors, others }, `others` its other
// addresses as its source gives them, each { address, answer }, none where it gives them in a form
// the intake refuses.
function postIn(text) {
  const { fields = {}, body = '' } = postParts(text);
  return {
    title: textOf(fields.title),
    status: POST_STATUSES.includes(fields.status) ? fields.status : DRAFT,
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

// What an entry of the document library says of its document: { title, address }, its title in
// `locales`' first that has one, the site's main language first, else its ID, and the address it
// is published at, or null where its slug is none. An entry the library would refuse is listed
// still, and a link to it refused when its post is published.
function documentIn(text, locales) {
  let entry;
  try {
    entry = JSON.parse(text);
  } catch {
    return { title: null, address: null };
  }
  const given = entry?.title;
  const byLocale = given !== null && typeof given === 'object' ? [...locales, ...Object.keys(given)].map((locale) => textOf(given[locale])).find(Boolean) : null;
  const slug = typeof entry?.slug === 'string' && /^[a-z0-9_-]+$/.test(entry.slug) ? entry.slug : null;
  return { title: textOf(given) ?? byLocale ?? null, address: slug === null ? null : documentAddress(slug) };
}

// Where a source file stands among the posts, terms and documents of `site` (as checked) that a
// link may lead to: { id, language, type }, { id, language, taxonomy } or { id, document: true },
// `language` its tag on a site in several, else null; or null for any other file. The document
// library has no folder per language.
function placesIn(site) {
  const several = site.languages.length > 1;
  const tags = site.languages.map(({ tag }) => tag);
  const folders = new Map([
    ...Object.entries(site.types ?? {}).filter(([, type]) => type.address != null).map(([name, type]) => [type.collection, { type: name, extension: '.md' }]),
    ...Object.entries(site.taxonomies ?? {}).filter(([, taxonomy]) => taxonomy.address != null).map(([name, taxonomy]) => [taxonomy.collection, { taxonomy: name, extension: '.json' }]),
  ]);
  return (path) => {
    const parts = path.split('/');
    if (parts[0] === DOCUMENT_LIBRARY_FOLDER) {
      const name = parts[1] ?? '';
      return parts.length === 2 && !name.startsWith('.') && name.endsWith('.json') && name.length > '.json'.length ? { id: name.slice(0, -'.json'.length), document: true } : null;
    }
    const folder = folders.get(parts[0]);
    if (!folder || parts.length !== (several ? 3 : 2) || (several && !tags.includes(parts[1]))) return null;
    const name = parts.at(-1);
    if (name.startsWith('.') || !name.endsWith(folder.extension) || name.length === folder.extension.length) return null;
    const { extension, ...kind } = folder;
    return { id: name.slice(0, -extension.length), language: several ? parts[1] : null, ...kind };
  };
}

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `site()`: the site description in use, as checked.
// `record()`: the last build's record, or null while no build has finished.
export function titleList({ ask, site, record }) {
  // What each file says, by its version.
  let known = new Map();
  // The files of the branch at the head last read, each { path, version }.
  let standing = { head: null, files: [] };

  // One look at the branch at a time, each reading only what is new.
  let reading = Promise.resolve();
  const read = (placed, locales) => {
    reading = reading.catch(() => {}).then(async () => {
      const head = await branchHead(ask, BRANCH);
      if (head === null) throw new Error('Forgejo named no latest commit of the source');
      const files = head === standing.head ? standing.files : await filesAt(ask, head);
      const wanted = files.map((file) => ({ ...file, place: placed(file.path) })).filter(({ place }) => place !== null);
      const next = new Map(wanted.filter(({ version }) => known.has(version)).map(({ version }) => [version, known.get(version)]));
      const unknown = [...new Map(wanted.filter(({ version }) => !next.has(version)).map((file) => [file.version, file])).values()];
      for (let at = 0; at < unknown.length; at += BLOBS_AT_ONCE) {
        const some = unknown.slice(at, at + BLOBS_AT_ONCE);
        const blobs = await (await ask(`/git/blobs?shas=${some.map(({ version }) => version).join(',')}`)).json();
        const texts = new Map((blobs ?? []).filter(Boolean).map(({ sha, content }) => [sha, Buffer.from(content ?? '', 'base64').toString('utf8')]));
        for (const { version, place } of some) {
          const text = texts.get(version) ?? '';
          next.set(version, place.type ? postIn(text) : place.document ? documentIn(text, locales) : termIn(text));
        }
      }
      known = next;
      standing = { head, files };
      return wanted;
    });
    return reading;
  };

  // Each post and term a link may lead to, by `shown(path, place, said, language, built)`, in the
  // order of their files.
  const entries = async (shown) => {
    const described = site();
    const several = described.languages.length > 1;
    const main = described.languages.find((language) => language.main) ?? described.languages[0];
    const wanted = await read(placesIn(described), [main, ...described.languages].filter(Boolean).map(({ locale }) => locale));
    const built = record();
    return wanted.sort((a, b) => (a.path < b.path ? -1 : 1)).map(({ path, version, place }) => shown(path, place, known.get(version), several ? { language: place.language } : {}, built, described));
  };

  return {
    // The list: each post { id, language?, type, title, status, published, address, anchors },
    // each term { id, language?, taxonomy, title, published, address } and each document { id,
    // kind: 'document', title, address }, in the order of their files. `language` is there on a
    // site in several languages alone; `title` is a post's working name, a term's name and a
    // document's title, else its ID; `status` the post's own; `published` whether the site shows
    // it now, and `address` its public address while it does, else null. A document's `address` is
    // the one it is published at once a published post names it, which its slug gives.
    list: () => entries((path, place, said, language, built) => {
      if (place.document) return { id: place.id, kind: DOCUMENT, title: said.title ?? place.id, address: said.address };
      if (place.type) {
        const about = built?.posts?.[path];
        const published = about?.shown === true;
        return { id: place.id, ...language, type: place.type, title: said.title ?? place.id, status: said.status, published, address: published ? about.address ?? null : null, anchors: said.anchors };
      }
      const address = built?.terms?.[path] ?? null;
      return { id: place.id, ...language, taxonomy: place.taxonomy, title: said.title ?? place.id, published: address !== null, address };
    }),

    // Each post's title, its working name, else its ID, by its source file, a Map, which the *Share
    // links* page names a link's post by (ADR 0032).
    postTitles: async () => new Map((await entries((path, place, said) => (place.type ? [path, said.title ?? place.id] : null))).filter(Boolean)),

    // What the Redirects page lists of them (ADR 0036): { posts, terms }, each as list() gives it
    // but a post's headings, with `collection`, the folder of its form, and `old`, the automatic
    // old addresses the last build wrote for it, and a post's `others`, its other addresses as its
    // source holds them now, each { address, answer }.
    async addresses() {
      const all = await entries((path, place, said, language, built, described) => {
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
