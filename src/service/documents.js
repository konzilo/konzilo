// What the document library shows of each entry (ADR 0063), and what refuses its deletion: its
// title, its file's size, and the published and scheduled posts that name it, by a field of kind
// `document` or a link in a body, a draft never among them, since a draft names nothing that is
// published, and is refused, naming its field, when it is.
//
// What names what is read from the source repository as its branch stands, as the list of titles
// is (titles.js), so that a post saved a moment ago counts: the branch's latest commit is asked for
// each time, and where it has moved the tree is read again, and only the files whose version is
// new. What each file says is kept in memory alone, by its version, which never changes under it.
// A file's size is its LFS pointer's, which Forgejo gives as the file's blob, so that no document's
// bytes are fetched.

import { branchHead, filesAt } from '../forgejo.js';
import { DOCUMENT, DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, lfsObject } from '../format/documents.js';
import { internalAddress } from '../format/internal-link.js';
import { POST_STATUSES, DRAFT, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { postParts } from '../intake/source.js';

// The branch the editor saves to.
const BRANCH = 'main';
// Forgejo gives this many files' contents in one answer at most.
const BLOBS_AT_ONCE = 30;
// The statuses whose posts hold a document: what a published post names is public, and what a
// scheduled one names will be.
const NAMING = new Set([PUBLISHED, SCHEDULED]);

const textOf = (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

// Every target of a link in a body, by its ID.
const linkedIn = (body) => [...body.matchAll(/\]\(\s*<?(konzilo:[^)\s>]+)/g)].map(([, href]) => internalAddress(href)?.id).filter(Boolean);

// What a post's source file says of what it names: { title, status, names }, `names` the IDs its
// fields of kind `document`, `fields`, and the links in its body name.
function postIn(text, fields) {
  const parts = postParts(text);
  if (parts.problem) return { title: null, status: DRAFT, names: [] };
  const given = fields.flatMap((name) => {
    const value = parts.fields[name];
    return (Array.isArray(value) ? value : [value]).filter((one) => typeof one === 'string' || typeof one === 'number').map(String);
  });
  return {
    title: textOf(parts.fields.title),
    status: POST_STATUSES.includes(parts.fields.status) ? parts.fields.status : DRAFT,
    names: [...new Set([...given, ...linkedIn(parts.body ?? '')])],
  };
}

// What an entry's file says: { title, original }, `title` in `locale`, else the first it has, and
// `original` its file's path in the source, or null where it names none it can be read by.
function entryIn(text, locale) {
  try {
    const { title, file } = JSON.parse(text);
    const shown = textOf(title) ?? (title && typeof title === 'object' ? textOf(title[locale]) ?? Object.values(title).map(textOf).find(Boolean) ?? null : null);
    const address = typeof file === 'string' ? file : file && typeof file === 'object' ? Object.values(file).find((one) => typeof one === 'string') : null;
    const name = typeof address === 'string' ? /^\/documents\/([^/?#]+)$/.exec(address.trim())?.[1] : null;
    let original = null;
    try {
      original = name ? `${DOCUMENTS_FOLDER}/${decodeURI(name)}` : null;
    } catch {
      original = null;
    }
    return { title: shown, original };
  } catch {
    return { title: null, original: null };
  }
}

// Where a source file stands for the library: { entry: id }, { post: { id, type, language } }, or
// { original: true } for a document's original, by `site` (as checked); or null for any other.
function placesIn(site) {
  const several = site.languages.length > 1;
  const tags = site.languages.map(({ tag }) => tag);
  const types = new Map(Object.entries(site.types ?? {}).map(([name, type]) => [type.collection, name]));
  return (path) => {
    const parts = path.split('/');
    const last = parts.at(-1);
    if (last.startsWith('.')) return null;
    if (parts[0] === DOCUMENT_LIBRARY_FOLDER && parts.length === 2 && /^[^.]+\.json$/.test(last)) return { entry: last.slice(0, -'.json'.length) };
    if (parts[0] === DOCUMENTS_FOLDER && parts.length === 2) return { original: true };
    const type = types.get(parts[0]);
    if (!type || parts.length !== (several ? 3 : 2) || (several && !tags.includes(parts[1])) || !/^[^.]+\.md$/.test(last)) return null;
    return { post: { id: last.slice(0, -'.md'.length), type, language: several ? parts[1] : null } };
  };
}

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `site()`: the site description in use, as checked.
export function documentLibrary({ ask, site }) {
  let known = new Map();
  let standing = { head: null, files: [] };

  // One look at the branch at a time, each reading only what is new.
  let reading = Promise.resolve();
  const read = (described) => {
    const placed = placesIn(described);
    const documentFields = Object.fromEntries(Object.entries(described.types ?? {}).map(([name, type]) => [name, type.fields.filter((field) => field.kind === DOCUMENT).map((field) => field.name)]));
    const locale = described.languages.find((language) => language.main)?.locale ?? described.languages[0]?.locale;
    reading = reading.catch(() => {}).then(async () => {
      const head = await branchHead(ask, BRANCH);
      if (head === null) throw new Error('Forgejo named no latest commit of the source');
      const files = head === standing.head ? standing.files : await filesAt(ask, head);
      const wanted = files.map((file) => ({ ...file, place: placed(file.path) })).filter(({ place }) => place !== null);
      // What a file says depends on the fields its type has, which a new site description may change.
      const keyOf = ({ version, place }) => (place.post ? `${version}:${documentFields[place.post.type].join(',')}` : `${version}:${locale}`);
      const next = new Map(wanted.filter((file) => known.has(keyOf(file))).map((file) => [keyOf(file), known.get(keyOf(file))]));
      const unknown = [...new Map(wanted.filter((file) => !next.has(keyOf(file))).map((file) => [keyOf(file), file])).values()];
      for (let at = 0; at < unknown.length; at += BLOBS_AT_ONCE) {
        const some = unknown.slice(at, at + BLOBS_AT_ONCE);
        const blobs = await (await ask(`/git/blobs?shas=${[...new Set(some.map(({ version }) => version))].join(',')}`)).json();
        const contents = new Map((blobs ?? []).filter(Boolean).map(({ sha, content }) => [sha, Buffer.from(content ?? '', 'base64')]));
        for (const file of some) {
          const bytes = contents.get(file.version) ?? Buffer.alloc(0);
          const { place } = file;
          next.set(keyOf(file), place.post ? postIn(bytes.toString('utf8'), documentFields[place.post.type]) : place.entry ? entryIn(bytes.toString('utf8'), locale) : { size: lfsObject(bytes)?.size ?? null });
        }
      }
      known = next;
      standing = { head, files };
      return wanted.map((file) => ({ ...file, said: known.get(keyOf(file)) }));
    });
    return reading;
  };

  return {
    // Each entry of the library, { id, title, size, names }, in the order of their files: `title`
    // in the site's main language, else its ID; `size`, its file's in bytes, or null where it cannot
    // be told; and `names`, the published and scheduled posts that name it, each { id, type,
    // language?, title, status }, `language` on a site in several languages alone, in the order of
    // their files.
    async list() {
      const described = site();
      const several = described.languages.length > 1;
      const files = (await read(described)).sort((a, b) => (a.path < b.path ? -1 : 1));
      const sizes = new Map(files.filter(({ place }) => place.original).map(({ path, said }) => [path, said.size]));
      const naming = files.filter(({ place, said }) => place.post && NAMING.has(said.status));
      return files.filter(({ place }) => place.entry).map(({ place, said }) => ({
        id: place.entry,
        title: said.title ?? place.entry,
        size: said.original === null ? null : sizes.get(said.original) ?? null,
        names: naming.filter((post) => post.said.names.includes(place.entry)).map(({ place: { post }, said: { title, status } }) => ({
          id: post.id,
          type: post.type,
          ...(several ? { language: post.language } : {}),
          title: title ?? post.id,
          status,
        })),
      }));
    },
  };
}
