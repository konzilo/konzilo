// What the source files name of the document library, found in their text: the entries a post or
// a draft names, and the originals of those, which the build and the live preview fetch the LFS
// objects of (source-checkout.js), and whose covers the images' seam makes masters of (images.js).
// It reads text and runs nothing, so that what imports it runs nothing either.

import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, entryOriginals, ORIGINAL_FOLDERS } from '../format/documents.js';
import { IMAGE_LIBRARY_FOLDER } from '../format/masters.js';

// A source file's contents, `{ contents }`, a text or bytes, as text.
export const asText = ({ contents }) => (typeof contents === 'string' ? contents : Buffer.from(contents).toString('utf8'));

// Whether a path in the source is below `folder`.
export const inFolder = (path, folder) => path.startsWith(`${folder}/`);

// The folders whose files name no document: the originals' and the libraries'.
const NAMING_NOTHING = [...ORIGINAL_FOLDERS, IMAGE_LIBRARY_FOLDER, DOCUMENT_LIBRARY_FOLDER];

// The entries of the document library among `files`, each { path, contents }, whose ID another of
// them holds, as a post that names the document does. Found in the text, so that what a draft names
// counts, which a live preview shows, and an entry nothing names does not, as most of a large
// library is; a library's own entries and the originals name none.
export function namedEntries(files) {
  const text = files
    .filter(({ path }) => !NAMING_NOTHING.some((folder) => inFolder(path, folder)))
    .map(asText)
    .join('\n');
  return files.filter(({ path }) => inFolder(path, DOCUMENT_LIBRARY_FOLDER) && path.endsWith('.json') && text.includes(path.slice(DOCUMENT_LIBRARY_FOLDER.length + 1, -'.json'.length)));
}

// The originals, by their paths in the source, of the documents some file among `files`, each {
// path, contents }, names: each original of each entry namedEntries() finds, sorted. The build
// fetches the LFS objects of these alone.
export function namedDocumentOriginals(files) {
  const named = namedEntries(files).flatMap((entry) => {
    try {
      return entryOriginals(JSON.parse(asText(entry)));
    } catch {
      return [];
    }
  });
  return [...new Set(named.map((name) => `${DOCUMENTS_FOLDER}/${name}`))].sort();
}
