// What the document library shows of each entry (ADR 0063), and what refuses its deletion: its
// title, its file's size, and the published and scheduled posts that name it, by a field of kind
// `document` or a link in a body, a draft never among them, since a draft names nothing that is
// published, and is refused, naming its field, when it is.
//
// What names what is read from the source repository as its branch stands (source-files.js), so
// that a post saved a moment ago counts; a post whose file cannot be read may name any document,
// and is named for it, so that a deletion is refused while that cannot be told. A file's size is its LFS pointer's, which Forgejo gives as the file's blob, so that no document's
// bytes are fetched.

import { DOCUMENT, DOCUMENTS_FOLDER, lfsObject, readDocumentEntry } from '../format/documents.js';
import { PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { idsNamed } from '../intake/post-names.js';
import { postParts } from '../intake/source.js';
import { placesIn, postHead, sourceFiles } from './source-files.js';

// The statuses whose posts hold a document: what a published post names is public, and what a
// scheduled one names will be.
const NAMING = new Set([PUBLISHED, SCHEDULED]);

// What a post's source file says of what it names: { title, status, names }, `names` the IDs its
// fields of kind `document`, `fields`, and the links in its body name; or { unread: true } where
// its file cannot be read, which may name any document.
function postIn(bytes, fields) {
  if (bytes === null) return { unread: true };
  const parts = postParts(bytes.toString('utf8'));
  if (parts.problem) return { unread: true };
  return { ...postHead(parts.fields), names: idsNamed(parts.fields, parts.body, fields) };
}

// What an entry's file says: { title, original }, `title` in `locales`' first, the site's main
// language's, else the first it has, and `original` its file's path in the source; each null where
// the entry is not as its form writes it.
function entryIn(bytes, locales) {
  let value;
  try {
    value = JSON.parse(bytes?.toString('utf8') ?? '');
  } catch {
    return { title: null, original: null };
  }
  const entry = readDocumentEntry(value, locales);
  if (entry.problem) return { title: null, original: null };
  const title = typeof entry.title === 'string' ? entry.title : entry.title[locales[0]] ?? Object.values(entry.title)[0];
  return { title, original: `${DOCUMENTS_FOLDER}/${entry.originals[0]}` };
}

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `site()`: the site description in use, as checked.
export function documentLibrary({ ask, site }) {
  const files = sourceFiles(ask);
  const read = (described) => {
    const documentFields = Object.fromEntries(Object.entries(described.types ?? {}).map(([name, type]) => [name, type.fields.filter((field) => field.kind === DOCUMENT).map((field) => field.name)]));
    const locales = [...described.languages].sort((a, b) => Number(b.main === true) - Number(a.main === true)).map(({ locale }) => locale);
    const placed = placesIn(described);
    return files({
      placed: (path) => {
        const place = placed(path);
        return place?.term ? null : place;
      },
      // What a file says depends on the fields its type has, and the languages of the site, which a
      // new site description may change.
      keyOf: ({ version, place }) => (place.post ? `${version}:${documentFields[place.post.type].join(',')}` : place.entry ? `${version}:${locales.join(',')}` : version),
      said: (bytes, { place }) => (place.post ? postIn(bytes, documentFields[place.post.type]) : place.entry ? entryIn(bytes, locales) : { size: bytes === null ? null : lfsObject(bytes)?.size ?? null }),
    });
  };

  return {
    // { documents, unread }: `documents`, each entry of the library, { id, title, size, names }, in
    // the order of their files, `title` in the site's main language, else its ID, `size` its file's
    // in bytes, or null where it cannot be told, and `names` the published and scheduled posts that
    // name it, each { id, type, language?, title, status }, `language` there on a site in several
    // languages alone, in the order of their files; and `unread`, the source files of the posts
    // that cannot be read, which may name any of them.
    async list() {
      const described = site();
      const several = described.languages.length > 1;
      const files = (await read(described)).sort((a, b) => (a.path < b.path ? -1 : 1));
      const sizes = new Map(files.filter(({ place }) => place.original).map(({ path, said }) => [path, said.size]));
      const posts = files.filter(({ place }) => place.post);
      const naming = posts.filter(({ said }) => NAMING.has(said.status));
      const postOf = ({ id, type, language }) => ({ id, type, ...(several ? { language } : {}) });
      return {
        documents: files.filter(({ place }) => place.entry).map(({ place, said }) => ({
          id: place.entry,
          title: said.title ?? place.entry,
          size: said.original === null ? null : sizes.get(said.original) ?? null,
          names: naming.filter((post) => post.said.names.includes(place.entry)).map(({ place: { post }, said: { title, status } }) => ({ ...postOf(post), title: title ?? post.id, status })),
        })),
        unread: posts.filter(({ said }) => said.unread).map(({ path }) => path),
      };
    },
  };
}
