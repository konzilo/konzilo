// What the document library shows of each entry (ADR 0063), and what refuses its deletion: its
// title, its file's size, and the published and scheduled posts that name it, by a field of kind
// `document` or a link in a body, a draft never among them, since a draft names nothing that is
// published, and is refused, naming its field, when it is. A coming version of a post that is
// scheduled or published names what it names as a post does, since it goes public when the
// version goes out (ADR 0098): it is named by its post's title, with the post's ID, and one whose
// post has no source file names nothing, since it never goes out.
//
// What names what is read from the source repository as its branch stands (source-files.js), so
// that a post saved a moment ago counts; a post whose file cannot be read may name any document,
// and is named for it, so that a deletion is refused while that cannot be told. A file's size is its LFS pointer's, which Forgejo gives as the file's blob, so that no document's
// bytes are fetched.

import { VERSION_OF } from '../format/coming-version.js';
import { DOCUMENT, DOCUMENTS_FOLDER, readDocumentEntry } from '../format/documents.js';
import { lfsObject } from '../format/lfs.js';
import { placesIn } from '../format/places.js';
import { postHead, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { givenId } from '../intake/chosen-posts.js';
import { idsNamed } from '../intake/post-names.js';
import { jsonIn } from '../format/source-file.js';
import { postParts } from '../intake/source.js';
import { sourceFiles } from './source-files.js';

// The statuses whose posts hold a document: what a published post names is public, and what a
// scheduled one names will be.
const NAMING = new Set([PUBLISHED, SCHEDULED]);

// What a post's source file says of what it names: { title, status, names, versionOf }, `names` the
// IDs its fields of kind `document`, `fields`, and the links in its body name, and `versionOf` the
// ID of the post a coming version's file names, else null; or { unread: true } where its file
// cannot be read, which may name any document.
function postIn(bytes, fields) {
  if (bytes === null) return { unread: true };
  const parts = postParts(bytes.toString('utf8'));
  if (parts.problem) return { unread: true };
  return { ...postHead(parts.fields), names: idsNamed(parts.fields, parts.body, fields), versionOf: givenId(parts.fields[VERSION_OF]) };
}

// What an entry's file says: { title, original }, `title` in `locales`' first, the site's main
// language's, else the first it has, and `original` its file's path in the source; each null where
// the entry is not as its form writes it.
function entryIn(bytes, locales) {
  const { value, reason } = jsonIn(bytes?.toString('utf8') ?? '');
  if (reason) return { title: null, original: null };
  const entry = readDocumentEntry(value, locales);
  if (entry.problem) return { title: entry.titleText ?? null, original: null };
  return { title: entry.titleText, original: `${DOCUMENTS_FOLDER}/${entry.originals[0]}` };
}

// A post's file or a coming version's, by where it stands: { id, type, language }, or undefined.
const postAt = (place) => place.post ?? place.version;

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
      keyOf: ({ version, place }) => (postAt(place) ? `${version}:${documentFields[postAt(place).type].join(',')}` : place.entry ? `${version}:${locales.join(',')}` : version),
      said: (bytes, { place }) => (postAt(place) ? postIn(bytes, documentFields[postAt(place).type]) : place.entry ? entryIn(bytes, locales) : { size: bytes === null ? null : lfsObject(bytes)?.size ?? null }),
    });
  };

  return {
    // { documents, unread }: `documents`, each entry of the library, { id, title, size, names }, in
    // the order of their files, `title` in the site's main language, else its ID, `size` its file's
    // in bytes, or null where it cannot be told, and `names` the published and scheduled posts that
    // name it, each { id, type, language?, title, status }, `language` there on a site in several
    // languages alone, in the order of their files, a coming version among them with its own ID,
    // its post's title and `versionOf`, its post's ID; and `unread`, the source files of the posts
    // and coming versions that cannot be read, which may name any of them.
    async list() {
      const described = site();
      const several = described.languages.length > 1;
      const files = (await read(described)).sort((a, b) => (a.path < b.path ? -1 : 1));
      const sizes = new Map(files.filter(({ place }) => place.original).map(({ path, said }) => [path, said.size]));
      const posts = files.filter(({ place }) => postAt(place));
      // A coming version's post: the post of its type with the ID it names, in its language.
      const keyOf = ({ id, type, language }) => `${type}\n${language ?? ''}\n${id}`;
      const byKey = new Map(files.filter(({ place }) => place.post).map((file) => [keyOf(file.place.post), file]));
      const postNamed = ({ place, said }) => (place.version && said.versionOf ? byKey.get(keyOf({ ...place.version, id: said.versionOf })) : undefined);
      const naming = posts.filter((file) => NAMING.has(file.said.status) && (file.place.post || postNamed(file)));
      const postOf = ({ id, type, language }) => ({ id, type, ...(several ? { language } : {}) });
      const named = (file) => {
        const { place, said: { title, status, versionOf } } = file;
        if (place.post) return { ...postOf(place.post), title: title ?? place.post.id, status };
        return { ...postOf(place.version), title: postNamed(file).said.title ?? versionOf, status, versionOf };
      };
      return {
        documents: files.filter(({ place }) => place.entry).map(({ place, said }) => ({
          id: place.entry,
          title: said.title ?? place.entry,
          size: said.original === null ? null : sizes.get(said.original) ?? null,
          names: naming.filter((post) => post.said.names.includes(place.entry)).map(named),
        })),
        unread: posts.filter(({ said }) => said.unread).map(({ path }) => path),
      };
    },
  };
}
